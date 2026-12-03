"""Test the embedding model download (`embed_model.py`) against a local HTTP server serving small stand-in files.

  uv run pytest -q packages/core/tests/test_embed_model.py

The real files are never downloaded here: the Release URL, the cache folder and the expected sizes and sha256 are pointed at the stand-ins.
Checks: download with byte progress and a `.verified` stamp; a verified file is not hashed again; a corrupted file (same size) or a
wrong-sized one is deleted and downloaded again; a server sending the wrong bytes or a 404 gives a Vietnamese error naming the URL and the
folder, with no partial file left; cancel leaves no partial file; two processes downloading at once fetch each file once and both see a
valid copy. The ONNX session itself is only exercised by tools/eval/book-retrieval.py with the real model.
"""

from __future__ import annotations

import collections
import hashlib
import http.server
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

from twinlex import embed_model as em


class Server:
    """Serves files from a folder; counts GET requests per path; `delay` slows every 64 KiB block so downloads overlap."""

    def __init__(self, root: Path, delay: float = 0.0):
        self.root, self.delay = root, delay
        self.hits: collections.Counter[str] = collections.Counter()
        self.override: dict[str, bytes] = {}
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):  # noqa: N802 - http.server API
                name = self.path.rsplit("/", 1)[-1]
                outer.hits[name] += 1
                path = outer.root / name
                if name not in outer.override and not path.is_file():
                    self.send_error(404)
                    return
                body = outer.override.get(name) or path.read_bytes()
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                for start in range(0, len(body), 1 << 16):
                    self.wfile.write(body[start : start + (1 << 16)])
                    if outer.delay:
                        time.sleep(outer.delay)

            def log_message(self, *args):
                pass

        self.httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.httpd.server_address[1]}/release"
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()


def spec_of(path: Path) -> em.ModelFile:
    data = path.read_bytes()
    return em.ModelFile(path.name, len(data), hashlib.sha256(data).hexdigest())


@pytest.fixture
def release(tmp_path, monkeypatch):
    """Two stand-in files on a local server, with embed_model pointed at them and at an empty cache."""
    root = tmp_path / "served"
    root.mkdir()
    (root / "model-int8.onnx").write_bytes(os.urandom(300_000))
    (root / "tokenizer.json").write_bytes(json.dumps({"vocab": list(range(20_000))}).encode())
    model, tok = spec_of(root / "model-int8.onnx"), spec_of(root / "tokenizer.json")
    server = Server(root)
    monkeypatch.setattr(em, "BASE_URL", server.url)
    monkeypatch.setattr(em, "CACHE_ROOT", tmp_path / "cache")
    monkeypatch.setattr(em, "MODEL", model)
    monkeypatch.setattr(em, "TOKENIZER", tok)
    monkeypatch.setattr(em, "FILES", (model, tok))
    monkeypatch.setattr(em, "CHUNK_BYTES", 1 << 15)
    yield server
    server.close()


def files_in(folder: Path) -> list[str]:
    return sorted(p.name for p in folder.iterdir())


def test_download_verify_and_reuse(release, monkeypatch):
    seen: list[tuple[int, int]] = []
    folder = em.ensure_files(lambda done, total: seen.append((done, total)))
    total = sum(f.size for f in em.FILES)
    assert seen and seen[-1] == (total, total) and all(a[0] <= b[0] for a, b in zip(seen, seen[1:]))
    assert files_in(folder) == [".lock", "model-int8.onnx", "model-int8.onnx.verified", "tokenizer.json", "tokenizer.json.verified"]
    for spec in em.FILES:
        assert hashlib.sha256((folder / spec.name).read_bytes()).hexdigest() == spec.sha256
    assert dict(release.hits) == {"model-int8.onnx": 1, "tokenizer.json": 1}

    monkeypatch.setattr(em, "_sha256", lambda path: pytest.fail("a verified file was hashed again"))
    assert em.ensure_files() == folder and sum(release.hits.values()) == 2


def test_corrupted_files_are_downloaded_again(release):
    folder = em.ensure_files()
    model = folder / em.MODEL.name
    data = bytearray(model.read_bytes())
    data[100] ^= 0xFF
    model.write_bytes(bytes(data))  # same size, new mtime: the stamp no longer matches, the sha256 is checked and fails
    (folder / em.TOKENIZER.name).write_bytes(b"short")
    em.ensure_files()
    assert dict(release.hits) == {"model-int8.onnx": 2, "tokenizer.json": 2}
    assert hashlib.sha256(model.read_bytes()).hexdigest() == em.MODEL.sha256


def test_wrong_bytes_and_missing_file(release):
    release.override[em.MODEL.name] = os.urandom(em.MODEL.size)
    with pytest.raises(em.EmbedModelError, match="không khớp kích thước hoặc sha256"):
        em.ensure_files()
    folder = em.model_dir()
    assert not (folder / em.MODEL.name).exists() and not list(folder.glob("*.part-*"))

    release.override[em.MODEL.name] = os.urandom(em.MODEL.size + 10)
    with pytest.raises(em.EmbedModelError, match="lớn hơn"):
        em.ensure_files()

    del release.override[em.MODEL.name]
    (release.root / em.MODEL.name).unlink()
    with pytest.raises(em.EmbedModelError) as err:
        em.ensure_files()
    assert f"{release.url}/{em.MODEL.name}" in str(err.value) and str(folder) in str(err.value)
    assert not list(folder.glob("*.part-*"))


def test_cancel_leaves_no_partial_file(release):
    cancel = threading.Event()
    with pytest.raises(em.Cancelled):
        em.ensure_files(lambda done, total: cancel.set(), cancel)
    folder = em.model_dir()
    assert not list(folder.glob("*.part-*")) and not (folder / em.MODEL.name).exists()
    assert em.ensure_files() == folder  # a later attempt completes


def test_leftover_partial_files_are_removed(release):
    folder = em.model_dir()
    folder.mkdir(parents=True)
    (folder / f"{em.MODEL.name}.part-dead").write_bytes(b"x")
    em.ensure_files()
    assert not list(folder.glob("*.part-*"))


WORKER = """
import sys
from pathlib import Path
from twinlex import embed_model as em
base, cache, model, model_size, model_sha, tok, tok_size, tok_sha = sys.argv[1:]
em.BASE_URL, em.CACHE_ROOT = base, Path(cache)
em.MODEL = em.ModelFile(model, int(model_size), model_sha)
em.TOKENIZER = em.ModelFile(tok, int(tok_size), tok_sha)
em.FILES = (em.MODEL, em.TOKENIZER)
print(em.ensure_files())
"""


def test_two_processes_download_once(release, tmp_path):
    release.delay = 0.01
    args = [release.url, str(em.CACHE_ROOT)]
    for spec in em.FILES:
        args += [spec.name, str(spec.size), spec.sha256]
    procs = [
        subprocess.Popen([sys.executable, "-c", WORKER, *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) for _ in range(2)
    ]
    outs = [p.communicate(timeout=120) for p in procs]
    assert all(p.returncode == 0 for p in procs), outs
    assert dict(release.hits) == {"model-int8.onnx": 1, "tokenizer.json": 1}
    folder = em.model_dir()
    for spec in em.FILES:
        assert hashlib.sha256((folder / spec.name).read_bytes()).hexdigest() == spec.sha256


def test_release_constants():
    assert em.BASE_URL == "https://github.com/nguyenhoanrv/twinlex-pdf/releases/download/models-e5-small-v1"
    assert em.MODEL == em.ModelFile("model-int8.onnx", 118_101_091, "8da4c9ba0ad59f58e8566839425d7fd6339d31414d0ce5cba2d7d0afb75dd8b6")
    assert em.TOKENIZER.size == 17_082_730
    assert 1 <= em.default_threads() <= 4
