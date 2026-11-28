"""Kiểm cách lõi giữ lời hủy lại khi đang đổi chỗ một bộ file (`events.cancel_deferred`), không cần mạng hay LLM.

  uv run pytest -q packages/core/tests/test_cancel_deferred.py

Lời hủy từ luồng phụ (`request_cancel`, đường của Windows: app đóng stdin) đến giữa khối thì KeyboardInterrupt chỉ tới sau khối; ngoài
khối thì tới ngay. Trên Unix, SIGTERM đến giữa khối cũng chỉ được xử lý sau khối.
"""

import json
import signal
import subprocess
import sys
import threading
import time

import pytest

from pdf_translate import events


@pytest.fixture(autouse=True)
def _reset_cancel():
    # `request_cancel` interrupts the main thread through SIGINT, which does nothing while SIGINT is ignored, and a process
    # started in the background by a non-interactive shell (`cmd &`) inherits it ignored. Install Python's own handler,
    # the one an interactive run has, so the result does not depend on how pytest was launched.
    previous = signal.signal(signal.SIGINT, signal.default_int_handler)
    events.cancel_requested.clear()
    yield
    events.cancel_requested.clear()
    signal.signal(signal.SIGINT, previous)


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


def test_thread_cancel_inside_block(check):
    def thread_cancel():
        t = threading.Thread(target=events.request_cancel)
        t.start()
        t.join()

    finished, raised = interrupted_during(lambda: time.sleep(0.3), thread_cancel)
    check(
        finished and raised and events.cancel_requested.is_set(), "lời hủy từ luồng phụ giữa khối: khối chạy hết rồi mới KeyboardInterrupt"
    )


def test_thread_cancel_outside_block(check):
    try:
        threading.Thread(target=events.request_cancel).start()
        time.sleep(0.5)
        check(False, "lời hủy ngoài khối phải ngắt ngay")
    except KeyboardInterrupt:
        check(True, "lời hủy ngoài khối ngắt ngay")


# Runs in a fresh single-threaded interpreter, like the old script: `cancel_deferred` blocks SIGTERM with
# pthread_sigmask, which only covers the calling thread. Once another test has left a thread behind (litellm, the stub
# client), the kernel may deliver SIGTERM to that thread and Python runs the handler in the main thread inside the
# block. That limit of `cancel_deferred` in a multi-threaded process is reported separately, not fixed here.
SIGTERM_SCENARIO = """
import json, os, signal, time
from pdf_translate import events

def on_term(signum, frame):
    raise KeyboardInterrupt

signal.signal(signal.SIGTERM, on_term)
events.cancel_requested.clear()
finished = raised = False
try:
    with events.cancel_deferred():
        os.kill(os.getpid(), signal.SIGTERM)
        time.sleep(0.3)
        finished = True
    time.sleep(0.5)
except KeyboardInterrupt:
    raised = True
print(json.dumps({"finished": finished, "raised": raised}))
"""


@pytest.mark.skipif(not hasattr(signal, "pthread_sigmask"), reason="cần signal.pthread_sigmask (Unix)")
def test_sigterm_inside_block(check):
    proc = subprocess.run([sys.executable, "-c", SIGTERM_SCENARIO], capture_output=True, text=True, timeout=60)
    result = json.loads(proc.stdout.strip().splitlines()[-1]) if proc.returncode == 0 and proc.stdout.strip() else {}
    check(
        result.get("finished") and result.get("raised"),
        f"SIGTERM giữa khối: khối chạy hết rồi mới KeyboardInterrupt ({result or proc.stderr[-300:]})",
    )
