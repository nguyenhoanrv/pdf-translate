"""Nối các bước thành một lần dịch: OCR nếu là scan → lượt 0 (glossary) → proxy soát → pdf2zh_next → PDF mono và song ngữ."""
import json
import shutil
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

from . import resource_path
from .config import Settings
from .glossary import extract_glossary
from .llm import LLM
from .ocr import is_scanned, ocr_pdf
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
    ignore_cache: bool = False
    port: int = 8765
    timeout: int = 600
    extra_args: list[str] = field(default_factory=list)  # tham số thêm chuyển thẳng cho pdf2zh_next


def pdf2zh_executable() -> str:
    for candidate in (Path(sys.executable).parent / "pdf2zh_next", shutil.which("pdf2zh_next")):
        if candidate and Path(candidate).exists():
            return str(candidate)
    raise FileNotFoundError("không tìm thấy pdf2zh_next trong môi trường này")


def run_logged(cmd: list[str], log_file: Path) -> int:
    """Chạy lệnh, in ra màn hình và ghi vào log_file cùng lúc. Trả về mã thoát."""
    with open(log_file, "a", encoding="utf-8") as log:
        log.write("$ " + " ".join(cmd) + "\n")
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
        assert proc.stdout is not None
        for line in proc.stdout:
            sys.stdout.write(line)
            log.write(line)
        return proc.wait()


def translate(pdf: Path, settings: Settings, opts: TranslateOptions, log=print) -> dict:
    start = time.monotonic()
    pdf = pdf.resolve()
    name = pdf.stem
    out_dir = (opts.out_dir or pdf.parent / f"{name}-vi").resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    run_log = out_dir / "run.log"
    llm = LLM(settings.glossary_model, qps=settings.qps, api_base=settings.api_base)  # lượt 0 tự giới hạn tốc độ
    # pdf2zh_next đã giới hạn --qps ở phía nó, proxy không giới hạn thêm (mỗi request cần 2 lần gọi: nháp và soát)
    draft_llm = LLM(settings.model, qps=0, api_base=settings.api_base)
    review_llm = LLM(settings.review_model, qps=0, api_base=settings.api_base)
    pdf2zh_flags: list[str] = []
    result = {"input": str(pdf), "out_dir": str(out_dir)}

    source = pdf
    if opts.ocr == "force" or (opts.ocr == "auto" and is_scanned(pdf)):
        source = out_dir / f"{name}.ocr.pdf"
        log(f"== PDF scan: OCR ({opts.ocr_lang}) -> {source}")
        moved = ocr_pdf(pdf, source, lang=opts.ocr_lang)
        log(f"   lớp chữ đã đưa lên trên ảnh ở {moved} trang")
        pdf2zh_flags += ["--auto-enable-ocr-workaround", "--enhance-compatibility"]
        result["ocr"] = str(source)

    glossary = opts.glossary
    if glossary is None:
        glossary = out_dir / f"{name}.glossary.csv"
        log(f"== Lượt 0: rút và soát bảng thuật ngữ (model: {settings.glossary_model}) -> {glossary}")
        report = extract_glossary(source, glossary, llm, core_csv=opts.core or resource_path("data", "ai-vi.csv"), workers=settings.workers, review=opts.review, log=log)
        result["glossary_report"] = str(glossary.with_suffix(".report.json"))
        result["glossary_usage"] = report["usage"]
    result["glossary"] = str(glossary)

    state = ProxyState(draft_llm, review_llm, review=opts.review, log_path=out_dir / "review.jsonl")
    with Proxy(state, port=opts.port) as proxy:
        if proxy.port != opts.port:
            log(f"   cổng {opts.port} bận, proxy dùng cổng {proxy.port} (cache dịch của BabelDOC sẽ không trúng)")
        log(f"== Dịch bằng pdf2zh_next qua proxy {proxy.base_url} (soát: {'bật' if opts.review else 'tắt'}, model: {settings.model})")
        cmd = [
            pdf2zh_executable(), "--openaicompatible", "--term-openaicompatible", "--lang-in", "en", "--lang-out", "vi",
            "--output", str(out_dir), "--qps", str(int(settings.qps)),
            "--openai-compatible-base-url", proxy.base_url, "--openai-compatible-api-key", "proxy", "--openai-compatible-model", settings.model,
            "--openai-compatible-timeout", str(opts.timeout),
            "--term-openai-compatible-base-url", proxy.base_url, "--term-openai-compatible-api-key", "proxy", "--term-openai-compatible-model", settings.model,
            "--no-auto-extract-glossary", "--glossaries", str(glossary),
            "--custom-system-prompt", resource_path("prompts", "system-vi.txt").read_text(encoding="utf-8"),
            *pdf2zh_flags,
        ]
        if opts.pages:
            cmd += ["--pages", opts.pages]
        if not opts.dual:
            cmd.append("--no-dual")
        if not opts.mono:
            cmd.append("--no-mono")
        if opts.ignore_cache:
            cmd.append("--ignore-cache")
        cmd += [*opts.extra_args, str(source)]
        code = run_logged(cmd, run_log)
        result["proxy_stats"] = dict(state.stats)
    result["usage"] = {"glossary": dict(llm.usage), "draft": dict(draft_llm.usage), "review": dict(review_llm.usage)}
    result["elapsed_s"] = round(time.monotonic() - start)
    if source != pdf:  # pdf2zh_next đặt tên theo file đã OCR: bỏ đuôi .ocr khỏi tên kết quả
        for p in out_dir.glob(f"{source.stem}.vi.*.pdf"):
            p.replace(out_dir / p.name.replace(f"{source.stem}.", f"{name}.", 1))
    result["outputs"] = sorted(str(p) for p in out_dir.glob(f"{name}.vi.*.pdf"))
    (out_dir / "result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    if code != 0 or not result["outputs"]:  # pdf2zh_next thoát mã 0 cả khi dịch hỏng, nên kiểm tra có file ra
        detail = f" ({state.stats['errors']} request tới nhà cung cấp bị lỗi)" if state.stats["errors"] else ""
        raise RuntimeError(f"pdf2zh_next không tạo được PDF{detail}; xem {run_log}")
    total_in = sum(u["prompt_tokens"] for u in result["usage"].values())
    total_out = sum(u["completion_tokens"] for u in result["usage"].values())
    log(f"== Xong sau {result['elapsed_s']} s | proxy: {state.stats} | tokens vào={total_in} ra={total_out}")
    for p in result["outputs"]:
        log(f"   {p}")
    return result
