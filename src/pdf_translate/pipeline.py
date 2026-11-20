"""Nối các bước thành một lần dịch: đọc chữ trang ảnh (Vision, hoặc OCR nếu là scan) → lượt 0 (glossary) → dịch bằng proxy soát (pdf2zh_next cho trang có chữ, vẽ lại cho trang ảnh) → PDF mono và song ngữ."""
import asyncio
import json
import logging
import shutil
import sys
import time
from datetime import datetime
from dataclasses import dataclass, field
from pathlib import Path

from . import __version__, resource_path
from .config import Settings
from .events import Progress, cancel_requested
from .glossary import extract_glossary, fingerprint, reusable_glossary
from .llm import LLM
from .ocr import MIN_CHARS_PER_PAGE, chars_per_page, is_scanned, ocr_pdf
from .pages import parse_pages
from .review import Proxy, ProxyState


@dataclass
class TranslateOptions:
    out_dir: Path | None = None
    glossary: Path | None = None  # CSV đã có: bỏ qua lượt 0
    core: Path | None = None  # bảng ngành; mặc định data/ai-vi.csv
    review: bool = True
    ocr: str = "auto"  # auto | force | skip
    image_mode: str = "auto"  # auto | overlay | babeldoc: trang chỉ có ảnh vẽ lại bằng Apple Vision (overlay) hay đi đường BabelDOC cũ
    ocr_lang: str = "eng"
    pages: str | None = None
    dual: bool = True
    mono: bool = True
    toc: bool = True  # dựng lại trang mục lục theo cột của trang gốc (chỉ PDF có lớp chữ)
    ignore_cache: bool = False
    port: int = 8765
    timeout: int = 600
    extra_args: list[str] = field(default_factory=list)  # tham số thêm chuyển thẳng cho pdf2zh_next


NOISY_LOGGERS = ("httpx", "httpcore", "openai", "http11", "asyncio", "pdfminer", "peewee")


class _LineHandler(logging.Handler):
    """Chuyển bản ghi log của pdf2zh_next thành một dòng văn bản gửi cho `emit_line`."""

    def __init__(self, emit_line):
        super().__init__(logging.INFO)
        self.emit_line = emit_line
        self.setFormatter(logging.Formatter("%(message)s"))  # bản ghi từ tiến trình con đã mang sẵn "LEVEL:tên:" trong message

    def emit(self, record: logging.LogRecord) -> None:
        try:
            self.emit_line(self.format(record))
        except Exception:
            self.handleError(record)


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

    `base` và `span` đặt đoạn [base, base + span] của thanh tiến độ giai đoạn translate cho lượt này (tài liệu trộn trang ảnh và trang chữ)."""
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


def previous_ok(result_path: Path) -> bool:
    """result.json hiện có là của một lần dịch thành công (kể cả bản cũ chưa có `status`) và file kết quả còn đó."""
    try:
        old = json.loads(result_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return old.get("status", "ok") == "ok" and any(Path(p).is_file() for p in old.get("outputs", []))


def translate(pdf: Path, settings: Settings, opts: TranslateOptions, progress: Progress | None = None) -> dict:
    """Dịch một PDF. Luôn ghi `result.json` (kể cả khi lỗi hoặc bị hủy, với `status` tương ứng) rồi mới ném lỗi."""
    progress = progress or Progress()
    log = progress.log
    start = time.monotonic()
    pdf = pdf.resolve()
    name = pdf.stem
    out_dir = (opts.out_dir or pdf.parent / f"{name}-vi").resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    run_log = out_dir / "run.log"
    result: dict = {
        "version": __version__, "status": "error", "input": str(pdf), "out_dir": str(out_dir), "pages": opts.pages,
        "model": settings.model, "review_model": settings.review_model if opts.review else None,
        "qps": settings.qps, "workers": settings.workers,
    }

    def write_result() -> None:
        result["elapsed_s"] = round(time.monotonic() - start)
        result["finished_at"] = datetime.now().astimezone().isoformat(timespec="seconds")
        target = out_dir / "result.json"
        if result["status"] != "ok" and previous_ok(target):
            target = out_dir / "last-run.json"  # lần dịch lại hỏng hoặc bị hủy không được che mất bản dịch tốt đã có
        target.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    file_handler = logging.FileHandler(run_log, mode="a", encoding="utf-8")
    file_handler.setFormatter(logging.Formatter("%(asctime)s %(message)s"))
    root = logging.getLogger()
    saved_level = root.level
    root.setLevel(logging.INFO)
    root.addHandler(file_handler)
    for noisy in NOISY_LOGGERS:
        logging.getLogger(noisy).setLevel(logging.WARNING)
    try:
        _translate(pdf, name, out_dir, run_log, settings, opts, progress, result, start)
        result["status"] = "ok"
    except KeyboardInterrupt:
        result["status"] = "cancelled"
        raise
    except BaseException as e:
        result["error"] = str(e)
        raise
    finally:
        root.removeHandler(file_handler)
        root.setLevel(saved_level)
        file_handler.close()
        write_result()
    progress.done(result)
    return result


def _glossary_step(pdf: Path, source: Path, name: str, out_dir: Path, settings: Settings, opts: TranslateOptions, progress: Progress, result: dict, timing: dict, llm: LLM, total_pages: int) -> Path:
    """Lượt 0: dùng bảng thuật ngữ có sẵn, dùng lại bản cũ, hoặc rút và soát từ `source` (PDF có lớp chữ). Trả về đường dẫn CSV."""
    log = progress.log
    glossary = opts.glossary
    if glossary is None:
        glossary = out_dir / f"{name}.glossary.csv"
        glossary_start = time.monotonic()
        core_csv = opts.core or resource_path("data", "ai-vi.csv")
        expected = fingerprint(pdf, opts.pages, core_csv, settings.glossary_model, opts.review)
        result["glossary_report"] = str(glossary.with_suffix(".report.json"))
        if not opts.ignore_cache and reusable_glossary(glossary, expected):
            log(f"== Lượt 0: dùng lại bảng thuật ngữ {glossary} (cùng PDF, trang, bảng ngành, model và phiên bản)")
            result["glossary_reused"] = True
        else:
            progress.stage("glossary", "Rút và soát bảng thuật ngữ")
            log(f"== Lượt 0: rút và soát bảng thuật ngữ (model: {settings.glossary_model}) -> {glossary}")
            page_indexes = parse_pages(opts.pages, total_pages)
            report = extract_glossary(source, glossary, llm, core_csv=core_csv, workers=settings.workers, review=opts.review, log=log, progress=progress.callback("glossary"), pages=page_indexes, pages_spec=opts.pages, identity=pdf)
            result["glossary_usage"] = report["usage"]
        timing["glossary_s"] = round(time.monotonic() - glossary_start, 1)
    result["glossary"] = str(glossary)
    return glossary


def _babeldoc_run(source: Path, out_dir: Path, settings: Settings, opts: TranslateOptions, glossary: Path, state: ProxyState, progress: Progress, flags: list[str], pages: str | None, dual: bool, mono: bool, base: float = 0.0, span: float = 100.0) -> None:
    """Dịch `source` bằng pdf2zh_next qua proxy soát; kết quả nằm trong `out_dir` theo tên `<source>.vi.mono.pdf` và `.dual.pdf`."""
    log = progress.log
    with Proxy(state, port=opts.port) as proxy:
        if proxy.port != opts.port:
            log(f"   cổng {opts.port} bận, proxy dùng cổng {proxy.port} (cache dịch của BabelDOC sẽ không trúng)")
        progress.stage("translate", "Dịch và dựng lại PDF")
        log(f"== Dịch bằng pdf2zh_next qua proxy {proxy.base_url} (soát: {'bật' if opts.review else 'tắt'}, model: {settings.model})")
        args = [
            "--openaicompatible", "--term-openaicompatible", "--lang-in", "en", "--lang-out", "vi",
            "--output", str(out_dir), "--qps", str(int(settings.qps)),
            "--openai-compatible-base-url", proxy.base_url, "--openai-compatible-api-key", "proxy", "--openai-compatible-model", settings.model,
            "--openai-compatible-timeout", str(opts.timeout),
            "--term-openai-compatible-base-url", proxy.base_url, "--term-openai-compatible-api-key", "proxy", "--term-openai-compatible-model", settings.model,
            "--no-auto-extract-glossary", "--glossaries", str(glossary),
            "--custom-system-prompt", resource_path("prompts", "system-vi.txt").read_text(encoding="utf-8"),
            *flags,
        ]
        if pages:
            args += ["--pages", pages]
        if not dual:
            args.append("--no-dual")
        if not mono:
            args.append("--no-mono")
        if opts.ignore_cache:
            args.append("--ignore-cache")
        args += [*opts.extra_args, str(source)]
        pdf2zh_settings = build_pdf2zh_settings(args)
        handler = _LineHandler(log)  # log của pdf2zh_next ra cùng nơi với log của pipeline (stdout hoặc stderr)
        logging.getLogger().addHandler(handler)
        try:
            asyncio.run(run_pdf2zh(pdf2zh_settings, source, progress, log, base, span))
        finally:
            logging.getLogger().removeHandler(handler)


def _toc_step(pdf: Path, outputs: list[Path], page_indexes: list[int] | None, state: ProxyState, glossary: Path, progress: Progress, timing: dict, result: dict, ocr: Path | None = None) -> None:
    """Dựng lại trang mục lục theo cột của trang gốc trong `outputs` (PDF mono hoặc song ngữ của BabelDOC); lỗi không làm mất bản dịch đã có."""
    log = progress.log
    toc_start = time.monotonic()
    if outputs:
        try:  # không phát sự kiện stage riêng: hợp đồng giai đoạn của app là ocr, glossary, translate
            from .tocpage import retouch_contents

            result["toc"] = retouch_contents(pdf, outputs, page_indexes, state, glossary, resource_path("prompts", "system-vi.txt").read_text(encoding="utf-8"), log, ocr)
            if result["toc"]["pages"]:
                log(f"== Mục lục: đã dựng lại trang {', '.join(map(str, result['toc']['pages']))}")
        except Exception as e:  # noqa: BLE001 - lỗi ở bước này không được làm mất bản dịch BabelDOC đã có
            result["toc"] = {"error": str(e)}
            log(f"   bỏ qua bước dựng lại mục lục: {e}")
    timing["toc_s"] = round(time.monotonic() - toc_start, 1)


def _overlay_step(pdf: Path, name: str, out_dir: Path, settings: Settings, opts: TranslateOptions, progress: Progress, result: dict, timing: dict, glossary: Path, state: ProxyState,
                  image_pages: list[int], lines: dict, text_pages: list[int], total_pages: int) -> None:
    """Dịch và vẽ lại các trang ảnh; trang có chữ (nếu có) đi BabelDOC trước rồi các trang ảnh được vẽ lên kết quả đó."""
    from .imagepage import pages_spec, translate_and_render
    from .imagepage.render import OverlayWriter
    from .imagepage.translate import PageTranslator

    log = progress.log
    mono_path, dual_path = out_dir / f"{name}.vi.mono.pdf", out_dir / f"{name}.vi.dual.pdf"
    share = len(text_pages) / (len(text_pages) + len(image_pages))  # phần thanh tiến độ dành cho trang có chữ
    base_pdf: Path | None = None
    if text_pages:
        log(f"== {len(text_pages)} trang có chữ đi đường BabelDOC (trang {pages_spec(text_pages)}), {len(image_pages)} trang ảnh vẽ lại sau")
        # BabelDOC làm nền (cả mono, bỏ bản song ngữ của nó: bản song ngữ dựng lại từ PDF gốc và kết quả cuối)
        _babeldoc_run(pdf, out_dir, settings, opts, glossary, state, progress, [], pages_spec(text_pages), dual=False, mono=True, base=0.0, span=100.0 * share)
        base_pdf = out_dir / f"{name}.babeldoc-base.pdf"
        shutil.move(str(mono_path), str(base_pdf))
        if opts.toc:
            _toc_step(pdf, [base_pdf], text_pages, state, glossary, progress, timing, result)
    if not text_pages:  # có trang chữ thì giai đoạn translate đã được báo ở bước BabelDOC
        progress.stage("translate", "Dịch và vẽ lại trang ảnh")
    log(f"== Dịch {len(image_pages)} trang ảnh rồi vẽ lại (soát: {'bật' if opts.review else 'tắt'}, model: {settings.model})")
    # đường này gọi LLM trực tiếp (không qua pdf2zh_next vốn tự giới hạn --qps): giới hạn tốc độ ở đây, và giữ vài trang cùng lúc để bộ nhớ không phình
    for llm in (state.llm, state.review_llm):
        llm.min_interval = 1.0 / settings.qps if settings.qps > 0 else 0.0
    parallel = max(1, min(int(settings.qps), 4))
    translator = PageTranslator(state, glossary, cache_path=out_dir / "imagepage-cache.json", ignore_cache=opts.ignore_cache, parallel=parallel, log=log)
    writer = OverlayWriter(pdf, base_pdf)
    ok = False
    try:
        report = translate_and_render(pdf, image_pages, lines, translator, writer, total_pages, parallel=parallel, out_dir=out_dir,
                                      progress=lambda done, total: progress.progress("translate", 100.0 * share + (100.0 - 100.0 * share) * done / total, done, total))
        writer.save(mono_path if opts.mono else None, dual_path if opts.dual else None)
        ok = True
    finally:
        writer.close()
        if base_pdf is not None:
            if ok:
                base_pdf.unlink(missing_ok=True)
            else:  # lỗi hoặc hủy giữa chừng: giữ kết quả BabelDOC đã tốn tiền, đặt về tên mono
                base_pdf.replace(mono_path)
    timing["render_s"] = report["render_s"]
    result["layout_warnings"] = report["warnings"]
    if report["untranslated"]:
        result["image_untranslated"] = report["untranslated"]
    result["image_unchanged"] = report["unchanged"]
    for w in report["warnings"]:
        log(f"   cảnh báo bố cục: trang {w['page']}, {w['type']}: {w['text']!r}")
    if report["unchanged"]:
        log(f"   {len(report['unchanged'])} khối còn nguyên văn nguồn (tên riêng hoặc ký hiệu), xem image_unchanged trong result.json")


def _translate(pdf: Path, name: str, out_dir: Path, run_log: Path, settings: Settings, opts: TranslateOptions, progress: Progress, result: dict, start: float) -> None:
    log = progress.log
    llm = LLM(settings.glossary_model, qps=settings.qps, api_base=settings.api_base)  # lượt 0 tự giới hạn tốc độ
    # pdf2zh_next đã giới hạn --qps ở phía nó, proxy không giới hạn thêm (mỗi request cần 2 lần gọi: nháp và soát)
    draft_llm = LLM(settings.model, qps=0, api_base=settings.api_base)
    review_llm = LLM(settings.review_model, qps=0, api_base=settings.api_base)
    pdf2zh_flags: list[str] = []
    counts = chars_per_page(pdf)
    total_pages = len(counts)
    result["total_pages"] = total_pages
    result["image_mode"] = opts.image_mode
    timing: dict[str, float] = {}
    result["timing"] = timing

    # trang chỉ có ảnh đi đường vẽ lại; chỉ tài liệu có trang ít chữ mới phải xét (tài liệu toàn trang có chữ đi thẳng đường cũ)
    image_pages: list[int] = []
    selected = parse_pages(opts.pages, total_pages)
    if opts.image_mode != "babeldoc" and opts.ocr != "force" and any(c < MIN_CHARS_PER_PAGE for c in counts):
        from .imagepage import detect_pages

        image_pages = detect_pages(pdf, list(range(total_pages)) if selected is None else selected, counts, opts.image_mode)
    elif opts.image_mode == "overlay":
        raise RuntimeError("--image-mode overlay: PDF này không có trang chỉ có ảnh (hoặc đang dùng --ocr force)")
    if opts.image_mode == "overlay" and not image_pages:
        raise RuntimeError("--image-mode overlay: các trang được chọn đều có lớp chữ, không có trang chỉ có ảnh để vẽ lại")

    source = pdf
    lines: dict = {}
    force_ocr = False
    if image_pages:
        from .imagepage import read_lines, vision_available  # noqa: F401
        from .imagepage.vision import write_text_layer_pdf

        text_pages = [p for p in (range(total_pages) if selected is None else selected) if p not in set(image_pages)]
        result["image_pages"] = [p + 1 for p in image_pages]
        vision_start = time.monotonic()
        progress.stage("ocr", "Đọc chữ trong ảnh bằng Apple Vision")
        log(f"== {len(image_pages)} trang chỉ có ảnh: đọc chữ bằng Apple Vision")
        lines, dense = read_lines(pdf, image_pages, progress.callback("ocr"))
        timing["vision_s"] = round(time.monotonic() - vision_start, 1)
        if opts.image_mode == "auto" and len(dense) * 2 >= len(image_pages):
            # scan sách hoặc bài báo (chữ nhỏ dày đặc, công thức): đường BabelDOC bố cục tốt hơn đường vẽ lại, xem plans/reports/eval-261120-trang-anh-ve-lai-chu.md
            log(f"== {len(dense)}/{len(image_pages)} trang ảnh là trang tài liệu dày chữ: dùng đường OCR + BabelDOC (ép vẽ lại bằng --image-mode overlay)")
            image_pages, lines = [], {}
            force_ocr = True  # trang ảnh không có lớp chữ: BabelDOC cần OCR dù tài liệu chưa đủ 80% trang ảnh để được coi là scan
            result.pop("image_pages", None)
        if image_pages and opts.glossary is None:  # lượt 0 đọc chữ từ PDF: dựng bản có lớp chữ ẩn của Vision trên các trang ảnh
            source = out_dir / f"{name}.vision.pdf"
            write_text_layer_pdf(pdf, lines, source)
            result["vision_layer"] = str(source)
    if not image_pages and (opts.ocr == "force" or force_ocr or (opts.ocr == "auto" and is_scanned(pdf))):
        source = out_dir / f"{name}.ocr.pdf"
        ocr_start = time.monotonic()
        progress.stage("ocr", f"OCR PDF scan ({opts.ocr_lang})")
        log(f"== PDF scan: OCR ({opts.ocr_lang}) -> {source}")
        moved = ocr_pdf(pdf, source, lang=opts.ocr_lang)
        log(f"   lớp chữ đã đưa lên trên ảnh ở {moved} trang")
        pdf2zh_flags += ["--auto-enable-ocr-workaround", "--enhance-compatibility"]
        result["ocr"] = str(source)
        timing["ocr_s"] = round(time.monotonic() - ocr_start, 1)

    glossary = _glossary_step(pdf, source, name, out_dir, settings, opts, progress, result, timing, llm, total_pages)

    translate_start = time.monotonic()
    state = ProxyState(draft_llm, review_llm, review=opts.review, log_path=out_dir / "review.jsonl")
    try:
        if image_pages:
            _overlay_step(pdf, name, out_dir, settings, opts, progress, result, timing, glossary, state, image_pages, lines, text_pages, total_pages)
        else:
            _babeldoc_run(source, out_dir, settings, opts, glossary, state, progress, pdf2zh_flags, opts.pages, opts.dual, opts.mono)
    finally:
        result["proxy_stats"] = dict(state.stats)
        timing["translate_s"] = round(time.monotonic() - translate_start, 1)
        state.close()
    if opts.toc and not image_pages:
        _toc_step(pdf, sorted(out_dir.glob(f"{source.stem}.vi.*.pdf")), selected, state, glossary, progress, timing, result, ocr=source if source != pdf else None)  # trước khi bỏ đuôi .ocr khỏi tên kết quả
    result["usage"] = {"glossary": llm.usage_report(), "draft": draft_llm.usage_report(), "review": review_llm.usage_report()}
    costs = [u["cost_usd"] for u in result["usage"].values() if u["calls"]]  # lượt bị bỏ qua không có lời gọi nên không tính
    if any(c is None for c in costs):
        result["cost_usd"] = None
        result["cost_note"] = "có lượt không biết giá (nhà cung cấp không trả tiền và LiteLLM không có bảng giá của model)"
    else:
        result["cost_usd"] = round(sum(costs), 6)
    if source != pdf and result.get("ocr"):  # pdf2zh_next đặt tên theo file đã OCR: bỏ đuôi .ocr khỏi tên kết quả
        for p in out_dir.glob(f"{source.stem}.vi.*.pdf"):
            p.replace(out_dir / p.name.replace(f"{source.stem}.", f"{name}.", 1))
    result["outputs"] = sorted(str(p) for p in out_dir.glob(f"{name}.vi.*.pdf"))
    if not result["outputs"]:  # kiểm tra có file ra, vì glob cả thư mục nên không chỉ dựa vào sự kiện finish
        detail = f" ({state.stats['errors']} request tới nhà cung cấp bị lỗi)" if state.stats["errors"] else ""
        raise RuntimeError(f"{'không' if image_pages else 'pdf2zh_next không'} tạo được PDF{detail}; xem {run_log}")
    result["elapsed_s"] = round(time.monotonic() - start)
    total_in = sum(u["prompt_tokens"] for u in result["usage"].values())
    total_out = sum(u["completion_tokens"] for u in result["usage"].values())
    cost_text = "" if result["cost_usd"] is None else f" | ≈ {result['cost_usd']:.4f} USD"
    log(f"== Xong sau {result['elapsed_s']} s | proxy: {state.stats} | tokens vào={total_in} ra={total_out}{cost_text}")
    for p in result["outputs"]:
        log(f"   {p}")
