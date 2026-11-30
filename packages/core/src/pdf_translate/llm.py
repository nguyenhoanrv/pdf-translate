"""LLM calls through LiteLLM: one class shared by pass 0, the review proxy and the evaluator.

Rate limits by QPS (thread-safe), retries on network errors, counts tokens and money spent.
The cost comes from the provider (OpenRouter returns `usage.cost` by default), otherwise from LiteLLM's price table.
"""

import asyncio
import logging
import os
import sys
import threading
import time
from collections.abc import AsyncIterator

from .config import custom_endpoint_key, redact


class LLMError(RuntimeError):
    pass


PROVIDER_SORT_VAR = "PDF_TRANSLATE_PROVIDER_SORT"
PROVIDER_SORTS = ("throughput", "latency", "price")
DEFAULT_PROVIDER_SORT = "throughput"
# A 429 error is retried longer than other errors (2, 4, 8, 16, 30 s): giving up early leaves that paragraph in English in BabelDOC's
# translation
RATE_LIMIT_RETRIES = 6
RATE_LIMIT_MAX_WAIT_S = 30


def provider_routing(model: str, api_base: str | None) -> dict:
    """Extra request-body parameters: for OpenRouter models, pick the provider by `PDF_TRANSLATE_PROVIDER_SORT` (default throughput).

    The same model on OpenRouter is served by several providers at very different speeds (measured 2026-11-24 with deepseek-chat: one
    at about 26 tokens/s, another at 70-135 tokens/s, with nearly the same price per call), while OpenRouter's default split picks among
    them at random. The translation passes mostly wait for output tokens, so picking the fastest one shortens every pass without changing
    the model. The value "default" (or empty) lets OpenRouter split as before; providers other than OpenRouter and self-chosen servers
    (`api_base`) are not affected."""
    if not model.startswith("openrouter/") or api_base:
        return {}
    sort = os.environ.get(PROVIDER_SORT_VAR, DEFAULT_PROVIDER_SORT).strip().lower()
    if sort in ("", "default"):
        return {}
    if sort not in PROVIDER_SORTS:
        raise LLMError(f"{PROVIDER_SORT_VAR}={sort!r} không hợp lệ: dùng {', '.join(PROVIDER_SORTS)} hoặc default")
    return {"extra_body": {"provider": {"sort": sort}}}


class LLM:
    def __init__(self, model: str, qps: float = 4.0, api_base: str | None = None, retries: int = 3):
        import litellm

        litellm.suppress_debug_info = True
        litellm.drop_params = True  # drop parameters the provider does not support instead of failing
        logging.getLogger("LiteLLM").setLevel(logging.ERROR)
        self._litellm = litellm
        self.model = model
        self.api_base = api_base
        self.api_key = custom_endpoint_key(api_base)  # None unless the endpoint is self-chosen with its own key variable
        self.routing = provider_routing(model, api_base)
        self.retries = retries
        self.min_interval = 1.0 / qps if qps > 0 else 0.0
        self._last = 0.0
        self._lock = threading.Lock()
        self._alock: asyncio.Lock | None = None  # created on first use so it belongs to the running event loop
        self._alast = 0.0
        self.usage = {"prompt_tokens": 0, "completion_tokens": 0, "calls": 0, "cost_usd": 0.0}
        self.failed_calls = 0  # number of `ask` calls skipped because of provider errors
        self.cost_known = True  # false once at least one call has an unknown price

    def _key_args(self) -> dict:
        return {"api_key": self.api_key} if self.api_key is not None else {}

    def _throttle(self):
        with self._lock:
            wait = self.min_interval - (time.monotonic() - self._last)
            if wait > 0:
                time.sleep(wait)
            self._last = time.monotonic()

    async def _athrottle(self) -> None:
        """Rate limit for the async path: sleeps with asyncio.sleep, without blocking the loop the way `_throttle` would."""
        if self._alock is None:
            self._alock = asyncio.Lock()
        async with self._alock:
            wait = self.min_interval - (time.monotonic() - self._alast)
            if wait > 0:
                await asyncio.sleep(wait)
            self._alast = time.monotonic()

    async def astream(self, messages: list[dict], temperature: float = 0.2, max_tokens: int | None = None) -> AsyncIterator[dict]:
        """Streams the answer. Yields {"delta": text} for each text piece, then {"usage": {...}} at the end (cost is None if the price is
        unknown).

        Retries only while no text has come out yet (a network error when opening the connection). Cancelling the task closes the stream,
        so no extra tokens are billed."""
        last_error: Exception | None = None
        for attempt in range(self.retries):
            await self._athrottle()
            started = False
            response = None
            usage_chunk = None
            try:
                response = await self._litellm.acompletion(
                    model=self.model,
                    messages=messages,
                    temperature=temperature,
                    api_base=self.api_base,
                    **self._key_args(),
                    stream=True,
                    stream_options={"include_usage": True},
                    **({"max_tokens": max_tokens} if max_tokens else {}),
                    **self.routing,
                )
                async for chunk in response:  # pyright: ignore[reportGeneralTypeIssues] - litellm returns a stream wrapper when stream=True
                    if getattr(chunk, "usage", None):
                        usage_chunk = chunk
                    for choice in getattr(chunk, "choices", None) or []:
                        text = getattr(getattr(choice, "delta", None), "content", None)
                        if text:
                            started = True
                            yield {"delta": text}
                break
            except Exception as e:  # noqa: BLE001 - retry every provider error (if no text yet), except auth/billing errors
                last_error = e
                if started or _is_fatal(e) or attempt == self.retries - 1:
                    raise LLMError(redact(str(e))) from e
                await asyncio.sleep(2 * (attempt + 1))
            finally:
                closer = getattr(response, "aclose", None)
                if closer is not None:  # close the HTTP connection even when cancelled midway
                    try:
                        await asyncio.shield(closer())
                    except Exception:  # noqa: BLE001
                        pass
        else:
            raise LLMError(redact(str(last_error)))
        usage = {"prompt_tokens": 0, "completion_tokens": 0, "cost_usd": None}
        if usage_chunk is not None:
            u = usage_chunk.usage
            usage["prompt_tokens"] = getattr(u, "prompt_tokens", 0) or 0
            usage["completion_tokens"] = getattr(u, "completion_tokens", 0) or 0
            cost = getattr(u, "cost", None)
            if not isinstance(cost, (int, float)):
                try:
                    cost = sum(
                        self._litellm.cost_per_token(
                            model=self.model, prompt_tokens=usage["prompt_tokens"], completion_tokens=usage["completion_tokens"]
                        )
                    )
                except Exception:  # noqa: BLE001 - the model is not in the price table
                    cost = None
            usage["cost_usd"] = None if cost is None else round(float(cost), 6)
        with self._lock:
            self.usage["calls"] += 1
            self.usage["prompt_tokens"] += usage["prompt_tokens"]
            self.usage["completion_tokens"] += usage["completion_tokens"]
            if usage["cost_usd"] is None:
                self.cost_known = False
            else:
                self.usage["cost_usd"] = round(self.usage["cost_usd"] + usage["cost_usd"], 6)
        yield {"usage": usage}

    def complete(self, messages: list[dict], temperature: float = 0.0, **kwargs) -> tuple[str, dict]:
        """Returns (content, usage). Raises LLMError once the retries are used up."""
        params = {k: v for k, v in kwargs.items() if k in ("max_tokens", "top_p") and v is not None}
        last_error: Exception | None = None
        attempt = 0
        while True:
            self._throttle()
            try:
                resp = self._litellm.completion(
                    model=self.model,
                    messages=messages,
                    temperature=temperature,
                    api_base=self.api_base,
                    **self._key_args(),
                    **params,
                    **self.routing,
                )
            except Exception as e:  # noqa: BLE001 - every provider error is retried, except authentication/billing errors
                last_error = e
                limited = self.retries > 1 and _is_rate_limited(e)
                if _is_fatal(e) or attempt >= (RATE_LIMIT_RETRIES if limited else self.retries) - 1:
                    break
                time.sleep(min(RATE_LIMIT_MAX_WAIT_S, 2 ** (attempt + 1)) if limited else 2 * (attempt + 1))
                attempt += 1
                continue
            usage = {
                "prompt_tokens": getattr(resp.usage, "prompt_tokens", 0) or 0,  # pyright: ignore[reportAttributeAccessIssue] - litellm's ModelResponse carries usage at runtime
                "completion_tokens": getattr(resp.usage, "completion_tokens", 0) or 0,  # pyright: ignore[reportAttributeAccessIssue] - litellm's ModelResponse carries usage at runtime
            }
            cost = self._cost_of(resp)
            with self._lock:
                self.usage["calls"] += 1
                self.usage["prompt_tokens"] += usage["prompt_tokens"]
                self.usage["completion_tokens"] += usage["completion_tokens"]
                if cost is None:
                    self.cost_known = False
                else:
                    self.usage["cost_usd"] = round(self.usage["cost_usd"] + cost, 6)
            return (resp.choices[0].message.content or ""), usage  # pyright: ignore[reportAttributeAccessIssue] - litellm returns a ModelResponse when stream is off
        raise LLMError(str(last_error))

    def _cost_of(self, resp) -> float | None:
        """The cost of one call: the provider's `usage.cost`, then LiteLLM's price table; None if neither is available."""
        cost = getattr(resp.usage, "cost", None)
        if isinstance(cost, (int, float)):
            return float(cost)
        try:
            return float(self._litellm.completion_cost(completion_response=resp))
        except Exception:  # noqa: BLE001 - the model is not in the price table
            return None

    def usage_report(self) -> dict:
        """A copy of `usage` to write to result.json; `cost_usd` is null when some call has an unknown price."""
        report = dict(self.usage)
        if not self.cost_known:
            report["cost_usd"] = None
        return report

    def ask(self, prompt: str, temperature: float = 0.0) -> str:
        """One question, one answer; on error prints to stderr and returns an empty string (for steps that tolerate gaps)."""
        try:
            return self.complete([{"role": "user", "content": prompt}], temperature=temperature)[0]
        except LLMError as e:
            with self._lock:
                self.failed_calls += 1
            print(f"  lỗi LLM, bỏ qua: {e}", file=sys.stderr)
            return ""


def _is_rate_limited(e: Exception) -> bool:
    """A 429 error: the provider (usually OpenRouter's shared pool) is temporarily out of quota; calls usually work again after a few tens
    of seconds."""
    return type(e).__name__ == "RateLimitError" or getattr(e, "status_code", None) == 429


def _is_fatal(e: Exception) -> bool:
    name = type(e).__name__
    return name in ("AuthenticationError", "PermissionDeniedError", "BudgetExceededError") or "402" in str(e)
