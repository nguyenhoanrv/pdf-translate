"""The `catalog` command: providers and models the app offers in its settings screen.

Without a provider it lists the provider table (`config.PROVIDERS`). With `--provider` it lists that provider's models, either from
LiteLLM's price table (`models_for`, offline and fixed by the installed LiteLLM version) or, with `--live`, from the provider itself
(`list_live`). The price table is not a live list: it holds what LiteLLM can price, so it misses most OpenRouter models and mixes in
speech, image and embedding models; the app lets the user type any model, these lists are only suggestions.
"""

import os
import re
import threading
from dataclasses import asdict
from typing import Any

from .config import CUSTOM_KEY_VAR, PROVIDERS, Provider, real_value, redact

LIVE_TIMEOUT_S = 10
MAX_LIVE_MODELS = 5000
MAX_LIVE_BYTES = 20_000_000
# Names of models that cannot translate text (a heuristic: the user can still type any model)
NOT_CHAT_RE = re.compile(r"guard|computer-use|tts|audio|realtime|transcribe|embed|moderation|image", re.I)


class CatalogError(RuntimeError):
    pass


def provider_by_id(provider_id: str) -> Provider:
    for p in PROVIDERS:
        if p.id == provider_id:
            return p
    raise CatalogError(f"không biết provider {provider_id!r}: dùng {', '.join(p.id for p in PROVIDERS)}")


def providers_info() -> list[dict]:
    return [asdict(p) for p in PROVIDERS]


def _load_litellm() -> Any:
    """LiteLLM with its bundled price table: the catalog is fixed by the installed version and works offline (the variable is set for
    this command only, a global setting would change the cost estimates of translations)."""
    os.environ["LITELLM_LOCAL_MODEL_COST_MAP"] = "true"
    import litellm

    return litellm


def _qualified(prefix: str, name: str) -> str:
    return name if name.startswith(prefix + "/") else f"{prefix}/{name}"


def _per_million(cost: Any) -> float | None:
    return round(float(cost) * 1e6, 4) if isinstance(cost, (int, float)) else None


def _model_item(model_id: str, entry: dict | None) -> dict:
    """One model for the app. `chat` is true/false when the price table or the name says so, null when unknown."""
    if entry is not None and entry.get("mode"):
        chat: bool | None = entry["mode"] == "chat" and not NOT_CHAT_RE.search(model_id)
    else:
        chat = False if NOT_CHAT_RE.search(model_id) else None
    max_in = (entry or {}).get("max_input_tokens")
    return {
        "id": model_id,
        "price_in": _per_million((entry or {}).get("input_cost_per_token")),
        "price_out": _per_million((entry or {}).get("output_cost_per_token")),
        "max_input_tokens": max_in if isinstance(max_in, int) else None,
        "chat": chat,
    }


def models_for(provider_id: str) -> list[dict]:
    """Chat models of the provider in LiteLLM's price table. Prices are looked up by the registry's own key; only then is the name
    normalized to `prefix/name`."""
    p = provider_by_id(provider_id)
    litellm = _load_litellm()
    found: dict[str, dict] = {}
    for key in sorted(litellm.models_by_provider.get(p.prefix, ())) if p.id != "other" else ():
        entry = litellm.model_cost.get(key)
        if not entry or entry.get("mode") != "chat" or NOT_CHAT_RE.search(key):
            continue
        if not isinstance(entry.get("input_cost_per_token"), (int, float)):
            continue  # an entry without a price is not a model to suggest (OpenAI's "container" tool, for one)
        item = _model_item(_qualified(p.prefix, key), entry)
        found.setdefault(item["id"], item)
    return list(found.values())


def _compatible_models(base_url: str, api_key: str | None) -> list[str]:
    """Model ids from `{base_url}/models` of an OpenAI-compatible server, through LiteLLM's own HTTP client. The path of the base URL is
    kept (Groq's is /openai/v1), which LiteLLM's `OpenAIGPTConfig.get_models` drops."""
    import litellm

    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    resp = litellm.module_level_client.get(url=base_url.rstrip("/") + "/models", headers=headers, timeout=LIVE_TIMEOUT_S)
    if resp.status_code != 200:
        raise CatalogError(f"{base_url.rstrip('/')}/models trả {resp.status_code}: {resp.text[:200]}")
    if len(resp.content) > MAX_LIVE_BYTES:
        raise CatalogError("phản hồi danh sách model quá lớn")
    try:
        return [m["id"] for m in resp.json()["data"]]
    except (ValueError, KeyError, TypeError) as e:
        raise CatalogError("phản hồi không phải danh sách model kiểu OpenAI ({data: [{id}]}); base URL thường kết thúc bằng /v1") from e


def _within_timeout(fn, *args) -> Any:
    """Runs `fn` with a deadline: LiteLLM's model-info classes take no timeout of their own (the thread is a daemon, the command ends
    right after)."""
    box: dict[str, Any] = {}

    def run() -> None:
        try:
            box["value"] = fn(*args)
        except Exception as e:  # noqa: BLE001 - every failure is reported to the caller as one error
            box["error"] = e

    t = threading.Thread(target=run, daemon=True)
    t.start()
    t.join(LIVE_TIMEOUT_S + 2)
    if t.is_alive():
        raise CatalogError(f"quá {LIVE_TIMEOUT_S} giây không nhận được danh sách model")
    if "error" in box:
        raise box["error"]
    return box["value"]


def _own_model_info(prefix: str, api_key: str) -> list[str]:
    from litellm import ProviderConfigManager
    from litellm.types.utils import LlmProviders

    info = ProviderConfigManager.get_provider_model_info(model="x", provider=LlmProviders(prefix))
    if info is None:
        raise CatalogError(f"LiteLLM không liệt kê được model của {prefix}")
    return info.get_models(api_key=api_key, api_base=None)


def list_live(provider_id: str, base_url: str | None = None) -> list[dict]:
    """Models the provider (or the self-chosen endpoint) reports now. The key is the provider's own variable from the environment (the
    caller loaded the env file); `other` uses only `PDF_TRANSLATE_CUSTOM_API_KEY`, never another provider's key."""
    p = provider_by_id(provider_id)
    key = real_value(p.key_var) if p.id != "other" else (os.environ.get(CUSTOM_KEY_VAR, "").strip() or None)
    if p.requires_key and not key:
        raise CatalogError(f"thiếu key {p.key_var} để lấy danh sách model của {p.label}")
    if p.needs_base_url and not base_url:
        raise CatalogError("cần base URL để lấy danh sách model")
    litellm = _load_litellm()
    try:
        if p.id == "other" or p.models_base:
            ids = _within_timeout(_compatible_models, base_url or p.models_base, key)
        else:
            ids = _within_timeout(_own_model_info, p.prefix, key)
    except CatalogError:
        raise
    except Exception as e:  # noqa: BLE001 - network, authentication and parse errors all become one readable message
        raise CatalogError(redact(str(e) or type(e).__name__)[:400]) from e
    items: dict[str, dict] = {}
    for name in ids[:MAX_LIVE_MODELS]:
        if not isinstance(name, str) or not name:
            continue
        model_id = _qualified(p.prefix, name)
        entry = litellm.model_cost.get(name) or litellm.model_cost.get(model_id)
        items.setdefault(model_id, _model_item(model_id, entry))
    return list(items.values())


def build(provider_id: str | None, live: bool = False, base_url: str | None = None) -> dict:
    """The JSON the command prints (schema `model-catalog.schema.json`)."""
    if provider_id is None:
        return {"providers": providers_info(), "provider": None, "models": None, "source": None}
    models = list_live(provider_id, base_url) if live else models_for(provider_id)
    return {"providers": providers_info(), "provider": provider_id, "models": models, "source": "live" if live else "registry"}
