"""Sự kiện tiến độ của một lần dịch.

Có hai chế độ:
  - thường: các sự kiện không in gì thêm, log người đọc vẫn ra stdout như trước;
  - JSONL (`--progress-json`): stdout chỉ chứa JSON, mỗi dòng một sự kiện và flush ngay; log người đọc đi stderr.

Hợp đồng sự kiện (app đọc, xem plans/261119-1547-trinh-doc-song-song/plan.md):
  {"type": "stage", "stage": "ocr|glossary|translate", "message": str}
  {"type": "progress", "stage": str, "percent": float 0-100, "current": int|null, "total": int|null, "message": str}
  {"type": "done", "result": <nội dung result.json>}
  {"type": "error", "message": str, "log_path": str|null, "cancelled": bool}
Trường mới chỉ được thêm, không đổi nghĩa trường cũ.
"""
import json
import sys
import threading
from typing import Any, Callable

from .config import redact

STAGES = ("ocr", "glossary", "translate")

# Đặt khi nhận SIGTERM. pdf2zh_next nuốt KeyboardInterrupt trong luồng sự kiện của nó, nên pipeline cần cờ này để biết luồng kết thúc vì bị hủy.
cancel_requested = threading.Event()


class Progress:
    def __init__(self, jsonl: bool = False, out=None):
        self.jsonl = jsonl
        self._out = out if out is not None else sys.stdout
        self._lock = threading.Lock()  # lượt 0 chạy nhiều luồng, mỗi dòng JSON phải nguyên vẹn

    def log(self, message: object = "") -> None:
        """Log cho người đọc: stdout ở chế độ thường, stderr ở chế độ JSONL."""
        print(redact(str(message)), file=sys.stderr if self.jsonl else sys.stdout, flush=True)

    def _emit(self, event: dict[str, Any]) -> None:
        if not self.jsonl:
            return
        line = redact(json.dumps(event, ensure_ascii=False))
        with self._lock:
            try:
                self._out.write(line + "\n")
                self._out.flush()
            except BrokenPipeError:  # bên đọc đã đóng (ví dụ `| head`): bỏ qua sự kiện, vẫn dịch tiếp cho xong file
                self.jsonl = False

    def stage(self, name: str, message: str = "") -> None:
        self._emit({"type": "stage", "stage": name, "message": message})

    def progress(self, stage: str, percent: float, current: int | None = None, total: int | None = None, message: str = "") -> None:
        self._emit({"type": "progress", "stage": stage, "percent": round(min(max(percent, 0.0), 100.0), 1), "current": current, "total": total, "message": message})

    def done(self, result: dict) -> None:
        self._emit({"type": "done", "result": result})

    def error(self, message: str, log_path: object = None, cancelled: bool = False) -> None:
        self._emit({"type": "error", "message": message, "log_path": str(log_path) if log_path else None, "cancelled": cancelled})

    def callback(self, stage: str) -> Callable[[int, int], None]:
        """Hàm `(current, total)` để truyền cho bước chỉ biết số đơn vị đã xong, ví dụ rút thuật ngữ theo khối."""
        def report(current: int, total: int) -> None:
            self.progress(stage, 100.0 * current / total if total else 100.0, current, total)
        return report
