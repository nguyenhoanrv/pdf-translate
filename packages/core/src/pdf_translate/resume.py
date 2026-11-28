"""Phần dở dang của một lần chạy lỗi hoặc bị hủy, để lần chạy lại không trả tiền LLM hai lần.

File `.resume.json` trong thư mục kết quả thật (không phải thư mục tạm của lần dịch thêm hay dựng lại, vốn bị xóa khi hỏng):
  {"version", "fingerprint", "items": {source_key: {"src", "out", "reviews"?}}, "summary": chữ trả lời tóm tắt của lượt 0 | null,
   "chunks": {sha1 của khối chữ: [[thuật ngữ, bản dịch], ...]}}
Các đoạn đã dịch xong (sau soát và chốt chặn) và các khối thuật ngữ đã rút xong được ghi dần trong lúc chạy. `reviews` (có khi lượt soát
đã sửa hay bị chốt chặn từ chối đoạn đó) là các dòng changed/rejected của review.jsonl, chưa có run_id: lần chạy lại dùng đoạn này thì ghi
lại chúng dưới run_id mới, để Báo cáo của bản dịch vẫn đủ các chỗ soát của phần đã xong trước khi bị ngắt. Lần chạy sau có cùng dấu vân tay
(PDF, trang, bảng thuật ngữ, chỗ sửa thuật ngữ, model, lượt soát, phiên bản) dùng lại chúng trước khi gọi LLM; khác dấu vân tay hoặc
"Dịch lại từ đầu" thì file bị bỏ. Lần chạy xong thì file bị xóa.
"""

import hashlib
import json
import threading
import time
from pathlib import Path

from .memory import atomic_write_text

FILE_NAME = ".resume.json"
VERSION = 1
SAVE_EVERY_S = 1.0  # ghi cả file sau mỗi lần thêm thì sách dài tốn O(n²); lúc lỗi hay hủy luôn ghi lần cuối (`save(force=True)`)


def _clean_item(v: dict) -> dict:
    """Mục đọc từ file: giữ src, out và các dòng soát là object (bỏ run_id nếu file lỡ có)."""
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
    """An toàn khi nhiều luồng gọi (proxy và lượt 0 chạy song song)."""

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
        """Nạp phần dở dang cùng dấu vân tay; khác dấu vân tay, hỏng, hay `fresh` thì xóa file. Trả về số đoạn nạp được."""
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
        """Các dòng soát (changed/rejected, chưa có run_id) của đoạn đã dịch xong; [] nếu không có."""
        item = self._items.get(key)
        return list(item.get("reviews", [])) if item else []

    def put(self, key: str, src: str, out: str, reviews: list[dict] | None = None) -> None:
        """Ghi một đoạn đã dịch xong. `reviews` rỗng mà bản dịch không đổi thì giữ các dòng soát đã có (đường bổ sung bộ nhớ ghi lại
        cùng bản dịch, không qua lượt soát); bản dịch đổi thì dòng soát cũ không còn đúng nên bị bỏ."""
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
        """Ghi xuống file nếu có thay đổi; không `force` thì nhiều nhất một lần mỗi SAVE_EVERY_S giây."""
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
