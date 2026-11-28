"""Kiểm cách LLM.complete thử lại khi nhà cung cấp trả 429 (tạm hết lượt), không gọi mạng.

  uv run pytest -q packages/core/tests/test_llm_retry.py

- 429 được thử lại tới 6 lần với thời gian chờ tăng dần (2, 4, 8, 16, 30 s), nên vài lần 429 liền nhau không làm mất bản dịch của đoạn;
- lỗi khác vẫn thử 3 lần (chờ 2, 4 s) như trước; lỗi xác thực không thử lại; LLM tạo với retries=1 (lệnh check) không thử lại;
- lời gọi litellm được thay bằng hàm giả ném đúng lớp lỗi của litellm, thời gian chờ đo bằng đồng hồ giả.
"""

import time
from types import SimpleNamespace

import litellm
import pytest

import pdf_translate.llm as llm_mod
from pdf_translate.llm import LLM, LLMError


@pytest.fixture
def waits(monkeypatch) -> list[float]:
    """Đồng hồ giả: ghi thời gian chờ thay vì ngủ."""
    recorded: list[float] = []
    monkeypatch.setattr(llm_mod, "time", SimpleNamespace(sleep=recorded.append, monotonic=time.monotonic))
    return recorded


def ask(waits: list[float], errors: list[Exception], retries: int = 3) -> tuple[str | None, list[float], int]:
    """Gọi complete với các lỗi `errors` lần lượt ở các lần gọi đầu, rồi trả lời được. Trả về (chữ hoặc None, các lần chờ, số lần gọi)."""
    waits.clear()
    calls = {"n": 0}

    def completion(**_):
        calls["n"] += 1
        if calls["n"] <= len(errors):
            raise errors[calls["n"] - 1]
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content="xin chào"))],
            usage=SimpleNamespace(prompt_tokens=3, completion_tokens=2, cost=0.0),
        )

    llm = LLM("openai/stub", qps=0, api_base="http://127.0.0.1:1/v1", retries=retries)
    llm._litellm = SimpleNamespace(completion=completion)
    try:
        return llm.complete([{"role": "user", "content": "thử"}])[0], list(waits), calls["n"]
    except LLMError:
        return None, list(waits), calls["n"]


def limited() -> Exception:
    return litellm.RateLimitError("temporarily rate-limited upstream", llm_provider="openrouter", model="stub")


def test_retry_on_429(check, waits):
    text, w, n = ask(waits, [limited()] * 4)
    check(text == "xin chào" and n == 5, f"bốn lần 429 liền nhau rồi trả lời được ({n} lần gọi)")
    check(w == [2, 4, 8, 16], f"chờ tăng dần giữa các lần thử ({w})")
    text, w, n = ask(waits, [limited()] * 10)
    check(text is None and n == 6 and w == [2, 4, 8, 16, 30], f"quá 6 lần thì báo lỗi, chờ tối đa 30 s mỗi lần ({n} lần gọi, {w})")
    text, w, n = ask(waits, [limited()], retries=1)
    check(text is None and n == 1 and w == [], "retries=1 (lệnh check): không thử lại")


def test_other_errors_keep_old_retry(check, waits):
    text, w, n = ask(waits, [litellm.APIConnectionError("mất mạng", llm_provider="openrouter", model="stub")] * 5)
    check(text is None and n == 3 and w == [2, 4], f"lỗi mạng: 3 lần, chờ 2 và 4 s ({n} lần gọi, {w})")
    text, w, n = ask(waits, [litellm.AuthenticationError("sai key", llm_provider="openrouter", model="stub")])
    check(text is None and n == 1 and w == [], "lỗi xác thực: không thử lại")
    text, w, n = ask(waits, [])
    check(text == "xin chào" and w == [], "không có lỗi: không chờ")
