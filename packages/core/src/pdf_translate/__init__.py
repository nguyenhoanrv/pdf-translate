"""pdf-translate: translates English PDFs into Vietnamese, keeping the layout, with pdf2zh_next (BabelDOC) plus a Vietnamese layer.

The Vietnamese layer has three parts: a glossary extracted and reviewed before translating (glossary.py), an OpenAI-compatible
proxy sitting between BabelDOC and the LLM provider to review the translation (review.py), and OCR for scanned PDFs (ocr.py).
pipeline.py ties the parts together; cli.py is the `pdf-translate` command.
"""

from importlib import resources
from pathlib import Path

from . import babeldoc_fonts

__version__ = "0.1.0"

babeldoc_fonts.install()  # at package level so BabelDOC child processes (spawn, re-importing pdf_translate) also get the trimmed font table


def resource_path(*parts: str) -> Path:
    """Path to a packaged data file (data/ai-vi.csv, prompts/system-vi.txt)."""
    return Path(str(resources.files("pdf_translate").joinpath(*parts)))
