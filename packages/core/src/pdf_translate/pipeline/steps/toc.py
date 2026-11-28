"""Bước mục lục: dựng lại trang mục lục theo cột của trang gốc trên PDF kết quả của BabelDOC."""

import time
from pathlib import Path

from ... import source_lang as _lang
from ..context import RunContext


def run(ctx: RunContext, pdf: Path, outputs: list[Path], page_indexes: list[int] | None, ocr: Path | None = None) -> None:
    """Dựng lại trang mục lục theo cột của trang gốc trong `outputs` (PDF mono hoặc song ngữ của BabelDOC); lỗi không làm mất bản dịch đã
    có.

    `pdf` là PDF mà trang được dựng từ đó (bản đã OCR của PDF scan); `ocr` là bản đã OCR, nếu có."""
    assert ctx.glossary is not None and ctx.state is not None
    log, result, state = ctx.progress.log, ctx.result, ctx.state
    toc_start = time.monotonic()
    if outputs:
        try:  # không phát sự kiện stage riêng: hợp đồng giai đoạn của app là ocr, glossary, translate
            from ...tocpage import retouch_contents

            result.toc = report = retouch_contents(
                pdf, outputs, page_indexes, state, ctx.glossary, _lang.system_prompt(state.source_lang), log, ocr, ctx.settings.workers
            )
            ctx.map_rows["toc"] = report.pop("rows", [])  # hàng cho bản đồ đoạn, không ghi vào result.json
            if report["pages"]:
                log(f"== Mục lục: đã dựng lại trang {', '.join(map(str, report['pages']))}")
        except Exception as e:  # noqa: BLE001 - lỗi ở bước này không được làm mất bản dịch BabelDOC đã có
            result.toc = {"error": str(e)}
            log(f"   bỏ qua bước dựng lại mục lục: {e}")
    ctx.timing["toc_s"] = round(time.monotonic() - toc_start, 1)
