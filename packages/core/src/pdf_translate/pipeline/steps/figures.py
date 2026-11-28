"""Bước chữ trong hình: OCR chữ trong hình dạng ảnh của trang có chữ, dịch rồi vẽ lại nhãn dịch lên PDF kết quả."""

import time
from pathlib import Path

from ... import source_lang as _lang
from ...config import Settings
from ...contracts_io import RunResult, result_data
from ...events import Progress
from ...review import ProxyState
from ...runs import Run
from ..context import RunContext, TranslateOptions


def run(ctx: RunContext, outputs: list[Path], page_indexes: list[int] | None) -> None:
    """Dịch chữ trong hình dạng ảnh của trang có chữ rồi vẽ lại lên `outputs` (PDF mono hoặc song ngữ); lỗi không làm mất bản dịch đã có."""
    assert ctx.glossary is not None and ctx.state is not None
    log, result, state, settings, opts = ctx.progress.log, ctx.result, ctx.state, ctx.settings, ctx.opts
    start = time.monotonic()
    try:  # không phát sự kiện stage riêng: hợp đồng giai đoạn của app là ocr, glossary, translate
        from ...imagepage import ocr_available
        from ...imagepage.figures import (
            find_figures,
            translate_figures,
        )  # import trong hàm: test thay `translate_figures` của module bằng bản giả
        from ...imagepage.translate import PageTranslator

        if not outputs or not ocr_available():
            return
        figures = find_figures(ctx.pdf, page_indexes)
        if not figures:
            result.figures = {"found": 0, "drawn": []}
            return
        log(f"== Chữ trong hình: {len(figures)} hình dạng ảnh, đọc bằng OCR rồi dịch")
        for llm in (state.llm, state.review_llm):  # gọi LLM trực tiếp, không qua pdf2zh_next vốn tự giới hạn --qps
            llm.min_interval = 1.0 / settings.qps if settings.qps > 0 else 0.0
        translator = PageTranslator(
            state,
            ctx.glossary,
            cache_path=ctx.out_dir / "imagepage-cache.json",
            ignore_cache=opts.ignore_cache or opts.bypass_cache,
            log=log,
            source_lang=state.source_lang,
        )
        report = translate_figures(ctx.pdf, outputs, figures, translator, ctx.total_pages, _lang.vision_languages(state.source_lang), log)
        ctx.map_rows["figure"] = report.pop("blocks", []) if len(report["skipped_outputs"]) < len(outputs) else []
        result.figures = report
        if report["drawn"]:
            log(
                f"   đã vẽ lại nhãn dịch trong {len(report['drawn'])} hình (trang "
                f"{', '.join(sorted({str(d['page']) for d in report['drawn']}, key=int))})"
            )
    except KeyboardInterrupt:
        raise
    except Exception as e:  # noqa: BLE001 - lỗi ở bước này không được làm mất bản dịch BabelDOC đã có
        result.figures = {"error": str(e)}
        log(f"   bỏ qua bước chữ trong hình: {e}")
    finally:
        ctx.timing["figures_s"] = round(time.monotonic() - start, 1)


def _figure_step(
    pdf: Path,
    outputs: list[Path],
    page_indexes: list[int] | None,
    state: ProxyState,
    glossary: Path,
    settings: Settings,
    opts: TranslateOptions,  # noqa: PLR0913 - giữ giao diện cho test
    progress: Progress,
    timing: dict,
    result: dict,
    map_rows: dict,
    total_pages: int,
    out_dir: Path,
) -> None:
    """Chữ ký cũ của bước chữ trong hình (test gọi theo vị trí): dựng một `RunContext` mang `result` (dict của người gọi, chép vào một
    `RunResult` rồi chép ngược lại sau bước), `timing` và `map_rows` của người gọi rồi chạy `run`."""
    run_result = RunResult.from_data(result)
    ctx = RunContext(
        run=Run(kind="translate", home=out_dir, result=run_result),
        pdf=pdf,
        name=pdf.stem,
        out_dir=out_dir,
        run_log=out_dir / "run.log",
        settings=settings,
        opts=opts,
        progress=progress,
        source=pdf,
        total_pages=total_pages,
        timing=timing,
        map_rows=map_rows,
        glossary=glossary,
        state=state,
    )
    try:
        run(ctx, outputs, page_indexes)
    finally:
        result.update(result_data(run_result))
