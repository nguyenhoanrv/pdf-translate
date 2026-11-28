"""Một lần chạy đầy đủ (`_run`): mở log, tạo `result`, gọi các bước theo thứ tự (`translate_steps`), ghi `result.json` và dọn."""

import dataclasses
import json
import logging
import time
from datetime import datetime
from pathlib import Path
from typing import cast

from .. import __version__, book as _book
from ..config import Settings, redact
from ..contracts_io import RunResult, dump_result
from ..events import Progress
from ..llm import LLM
from ..memory import atomic_write_text
from ..runs import Run, usage_of
from .context import MEMORY_TMP, REVIEW_FILE, RunContext, TranslateOptions
from .run_log import close_run_log, open_run_log
from .steps import detect, figures, finalize, glossary, memory, paragraph_map, toc, translate


def previous_ok(result_path: Path) -> bool:
    """result.json hiện có là của một lần dịch thành công (`book.result_ok`) và file kết quả còn đó."""
    try:
        old = json.loads(result_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    outputs = old.get("outputs") if isinstance(old, dict) else None
    return _book.result_ok(old) and isinstance(outputs, list) and any(isinstance(p, str) and Path(p).is_file() for p in outputs)


def prune_review_log(out_dir: Path, run_ids: list[str]) -> None:
    """Chỉ giữ các dòng của `review.jsonl` thuộc `run_ids` (dòng hỏng cũng bỏ). Gọi sau khi lần dịch thường đã ghi result.json tốt:
    trước đó bản dịch cũ vẫn là bản hiện hành nên nhật ký soát của nó phải còn nguyên."""
    path = out_dir / REVIEW_FILE
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return
    keep = set(run_ids)
    kept = []
    for line in text.splitlines():
        try:
            rec = json.loads(line)
        except ValueError:
            continue
        if isinstance(rec, dict) and rec.get("run_id") in keep:
            kept.append(line + "\n")
    atomic_write_text(path, "".join(kept))


def _open_llms(ctx: RunContext) -> None:
    """Ba LLM của lần chạy (lượt 0, nháp, soát) vào `ctx.run.llms`."""
    settings = ctx.settings
    # lượt 0 tự giới hạn tốc độ. Settings.from_env sets review_model and glossary_model (falls back to model)
    llm = LLM(cast(str, settings.glossary_model), qps=settings.qps, api_base=settings.api_base)
    # pdf2zh_next đã giới hạn --qps ở phía nó, proxy không giới hạn thêm (mỗi request cần 2 lần gọi: nháp và soát)
    draft_llm = LLM(settings.model, qps=0, api_base=settings.api_base)
    review_llm = LLM(cast(str, settings.review_model), qps=0, api_base=settings.api_base)
    ctx.run.llms = {"glossary": llm, "draft": draft_llm, "review": review_llm}
    ctx.progress.set_cost_source(ctx.run.cost)  # mọi sự kiện từ đây mang tiền đã tốn của ba LLM này


def translate_steps(ctx: RunContext) -> None:
    """Các bước của một lần dịch, theo thứ tự."""
    ctx.started_at = time.time()  # file IL của lượt lấy bản đồ phải mới hơn mốc này
    _open_llms(ctx)
    counts = detect.count_pages(ctx)
    detect.find_image_pages(ctx, counts)
    force_ocr = detect.read_image_pages(ctx)
    detect.ocr_scan(ctx, force_ocr)
    glossary.run(ctx)
    overrides = memory.run(ctx)
    translate.run(ctx, overrides)
    if ctx.opts.toc and not ctx.image_pages:
        # scan: dựng trang từ PDF đã OCR, nơi có ảnh đã xoay thẳng (--deskew) khớp với lớp chữ và với bản dịch của BabelDOC
        toc.run(
            ctx,
            ctx.source,
            sorted(ctx.out_dir.glob(f"{ctx.source.stem}.vi.*.pdf")),
            ctx.selected,
            ocr=ctx.source if ctx.source != ctx.pdf else None,
        )  # trước khi bỏ đuôi .ocr khỏi tên kết quả
    if (
        ctx.opts.figure_labels and not ctx.image_pages and ctx.source == ctx.pdf
    ):  # PDF scan: trang là ảnh có lớp chữ OCR, không có hình riêng để đọc
        figures.run(ctx, sorted(ctx.out_dir.glob(f"{ctx.name}.vi.*.pdf")), ctx.selected)
    finalize.collect_outputs(ctx)
    records = paragraph_map.run(ctx)
    finalize.run(ctx, records)


def _new_result(pdf: Path, out_dir: Path, settings: Settings, opts: TranslateOptions, run: Run) -> RunResult:
    return RunResult.from_data(
        {
            "version": __version__,
            "status": "error",
            "input": str(pdf),
            "out_dir": str(out_dir),
            "pages": opts.pages,
            "model": settings.model,
            "review_model": settings.review_model if opts.review else None,
            "qps": settings.qps,
            "workers": settings.workers,
            "source_lang": opts.source_lang,
            "run_id": run.run_id,
            "run_ids": [run.run_id],  # dịch thêm và dựng lại nối run_ids của bản cũ lúc commit (book._commit, _rebuild)
        }
    )


def _write_result(result: RunResult, out_dir: Path, start: float) -> None:
    result.elapsed_s = round(time.monotonic() - start)
    result.finished_at = datetime.now().astimezone().isoformat(timespec="seconds")
    target = out_dir / "result.json"
    if result.status != "ok" and previous_ok(target):
        target = out_dir / "last-run.json"  # lần dịch lại hỏng hoặc bị hủy không được che mất bản dịch tốt đã có
    target.write_text(dump_result(result, indent=2), encoding="utf-8")


def _finish(ctx: RunContext, file_handler: logging.FileHandler, saved_level: int) -> None:
    """Phần `finally` của `_run`: tiền đã tốn, phần dở dang, đóng log, ghi result.json, dọn nhật ký soát cũ."""
    log, out_dir, run, result = ctx.progress.log, ctx.out_dir, ctx.run, ctx.result
    (out_dir / MEMORY_TMP).unlink(missing_ok=True)  # bản chép làm việc của bộ nhớ; phần dở dang để chạy lại nằm ở run.resume
    if "usage" not in result and run.llms:  # lần chạy lỗi hay bị hủy vẫn ghi số tiền đã tốn
        result.usage, result.cost_usd = usage_of(run.llms)
    if run.resume is not None:
        try:
            run.resume.save(force=True)
        except OSError as e:
            log(f"   cảnh báo: không ghi được phần dở dang {run.resume.path}: {e}")
    close_run_log(file_handler, saved_level)
    _write_result(result, out_dir, ctx.start)
    if run.kind == "translate" and result.status == "ok":
        # dịch thường xong là bản dịch mới: bỏ nhật ký soát của bản cũ. Lần hỏng hay bị hủy không đụng tới, vì bản cũ vẫn là bản hiện hành
        try:
            prune_review_log(out_dir, result.run_ids or [])
        except OSError as e:  # app đã lọc theo run_ids, dọn không được chỉ để file lớn hơn
            log(f"   cảnh báo: không dọn được nhật ký soát cũ {out_dir / REVIEW_FILE}: {e}")


def _run(pdf: Path, settings: Settings, opts: TranslateOptions, progress: Progress) -> RunResult:
    """Một lần chạy đầy đủ vào `opts.out_dir`; không phát sự kiện `done` (người gọi phát)."""
    from ..bundled_assets import link_babeldoc_assets

    link_babeldoc_assets()  # lõi đóng gói trong app: font và model BabelDOC có sẵn, không tải
    start = time.monotonic()
    pdf = pdf.resolve()
    name = pdf.stem
    out_dir = (opts.out_dir or pdf.parent / f"{name}-vi").resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    run_log = out_dir / "run.log"
    if opts.run is None:
        opts = dataclasses.replace(
            opts, run=Run(kind="translate", home=out_dir, model=settings.model, review_model=settings.review_model if opts.review else None)
        )
    run = opts.run
    assert run is not None
    run.started = True
    result = _new_result(pdf, out_dir, settings, opts, run)
    run.result = result
    file_handler, saved_level = open_run_log(run_log)
    (out_dir / MEMORY_TMP).unlink(missing_ok=True)
    ctx = RunContext(
        run=run,
        pdf=pdf,
        name=name,
        out_dir=out_dir,
        run_log=run_log,
        settings=settings,
        opts=opts,
        progress=progress,
        source=pdf,
        start=start,
    )
    try:
        translate_steps(ctx)
        result.status = "ok"
    except KeyboardInterrupt:
        result.status = "cancelled"
        raise
    except BaseException as e:
        result.error = redact(str(e))
        raise
    finally:
        _finish(ctx, file_handler, saved_level)
    return result
