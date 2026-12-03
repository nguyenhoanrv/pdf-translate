"""Whole-book index: the passages of every page of the book being read, their embeddings, and a hybrid search over them.

Chunks come from the text layer of the original PDF (PyMuPDF blocks: short blocks merged up to MIN_CHARS, long text cut at a sentence end
before MAX_CHARS, image blocks dropped). A page without a text layer (scan) uses the OCR source text the core already has in
`paragraphs.json` when that page is translated; otherwise it is listed in `skipped_pages` and added once it gets translated (an append
bumps `book_rev`). Chunk boxes are normalized like `parmap.py` (0..1 of the unrotated CropBox, top-left origin), so a hit is joined to the
translated paragraph it overlaps most.

Search is reciprocal rank fusion (constant 60) of the embedding rank and a BM25 rank over the query plus keywords, both expected in the
book's language; at most PER_PAGE chunks per page. A top-1 embedding cosine below THRESHOLD only flags the result as uncertain.

On disk (format in docs/file-formats.md, section `book-index/`): `<out>/book-index/<model>-f<format>-<sha8>-r<book_rev>-<id>/` with
`chunks.json`, `vectors.npy` (float16) and `meta.json`, plus the pointer `book-index/current.json`. A new version is written to a
`.tmp-*` folder, renamed, then the pointer is replaced atomically; older versions and leftovers are removed afterwards.

`BookIndexes` is the per-process cache used by the long-running `assist` process: one build per book at a time, shared by concurrent
questions, cancelled when its last waiter goes away, run in a worker thread so other questions keep streaming.
"""

from __future__ import annotations

import asyncio
import collections
import hashlib
import json
import os
import re
import shutil
import threading
import uuid
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Protocol

import numpy as np
from filelock import FileLock

from . import parmap
from .embed_model import Cancelled
from .memory import atomic_write_text
from .pages import covered

FORMAT_VERSION = 1
DIR_NAME = "book-index"
POINTER = "current.json"
MIN_CHARS = 200
MAX_CHARS = 1400
MAX_PAGES = 5000
MAX_CHUNKS = 50_000
BATCH = 16
TOP_K = 8
PER_PAGE = 2
MAX_K = 50
RRF_K = 60
THRESHOLD = 0.867  # top-1 cosine of the rewritten query; chosen on the tune split of the measured question set
HEARTBEAT_S = 10.0  # a waiter reports progress at least this often, so the app's silence timer never fires during a build
INDEX_TIMEOUT = 3600.0  # a whole build (download included) runs outside the per-question timeout, under this one

Progress = Callable[[str, int, int], None]  # (stage "start" | "download" | "index", done, total)
CJK_RE = re.compile(r"[぀-ヿ一-鿿]")
SHA256_RE = re.compile(r"[0-9a-f]{64}")


class BookIndexError(RuntimeError):
    """The index cannot be built or used; the message is meant for the user."""


class Embedder(Protocol):
    model_id: str

    def embed(self, texts: list[str], kind: str) -> np.ndarray: ...


@dataclass(frozen=True)
class Chunk:
    id: str
    page: int  # 1-based
    box: tuple[float, float, float, float]  # normalized like parmap's src_box
    text: str
    source: str  # "pdf" (text layer) or "ocr" (src_text of translated scanned pages)


@dataclass(frozen=True)
class Hit:
    chunk: Chunk
    score: float  # fused rank score
    cosine: float


@dataclass(frozen=True)
class SearchResult:
    hits: list[Hit]
    top_cosine: float
    below_threshold: bool


@dataclass(frozen=True)
class Attached:
    hit: Hit
    translated: bool
    paragraph_id: str | None
    dst_text: str | None


@dataclass(frozen=True)
class BookState:
    book_rev: int
    translated: frozenset[int]  # 1-based pages listed in result.json `pages`
    paragraphs: list[dict]


def book_state(out_dir: Path) -> BookState:
    """Revision, translated pages and paragraph map of the translation in `out_dir`; missing files mean nothing translated yet."""
    try:
        result = json.loads((out_dir / "result.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        result = {}
    if not isinstance(result, dict):
        result = {}
    total = result.get("total_pages")
    translated: set[int] = set()
    if isinstance(total, int) and total > 0:
        try:
            translated = {i + 1 for i in covered(result.get("pages"), total)}
        except ValueError:
            translated = set()
    rev = result.get("book_rev")
    data = parmap.read_map(out_dir) or {}
    return BookState(
        rev if isinstance(rev, int) else 0, frozenset(translated), [p for p in data.get("paragraphs", []) if isinstance(p, dict)]
    )


# ---- chunking


def _clamp(v: float) -> float:
    return round(min(max(v, 0.0), 1.0), 5)


def _union(a: tuple[float, ...] | None, b: Sequence[float]) -> tuple[float, float, float, float]:
    if a is None:
        return (b[0], b[1], b[2], b[3])
    return (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))


def _cut(text: str) -> list[str]:
    out, start = [], 0
    while len(text) - start > MAX_CHARS:
        end = text.rfind(". ", start + MAX_CHARS // 2, start + MAX_CHARS)
        end = end + 1 if end != -1 else start + MAX_CHARS
        out.append(text[start:end].strip())
        start = end
    tail = text[start:].strip()
    if tail:
        out.append(tail)
    return out


def page_chunks(page: int, pieces: Iterable[tuple[str, Sequence[float]]], source: str) -> list[Chunk]:
    """Chunks of one page from its text pieces in reading order: merged until MIN_CHARS, cut before MAX_CHARS. A chunk's box is the
    union of the boxes of its pieces (every part of a cut piece keeps the whole box)."""
    chunks: list[Chunk] = []

    def flush(text: str, box: tuple[float, float, float, float]) -> None:
        for part in _cut(text):
            chunks.append(Chunk(f"c{page}-{len(chunks) + 1}", page, box, part, source))

    pending, box = "", None
    for raw, piece_box in pieces:
        text = " ".join(str(raw).split())
        if not text:
            continue
        pending, box = f"{pending} {text}".strip(), _union(box, piece_box)
        if len(pending) >= MIN_CHARS:
            flush(pending, box)
            pending, box = "", None
    if pending and box is not None:
        flush(pending, box)
    return chunks


def ocr_chunks(page: int, paragraphs: Iterable[dict]) -> list[Chunk]:
    """Chunks of a scanned page from the source text of its translated paragraphs (already in parmap's frame)."""
    rows = [p for p in paragraphs if p.get("page") == page and isinstance(p.get("src_box"), list) and len(p["src_box"]) == 4]

    def order(p: dict) -> int:
        try:
            return int(str(p.get("id", "")).split("-")[1])
        except (IndexError, ValueError):
            return 0

    return page_chunks(page, ((str(p.get("src_text") or ""), [float(v) for v in p["src_box"]]) for p in sorted(rows, key=order)), "ocr")


def extract_chunks(pdf_path: Path, state: BookState) -> tuple[list[Chunk], list[int], int]:
    """(chunks, pages left out because they have no text layer and are not translated yet, page count)."""
    import pymupdf

    try:
        doc = pymupdf.open(str(pdf_path))
    except Exception as e:  # PyMuPDF raises its own FileDataError / FileNotFoundError subclasses
        raise BookIndexError(f"Không mở được file PDF gốc {pdf_path}: {e}") from e
    chunks: list[Chunk] = []
    skipped: list[int] = []
    with doc:
        if doc.needs_pass:
            raise BookIndexError(f"Không mở được file PDF gốc {pdf_path}: file có mật khẩu")
        if len(doc) > MAX_PAGES:
            raise BookIndexError(f"sách có {len(doc)} trang, quá giới hạn {MAX_PAGES} trang của tìm kiếm cả sách")
        for number in range(1, len(doc) + 1):
            page = doc[number - 1]
            base = page.rect * page.derotation_matrix  # text coordinates are in the unrotated CropBox frame (same as parmap.fix_rotation)
            w, h = base.width, base.height
            if w <= 0 or h <= 0:
                skipped.append(number)
                continue
            pieces = [
                (str(b[4]), (_clamp(b[0] / w), _clamp(b[1] / h), _clamp(b[2] / w), _clamp(b[3] / h)))
                for b in page.get_text("blocks")
                if b[6] == 0 and str(b[4]).strip()
            ]
            found = page_chunks(number, pieces, "pdf")
            if not found and number in state.translated:
                found = ocr_chunks(number, state.paragraphs)
            if not found:
                skipped.append(number)
            chunks.extend(found)
            if len(chunks) > MAX_CHUNKS:
                raise BookIndexError(f"sách quá dài cho tìm kiếm cả sách (hơn {MAX_CHUNKS} đoạn)")
        return chunks, skipped, len(doc)


# ---- search


def words(text: str) -> list[str]:
    """BM25 terms: Latin words lowercased with a plural `s` stripped, or character bigrams for CJK text."""
    if CJK_RE.search(text):
        chars = re.sub(r"\s+", "", text)
        return [chars[i : i + 2] for i in range(len(chars) - 1)]
    return [w[:-1] if len(w) > 3 and w.endswith("s") else w for w in re.findall(r"[a-z0-9]+", text.lower())]


def _ranks(scores: np.ndarray) -> np.ndarray:
    out = np.empty(len(scores), dtype=np.int64)
    out[np.argsort(-scores)] = np.arange(len(scores))
    return out


class BookIndex:
    def __init__(self, meta: dict, chunks: list[Chunk], vectors: np.ndarray, embedder: Embedder):
        if len(chunks) != len(vectors):
            raise ValueError("one vector per chunk")
        self.meta = meta
        self.chunks = chunks
        self.vectors = np.asarray(vectors, dtype=np.float32)
        self.embedder = embedder
        self._bm25 = None
        self._bm25_lock = threading.Lock()

    def _lexical(self):
        with self._bm25_lock:
            if self._bm25 is None:
                from rank_bm25 import BM25Okapi

                self._bm25 = BM25Okapi([words(c.text) for c in self.chunks])
            return self._bm25

    def search(self, query: str, keywords: Sequence[str] = (), k: int = TOP_K, per_page: int = PER_PAGE) -> SearchResult:
        """Best chunks for `query` and `keywords` (both in the book's language). Never empty for a non-empty index: an uncertain match
        only sets `below_threshold`."""
        if not isinstance(query, str) or not query.strip():
            raise BookIndexError("câu tìm rỗng")
        if not 1 <= k <= MAX_K or per_page < 1:
            raise ValueError(f"k must be in 1..{MAX_K} and per_page >= 1")
        terms = [str(w) for w in keywords if isinstance(w, str)]
        cosine = self.vectors @ self.embedder.embed([query.strip()], "query")[0].astype(np.float32)
        lexical = np.asarray(self._lexical().get_scores(words(" ".join([query, *terms]))), dtype=np.float64)
        fused = 1 / (RRF_K + _ranks(cosine)) + 1 / (RRF_K + _ranks(lexical))
        hits: list[Hit] = []
        used: collections.Counter[int] = collections.Counter()
        for i in np.argsort(-fused):
            chunk = self.chunks[int(i)]
            if used[chunk.page] >= per_page:
                continue
            used[chunk.page] += 1
            hits.append(Hit(chunk, float(fused[i]), float(cosine[i])))
            if len(hits) == k:
                break
        top = float(cosine.max()) if len(cosine) else 0.0
        return SearchResult(hits, top, top < THRESHOLD)


def attach_paragraphs(hits: Sequence[Hit], out_dir: Path, state: BookState | None = None) -> list[Attached]:
    """Join each hit to the translated paragraph its box overlaps most. Hits on untranslated pages get `translated: False`; a hit on a
    translated page that overlaps no paragraph keeps `paragraph_id` None (the app then jumps to the page)."""
    state = state or book_state(out_dir)
    by_page: dict[int, list[dict]] = collections.defaultdict(list)
    for p in state.paragraphs:
        box = p.get("src_box")
        if isinstance(p.get("page"), int) and isinstance(box, list) and len(box) == 4:
            by_page[p["page"]].append(p)
    out: list[Attached] = []
    for hit in hits:
        page = hit.chunk.page
        if page not in state.translated:
            out.append(Attached(hit, False, None, None))
            continue
        x0, y0, x1, y1 = hit.chunk.box
        best, best_area = None, 0.0
        for p in by_page.get(page, []):
            px0, py0, px1, py1 = (float(v) for v in p["src_box"])
            area = max(0.0, min(x1, px1) - max(x0, px0)) * max(0.0, min(y1, py1) - max(y0, py0))
            if area > best_area:
                best, best_area = p, area
        out.append(Attached(hit, True, str(best["id"]) if best else None, str(best.get("dst_text") or "") if best else None))
    return out


# ---- build, load, store


_SHA_CACHE: dict[tuple[str, int, int], str] = {}


def source_sha256(pdf_path: Path, out_dir: Path) -> str:
    """sha256 of the original PDF: from result.json, else from the glossary report's fingerprint, else hashed in blocks (cached by path,
    mtime and size)."""
    try:
        result = json.loads((out_dir / "result.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        result = {}
    result = result if isinstance(result, dict) else {}
    known = result.get("source_sha256")
    if isinstance(known, str) and SHA256_RE.fullmatch(known):
        return known
    reports = [Path(result["glossary"]).with_suffix(".report.json")] if isinstance(result.get("glossary"), str) else []
    reports.append(out_dir / f"{pdf_path.stem}.glossary.report.json")
    for report in reports:
        try:
            known = json.loads(report.read_text(encoding="utf-8")).get("fingerprint", {}).get("pdf_sha256")
        except (OSError, ValueError, AttributeError):
            continue
        if isinstance(known, str) and SHA256_RE.fullmatch(known):
            return known
    try:
        st = pdf_path.stat()
        key = (str(pdf_path.resolve()), st.st_mtime_ns, st.st_size)
        if key not in _SHA_CACHE:
            with open(pdf_path, "rb") as f:
                _SHA_CACHE[key] = hashlib.file_digest(f, "sha256").hexdigest()
        return _SHA_CACHE[key]
    except OSError as e:
        raise BookIndexError(f"Không mở được file PDF gốc {pdf_path}: {e}") from e


def _embed_all(embedder: Embedder, texts: list[str], progress: Progress | None, cancel: threading.Event | None) -> np.ndarray:
    """Passage vectors in batches of BATCH, shortest texts first (less padding); `cancel` is checked before every batch."""
    order = sorted(range(len(texts)), key=lambda i: len(texts[i]))
    out: np.ndarray | None = None
    for start in range(0, len(order), BATCH):
        if cancel is not None and cancel.is_set():
            raise Cancelled()
        idx = order[start : start + BATCH]
        vecs = np.asarray(embedder.embed([texts[i] for i in idx], "passage"), dtype=np.float32)
        if out is None:
            out = np.zeros((len(texts), vecs.shape[1]), dtype=np.float32)
        out[idx] = vecs
        if progress is not None:
            progress("index", min(start + BATCH, len(texts)), len(texts))
    return out if out is not None else np.zeros((0, 0), dtype=np.float32)


def _commit(out_dir: Path, meta: dict, chunks: list[Chunk], vectors: np.ndarray) -> str:
    """Write a new index version and point `current.json` at it; returns the version folder name."""
    root = out_dir / DIR_NAME
    root.mkdir(parents=True, exist_ok=True)
    name = f"{meta['model']}-f{FORMAT_VERSION}-{meta['source_sha256'][:8]}-r{meta['book_rev']}-{uuid.uuid4().hex[:6]}"
    with FileLock(root / ".lock"):
        tmp = root / f".tmp-{uuid.uuid4().hex[:8]}"
        try:
            tmp.mkdir()
            (tmp / "chunks.json").write_text(
                json.dumps(
                    [{"id": c.id, "page": c.page, "box": list(c.box), "text": c.text, "source": c.source} for c in chunks],
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            np.save(tmp / "vectors.npy", vectors.astype(np.float16), allow_pickle=False)
            (tmp / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
            os.rename(tmp, root / name)
        except BaseException:
            shutil.rmtree(tmp, ignore_errors=True)
            raise
        atomic_write_text(root / POINTER, json.dumps({"format_version": FORMAT_VERSION, "dir": name}))
        for entry in root.iterdir():  # older versions, and .tmp-* left by a process killed while writing
            if entry.is_dir() and entry.name != name:
                shutil.rmtree(entry, ignore_errors=True)
    return name


def _meta(embedder: Embedder, sha: str, pages: int, state: BookState, skipped: list[int], chunks: list[Chunk]) -> dict:
    return {
        "format_version": FORMAT_VERSION,
        "model": embedder.model_id,
        "source_sha256": sha,
        "page_count": pages,
        "book_rev": state.book_rev,
        "skipped_pages": skipped,
        "ocr_pages": sorted({c.page for c in chunks if c.source == "ocr"}),
        "chunk_count": len(chunks),
        "created_at": datetime.now().astimezone().isoformat(timespec="seconds"),
    }


def build(
    pdf_path: Path, out_dir: Path, embedder: Embedder, progress: Progress | None = None, cancel: threading.Event | None = None
) -> BookIndex:
    """Index the whole book `pdf_path` (the PDF of the book being read) for the translation in `out_dir`.

    Raises BookIndexError (unreadable PDF, too large, nothing searchable) or Cancelled; on either, the previous index stays current."""
    state = book_state(out_dir)
    chunks, skipped, pages = extract_chunks(pdf_path, state)
    if not chunks:
        if skipped:
            raise BookIndexError("sách scan: dịch vài chương trước để hỏi được (trang scan chưa dịch chưa có chữ để tìm)")
        raise BookIndexError("sách không có chữ nào để tìm")
    sha = source_sha256(pdf_path, out_dir)
    vectors = _embed_all(embedder, [c.text for c in chunks], progress, cancel)
    meta = _meta(embedder, sha, pages, state, skipped, chunks)
    _commit(out_dir, meta, chunks, vectors)
    return BookIndex(meta, chunks, vectors, embedder)


def extend(
    index: BookIndex, out_dir: Path, embedder: Embedder, progress: Progress | None = None, cancel: threading.Event | None = None
) -> BookIndex:
    """After an append or rebuild (`book_rev` changed): add the scanned pages translated since, without re-embedding the rest. Needs
    no PDF."""
    state = book_state(out_dir)
    todo = sorted(p for p in index.meta.get("skipped_pages", []) if p in state.translated)
    added = [c for page in todo for c in ocr_chunks(page, state.paragraphs)]
    if len(index.chunks) + len(added) > MAX_CHUNKS:
        raise BookIndexError(f"sách quá dài cho tìm kiếm cả sách (hơn {MAX_CHUNKS} đoạn)")
    merged = [*index.chunks, *added]
    vectors = index.vectors
    if added:
        vectors = np.concatenate([vectors, _embed_all(embedder, [c.text for c in added], progress, cancel)])
    order = sorted(range(len(merged)), key=lambda i: (merged[i].page, i))
    chunks, all_vectors = [merged[i] for i in order], vectors[order]
    done_pages = {c.page for c in added}
    skipped = [p for p in index.meta.get("skipped_pages", []) if p not in done_pages]
    meta = _meta(embedder, str(index.meta["source_sha256"]), int(index.meta["page_count"]), state, skipped, chunks)
    _commit(out_dir, meta, chunks, all_vectors)
    return BookIndex(meta, chunks, all_vectors, embedder)


def _chunk_of(row: dict) -> Chunk:
    box = row["box"]
    if not (isinstance(box, list) and len(box) == 4 and isinstance(row["page"], int) and isinstance(row["text"], str)):
        raise ValueError("bad chunk row")
    return Chunk(str(row["id"]), row["page"], (float(box[0]), float(box[1]), float(box[2]), float(box[3])), row["text"], str(row["source"]))


def load(out_dir: Path, embedder: Embedder) -> BookIndex | None:
    """The current index of `out_dir`, or None when there is none or it was made with another format or model. Vectors are read fully
    into memory (no mmap), so a later version replacing the files does not affect this one."""
    root = out_dir / DIR_NAME
    try:
        pointer = json.loads((root / POINTER).read_text(encoding="utf-8"))
        name = pointer["dir"]
        if pointer.get("format_version") != FORMAT_VERSION or not isinstance(name, str) or Path(name).name != name or name.startswith("."):
            return None
        folder = root / name
        meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
        if meta.get("format_version") != FORMAT_VERSION or meta.get("model") != embedder.model_id:
            return None
        chunks = [_chunk_of(r) for r in json.loads((folder / "chunks.json").read_text(encoding="utf-8"))]
        vectors = np.load(folder / "vectors.npy", allow_pickle=False)
        if vectors.ndim != 2 or len(vectors) != len(chunks) or not chunks:
            return None
        return BookIndex(meta, chunks, vectors, embedder)
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return None


def ensure(
    pdf_path: Path, out_dir: Path, embedder: Embedder, progress: Progress | None = None, cancel: threading.Event | None = None
) -> BookIndex:
    """The book's index, built on first use and extended after the translation changed. Leftovers of a killed process are cleaned at
    the next commit."""
    index = load(out_dir, embedder)
    if index is None:
        return build(pdf_path, out_dir, embedder, progress, cancel)
    if index.meta.get("book_rev") != book_state(out_dir).book_rev:
        return extend(index, out_dir, embedder, progress, cancel)
    return index


# ---- per-process cache for the assist process


def _file_stamp(path: Path) -> tuple[int, int] | None:
    try:
        st = path.stat()
    except OSError:
        return None
    return st.st_mtime_ns, st.st_size


def _book_stamp(out_dir: Path) -> tuple:
    """What tells a cached index is still current: result.json and the paragraph map (by mtime and size)."""
    return _file_stamp(out_dir / "result.json"), _file_stamp(out_dir / parmap.FILE_NAME)


def _stamp(out_dir: Path) -> tuple:
    return *_book_stamp(out_dir), _file_stamp(out_dir / DIR_NAME / POINTER)


@dataclass
class _Job:
    cancel: threading.Event
    task: asyncio.Future | None = None
    waiters: int = 0
    last: tuple[str, int, int] = ("start", 0, 0)
    listeners: set[Callable[[str, int, int], None]] = field(default_factory=set)


EmbedderFactory = Callable[[Progress, threading.Event], Embedder]


def _default_factory(progress: Progress, cancel: threading.Event) -> Embedder:
    from .embed_model import load_embedder

    return load_embedder(lambda done, total: progress("download", done, total), cancel)


class BookIndexes:
    """Indexes of the books open in one process, keyed by `out_dir`.

    `get` returns the cached index when the translation did not change; otherwise it runs `ensure` in a worker thread. Questions about
    the same book share one run; the run's entry stays until its thread has really returned, so a new question after a cancel waits for
    the old thread instead of starting a second one. When the last waiter is cancelled or times out, the run's cancel event is set and
    it stops before its next batch."""

    def __init__(self, embedder_factory: EmbedderFactory | None = None, max_books: int = 8):
        self._factory = embedder_factory or _default_factory
        self._embedder: Embedder | None = None
        self._embedder_lock = threading.Lock()
        self._cache: collections.OrderedDict[str, tuple[tuple, BookIndex]] = collections.OrderedDict()
        self._jobs: dict[str, _Job] = {}
        self._max = max_books

    def _embedder_for(self, progress: Progress, cancel: threading.Event) -> Embedder:
        with self._embedder_lock:
            if self._embedder is None:
                self._embedder = self._factory(progress, cancel)
            return self._embedder

    def _run(self, key: str, pdf_path: Path, out_dir: Path, job: _Job, loop: asyncio.AbstractEventLoop) -> tuple[tuple, BookIndex]:
        def progress(stage: str, done: int, total: int) -> None:
            loop.call_soon_threadsafe(self._report, job, (stage, done, total))

        before = _book_stamp(out_dir)  # taken before reading, so a translation committed meanwhile is seen by the next question
        embedder = self._embedder_for(progress, job.cancel)
        index = ensure(pdf_path, out_dir, embedder, progress, job.cancel)
        return (*before, _file_stamp(out_dir / DIR_NAME / POINTER)), index

    @staticmethod
    def _report(job: _Job, value: tuple[str, int, int]) -> None:
        job.last = value
        for listener in list(job.listeners):
            listener(*value)

    def _finish(self, key: str, job: _Job, task: asyncio.Future) -> None:
        if self._jobs.get(key) is job:
            del self._jobs[key]
        if task.cancelled() or task.exception() is not None:  # also marks the exception as retrieved when nobody waits any more
            return
        stamp, index = task.result()
        self._cache[key] = (stamp, index)
        self._cache.move_to_end(key)
        while len(self._cache) > self._max:
            self._cache.popitem(last=False)

    def _start(self, key: str, pdf_path: Path, out_dir: Path) -> _Job:
        loop = asyncio.get_running_loop()
        job = _Job(cancel=threading.Event())
        task = asyncio.ensure_future(asyncio.to_thread(self._run, key, pdf_path, out_dir, job, loop))
        task.add_done_callback(lambda t: self._finish(key, job, t))
        job.task = task
        self._jobs[key] = job
        return job

    async def get(self, pdf_path: Path, out_dir: Path, progress: Progress | None = None, timeout: float = INDEX_TIMEOUT) -> BookIndex:
        """The index of the book `pdf_path` translated in `out_dir`. Raises BookIndexError, embed_model.EmbedModelError, Cancelled
        (the run was cancelled by others), TimeoutError, or CancelledError when this waiter is cancelled."""
        key = str(Path(out_dir).resolve())
        async with asyncio.timeout(timeout):
            while True:
                cached = self._cache.get(key)
                if cached is not None and key not in self._jobs and cached[0] == _stamp(out_dir):
                    self._cache.move_to_end(key)
                    return cached[1]
                job = self._jobs.get(key)
                if job is not None and job.task is not None and job.cancel.is_set():
                    await asyncio.wait({job.task})  # a cancelled run is still stopping: wait for its thread, then start afresh
                    continue
                return await self._wait(job or self._start(key, pdf_path, out_dir), progress)

    async def _wait(self, job: _Job, progress: Progress | None) -> BookIndex:
        task = job.task
        assert task is not None  # set by _start before the job is published
        job.waiters += 1
        if progress is not None:
            job.listeners.add(progress)
        try:
            while True:
                done, _ = await asyncio.wait({task}, timeout=HEARTBEAT_S)
                if done:
                    return task.result()[1]
                if progress is not None:
                    progress(*job.last)
        finally:
            job.waiters -= 1
            if progress is not None:
                job.listeners.discard(progress)
            if job.waiters == 0 and not task.done():
                job.cancel.set()
