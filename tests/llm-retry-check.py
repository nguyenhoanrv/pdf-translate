"""Kiểm cách LLM.complete thử lại khi nhà cung cấp trả 429 (tạm hết lượt), không gọi mạng.

  uv run python tests/llm-retry-check.py

- 429 được thử lại tới 6 lần với thời gian chờ tăng dần (2, 4, 8, 16, 30 s), nên vài lần 429 liền nhau không làm mất bản dịch của đoạn;
- lỗi khác vẫn thử 3 lần (chờ 2, 4 s) như trước; lỗi xác thực không thử lại; LLM tạo với retries=1 (lệnh check) không thử lại;
- lời gọi litellm được thay bằng hàm giả ném đúng lớp lỗi của litellm, thời gian chờ đo bằng đồng hồ giả.
"""
import sys
import time
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
import litellm  # noqa: E402

import pdf_translate.llm as llm_mod  # noqa: E402
from pdf_translate.llm import LLM, LLMError  # noqa: E402

FAILURES: list[str] = []
WAITS: list[float] = []


def check(ok: bool, what: str) -> None:
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        FAILURES.append(what)


def ask(errors: list[Exception], retries: int = 3) -> tuple[str | None, list[float], int]:
    """Gọi complete với các lỗi `errors` lần lượt ở các lần gọi đầu, rồi trả lời được. Trả về (chữ hoặc None, các lần chờ, số lần gọi)."""
    WAITS.clear()
    calls = {"n": 0}

    def completion(**_):
        calls["n"] += 1
        if calls["n"] <= len(errors):
            raise errors[calls["n"] - 1]
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="xin chào"))], usage=SimpleNamespace(prompt_tokens=3, completion_tokens=2, cost=0.0))

    llm = LLM("openai/stub", qps=0, api_base="http://127.0.0.1:1/v1", retries=retries)
    llm._litellm = SimpleNamespace(completion=completion)
    try:
        return llm.complete([{"role": "user", "content": "thử"}])[0], list(WAITS), calls["n"]
    except LLMError:
        return None, list(WAITS), calls["n"]


def limited() -> Exception:
    return litellm.RateLimitError("temporarily rate-limited upstream", llm_provider="openrouter", model="stub")


def main() -> int:
    llm_mod.time = SimpleNamespace(sleep=WAITS.append, monotonic=time.monotonic)  # đồng hồ giả: ghi thời gian chờ thay vì ngủ
    print("thử lại khi 429")
    text, waits, n = ask([limited()] * 4)
    check(text == "xin chào" and n == 5, f"bốn lần 429 liền nhau rồi trả lời được ({n} lần gọi)")
    check(waits == [2, 4, 8, 16], f"chờ tăng dần giữa các lần thử ({waits})")
    text, waits, n = ask([limited()] * 10)
    check(text is None and n == 6 and waits == [2, 4, 8, 16, 30], f"quá 6 lần thì báo lỗi, chờ tối đa 30 s mỗi lần ({n} lần gọi, {waits})")
    text, waits, n = ask([limited()], retries=1)
    check(text is None and n == 1 and waits == [], "retries=1 (lệnh check): không thử lại")
    print("lỗi khác giữ cách thử lại cũ")
    text, waits, n = ask([litellm.APIConnectionError("mất mạng", llm_provider="openrouter", model="stub")] * 5)
    check(text is None and n == 3 and waits == [2, 4], f"lỗi mạng: 3 lần, chờ 2 và 4 s ({n} lần gọi, {waits})")
    text, waits, n = ask([litellm.AuthenticationError("sai key", llm_provider="openrouter", model="stub")])
    check(text is None and n == 1 and waits == [], "lỗi xác thực: không thử lại")
    text, waits, n = ask([])
    check(text == "xin chào" and waits == [], "không có lỗi: không chờ")
    print("ĐẠT" if not FAILURES else f"{len(FAILURES)} lỗi")
    return 1 if FAILURES else 0


if __name__ == "__main__":
    sys.exit(main())
