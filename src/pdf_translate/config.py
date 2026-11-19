"""Cấu hình: biến môi trường và file .env.

Model viết theo cú pháp LiteLLM, ví dụ `openrouter/deepseek/deepseek-chat`, `anthropic/claude-sonnet-4-5`,
`gemini/gemini-2.5-pro`, `openai/gpt-4o`, hoặc `openai/<tên>` cộng PDF_TRANSLATE_API_BASE cho máy chủ
OpenAI-compatible tự chọn (Ollama, LM Studio...). Key đặt ở biến môi trường của từng nhà cung cấp theo quy ước
LiteLLM: OPENROUTER_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY, DEEPSEEK_API_KEY...

Biến riêng của pdf-translate:
  PDF_TRANSLATE_MODEL         model dịch (mặc định openrouter/deepseek/deepseek-chat)
  PDF_TRANSLATE_REVIEW_MODEL  model cho lượt soát (mặc định = model dịch)
  PDF_TRANSLATE_API_BASE      base URL cho máy chủ OpenAI-compatible tự chọn
  PDF_TRANSLATE_QPS           số request mỗi giây tới nhà cung cấp (mặc định 4)
"""
import os
import re
from dataclasses import dataclass
from pathlib import Path

DEFAULT_MODEL = "openrouter/deepseek/deepseek-chat"
ENV_LINE = re.compile(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$")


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
    api_base: str | None = None
    qps: float = 4.0
    workers: int = 4

    @classmethod
    def from_env(cls, env_file: Path | None = None, **overrides) -> "Settings":
        if env_file is not None:
            load_env_file(env_file)
        s = cls(
            model=os.environ.get("PDF_TRANSLATE_MODEL", DEFAULT_MODEL),
            review_model=os.environ.get("PDF_TRANSLATE_REVIEW_MODEL") or None,
            api_base=os.environ.get("PDF_TRANSLATE_API_BASE") or None,
            qps=float(os.environ.get("PDF_TRANSLATE_QPS", "4")),
        )
        for k, v in overrides.items():
            if v is not None:
                setattr(s, k, v)
        if not s.review_model:
            s.review_model = s.model
        return s
