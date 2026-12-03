"""Embedding model for whole-book search: first-use download, integrity check and the ONNX session.

The model is a dynamic int8 quantization of intfloat/multilingual-e5-small (MIT, made by tools/eval/quantize-embedding-model.py), served
with its `tokenizer.json` from a Release of this repository. It is not bundled in the app: the first whole-book question downloads it
(about 135 MB) into ~/.cache/twinlex/embed/<release tag>/. Each file has its size and sha256 written here; a file that does not match is
deleted and downloaded again. Without network the user can put both files into that folder by hand.

Download: a temporary file next to the target, size and sha256 checked at the end, then `os.replace`; one inter-process `FileLock`
around it (like rapid_engine.py), so two processes asking at once never leave a broken file. `huggingface_hub` is not used (the bundled
core prunes it).
"""

from __future__ import annotations

import hashlib
import json
import os
import threading
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from filelock import FileLock

RELEASE_TAG = "models-e5-small-v1"
BASE_URL = f"https://github.com/nguyenhoanrv/twinlex-pdf/releases/download/{RELEASE_TAG}"
CACHE_ROOT = Path("~/.cache/twinlex/embed").expanduser()
MODEL_ID = "e5-small-int8"  # changes whenever the vectors change: index folders and their metadata carry it
MAX_TOKENS = 512
CHUNK_BYTES = 1 << 20
CONNECT_TIMEOUT = 30.0
READ_TIMEOUT = 120.0


@dataclass(frozen=True)
class ModelFile:
    name: str
    size: int
    sha256: str


MODEL = ModelFile("model-int8.onnx", 118_101_091, "8da4c9ba0ad59f58e8566839425d7fd6339d31414d0ce5cba2d7d0afb75dd8b6")
TOKENIZER = ModelFile("tokenizer.json", 17_082_730, "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39")
FILES = (MODEL, TOKENIZER)

ByteProgress = Callable[[int, int], None]  # (bytes downloaded so far, bytes to download in total)


class EmbedModelError(RuntimeError):
    """The model cannot be made available; the message is meant for the user."""


class Cancelled(Exception):
    """The caller set its cancel event; the work stopped without leaving partial files."""


def model_dir() -> Path:
    return CACHE_ROOT / RELEASE_TAG


def default_threads() -> int:
    """ONNX threads: at most 4 and half the cores, so indexing a book does not take the whole machine."""
    return max(1, min(4, (os.cpu_count() or 2) // 2))


def _stamp_path(path: Path) -> Path:
    return path.with_name(path.name + ".verified")


def _sha256(path: Path) -> str:
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def verified(path: Path, spec: ModelFile) -> bool:
    """True when `path` has the expected size and sha256. The sha256 is recomputed only when the size or mtime changed since the last
    successful check (recorded in `<file>.verified`)."""
    try:
        st = path.stat()
    except OSError:
        return False
    if st.st_size != spec.size:
        return False
    stamp = {"size": st.st_size, "mtime_ns": st.st_mtime_ns, "sha256": spec.sha256}
    try:
        if json.loads(_stamp_path(path).read_text(encoding="utf-8")) == stamp:
            return True
    except (OSError, ValueError):
        pass
    if _sha256(path) != spec.sha256:
        return False
    _stamp_path(path).write_text(json.dumps(stamp), encoding="utf-8")
    return True


def _download(spec: ModelFile, folder: Path, on_bytes: Callable[[int], None], cancel: threading.Event | None) -> None:
    import httpx

    url = f"{BASE_URL}/{spec.name}"
    dest = folder / spec.name
    part = folder / f"{spec.name}.part-{uuid.uuid4().hex[:8]}"
    digest = hashlib.sha256()
    written = 0
    try:
        timeout = httpx.Timeout(CONNECT_TIMEOUT, read=READ_TIMEOUT)
        with httpx.stream("GET", url, follow_redirects=True, timeout=timeout) as resp, open(part, "wb") as f:
            resp.raise_for_status()
            for block in resp.iter_bytes(CHUNK_BYTES):
                if cancel is not None and cancel.is_set():
                    raise Cancelled()
                written += len(block)
                if written > spec.size:
                    raise EmbedModelError(f"file {spec.name} tải từ {url} lớn hơn {spec.size} byte: không phải file model đã ghi trong lõi")
                digest.update(block)
                f.write(block)
                on_bytes(len(block))
        if written != spec.size or digest.hexdigest() != spec.sha256:
            raise EmbedModelError(
                f"file {spec.name} tải từ {url} không khớp kích thước hoặc sha256 đã ghi trong lõi (nhận {written} byte); hãy thử lại"
            )
        os.replace(part, dest)
    except httpx.HTTPError as e:
        raise EmbedModelError(
            f"không tải được model tìm kiếm từ {url} ({type(e).__name__}: {e}). Kiểm tra mạng rồi thử lại, hoặc tải tay "
            f"{', '.join(f.name for f in FILES)} từ {BASE_URL} rồi đặt vào {folder}"
        ) from e
    except OSError as e:
        raise EmbedModelError(f"không ghi được model tìm kiếm vào {folder}: {e}") from e
    finally:
        part.unlink(missing_ok=True)


def ensure_files(progress: ByteProgress | None = None, cancel: threading.Event | None = None) -> Path:
    """The folder holding verified copies of the model files, downloading the missing or broken ones first.

    Raises EmbedModelError (network, disk, wrong file) or Cancelled. A cancelled or failed download leaves no partial file."""
    folder = model_dir()
    try:
        folder.mkdir(parents=True, exist_ok=True)
    except OSError as e:
        raise EmbedModelError(f"không tạo được thư mục model tìm kiếm {folder}: {e}") from e
    with FileLock(folder / ".lock"):
        for stale in folder.glob("*.part-*"):  # left by a process killed mid-download; the lock means nobody is writing them now
            stale.unlink(missing_ok=True)
        missing = [f for f in FILES if not verified(folder / f.name, f)]
        total = sum(f.size for f in missing)
        done = 0

        def on_bytes(n: int) -> None:
            nonlocal done
            done += n
            if progress is not None:
                progress(done, total)

        for spec in missing:
            (folder / spec.name).unlink(missing_ok=True)
            _stamp_path(folder / spec.name).unlink(missing_ok=True)
            _download(spec, folder, on_bytes, cancel)
            if not verified(folder / spec.name, spec):
                raise EmbedModelError(f"file {spec.name} trong {folder} hỏng ngay sau khi tải; hãy thử lại")
    return folder


class E5Embedder:
    """multilingual-e5-small through onnxruntime: mean pooling over the attention mask, L2-normalized float32 vectors. Inputs get the
    model's `query: ` / `passage: ` prefix. `InferenceSession.run` and `Tokenizer.encode_batch` are safe to call from several threads."""

    model_id = MODEL_ID

    def __init__(self, folder: Path, threads: int | None = None):
        import onnxruntime as ort
        from tokenizers import Tokenizer

        options = ort.SessionOptions()
        options.intra_op_num_threads = threads or default_threads()
        try:
            self.session = ort.InferenceSession(str(folder / MODEL.name), options, providers=["CPUExecutionProvider"])
            self.tokenizer = Tokenizer.from_file(str(folder / TOKENIZER.name))
        except Exception as e:  # onnxruntime and tokenizers raise their own exception types for unreadable files
            raise EmbedModelError(f"không nạp được model tìm kiếm trong {folder}: {e}") from e
        self.tokenizer.enable_truncation(MAX_TOKENS)
        self.tokenizer.enable_padding()
        self.inputs = {i.name for i in self.session.get_inputs()}

    def embed(self, texts: list[str], kind: str) -> np.ndarray:
        """One normalized vector per text; `kind` is "query" or "passage"."""
        if kind not in ("query", "passage"):
            raise ValueError(f"kind must be query or passage, not {kind!r}")
        encoded = self.tokenizer.encode_batch([f"{kind}: {t}" for t in texts])
        ids = np.array([e.ids for e in encoded], dtype=np.int64)
        mask = np.array([e.attention_mask for e in encoded], dtype=np.int64)
        feed = {"input_ids": ids, "attention_mask": mask}
        if "token_type_ids" in self.inputs:
            feed["token_type_ids"] = np.zeros_like(ids)
        hidden = np.asarray(self.session.run(None, feed)[0], dtype=np.float32)
        weights = mask[:, :, None].astype(np.float32)
        pooled = (hidden * weights).sum(1) / np.maximum(weights.sum(1), 1.0)
        return pooled / np.maximum(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-12)


def load_embedder(progress: ByteProgress | None = None, cancel: threading.Event | None = None) -> E5Embedder:
    """Download the model when needed (sizes are checked on every load, sha256 when a file changed), then open the ONNX session."""
    folder = ensure_files(progress, cancel)
    if cancel is not None and cancel.is_set():
        raise Cancelled()
    return E5Embedder(folder)
