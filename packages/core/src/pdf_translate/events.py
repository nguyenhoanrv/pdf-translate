"""Sự kiện tiến độ của một lần dịch.

Có hai chế độ:
  - thường: các sự kiện không in gì thêm, log người đọc vẫn ra stdout như trước;
  - JSONL (`--progress-json`): stdout chỉ chứa JSON, mỗi dòng một sự kiện và flush ngay; log người đọc đi stderr.

Hợp đồng sự kiện (app đọc, xem plans/261119-1547-trinh-doc-song-song/plan.md):
  {"type": "stage", "stage": "ocr|glossary|translate", "message": str, "cost_usd": float|null}
  {"type": "progress", "stage": str, "percent": float 0-100, "current": int|null, "total": int|null, "message": str, "cost_usd": float|null}
  {"type": "done", "result": <nội dung result.json>}
  {"type": "error", "message": str, "log_path": str|null, "cancelled": bool}
Trường mới chỉ được thêm, không đổi nghĩa trường cũ. Hình dạng: packages/contracts/schema/progress-event.schema.json. Sự kiện được
dựng tay, không qua `contracts_io.dump`: `cost_usd` có thể là số nguyên `0` (chưa gọi LLM), model sẽ ghi thành `0.0`. `done.result`
là `result.json` (`contracts_io.result_data` của `RunResult`, cùng thứ tự khóa và cùng giá trị với file).

`cost_usd` là tiền (USD) lần chạy này đã tốn tới lúc phát sự kiện: không giảm qua các sự kiện, sự kiện cuối trước `done` bằng
`result.cost_usd`; null khi có lời gọi mà nhà cung cấp không báo giá (và LiteLLM không có bảng giá của model).
"""

import _thread
import contextlib
import json
import os
import signal
import sys
import threading
from typing import Any, Callable

from .config import redact
from .contracts_io import RunResult, result_data

CostSource = Callable[[], float | None]

STAGES = ("ocr", "glossary", "translate")

# Đặt khi app yêu cầu hủy (SIGTERM trên Unix, stdin đóng trên Windows). pdf2zh_next nuốt KeyboardInterrupt trong luồng sự kiện của nó,
# nên pipeline cần cờ này để biết luồng kết thúc vì bị hủy.
cancel_requested = threading.Event()

# Windows: yêu cầu hủy đến từ một luồng (`cancel_on_stdin_eof`) và ngắt luồng chính bằng KeyboardInterrupt; trong `cancel_deferred()`
# lời ngắt được giữ lại tới cuối khối.
_defer_lock = threading.Lock()
_deferring = False
_pending = False


def request_cancel() -> None:
    """Hủy từ một luồng phụ: đặt `cancel_requested` rồi ngắt luồng chính bằng KeyboardInterrupt (như SIGTERM trên Unix), trừ khi luồng
    chính đang trong `cancel_deferred()`: khi đó lời ngắt đến lúc khối xong."""
    global _pending
    cancel_requested.set()
    with _defer_lock:
        if _deferring:
            _pending = True
            return
    _thread.interrupt_main()


def cancel_on_stdin_eof() -> None:
    """Windows không có SIGTERM để app xin dừng êm: app nối stdin vào một ống và đóng nó khi người dùng bấm Dừng. Một luồng nền đọc bỏ
    stdin tới hết rồi gọi `request_cancel`. stdin không đọc được (không phải ống) thì không theo dõi gì."""

    def watch() -> None:
        try:
            while os.read(sys.stdin.fileno(), 4096):
                pass
        except (OSError, ValueError):
            return
        request_cancel()

    threading.Thread(target=watch, name="cancel-on-stdin-eof", daemon=True).start()


@contextlib.contextmanager
def cancel_deferred():
    """Yêu cầu hủy đến trong khối này được giữ lại, xử lý sau khi khối xong: đổi chỗ một bộ file không bị ngắt giữa chừng (nửa bản mới
    nửa bản cũ còn tệ hơn cả hai). Giữ lời ngắt của `request_cancel`; trên Unix chặn cả SIGTERM (Windows không có tín hiệu này)."""
    global _deferring, _pending
    blocked = {signal.SIGTERM} if hasattr(signal, "pthread_sigmask") else None
    if blocked:
        signal.pthread_sigmask(signal.SIG_BLOCK, blocked)
    with _defer_lock:
        _deferring = True
    try:
        yield
    finally:
        with _defer_lock:
            _deferring, pending, _pending = False, _pending, False
        if blocked:
            signal.pthread_sigmask(signal.SIG_UNBLOCK, blocked)
        if pending:
            _thread.interrupt_main()


class Progress:
    def __init__(self, jsonl: bool = False, out=None):
        self.jsonl = jsonl
        self._out = out if out is not None else sys.stdout
        self._lock = threading.Lock()  # lượt 0 chạy nhiều luồng, mỗi dòng JSON phải nguyên vẹn
        self._cost_source: CostSource | None = None

    def set_cost_source(self, source: CostSource | None) -> None:
        """Hàm trả tiền đã tốn của lần chạy hiện tại, đọc mỗi khi phát `stage` hay `progress`. None: chưa tốn gì (0)."""
        self._cost_source = source

    def cost_usd(self) -> float | None:
        return 0.0 if self._cost_source is None else self._cost_source()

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
        self._emit({"type": "stage", "stage": name, "message": message, "cost_usd": self.cost_usd()})

    def progress(self, stage: str, percent: float, current: int | None = None, total: int | None = None, message: str = "") -> None:
        self._emit(
            {
                "type": "progress",
                "stage": stage,
                "percent": round(min(max(percent, 0.0), 100.0), 1),
                "current": current,
                "total": total,
                "message": message,
                "cost_usd": self.cost_usd(),
            }
        )

    def done(self, result: RunResult | dict[str, Any]) -> None:
        """`result` là `RunResult` của lần chạy; dict được chuyển nguyên (test dựng sự kiện từ file mẫu)."""
        self._emit({"type": "done", "result": result_data(result) if isinstance(result, RunResult) else result})

    def error(self, message: str, log_path: object = None, cancelled: bool = False) -> None:
        self._emit({"type": "error", "message": message, "log_path": str(log_path) if log_path else None, "cancelled": cancelled})

    def callback(self, stage: str) -> Callable[[int, int], None]:
        """Hàm `(current, total)` để truyền cho bước chỉ biết số đơn vị đã xong, ví dụ rút thuật ngữ theo khối."""

        def report(current: int, total: int) -> None:
            self.progress(stage, 100.0 * current / total if total else 100.0, current, total)

        return report
