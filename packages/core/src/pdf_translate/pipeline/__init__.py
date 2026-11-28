"""Nối các bước thành một lần dịch: đọc chữ trang ảnh (Apple Vision hoặc RapidOCR, hoặc OCR RapidOCR nếu là scan) → lượt 0 (glossary) → dịch bằng proxy soát (pdf2zh_next cho trang có chữ, vẽ lại cho trang ảnh) → PDF mono và song ngữ.

Bố cục: `entry.translate` (lối vào của lệnh) → `orchestrator._run` (một lần chạy) → `orchestrator.translate_steps` gọi các bước trong `steps/`
với một `RunContext`; `rebuild._rebuild` là đường dựng lại. Các tên dưới đây là giao diện mà module khác và test đang dùng."""

from ..events import Progress
from .context import MEMORY_FILE, MEMORY_TMP, REBUILD_KEEP, REBUILD_SEED, REVIEW_FILE, RunContext, TranslateOptions
from .entry import _resolve_source_lang, translate
from .orchestrator import _run, previous_ok, prune_review_log, translate_steps
from .rebuild import _rebuild, _rebuild_nothing
from .run_log import NOISY_LOGGERS
from .steps.detect import _resume_fingerprint
from .steps.figures import _figure_step
from .steps.finalize import document_title
from .steps.translate import babeldoc_cache_dir, build_pdf2zh_settings, run_pdf2zh

__all__ = [
    "MEMORY_FILE",
    "MEMORY_TMP",
    "NOISY_LOGGERS",
    "REBUILD_KEEP",
    "REBUILD_SEED",
    "REVIEW_FILE",
    "Progress",
    "RunContext",
    "TranslateOptions",
    "_figure_step",
    "_rebuild",
    "_rebuild_nothing",
    "_resolve_source_lang",
    "_resume_fingerprint",
    "_run",
    "babeldoc_cache_dir",
    "build_pdf2zh_settings",
    "document_title",
    "previous_ok",
    "prune_review_log",
    "run_pdf2zh",
    "translate",
    "translate_steps",
]
