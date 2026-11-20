"""Nối các bước thành một lần dịch: OCR nếu là scan → lượt 0 (glossary) → proxy soát → pdf2zh_next → PDF mono và song ngữ."""
import asyncio
import json
import logging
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
from .ocr import chars_per_page, is_scanned, ocr_pdf
from .pages import parse_pages
from .review import Proxy, ProxyState


@dataclass
class TranslateOptions:
    out_dir: Path | None = None
    glossary: Path | None = None  # CSV đã có: bỏ qua lượt 0
    core: Path | None = None  # bảng ngành; mặc định data/ai-vi.csv
    review: bool = True
    ocr: str = "auto"  # auto | force | skip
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


async def run_pdf2zh(settings, source: Path, progress: Progress, log) -> dict:
    """Chạy `do_translate_async_stream`, chuyển `progress_update` thành sự kiện tiến độ. Trả về sự kiện `finish`."""
    from pdf2zh_next.high_level import do_translate_async_stream

    label = None
    high = 0.0
    last: tuple | None = None
    async for event in do_translate_async_stream(settings, source):
        kind = event.get("type")
        if kind == "progress_update":
            # overall_progress của BabelDOC có lúc lùi khi sang bước mới (94.9 rồi 90.2): chỉ báo giá trị không giảm
            high = max(high, float(event.get("overall_progress") or 0.0))
            percent = high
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


def _translate(pdf: Path, name: str, out_dir: Path, run_log: Path, settings: Settings, opts: TranslateOptions, progress: Progress, result: dict, start: float) -> None:
    log = progress.log
    llm = LLM(settings.glossary_model, qps=settings.qps, api_base=settings.api_base)  # lượt 0 tự giới hạn tốc độ
    # pdf2zh_next đã giới hạn --qps ở phía nó, proxy không giới hạn thêm (mỗi request cần 2 lần gọi: nháp và soát)
    draft_llm = LLM(settings.model, qps=0, api_base=settings.api_base)
    review_llm = LLM(settings.review_model, qps=0, api_base=settings.api_base)
    pdf2zh_flags: list[str] = []
    result["total_pages"] = len(chars_per_page(pdf))
    timing: dict[str, float] = {}
    result["timing"] = timing

    source = pdf
    if opts.ocr == "force" or (opts.ocr == "auto" and is_scanned(pdf)):
        source = out_dir / f"{name}.ocr.pdf"
        ocr_start = time.monotonic()
        progress.stage("ocr", f"OCR PDF scan ({opts.ocr_lang})")
        log(f"== PDF scan: OCR ({opts.ocr_lang}) -> {source}")
        moved = ocr_pdf(pdf, source, lang=opts.ocr_lang)
        log(f"   lớp chữ đã đưa lên trên ảnh ở {moved} trang")
        pdf2zh_flags += ["--auto-enable-ocr-workaround", "--enhance-compatibility"]
        result["ocr"] = str(source)
        timing["ocr_s"] = round(time.monotonic() - ocr_start, 1)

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
            page_indexes = parse_pages(opts.pages, result["total_pages"])
            report = extract_glossary(source, glossary, llm, core_csv=core_csv, workers=settings.workers, review=opts.review, log=log, progress=progress.callback("glossary"), pages=page_indexes, pages_spec=opts.pages, identity=pdf)
            result["glossary_usage"] = report["usage"]
        timing["glossary_s"] = round(time.monotonic() - glossary_start, 1)
    result["glossary"] = str(glossary)

    translate_start = time.monotonic()
    state = ProxyState(draft_llm, review_llm, review=opts.review, log_path=out_dir / "review.jsonl")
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
            *pdf2zh_flags,
        ]
        if opts.pages:
            args += ["--pages", opts.pages]
        if not opts.dual:
            args.append("--no-dual")
        if not opts.mono:
            args.append("--no-mono")
        if opts.ignore_cache:
            args.append("--ignore-cache")
        args += [*opts.extra_args, str(source)]
        pdf2zh_settings = build_pdf2zh_settings(args)
        handler = _LineHandler(log)  # log của pdf2zh_next ra cùng nơi với log của pipeline (stdout hoặc stderr)
        logging.getLogger().addHandler(handler)
        try:
            asyncio.run(run_pdf2zh(pdf2zh_settings, source, progress, log))
        finally:
            logging.getLogger().removeHandler(handler)
            result["proxy_stats"] = dict(state.stats)
            timing["translate_s"] = round(time.monotonic() - translate_start, 1)
    if opts.toc:
        toc_start = time.monotonic()
        outputs = sorted(out_dir.glob(f"{source.stem}.vi.*.pdf"))  # trước khi bỏ đuôi .ocr khỏi tên kết quả
        if outputs:
            try:  # không phát sự kiện stage riêng: hợp đồng giai đoạn của app là ocr, glossary, translate
                from .tocpage import retouch_contents

                page_indexes = parse_pages(opts.pages, result["total_pages"])
                result["toc"] = retouch_contents(pdf, outputs, page_indexes, state, glossary, resource_path("prompts", "system-vi.txt").read_text(encoding="utf-8"), log, ocr=source if source != pdf else None)
                if result["toc"]["pages"]:
                    log(f"== Mục lục: đã dựng lại trang {', '.join(map(str, result['toc']['pages']))}")
            except Exception as e:  # noqa: BLE001 - lỗi ở bước này không được làm mất bản dịch BabelDOC đã có
                result["toc"] = {"error": str(e)}
                log(f"   bỏ qua bước dựng lại mục lục: {e}")
        timing["toc_s"] = round(time.monotonic() - toc_start, 1)
    result["usage"] = {"glossary": llm.usage_report(), "draft": draft_llm.usage_report(), "review": review_llm.usage_report()}
    costs = [u["cost_usd"] for u in result["usage"].values() if u["calls"]]  # lượt bị bỏ qua không có lời gọi nên không tính
    if any(c is None for c in costs):
        result["cost_usd"] = None
        result["cost_note"] = "có lượt không biết giá (nhà cung cấp không trả tiền và LiteLLM không có bảng giá của model)"
    else:
        result["cost_usd"] = round(sum(costs), 6)
    if source != pdf:  # pdf2zh_next đặt tên theo file đã OCR: bỏ đuôi .ocr khỏi tên kết quả
        for p in out_dir.glob(f"{source.stem}.vi.*.pdf"):
            p.replace(out_dir / p.name.replace(f"{source.stem}.", f"{name}.", 1))
    result["outputs"] = sorted(str(p) for p in out_dir.glob(f"{name}.vi.*.pdf"))
    if not result["outputs"]:  # kiểm tra có file ra, vì glob cả thư mục nên không chỉ dựa vào sự kiện finish
        detail = f" ({state.stats['errors']} request tới nhà cung cấp bị lỗi)" if state.stats["errors"] else ""
        raise RuntimeError(f"pdf2zh_next không tạo được PDF{detail}; xem {run_log}")
    result["elapsed_s"] = round(time.monotonic() - start)
    total_in = sum(u["prompt_tokens"] for u in result["usage"].values())
    total_out = sum(u["completion_tokens"] for u in result["usage"].values())
    cost_text = "" if result["cost_usd"] is None else f" | ≈ {result['cost_usd']:.4f} USD"
    log(f"== Xong sau {result['elapsed_s']} s | proxy: {state.stats} | tokens vào={total_in} ra={total_out}{cost_text}")
    for p in result["outputs"]:
        log(f"   {p}")
