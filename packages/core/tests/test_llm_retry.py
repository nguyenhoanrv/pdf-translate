"""Test how LLM.complete retries when the provider returns 429 (rate limited for now), without network calls.

  uv run pytest -q packages/core/tests/test_llm_retry.py

- 429 is retried up to 6 times with growing waits (2, 4, 8, 16, 30 s), so a few 429s in a row do not lose a paragraph's translation;
- other errors are still tried 3 times (waiting 2, 4 s) as before; authentication errors are not retried; an LLM created with retries=1
  (the check command) does not retry;
- the litellm call is replaced by a fake function that raises litellm's exact error classes, waits are measured with a fake clock.
"""

import time
from types import SimpleNamespace

import litellm
import pytest

import pdf_translate.llm as llm_mod
from pdf_translate.llm import LLM, LLMError


@pytest.fixture
def waits(monkeypatch) -> list[float]:
    """Fake clock: records the waits instead of sleeping."""
    recorded: list[float] = []
    monkeypatch.setattr(llm_mod, "time", SimpleNamespace(sleep=recorded.append, monotonic=time.monotonic))
    return recorded


def ask(waits: list[float], errors: list[Exception], retries: int = 3) -> tuple[str | None, list[float], int]:
    """Call complete with the errors `errors` on the first calls in turn, then answer. Returns (text or None, the waits, call count)."""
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
