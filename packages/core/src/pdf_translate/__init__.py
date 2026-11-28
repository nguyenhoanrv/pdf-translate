"""pdf-translate: dịch PDF Anh→Việt giữ bố cục bằng pdf2zh_next (BabelDOC) cộng lớp tiếng Việt.

Lớp tiếng Việt gồm ba phần: bảng thuật ngữ rút và soát trước khi dịch (glossary.py), proxy OpenAI-compatible
đứng giữa BabelDOC và nhà cung cấp LLM để soát bản dịch (review.py), và OCR cho PDF scan (ocr.py).
pipeline.py nối các phần lại; cli.py là lệnh `pdf-translate`.
"""

from importlib import resources
from pathlib import Path

from . import babeldoc_fonts

__version__ = "0.1.0"

babeldoc_fonts.install()  # ở cấp gói để cả tiến trình con BabelDOC (spawn, import lại pdf_translate) cũng có bảng font đã cắt


def resource_path(*parts: str) -> Path:
    """Đường dẫn tới file dữ liệu đóng gói (data/ai-vi.csv, prompts/system-vi.txt)."""
    return Path(str(resources.files("pdf_translate").joinpath(*parts)))
