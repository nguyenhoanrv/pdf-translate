"""Bước dịch: pdf2zh_next (BabelDOC) qua proxy soát cho trang có chữ, vẽ lại cho trang ảnh."""

import asyncio
import logging
import secrets
import shutil
import sys
import time
from dataclasses import dataclass
from pathlib import Path

from ... import edits, source_lang as _lang
from ...config import Settings
from ...events import Progress, cancel_requested
from ...glossary import glossary_terms, reference_region
from ...review import Proxy, ProxyState
from ..context import REVIEW_FILE, RunContext, TranslateOptions
from ..run_log import _LineHandler
from . import figures, toc


def babeldoc_cache_dir() -> Path:
    """Thư mục `working/` mà BabelDOC dùng khi bật debug (cố định theo tên file vào)."""
    return Path.home() / ".cache" / "babeldoc" / "working"


def build_pdf2zh_settings(args: list[str]):
    """Dựng `SettingsModel` của pdf2zh_next từ đúng danh sách tham số mà executable `pdf2zh_next` nhận.

    Dùng `ConfigManager().initialize_config()` (đường mà CLI của pdf2zh_next tự đi) thay vì dựng SettingsModel
    bằng tay: giá trị mặc định, kiểm tra hợp lệ và tên cờ đều giống hệt khi chạy executable, nên chỉ phụ thuộc
    vào giao diện dòng lệnh đã công bố chứ không phụ thuộc cấu trúc nội bộ của các nhóm cài đặt.
    """
    from pdf2zh_next.config import ConfigManager

    saved = sys.argv
    sys.argv = ["pdf2zh_next", *args]
    try:
        return ConfigManager().initialize_config()
    finally:
        sys.argv = saved


async def run_pdf2zh(settings, source: Path, progress: Progress, log, base: float = 0.0, span: float = 100.0) -> dict:
    """Chạy `do_translate_async_stream`, chuyển `progress_update` thành sự kiện tiến độ. Trả về sự kiện `finish`.

    `base` và `span` đặt đoạn [base, base + span] của thanh tiến độ giai đoạn translate cho lượt này (tài liệu trộn trang ảnh và trang
    chữ)."""
    from pdf2zh_next.high_level import do_translate_async_stream

    label = None
    high = 0.0
    last: tuple | None = None
    async for event in do_translate_async_stream(settings, source):
        kind = event.get("type")
        if kind == "progress_update":
            # overall_progress của BabelDOC có lúc lùi khi sang bước mới (94.9 rồi 90.2): chỉ báo giá trị không giảm
            high = max(high, float(event.get("overall_progress") or 0.0))
            percent = base + span * high / 100.0
            stage_name = str(event.get("stage") or "")
            current, total = event.get("stage_current"), event.get("stage_total")
            if (stage_name, percent, current, total) != last:
                last = (stage_name, percent, current, total)
                progress.progress("translate", percent, current, total, stage_name)
            if stage_name != label:  # chế độ thường: một dòng mỗi khi sang bước mới, thay cho thanh rich của pdf2zh_next
                label = stage_name
                log(f"   [{percent:3.0f}%] {stage_name}")
        elif kind == "finish":
            return event
        elif kind == "error":
            raise RuntimeError(f"pdf2zh_next báo lỗi: {event.get('error', 'không rõ')}")
    if cancel_requested.is_set():  # luồng sự kiện của pdf2zh_next nuốt KeyboardInterrupt và kết thúc êm
        raise KeyboardInterrupt
    raise RuntimeError("pdf2zh_next kết thúc mà không trả kết quả")


@dataclass
class BabeldocPass:
    """Một lượt pdf2zh_next: PDF vào, thư mục ra và phần thanh tiến độ của lượt; `settings`, `opts` và `progress` truyền riêng."""

    source: Path
    out_dir: Path
    flags: list[str]
    pages: str | None
    dual: bool = True
    mono: bool = True
    base: float = 0.0
    span: float = 100.0


def babeldoc_run(
    job: BabeldocPass, settings: Settings, opts: TranslateOptions, glossary: Path, state: ProxyState, progress: Progress
) -> None:
    """Dịch `job.source` bằng pdf2zh_next qua proxy soát; kết quả nằm trong `job.out_dir` theo tên `<source>.vi.mono.pdf` và `.dual.pdf`."""
    log = progress.log
    with Proxy(state, port=opts.port) as proxy:
        if proxy.port != opts.port:
            log(f"   cổng {opts.port} bận, proxy dùng cổng {proxy.port} (cache dịch của BabelDOC sẽ không trúng)")
        progress.stage("translate", "Dịch và dựng lại PDF")
        log(f"== Dịch bằng pdf2zh_next qua proxy {proxy.base_url} (soát: {'bật' if opts.review else 'tắt'}, model: {settings.model})")
        args = [
            "--openaicompatible",
            "--term-openaicompatible",
            "--lang-in",
            opts.source_lang,
            "--lang-out",
            "vi",
            "--output",
            str(job.out_dir),
            "--qps",
            str(int(settings.qps)),
            "--openai-compatible-base-url",
            proxy.base_url,
            "--openai-compatible-api-key",
            state.token or "proxy",
            "--openai-compatible-model",
            settings.model,
            "--openai-compatible-timeout",
            str(opts.timeout),
            "--term-openai-compatible-base-url",
            proxy.base_url,
            "--term-openai-compatible-api-key",
            state.token or "proxy",
            "--term-openai-compatible-model",
            settings.model,
            "--no-auto-extract-glossary",
            "--glossaries",
            str(glossary),
            "--custom-system-prompt",
            _lang.system_prompt(opts.source_lang),
            *job.flags,
        ]
        if opts.source_lang == "ja":
            args += [
                "--min-text-length",
                "1",
            ]  # mặc định 5 ký tự bỏ qua tiêu đề ngắn của tiếng Nhật (概要, はじめに); spike: bản dịch tiêu đề 2 chữ vẫn ổn
        if job.pages:
            args += ["--pages", job.pages]
        if not job.dual:
            args.append("--no-dual")
        if not job.mono:
            args.append("--no-mono")
        if opts.ignore_cache or opts.bypass_cache:
            args.append("--ignore-cache")
        args += [*opts.extra_args, str(job.source)]
        pdf2zh_settings = build_pdf2zh_settings(args)
        handler = _LineHandler(log)  # log của pdf2zh_next ra cùng nơi với log của pipeline (stdout hoặc stderr)
        logging.getLogger().addHandler(handler)
        try:
            asyncio.run(run_pdf2zh(pdf2zh_settings, job.source, progress, log, job.base, job.span))
        finally:
            logging.getLogger().removeHandler(handler)


def _overlay_base(ctx: RunContext, share: float) -> Path | None:
    """Trang có chữ (nếu có) của tài liệu trộn đi BabelDOC trước; trả về PDF nền mà các trang ảnh được vẽ lên (None khi toàn trang ảnh)."""
    from ...imagepage import pages_spec

    if not ctx.text_pages:
        return None
    assert ctx.glossary is not None and ctx.state is not None
    log = ctx.progress.log
    mono_path = ctx.out_dir / f"{ctx.name}.vi.mono.pdf"
    log(
        f"== {len(ctx.text_pages)} trang có chữ đi đường BabelDOC (trang "
        f"{pages_spec(ctx.text_pages)}), {len(ctx.image_pages)} trang ảnh vẽ lại sau"
    )
    # BabelDOC làm nền (cả mono, bỏ bản song ngữ của nó: bản song ngữ dựng lại từ PDF gốc và kết quả cuối)
    babeldoc_run(
        BabeldocPass(ctx.pdf, ctx.out_dir, [], pages_spec(ctx.text_pages), dual=False, mono=True, base=0.0, span=100.0 * share),
        ctx.settings,
        ctx.opts,
        ctx.glossary,
        ctx.state,
        ctx.progress,
    )
    base_pdf = ctx.out_dir / f"{ctx.name}.babeldoc-base.pdf"
    shutil.move(str(mono_path), str(base_pdf))
    try:
        if ctx.opts.toc:
            toc.run(ctx, ctx.pdf, [base_pdf], ctx.text_pages)
        if ctx.opts.figure_labels:
            figures.run(ctx, [base_pdf], ctx.text_pages)
    except BaseException:  # hủy giữa chừng: giữ kết quả BabelDOC đã tốn tiền, đặt về tên mono
        base_pdf.replace(mono_path)
        raise
    return base_pdf


def overlay(ctx: RunContext) -> None:
    """Dịch và vẽ lại các trang ảnh; trang có chữ (nếu có) đi BabelDOC trước rồi các trang ảnh được vẽ lên kết quả đó."""
    from ...imagepage import translate_and_render
    from ...imagepage.render import OverlayWriter
    from ...imagepage.translate import PageTranslator

    assert ctx.glossary is not None and ctx.state is not None
    log, opts, settings, state, out_dir, result = ctx.progress.log, ctx.opts, ctx.settings, ctx.state, ctx.out_dir, ctx.result
    mono_path, dual_path = out_dir / f"{ctx.name}.vi.mono.pdf", out_dir / f"{ctx.name}.vi.dual.pdf"
    share = len(ctx.text_pages) / (len(ctx.text_pages) + len(ctx.image_pages))  # phần thanh tiến độ dành cho trang có chữ
    base_pdf = _overlay_base(ctx, share)
    if not ctx.text_pages:  # có trang chữ thì giai đoạn translate đã được báo ở bước BabelDOC
        ctx.progress.stage("translate", "Dịch và vẽ lại trang ảnh")
    log(f"== Dịch {len(ctx.image_pages)} trang ảnh rồi vẽ lại (soát: {'bật' if opts.review else 'tắt'}, model: {settings.model})")
    # đường này gọi LLM trực tiếp (không qua pdf2zh_next vốn tự giới hạn --qps): giới hạn tốc độ ở đây, và giữ vài trang cùng lúc để bộ nhớ
    # không phình
    for llm in (state.llm, state.review_llm):
        llm.min_interval = 1.0 / settings.qps if settings.qps > 0 else 0.0
    parallel = max(1, min(int(settings.qps), 4))
    translator = PageTranslator(
        state,
        ctx.glossary,
        cache_path=out_dir / "imagepage-cache.json",
        ignore_cache=opts.ignore_cache or opts.bypass_cache,
        parallel=parallel,
        log=log,
        source_lang=opts.source_lang,
    )
    writer = OverlayWriter(ctx.pdf, base_pdf)
    ok = False
    try:
        report = translate_and_render(
            ctx.pdf,
            ctx.image_pages,
            ctx.lines,
            translator,
            writer,
            ctx.total_pages,
            parallel=parallel,
            out_dir=out_dir,
            progress=lambda done, total: ctx.progress.progress(
                "translate", 100.0 * share + (100.0 - 100.0 * share) * done / total, done, total
            ),
        )
        writer.save(mono_path if opts.mono else None, dual_path if opts.dual else None)
        ok = True
    finally:
        writer.close()
        if base_pdf is not None:
            if ok:
                base_pdf.unlink(missing_ok=True)
            else:  # lỗi hoặc hủy giữa chừng: giữ kết quả BabelDOC đã tốn tiền, đặt về tên mono
                base_pdf.replace(mono_path)
    ctx.timing["render_s"] = report["render_s"]
    ctx.map_rows["image"] = report.pop("blocks", [])
    result.layout_warnings = report["warnings"]
    if report["untranslated"]:
        result.image_untranslated = report["untranslated"]
    result.image_unchanged = report["unchanged"]
    for w in report["warnings"]:
        log(f"   cảnh báo bố cục: trang {w['page']}, {w['type']}: {w['text']!r}")
    if report["unchanged"]:
        log(f"   {len(report['unchanged'])} khối còn nguyên văn nguồn (tên riêng hoặc ký hiệu), xem image_unchanged trong result.json")


def run(ctx: RunContext, overrides: dict[str, str]) -> None:
    """Dựng proxy soát (`ctx.state`) rồi dịch: vẽ lại nếu có trang ảnh, không thì một lượt BabelDOC. `proxy_stats` được ghi kể cả khi
    lỗi."""
    assert ctx.glossary is not None and ctx.memory is not None
    opts, out_dir, result, run_ = ctx.opts, ctx.out_dir, ctx.result, ctx.run
    translate_start = time.monotonic()
    ja = opts.source_lang == "ja"
    state = ProxyState(
        run_.llms["draft"],
        run_.llms["review"],
        review=opts.review,
        log_path=out_dir / REVIEW_FILE,
        memory=ctx.memory,
        overrides=overrides,
        replay=ctx.use_memory,
        token=secrets.token_hex(16),
        resume=run_.resume,
        run_id=run_.run_id,
        source_lang=opts.source_lang,
        glossary_terms=glossary_terms(ctx.glossary) if ja else None,
        reference_region=reference_region(ctx.source) if ja else None,
    )
    ctx.state = state
    try:
        if ctx.image_pages:
            overlay(ctx)
        else:
            babeldoc_run(
                BabeldocPass(ctx.source, out_dir, ctx.flags, opts.pages, opts.dual, opts.mono),
                ctx.settings,
                opts,
                ctx.glossary,
                state,
                ctx.progress,
            )
    finally:
        result.proxy_stats = dict(state.stats)
        if state.rejected:  # chốt chặn của proxy từ chối bản sửa: ghi kèm lý do, đoạn đó dùng bản dịch của máy
            known = {r["id"] for r in result.override_rejected or []}
            ids = edits.ids_by_key(out_dir)
            result.override_rejected = (result.override_rejected or []) + [
                {"id": ids.get(k, k), "reason": v} for k, v in state.rejected.items() if ids.get(k, k) not in known
            ]
        ctx.timing["translate_s"] = round(time.monotonic() - translate_start, 1)
        state.close()
