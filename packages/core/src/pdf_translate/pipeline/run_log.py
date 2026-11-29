"""The log of one run: `run.log` in the output folder, and pdf2zh_next's log turned into pipeline lines. Every line has the key
redacted."""

import logging
from pathlib import Path

from ..config import redact

NOISY_LOGGERS = ("httpx", "httpcore", "openai", "http11", "asyncio", "pdfminer", "peewee")


class _RedactingFormatter(logging.Formatter):
    """Formatter that redacts the key from every log line (tracebacks included), because a provider error can contain part of the key."""

    def format(self, record: logging.LogRecord) -> str:
        return redact(super().format(record))


class _LineHandler(logging.Handler):
    """Turns a pdf2zh_next log record into one line of text sent to `emit_line`."""

    def __init__(self, emit_line):
        super().__init__(logging.INFO)
        self.emit_line = emit_line
        self.setFormatter(_RedactingFormatter("%(message)s"))  # records from the child process already carry "LEVEL:name:" in the message

    def emit(self, record: logging.LogRecord) -> None:
        try:
            self.emit_line(self.format(record))
        except Exception:
            self.handleError(record)


def open_run_log(run_log: Path) -> tuple[logging.FileHandler, int]:
    """Appends the root log (INFO level) to `run_log`; returns the handler and the root logger's old level for `close_run_log`."""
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
