"""Gọi LLM qua LiteLLM: một lớp dùng chung cho lượt 0, proxy soát và bộ chấm.

Giới hạn tốc độ theo QPS (an toàn với nhiều luồng), thử lại khi lỗi mạng, đếm token và tiền đã dùng.
Tiền lấy từ nhà cung cấp (OpenRouter trả `usage.cost` mặc định), nếu không có thì từ bảng giá của LiteLLM.
"""
import logging
import sys
import threading
import time


class LLMError(RuntimeError):
    pass


class LLM:
    def __init__(self, model: str, qps: float = 4.0, api_base: str | None = None, retries: int = 3):
        import litellm

        litellm.suppress_debug_info = True
        litellm.drop_params = True  # bỏ tham số nhà cung cấp không hỗ trợ thay vì báo lỗi
        logging.getLogger("LiteLLM").setLevel(logging.ERROR)
        self._litellm = litellm
        self.model = model
        self.api_base = api_base
        self.retries = retries
        self.min_interval = 1.0 / qps if qps > 0 else 0.0
        self._last = 0.0
        self._lock = threading.Lock()
        self.usage = {"prompt_tokens": 0, "completion_tokens": 0, "calls": 0, "cost_usd": 0.0}
        self.failed_calls = 0  # số lần `ask` bỏ qua vì lỗi nhà cung cấp
        self.cost_known = True  # false khi có ít nhất một lần gọi không biết giá

    def _throttle(self):
        with self._lock:
            wait = self.min_interval - (time.monotonic() - self._last)
            if wait > 0:
                time.sleep(wait)
            self._last = time.monotonic()

    def complete(self, messages: list[dict], temperature: float = 0.0, **kwargs) -> tuple[str, dict]:
        """Trả về (nội dung, usage). Ném LLMError sau khi hết số lần thử."""
        params = {k: v for k, v in kwargs.items() if k in ("max_tokens", "top_p") and v is not None}
        last_error: Exception | None = None
        for attempt in range(self.retries):
            self._throttle()
            try:
                resp = self._litellm.completion(
                    model=self.model, messages=messages, temperature=temperature, api_base=self.api_base, **params
                )
            except Exception as e:  # noqa: BLE001 - mọi lỗi nhà cung cấp đều thử lại, trừ lỗi xác thực/thanh toán
                last_error = e
                if _is_fatal(e) or attempt == self.retries - 1:
                    break
                time.sleep(2 * (attempt + 1))
                continue
            usage = {
                "prompt_tokens": getattr(resp.usage, "prompt_tokens", 0) or 0,
                "completion_tokens": getattr(resp.usage, "completion_tokens", 0) or 0,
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
            return (resp.choices[0].message.content or ""), usage
        raise LLMError(str(last_error))

    def _cost_of(self, resp) -> float | None:
        """Tiền của một lần gọi: `usage.cost` của nhà cung cấp, rồi bảng giá LiteLLM; không có thì None."""
        cost = getattr(resp.usage, "cost", None)
        if isinstance(cost, (int, float)):
            return float(cost)
        try:
            return float(self._litellm.completion_cost(completion_response=resp))
        except Exception:  # noqa: BLE001 - model không có trong bảng giá
            return None

    def usage_report(self) -> dict:
        """Bản sao `usage` để ghi ra result.json; `cost_usd` là null khi có lần gọi không biết giá."""
        report = dict(self.usage)
        if not self.cost_known:
            report["cost_usd"] = None
        return report

    def ask(self, prompt: str, temperature: float = 0.0) -> str:
        """Một câu hỏi, một câu trả lời; lỗi thì in ra stderr và trả chuỗi rỗng (dùng cho các bước chịu được thiếu)."""
        try:
            return self.complete([{"role": "user", "content": prompt}], temperature=temperature)[0]
        except LLMError as e:
            with self._lock:
                self.failed_calls += 1
            print(f"  lỗi LLM, bỏ qua: {e}", file=sys.stderr)
            return ""


def _is_fatal(e: Exception) -> bool:
    name = type(e).__name__
    return name in ("AuthenticationError", "PermissionDeniedError", "BudgetExceededError") or "402" in str(e)
