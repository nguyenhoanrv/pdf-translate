"""Configuration: environment variables and the .env file.

Models use LiteLLM syntax, for example `openrouter/deepseek/deepseek-chat`, `anthropic/claude-sonnet-4-5`,
`gemini/gemini-2.5-pro`, `openai/gpt-4o`, or `openai/<name>` plus PDF_TRANSLATE_API_BASE for a self-chosen
OpenAI-compatible server (Ollama, LM Studio...). Keys go in each provider's environment variable following the
LiteLLM convention: OPENROUTER_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY, DEEPSEEK_API_KEY...

pdf-translate's own variables:
  PDF_TRANSLATE_MODEL         translation model (default openrouter/deepseek/deepseek-chat)
  PDF_TRANSLATE_REVIEW_MODEL  model for the review pass (default = translation model)
  PDF_TRANSLATE_GLOSSARY_MODEL model for pass 0 glossary extraction, a cheap model can be chosen (default = translation model)
  PDF_TRANSLATE_API_BASE      base URL for a self-chosen OpenAI-compatible server
  PDF_TRANSLATE_QPS           requests per second to the provider, also the number of translation requests run in parallel (default 8)
  PDF_TRANSLATE_WORKERS       parallel threads for pass 0 glossary extraction and for the contents pages (default 16)
  PDF_TRANSLATE_PROVIDER_SORT for OpenRouter models: pick providers by throughput (default), latency or price;
                              default lets OpenRouter split as before (see llm.provider_routing)
"""

import json
import os
import re
from dataclasses import dataclass
from pathlib import Path

DEFAULT_MODEL = "openrouter/deepseek/deepseek-chat"
ENV_LINE = re.compile(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$")
PLACEHOLDER = "DIEN-KEY"  # placeholder value in the sample file
# Key variable per provider (LiteLLM model prefix -> variable name)
PROVIDER_KEY_VARS = {
    "openrouter": "OPENROUTER_API_KEY",
    "openai": "OPENAI_API_KEY",
    "anthropic": "ANTHROPIC_API_KEY",
    "gemini": "GEMINI_API_KEY",
    "deepseek": "DEEPSEEK_API_KEY",
    "groq": "GROQ_API_KEY",
    "mistral": "MISTRAL_API_KEY",
}
# Variable names of the old spike scripts: accepted as a fallback key source for OpenRouter
LEGACY_KEY_VARS = ("PDF2ZH_OPENAI_COMPATIBLE_API_KEY", "PDF2ZH_TERM_OPENAI_COMPATIBLE_API_KEY")


SECRET_NAME_RE = re.compile(r"(?:API_KEY|API_TOKEN|ACCESS_KEY|SECRET|TOKEN)$", re.I)
KEY_PATTERN_RE = re.compile(r"\b(?:sk-[A-Za-z0-9_\-]{8,}|Bearer\s+[A-Za-z0-9._\-]{12,})")
MIN_SECRET_LEN = 6


def secret_values() -> list[str]:
    """Values of environment variables named like `*_API_KEY`, longest first (a long value is replaced before a value inside it)."""
    found = {
        v.strip() for k, v in os.environ.items() if SECRET_NAME_RE.search(k) and len(v.strip()) >= MIN_SECRET_LEN and PLACEHOLDER not in v
    }
    return sorted(found, key=len, reverse=True)


def redact(text: str, patterns: bool = True) -> str:
    """Redacts every `*_API_KEY` value and (when `patterns`) key-like strings (`sk-...`, `Bearer ...`) in `text`: a provider's 401 or 402
    error can contain part of the key.

    The JSON-escaped form of the key is redacted too, because `text` can be a JSON line. `patterns=False` is for legitimate text such as
    the assistant's answers (an explanation of code containing `sk-...` must not turn into `***`)."""
    for value in secret_values():
        text = text.replace(value, "***")
        escaped = json.dumps(value)[1:-1]
        if escaped != value:
            text = text.replace(escaped, "***")
    return KEY_PATTERN_RE.sub("***", text) if patterns else text


class RedactingStream:
    """Wraps a text stream (stderr) so everything written to it has keys redacted."""

    def __init__(self, inner):
        self._inner = inner

    def write(self, data):
        return self._inner.write(redact(data) if isinstance(data, str) else data)

    def __getattr__(self, name):
        return getattr(self._inner, name)


def install_redaction() -> None:
    """Redacts keys in this process's stderr. (The pipeline log and JSONL events redact themselves where they are written.)"""
    import sys

    if not isinstance(sys.stderr, RedactingStream):
        sys.stderr = RedactingStream(sys.stderr)


def real_value(name: str) -> str | None:
    v = os.environ.get(name, "").strip()
    return v if v and PLACEHOLDER not in v else None


def provider_of(model: str) -> str:
    return model.split("/", 1)[0] if "/" in model else "openai"


def ensure_provider_key(model: str) -> None:
    """Fails clearly when the provider's key is missing, instead of a 401 error deep inside pdf2zh_next."""
    var = PROVIDER_KEY_VARS.get(provider_of(model))
    if var is None:
        return  # unknown provider: let LiteLLM check it
    if real_value(var):
        return
    if var == "OPENROUTER_API_KEY":
        for legacy in LEGACY_KEY_VARS:
            if real_value(legacy):
                os.environ[var] = real_value(legacy)  # type: ignore[arg-type]
                return
    raise RuntimeError(f"thiếu key cho model {model}: đặt {var} trong .env hoặc môi trường (xem .env.example)")


def load_env_file(path: Path) -> list[str]:
    """Loads KEY=value lines from the file into os.environ, without overwriting existing variables. Returns the names loaded."""
    loaded = []
    if not path.is_file():
        return loaded
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        m = ENV_LINE.match(line)
        if not m:
            continue
        key, value = m.group(1), m.group(2)
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        if key not in os.environ:
            os.environ[key] = value
            loaded.append(key)
    return loaded


@dataclass
class Settings:
    model: str = DEFAULT_MODEL
    review_model: str | None = None
    glossary_model: str | None = None
    api_base: str | None = None
    qps: float = 8.0
    workers: int = 16

    @classmethod
    def from_env(cls, env_file: Path | None = None, **overrides) -> "Settings":
        if env_file is not None:
            load_env_file(env_file)
        s = cls(
            model=os.environ.get("PDF_TRANSLATE_MODEL", DEFAULT_MODEL),
            review_model=os.environ.get("PDF_TRANSLATE_REVIEW_MODEL") or None,
            glossary_model=os.environ.get("PDF_TRANSLATE_GLOSSARY_MODEL") or None,
            api_base=os.environ.get("PDF_TRANSLATE_API_BASE") or None,
            qps=float(os.environ.get("PDF_TRANSLATE_QPS", "8")),
            workers=int(os.environ.get("PDF_TRANSLATE_WORKERS", "16")),
        )
        for k, v in overrides.items():
            if v is not None:
                setattr(s, k, v)
        s.review_model = s.review_model or s.model
        s.glossary_model = s.glossary_model or s.model
        if not s.api_base:  # a self-chosen server may not need a key
            for m in (s.model, s.review_model, s.glossary_model):
                ensure_provider_key(m)
        return s
