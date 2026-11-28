"""Lối vào của lệnh `translate`: một lần gọi `translate` là một dòng trong `runs.jsonl` và một sự kiện `done`."""

import dataclasses
from pathlib import Path

from .. import book as _book, source_lang as _lang
from ..config import Settings
from ..contracts_io import RunResult
from ..events import Progress
from ..runs import Run
from .context import TranslateOptions
from .orchestrator import _run
from .rebuild import _rebuild


def translate(pdf: Path, settings: Settings, opts: TranslateOptions, progress: Progress | None = None) -> RunResult:
    """Dịch một PDF (hoặc dựng lại nếu `opts.rebuild`, dịch thêm nếu `opts.append`). Luôn ghi `result.json` (kể cả khi lỗi hoặc bị hủy, với
    `status` tương ứng) rồi mới ném lỗi. Mỗi lần gọi ghi đúng một dòng vào `runs.jsonl` (xem runs.py), trước sự kiện `done`."""
    progress = progress or Progress()
    kind = "append" if opts.append else "rebuild" if opts.rebuild else "translate"
    home = opts.out_dir.resolve() if opts.out_dir else None if opts.append else (pdf.resolve().parent / f"{pdf.stem}-vi").resolve()
    opts = dataclasses.replace(opts, source_lang=_resolve_source_lang(pdf.resolve(), home, opts, progress))
    run = Run(
        kind=kind, home=home, model=settings.model, review_model=settings.review_model if opts.review else None, fresh=opts.ignore_cache
    )
    opts = dataclasses.replace(opts, run=run)
    progress.set_cost_source(run.cost)
    status = "error"
    try:
        if opts.append:
            result = _book.run_append(pdf, settings, opts, progress)
        elif opts.rebuild:
            result = _rebuild(pdf, settings, opts, progress)
        else:
            assert home is not None
            _book.check_not_overwriting(
                home, _book.page_count(pdf), opts.pages
            )  # dịch thường không được ghi đè cuốn sách đã dịch nhiều phần
            result = _run(pdf, settings, opts, progress)
        status = "ok"
    except KeyboardInterrupt:
        status = "cancelled"
        raise
    finally:
        try:
            run.write(status)
            if status == "ok" and run.resume is not None:
                run.resume.discard()  # lần chạy xong: phần dở dang không còn cần
        except OSError as e:  # sổ không ghi được không làm hỏng bản dịch đã xong
            progress.log(f"   cảnh báo: không ghi được sổ lần chạy hoặc dọn phần dở dang: {e}")
    progress.done(result)
    return result


def _resolve_source_lang(pdf: Path, home: Path | None, opts: TranslateOptions, progress: Progress) -> str:
    """Ngôn ngữ nguồn của lần chạy: `en` hoặc `ja`. Dựng lại và dịch thêm dùng ngôn ngữ của bản dịch đã có (không dò lại: trang mới toàn chữ
    Latin của một cuốn sách Nhật không được đổi nó thành `en`); chỉ báo lỗi khi cờ truyền rõ khác bản cũ."""
    if opts.rebuild or opts.append:
        old = _book.read_result(home) if home is not None else None
        old_lang = ((old or {}).get("source_lang") or _lang.DEFAULT) if old else None
        if opts.source_lang == "auto" or old_lang is None:
            return old_lang or (_lang.DEFAULT if opts.source_lang == "auto" else opts.source_lang)
        if opts.source_lang != old_lang:
            raise RuntimeError(
                f"bản dịch trong {home} có nguồn {_lang.NAMES[old_lang]}, không "
                f"dịch thêm hay dựng lại bằng --source-lang {opts.source_lang} được"
            )
        return old_lang
    lang, how = _lang.resolve(opts.source_lang, pdf, opts.pages, opts.ocr, progress.log)
    progress.log(f"== Ngôn ngữ nguồn: {_lang.NAMES[lang]} ({how})")
    return lang
