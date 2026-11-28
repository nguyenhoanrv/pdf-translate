"""Bộ nhớ dịch: chữ nguồn mà proxy nhận → bản dịch cuối cùng (sau soát và chốt chặn).

Proxy là chủ của bộ nhớ này. Nó ghi sau mỗi request vào `translations.json` (file tạm rồi đổi tên, nên không bao giờ
đọc phải file dở). Mục khóa theo `source_key`, tức hash của chữ nguồn đúng như BabelDOC gửi (có placeholder `{vN}` và
thẻ `<style>`): hai lần chạy liên tiếp trên cùng PDF gửi cùng chữ nguồn nên bộ nhớ trúng hoàn toàn.
"""

import hashlib
import json
import os
import tempfile
import threading
from pathlib import Path

from .cjk import strip_cjk_spaces
from .contracts.translations import MemoryItem, TranslationMemoryFile
from .contracts_io import dump, valid

VERSION = 1


def source_key(text: str) -> str:
    """Khóa nối chữ nguồn proxy nhận với đoạn trong `paragraphs.json`: sha1 rút gọn 16 ký tự của chữ đã `strip()`."""
    return hashlib.sha1(text.strip().encode("utf-8")).hexdigest()[:16]


def atomic_write_text(path: Path, text: str) -> None:
    """Ghi file nguyên tử: file tạm cùng thư mục rồi đổi tên, để người đọc không bao giờ thấy file dở."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=path.name + ".", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


class TranslationMemory:
    """Bộ nhớ trong tiến trình, tùy chọn lưu xuống `path`. An toàn khi nhiều luồng gọi."""

    def __init__(self, path: Path | None = None, source_lang: str = "en"):
        self.path = path
        self.source_lang = (
            source_lang  # ngôn ngữ nguồn của bản dịch; file khác ngôn ngữ không được nạp (file cũ không có khóa là tiếng Anh)
        )
        self.model: str | None = None  # model đã tạo ra các bản dịch (lần dịch thường); dựng lại không phân biệt model
        self._items: dict[str, dict[str, str]] = {}
        self._lock = threading.Lock()
        self._io_lock = threading.Lock()  # tuần tự hóa cả lúc chụp lẫn lúc ghi: bản chụp cũ không được đè bản mới
        self._dirty = False

    def __len__(self) -> int:
        return len(self._items)

    def get(self, key: str) -> str | None:
        item = self._items.get(key)
        return item["out"] if item else None

    def put(self, key: str, src: str, out: str) -> None:
        with self._lock:
            if self._items.get(key) != {"src": src, "out": out}:
                self._items[key] = {"src": src, "out": out}
                self._dirty = True

    def sources(self) -> dict[str, str]:
        return {k: v["src"] for k, v in self._items.items()}

    def drop_matching(self, terms: list[str]) -> int:
        """Xóa mục có chữ nguồn chứa một trong `terms` (không phân biệt hoa thường). Trả về số mục đã xóa."""
        lowered = [
            strip_cjk_spaces(t).lower() for t in terms if t.strip()
        ]  # chữ nguồn tiếng Nhật còn dấu cách ở chỗ xuống dòng: bỏ ở cả hai phía
        with self._lock:
            doomed = [k for k, v in self._items.items() if any(t in strip_cjk_spaces(v["src"]).lower() for t in lowered)]
            for k in doomed:
                del self._items[k]
            self._dirty = self._dirty or bool(doomed)
        return len(doomed)

    def count_matching(self, terms: list[str]) -> int:
        """Số mục có chữ nguồn chứa một trong `terms` (như `drop_matching` nhưng không xóa)."""
        lowered = [strip_cjk_spaces(t).lower() for t in terms if t.strip()]
        with self._lock:
            return sum(1 for v in self._items.values() if any(t in strip_cjk_spaces(v["src"]).lower() for t in lowered))

    def clear(self) -> None:
        with self._lock:
            self._items.clear()
            self._dirty = True

    def load(self, expect_model: str | None = None) -> bool:
        """Nạp từ `path`. File thiếu, hỏng hoặc khác phiên bản thì bộ nhớ để trống và trả False.
        `expect_model` khác None thì chỉ nhận file do đúng model đó tạo (bộ nhớ thay cho cache của BabelDOC theo model)."""
        if not self.path:
            return False
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return False
        if not isinstance(data, dict) or data.get("version") != VERSION or not isinstance(data.get("items"), dict):
            return False
        if expect_model is not None and data.get("model") != expect_model:
            return False
        if (data.get("source_lang") or "en") != self.source_lang:
            return False
        items = {k: v for k, v in data["items"].items() if valid(MemoryItem, v)}  # mục hỏng bị bỏ từng mục, các mục khác vẫn dùng
        with self._lock:
            self._items = items
            self.model = data.get("model") if isinstance(data.get("model"), str) else None
            self._dirty = False
        return True

    def save(self, force: bool = False) -> None:
        """Ghi xuống `path` nếu có thay đổi từ lần ghi trước (`force`: ghi dù không đổi)."""
        if not self.path:
            return
        with self._io_lock:
            with self._lock:
                if not self._dirty and not force:
                    return
                snapshot = {
                    "version": VERSION,
                    "model": self.model,
                    "source_lang": self.source_lang,
                    "items": dict(self._items),
                }  # mục không bị sửa tại chỗ, chỉ bị thay
                self._dirty = False
            try:
                atomic_write_text(self.path, dump(TranslationMemoryFile.model_validate(snapshot)))
            except BaseException:
                with self._lock:
                    self._dirty = True  # ghi hỏng thì lần save sau phải ghi lại
                raise
