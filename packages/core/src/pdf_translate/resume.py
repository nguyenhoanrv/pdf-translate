"""Partial work of a failed or cancelled run, so the rerun does not pay for the LLM twice.

The file `.resume.json` lives in the real output folder (not the temporary folder of an append or rebuild, which is deleted on failure):
  {"version", "fingerprint", "items": {source_key: {"src", "out", "reviews"?}}, "summary": pass 0's summary answer text | null,
   "chunks": {sha1 of the text chunk: [[term, translation], ...]}}
Finished paragraphs (after review and the guards) and finished glossary chunks are written incrementally during the run. `reviews`
(present when the review pass changed the paragraph or a guard rejected it) are the changed/rejected lines of review.jsonl, without a
run_id: a rerun that uses this paragraph writes them again under the new run_id, so the translation's Report (Báo cáo) still has every
review of the part finished before the interruption. A later run with the same fingerprint (PDF, pages, glossary, term edits, model,
review pass, version) reuses them before calling the LLM; a different fingerprint or "Retranslate from scratch" (Dịch lại từ đầu)
drops the file. A finished run deletes it.
"""

import hashlib
import json
import threading
import time
from pathlib import Path

from .memory import atomic_write_text

FILE_NAME = ".resume.json"
VERSION = 1
SAVE_EVERY_S = 1.0  # rewriting the file on every add is O(n²) for a long book; failure or cancel always writes last (`save(force=True)`)


def _clean_item(v: dict) -> dict:
    """An entry read from the file: keeps src, out and the review lines that are objects (drops run_id if the file happens to have it)."""
    item: dict = {"src": v["src"], "out": v["out"]}
    reviews = v.get("reviews")
    if isinstance(reviews, list):
        kept = [{k: x for k, x in r.items() if k != "run_id"} for r in reviews if isinstance(r, dict)]
        if kept:
            item["reviews"] = kept
    return item


def chunk_key(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()


class ResumeStore:
    """Safe to call from many threads (the proxy and pass 0 run in parallel)."""

    def __init__(self, home: Path, fingerprint: dict):
        self.path = home / FILE_NAME
        self.fingerprint = fingerprint
        self._items: dict[str, dict] = {}
        self._chunks: dict[str, list[list[str]]] = {}
        self._summary: str | None = None
        self._lock = threading.Lock()
        self._io_lock = threading.Lock()
        self._dirty = False
        self._saved_at = 0.0

    def open(self, fresh: bool = False) -> int:
        """Loads partial work with the same fingerprint; a different fingerprint, a broken file, or `fresh` deletes the file. Returns
        the number of paragraphs loaded."""
        data = None
        if not fresh:
            try:
                data = json.loads(self.path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                data = None
        if not isinstance(data, dict) or data.get("version") != VERSION or data.get("fingerprint") != self.fingerprint:
            self.discard()
            return 0
        items = data.get("items")
        items = items if isinstance(items, dict) else {}
        chunks = data.get("chunks")
        chunks = chunks if isinstance(chunks, dict) else {}
        with self._lock:
            self._items = {
                k: _clean_item(v)
                for k, v in items.items()
                if isinstance(v, dict) and isinstance(v.get("src"), str) and isinstance(v.get("out"), str)
            }
            self._chunks = {
                k: [[str(p[0]), str(p[1])] for p in v if isinstance(p, list) and len(p) == 2]
                for k, v in chunks.items()
                if isinstance(v, list)
            }
            self._summary = data["summary"] if isinstance(data.get("summary"), str) else None
        return len(self._items)

    def __len__(self) -> int:
        return len(self._items)

    def get(self, key: str) -> str | None:
        item = self._items.get(key)
        return item["out"] if item else None

    def reviews(self, key: str) -> list[dict]:
        """The review lines (changed/rejected, without run_id) of a finished paragraph; [] if none."""
        item = self._items.get(key)
        return list(item.get("reviews", [])) if item else []

    def put(self, key: str, src: str, out: str, reviews: list[dict] | None = None) -> None:
        """Records a finished paragraph. Empty `reviews` with an unchanged translation keeps the existing review lines (the memory
        top-up path writes the same translation again without a review pass); a changed translation drops the old review lines, which
        no longer apply."""
        with self._lock:
            old = self._items.get(key)
            item: dict = {"src": src, "out": out}
            if reviews:
                item["reviews"] = [dict(r) for r in reviews]
            elif old and old.get("src") == src and old.get("out") == out and old.get("reviews"):
                item["reviews"] = old["reviews"]
            if old != item:
                self._items[key] = item
                self._dirty = True

    def chunk(self, text: str) -> list[tuple[str, str]] | None:
        pairs = self._chunks.get(chunk_key(text))
        return None if pairs is None else [(s, t) for s, t in pairs]

    def put_chunk(self, text: str, pairs: list[tuple[str, str]]) -> None:
        with self._lock:
            self._chunks[chunk_key(text)] = [[s, t] for s, t in pairs]
            self._dirty = True

    def summary(self) -> str | None:
        return self._summary

    def put_summary(self, answer: str) -> None:
        with self._lock:
            self._summary = answer
            self._dirty = True

    def save(self, force: bool = False) -> None:
        """Writes to the file if anything changed; without `force`, at most once every SAVE_EVERY_S seconds."""
        with self._io_lock:
            with self._lock:
                if not self._dirty or (not force and time.monotonic() - self._saved_at < SAVE_EVERY_S):
                    return
                payload = json.dumps(
                    {
                        "version": VERSION,
                        "fingerprint": self.fingerprint,
                        "items": self._items,
                        "summary": self._summary,
                        "chunks": self._chunks,
                    },
                    ensure_ascii=False,
                )
                self._dirty = False
                self._saved_at = time.monotonic()
            try:
                atomic_write_text(self.path, payload)
            except BaseException:
                with self._lock:
                    self._dirty = True
                raise

    def discard(self) -> None:
        with self._lock:
            self._items, self._chunks, self._summary, self._dirty = {}, {}, None, False
        self.path.unlink(missing_ok=True)
