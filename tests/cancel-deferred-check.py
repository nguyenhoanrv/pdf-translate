"""Kiểm cách lõi giữ lời hủy lại khi đang đổi chỗ một bộ file (`events.cancel_deferred`), không cần mạng hay LLM.

  uv run python tests/cancel-deferred-check.py

Lời hủy từ luồng phụ (`request_cancel`, đường của Windows: app đóng stdin) đến giữa khối thì KeyboardInterrupt chỉ tới sau khối; ngoài
khối thì tới ngay. Trên Unix, SIGTERM đến giữa khối cũng chỉ được xử lý sau khối.
"""
import os
import signal
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))
from pdf_translate import events  # noqa: E402

FAILURES: list[str] = []


def check(ok: bool, what: str) -> None:
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        FAILURES.append(what)


def interrupted_during(block_work, from_thread) -> tuple[bool, bool]:
    """Chạy `block_work` trong `cancel_deferred`, gửi lời hủy giữa khối; trả về (khối chạy hết, KeyboardInterrupt tới sau khối)."""
    events.cancel_requested.clear()
    finished = False
    try:
        with events.cancel_deferred():
            from_thread()
            block_work()
            finished = True
        time.sleep(0.5)  # lời ngắt tới ở lệnh bytecode kế tiếp sau khối
        return finished, False
    except KeyboardInterrupt:
        return finished, True


def main() -> None:
    def thread_cancel():
        t = threading.Thread(target=events.request_cancel)
        t.start()
        t.join()

    finished, raised = interrupted_during(lambda: time.sleep(0.3), thread_cancel)
    check(finished and raised and events.cancel_requested.is_set(), "lời hủy từ luồng phụ giữa khối: khối chạy hết rồi mới KeyboardInterrupt")

    events.cancel_requested.clear()
    try:
        threading.Thread(target=events.request_cancel).start()
        time.sleep(0.5)
        check(False, "lời hủy ngoài khối phải ngắt ngay")
    except KeyboardInterrupt:
        check(True, "lời hủy ngoài khối ngắt ngay")

    if hasattr(signal, "pthread_sigmask"):
        def on_term(signum, frame):
            raise KeyboardInterrupt

        signal.signal(signal.SIGTERM, on_term)
        finished, raised = interrupted_during(lambda: time.sleep(0.3), lambda: os.kill(os.getpid(), signal.SIGTERM))
        check(finished and raised, "SIGTERM giữa khối: khối chạy hết rồi mới KeyboardInterrupt")

    if FAILURES:
        print(f"\n{len(FAILURES)} kiểm thất bại")
        sys.exit(1)
    print("\nmọi kiểm đạt")


if __name__ == "__main__":
    main()
