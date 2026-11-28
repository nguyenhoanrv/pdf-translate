"""Nhật ký của một lần chạy: `run.log` trong thư mục kết quả, và log của pdf2zh_next chuyển thành dòng của pipeline. Mọi dòng đều đã che
key."""

import logging
from pathlib import Path

from ..config import redact

NOISY_LOGGERS = ("httpx", "httpcore", "openai", "http11", "asyncio", "pdfminer", "peewee")


class _RedactingFormatter(logging.Formatter):
    """Formatter che key khỏi mọi dòng log (kể cả traceback), vì lỗi của nhà cung cấp có thể chứa một phần key."""

    def format(self, record: logging.LogRecord) -> str:
        return redact(super().format(record))


class _LineHandler(logging.Handler):
    """Chuyển bản ghi log của pdf2zh_next thành một dòng văn bản gửi cho `emit_line`."""

    def __init__(self, emit_line):
        super().__init__(logging.INFO)
        self.emit_line = emit_line
        self.setFormatter(_RedactingFormatter("%(message)s"))  # bản ghi từ tiến trình con đã mang sẵn "LEVEL:tên:" trong message

    def emit(self, record: logging.LogRecord) -> None:
        try:
            self.emit_line(self.format(record))
        except Exception:
            self.handleError(record)


def open_run_log(run_log: Path) -> tuple[logging.FileHandler, int]:
    """Ghi log gốc (mức INFO) nối vào `run_log`; trả về handler và mức cũ của logger gốc để `close_run_log` trả lại."""
    file_handler = logging.FileHandler(run_log, mode="a", encoding="utf-8")
    file_handler.setFormatter(_RedactingFormatter("%(asctime)s %(message)s"))
    root = logging.getLogger()
    saved_level = root.level
    root.setLevel(logging.INFO)
    root.addHandler(file_handler)
    for noisy in NOISY_LOGGERS:
        logging.getLogger(noisy).setLevel(logging.WARNING)
    return file_handler, saved_level


def close_run_log(file_handler: logging.FileHandler, saved_level: int) -> None:
    root = logging.getLogger()
    root.removeHandler(file_handler)
    root.setLevel(saved_level)
    file_handler.close()
