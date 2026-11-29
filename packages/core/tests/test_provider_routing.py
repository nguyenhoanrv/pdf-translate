"""Test how the OpenRouter provider is chosen (llm.provider_routing), without calling a real LLM.

  uv run pytest -q packages/core/tests/test_provider_routing.py

- the default OpenRouter model sends provider.sort = throughput; PDF_TRANSLATE_PROVIDER_SORT can change it (latency, price) or turn it
  off (default, empty);
- an unknown value reports a clear error; models of other providers or a self-chosen server (api_base) get no extra parameter;
- the parameter reaches the body of the real request (through the LLM stub with --log).
"""

from pdf_translate.llm import LLM, PROVIDER_SORT_VAR, LLMError, provider_routing


def test_routing_choice(check, monkeypatch):
    def routing_with(value: str | None, model: str = "openrouter/deepseek/deepseek-chat", api_base: str | None = None) -> dict:
        if value is None:
            monkeypatch.delenv(PROVIDER_SORT_VAR, raising=False)
        else:
            monkeypatch.setenv(PROVIDER_SORT_VAR, value)
        return provider_routing(model, api_base)

    check(routing_with(None) == {"extra_body": {"provider": {"sort": "throughput"}}}, "mặc định: throughput")
    check(
        routing_with("Latency") == {"extra_body": {"provider": {"sort": "latency"}}}, "đổi được sang latency (không phân biệt hoa thường)"
    )
    check(routing_with("price") == {"extra_body": {"provider": {"sort": "price"}}}, "đổi được sang price")
    check(routing_with("default") == {} and routing_with("") == {}, "default hoặc rỗng: để OpenRouter tự chia")
    check(
        routing_with(None, model="anthropic/claude-sonnet-4-5") == {} and routing_with(None, model="openai/gpt-4o") == {},
        "nhà cung cấp khác OpenRouter: không có tham số thêm",
    )
    check(routing_with(None, api_base="http://127.0.0.1:1/v1") == {}, "máy chủ tự chọn: không có tham số thêm")
    try:
        routing_with("fastest")
        check(False, "giá trị lạ báo lỗi")
    except LLMError as e:
        check(PROVIDER_SORT_VAR in str(e), "giá trị lạ báo lỗi, nêu tên biến")


def test_routing_reaches_request_body(check, stub_llm, monkeypatch):
    stub = stub_llm(log=True)
    check(stub.proc.poll() is None, "stub LLM chạy")
    monkeypatch.setenv("OPENROUTER_API_KEY", "stub")
    llm = LLM("openrouter/deepseek/deepseek-chat", qps=0)
    llm.api_base = stub.url  # send to the stub but keep the OpenRouter model's parameters
    text, _ = llm.complete([{"role": "user", "content": "Phần đầu tài liệu: thử"}])
    bodies = stub.requests()
    check(
        bool(text) and bodies and bodies[-1].get("provider") == {"sort": "throughput"},
        f"body có provider.sort (nhận: {bodies[-1].get('provider') if bodies else None})",
    )
