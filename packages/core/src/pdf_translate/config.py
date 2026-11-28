"""Cấu hình: biến môi trường và file .env.

Model viết theo cú pháp LiteLLM, ví dụ `openrouter/deepseek/deepseek-chat`, `anthropic/claude-sonnet-4-5`,
`gemini/gemini-2.5-pro`, `openai/gpt-4o`, hoặc `openai/<tên>` cộng PDF_TRANSLATE_API_BASE cho máy chủ
OpenAI-compatible tự chọn (Ollama, LM Studio...). Key đặt ở biến môi trường của từng nhà cung cấp theo quy ước
LiteLLM: OPENROUTER_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY, DEEPSEEK_API_KEY...

Biến riêng của pdf-translate:
  PDF_TRANSLATE_MODEL         model dịch (mặc định openrouter/deepseek/deepseek-chat)
  PDF_TRANSLATE_REVIEW_MODEL  model cho lượt soát (mặc định = model dịch)
  PDF_TRANSLATE_GLOSSARY_MODEL model cho lượt 0 rút thuật ngữ, có thể chọn model rẻ (mặc định = model dịch)
  PDF_TRANSLATE_API_BASE      base URL cho máy chủ OpenAI-compatible tự chọn
  PDF_TRANSLATE_QPS           số request mỗi giây tới nhà cung cấp, cũng là số request dịch chạy song song (mặc định 8)
  PDF_TRANSLATE_WORKERS       số luồng song song của lượt 0 rút thuật ngữ và của các trang mục lục (mặc định 16)
  PDF_TRANSLATE_PROVIDER_SORT với model OpenRouter: chọn nhà cung cấp theo throughput (mặc định), latency hoặc price;
                              default để OpenRouter tự chia như trước (xem llm.provider_routing)
"""

import json
import os
import re
from dataclasses import dataclass
from pathlib import Path

DEFAULT_MODEL = "openrouter/deepseek/deepseek-chat"
ENV_LINE = re.compile(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$")
PLACEHOLDER = "DIEN-KEY"  # giá trị giữ chỗ trong file mẫu
# Biến key theo nhà cung cấp (tiền tố model LiteLLM -> tên biến)
PROVIDER_KEY_VARS = {
    "openrouter": "OPENROUTER_API_KEY",
    "openai": "OPENAI_API_KEY",
    "anthropic": "ANTHROPIC_API_KEY",
    "gemini": "GEMINI_API_KEY",
    "deepseek": "DEEPSEEK_API_KEY",
    "groq": "GROQ_API_KEY",
    "mistral": "MISTRAL_API_KEY",
}
# Tên biến của các script spike cũ: chấp nhận làm nguồn key dự phòng cho OpenRouter
LEGACY_KEY_VARS = ("PDF2ZH_OPENAI_COMPATIBLE_API_KEY", "PDF2ZH_TERM_OPENAI_COMPATIBLE_API_KEY")


SECRET_NAME_RE = re.compile(r"(?:API_KEY|API_TOKEN|ACCESS_KEY|SECRET|TOKEN)$", re.I)
KEY_PATTERN_RE = re.compile(r"\b(?:sk-[A-Za-z0-9_\-]{8,}|Bearer\s+[A-Za-z0-9._\-]{12,})")
MIN_SECRET_LEN = 6


def secret_values() -> list[str]:
    """Giá trị các biến môi trường có tên kiểu `*_API_KEY`, dài nhất trước (để thay giá trị dài trước khi thay giá trị là đoạn của nó)."""
    found = {
        v.strip() for k, v in os.environ.items() if SECRET_NAME_RE.search(k) and len(v.strip()) >= MIN_SECRET_LEN and PLACEHOLDER not in v
    }
    return sorted(found, key=len, reverse=True)


def redact(text: str, patterns: bool = True) -> str:
    """Che mọi giá trị `*_API_KEY` và (khi `patterns`) chuỗi giống key (`sk-...`, `Bearer ...`) trong `text`: lỗi 401 hay 402 của nhà cung
    cấp có thể chứa một phần key.

    Dạng đã thoát JSON của key cũng bị che, vì `text` có thể là một dòng JSON. `patterns=False` cho chữ hợp lệ như câu trả lời của trợ lý
    (giải thích một đoạn mã có `sk-...` không được biến thành `***`)."""
    for value in secret_values():
        text = text.replace(value, "***")
        escaped = json.dumps(value)[1:-1]
        if escaped != value:
            text = text.replace(escaped, "***")
    return KEY_PATTERN_RE.sub("***", text) if patterns else text


class RedactingStream:
    """Bọc một luồng văn bản (stderr) để mọi thứ ghi ra đều đã che key."""

    def __init__(self, inner):
        self._inner = inner

    def write(self, data):
        return self._inner.write(redact(data) if isinstance(data, str) else data)

    def __getattr__(self, name):
        return getattr(self._inner, name)


def install_redaction() -> None:
    """Che key trong stderr của tiến trình này. (Log của pipeline và sự kiện JSONL tự che ở chỗ ghi.)"""
    import sys

    if not isinstance(sys.stderr, RedactingStream):
        sys.stderr = RedactingStream(sys.stderr)


def real_value(name: str) -> str | None:
    v = os.environ.get(name, "").strip()
    return v if v and PLACEHOLDER not in v else None


def provider_of(model: str) -> str:
    return model.split("/", 1)[0] if "/" in model else "openai"


def ensure_provider_key(model: str) -> None:
    """Báo lỗi rõ ràng khi thiếu key của nhà cung cấp, thay vì lỗi 401 sâu trong pdf2zh_next."""
    var = PROVIDER_KEY_VARS.get(provider_of(model))
    if var is None:
        return  # nhà cung cấp lạ: để LiteLLM tự kiểm tra
    if real_value(var):
        return
    if var == "OPENROUTER_API_KEY":
        for legacy in LEGACY_KEY_VARS:
            if real_value(legacy):
                os.environ[var] = real_value(legacy)  # type: ignore[arg-type]
                return
    raise RuntimeError(f"thiếu key cho model {model}: đặt {var} trong .env hoặc môi trường (xem .env.example)")


def load_env_file(path: Path) -> list[str]:
    """Nạp KEY=value từ file vào os.environ, không ghi đè biến đã có. Trả về tên các biến đã nạp."""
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
        if not s.api_base:  # máy chủ tự chọn có thể không cần key
            for m in (s.model, s.review_model, s.glossary_model):
                ensure_provider_key(m)
        return s
