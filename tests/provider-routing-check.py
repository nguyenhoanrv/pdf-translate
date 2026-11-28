"""Kiểm cách chọn nhà cung cấp OpenRouter (llm.provider_routing), không gọi LLM thật.

  uv run python tests/provider-routing-check.py

- model OpenRouter mặc định gửi provider.sort = throughput; PDF_TRANSLATE_PROVIDER_SORT đổi được (latency, price) hoặc tắt (default, rỗng);
- giá trị lạ báo lỗi rõ ràng; model của nhà cung cấp khác hoặc máy chủ tự chọn (api_base) không có tham số thêm;
- tham số đi tới body của request thật (qua tests/support/stub_llm.py với --log).
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
from pdf_translate.llm import LLM, PROVIDER_SORT_VAR, LLMError, provider_routing  # noqa: E402

FAILURES: list[str] = []
PORT = 9917


def check(ok: bool, what: str) -> None:
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        FAILURES.append(what)


def routing_with(value: str | None, model: str = "openrouter/deepseek/deepseek-chat", api_base: str | None = None) -> dict:
    saved = os.environ.pop(PROVIDER_SORT_VAR, None)
    try:
        if value is not None:
            os.environ[PROVIDER_SORT_VAR] = value
        return provider_routing(model, api_base)
    finally:
        os.environ.pop(PROVIDER_SORT_VAR, None)
        if saved is not None:
            os.environ[PROVIDER_SORT_VAR] = saved


def wait_port(port: int) -> bool:
    for _ in range(100):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)) == 0:
                return True
        time.sleep(0.1)
    return False


def main() -> int:
    print("chọn nhà cung cấp")
    check(routing_with(None) == {"extra_body": {"provider": {"sort": "throughput"}}}, "mặc định: throughput")
    check(routing_with("Latency") == {"extra_body": {"provider": {"sort": "latency"}}}, "đổi được sang latency (không phân biệt hoa thường)")
    check(routing_with("price") == {"extra_body": {"provider": {"sort": "price"}}}, "đổi được sang price")
    check(routing_with("default") == {} and routing_with("") == {}, "default hoặc rỗng: để OpenRouter tự chia")
    check(routing_with(None, model="anthropic/claude-sonnet-4-5") == {} and routing_with(None, model="openai/gpt-4o") == {}, "nhà cung cấp khác OpenRouter: không có tham số thêm")
    check(routing_with(None, api_base="http://127.0.0.1:1/v1") == {}, "máy chủ tự chọn: không có tham số thêm")
    try:
        routing_with("fastest")
        check(False, "giá trị lạ báo lỗi")
    except LLMError as e:
        check(PROVIDER_SORT_VAR in str(e), "giá trị lạ báo lỗi, nêu tên biến")

    print("tham số tới body của request")
    with tempfile.TemporaryDirectory() as tmp:
        log = Path(tmp, "requests.jsonl")
        stub = subprocess.Popen([sys.executable, str(ROOT / "tests" / "support" / "stub_llm.py"), "--port", str(PORT), "--log", str(log)], stdout=subprocess.DEVNULL)
        try:
            check(wait_port(PORT), "stub LLM chạy")
            os.environ.setdefault("OPENROUTER_API_KEY", "stub")
            llm = LLM("openrouter/deepseek/deepseek-chat", qps=0)
            llm.api_base = f"http://127.0.0.1:{PORT}/v1"  # gửi tới stub nhưng giữ tham số của model OpenRouter
            text, _ = llm.complete([{"role": "user", "content": "Phần đầu tài liệu: thử"}])
            bodies = [json.loads(line)["body"] for line in log.read_text(encoding="utf-8").splitlines() if '"request"' in line]
            check(bool(text) and bodies and bodies[-1].get("provider") == {"sort": "throughput"}, f"body có provider.sort (nhận: {bodies[-1].get('provider') if bodies else None})")
        finally:
            stub.terminate()
            stub.wait(timeout=10)
    print("ĐẠT" if not FAILURES else f"{len(FAILURES)} lỗi")
    return 1 if FAILURES else 0


if __name__ == "__main__":
    sys.exit(main())
