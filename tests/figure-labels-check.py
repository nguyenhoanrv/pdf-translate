"""Kiểm bước dịch chữ trong hình dạng ảnh của trang có chữ (src/pdf_translate/imagepage/figures.py), không gọi LLM thật.

  uv run python tests/figure-labels-check.py

Dựng PDF: trang 1 có đoạn văn, một sơ đồ dạng ảnh có nhãn, một ảnh nhiễu không chữ, một logo nhỏ có chữ; trang 2 chỉ có
một ảnh phủ kín (đường trang ảnh lo). Kiểm: chỉ sơ đồ có nhãn được vẽ lại; nhãn dịch (stub trả "[VI] ...") nằm trong khung ảnh
ở PDF mono và ở nửa bản dịch của PDF song ngữ hai nửa lẫn xen trang; PDF có số trang khác bị bỏ qua mà không đổi file;
một hình dịch lỗi không làm mất bước; lỗi trong bước được ghi vào result.json mà PDF giữ nguyên;
cờ --no-figure-labels tắt bước này. Cần engine OCR (Apple Vision hoặc RapidOCR); không có thì bỏ qua.
"""
import hashlib
import importlib.util
import os
import shutil
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

import cv2
import numpy as np
import pymupdf

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
from pdf_translate.cli import build_parser  # noqa: E402
from pdf_translate.config import Settings  # noqa: E402
from pdf_translate.imagepage import ocr_available  # noqa: E402
from pdf_translate.imagepage.figures import (  # noqa: E402
    ascii_punctuation,
    find_figures,
    has_labels,
    translate_figures,
)
from pdf_translate.imagepage.translate import PageTranslator  # noqa: E402
from pdf_translate.llm import LLM  # noqa: E402
from pdf_translate.pipeline import TranslateOptions  # noqa: E402
from pdf_translate.review import ProxyState  # noqa: E402

FAILURES: list[str] = []
DIAGRAM = pymupdf.Rect(150, 300, 450, 560)
NOISE = pymupdf.Rect(150, 580, 300, 700)
LOGO = pymupdf.Rect(40, 30, 140, 54)


def check(ok: bool, what: str) -> None:
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        FAILURES.append(what)


def png(img: np.ndarray) -> bytes:
    return cv2.imencode(".png", img)[1].tobytes()


def diagram() -> np.ndarray:
    img = np.full((780, 900, 3), 255, np.uint8)
    for y, label in ((80, "Output Probabilities"), (260, "Feed Forward Layer"), (440, "Multi-Head Attention"), (620, "Input Embedding")):
        cv2.rectangle(img, (180, y - 60), (720, y + 30), (120, 200, 240), -1)
        cv2.putText(img, label, (210, y), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (0, 0, 0), 3, cv2.LINE_AA)
    cv2.putText(img, "0.5", (60, 700), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0, 0, 0), 2, cv2.LINE_AA)
    return img


def make_pdf(path: Path) -> None:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_textbox(pymupdf.Rect(72, 72, 523, 280), "The model architecture is shown in Figure 1. " * 12, fontsize=11)
    page.insert_image(DIAGRAM, stream=png(diagram()))
    rng = np.random.default_rng(1)
    page.insert_image(NOISE, stream=png(rng.integers(0, 255, (300, 380, 3), dtype=np.uint8)))
    logo = np.full((60, 250, 3), 255, np.uint8)
    cv2.putText(logo, "JOURNAL", (10, 45), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (0, 0, 0), 3)
    page.insert_image(LOGO, stream=png(logo))
    full = doc.new_page(width=595, height=842)
    slide = np.full((842, 595, 3), 230, np.uint8)
    cv2.putText(slide, "Slide Title Here", (60, 200), cv2.FONT_HERSHEY_SIMPLEX, 1.5, (0, 0, 0), 3)
    full.insert_image(full.rect, stream=png(slide))
    doc.save(str(path))


def make_dual(src: Path, mono: Path, dual: Path, alternate: bool) -> None:
    a, b = pymupdf.open(str(src)), pymupdf.open(str(mono))
    out = pymupdf.open()
    for i in range(len(a)):
        w, h = a[i].rect.width, a[i].rect.height
        if alternate:
            out.insert_pdf(a, from_page=i, to_page=i)
            out.insert_pdf(b, from_page=i, to_page=i)
        else:
            page = out.new_page(width=2 * w, height=h)
            page.show_pdf_page(pymupdf.Rect(0, 0, w, h), a, i)
            page.show_pdf_page(pymupdf.Rect(w, 0, 2 * w, h), b, i)
    out.save(str(dual))


def vi_text(path: Path, page: int, clip: pymupdf.Rect) -> str:
    with pymupdf.open(str(path)) as doc:
        return doc[page].get_text(clip=clip)


def main() -> int:
    if not ocr_available():
        print("không có engine OCR trên máy này: bỏ qua")
        return 0
    from types import SimpleNamespace as NS

    code = NS(lines=[NS(text=s) for s in ['message = [', '{', '"role": "system",', '"content": "You are a helpful assistant."', '}, {', '"role": "user",', ']']])
    chart = NS(lines=[NS(text=s) for s in ["Hour of day", "Hourly average screen-time", "PSQI total > 5", "0", "10", "20"]])
    check(not has_labels(code) and has_labels(chart), "đoạn mã chụp thành ảnh không dịch, đồ thị có nhãn thì dịch")
    check(ascii_punctuation('"role"： "system"，(Hình １)') == '"role": "system",(Hình １)', "dấu câu toàn khổ về ASCII, chữ số giữ nguyên")
    args = build_parser().parse_args(["translate", "x.pdf", "--no-figure-labels"])
    check(args.no_figure_labels and TranslateOptions(out_dir=None).figure_labels, "cờ --no-figure-labels có, bước hình bật sẵn")

    spec = importlib.util.spec_from_file_location("stub_llm", ROOT / "tests" / "support" / "stub_llm.py")
    stub = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(stub)
    server = ThreadingHTTPServer(("127.0.0.1", 0), stub.Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    os.environ.setdefault("OPENAI_API_KEY", "stub")
    settings = Settings.from_env(None, model="openai/stub", api_base=f"http://127.0.0.1:{server.server_address[1]}/v1")
    try:
        with tempfile.TemporaryDirectory() as tmp_name:
            tmp = Path(tmp_name)
            src = tmp / "doc.pdf"
            make_pdf(src)
            figures = find_figures(src)
            boxes = {tuple(round(v) for v in f.box) for f in figures}
            check(all(f.page == 0 for f in figures), "trang chỉ có ảnh không được nhận (đường trang ảnh lo)")
            check(tuple(round(v) for v in DIAGRAM) in boxes and tuple(round(v) for v in LOGO) not in boxes, "nhận sơ đồ, bỏ logo nhỏ")

            state = ProxyState(LLM(settings.model, qps=0, api_base=settings.api_base), LLM(settings.review_model, qps=0, api_base=settings.api_base),
                               review=True, log_path=tmp / "review.jsonl")
            glossary = ROOT / "src/pdf_translate/data/ai-vi.csv"
            quiet = lambda *_: None  # noqa: E731
            mono = tmp / "doc.vi.mono.pdf"
            shutil.copyfile(src, mono)
            side, alt = tmp / "doc.vi.dual.pdf", tmp / "alt.vi.dual.pdf"
            make_dual(src, mono, side, alternate=False)
            make_dual(src, mono, alt, alternate=True)
            pristine = {p: hashlib.sha256(p.read_bytes()).hexdigest() for p in (mono, side, alt)}

            def failing(*_a, **_k):
                raise RuntimeError("nhà cung cấp lỗi giả lập")

            bad = PageTranslator(state, glossary, cache_path=tmp / "bad-cache.json")
            bad.translate_page = failing
            report = translate_figures(src, [mono, side, alt], figures, bad, 2, log=quiet)
            check(len(report["failed"]) == 1 and not report["drawn"] and all(hashlib.sha256(p.read_bytes()).hexdigest() == h for p, h in pristine.items()),
                  "hình dịch lỗi được ghi vào failed, không hình nào vẽ thì không ghi lại file")

            translator = PageTranslator(state, glossary, cache_path=tmp / "imagepage-cache.json")
            report = translate_figures(src, [mono, side, alt], figures, translator, 2, log=quiet)
            check([tuple(round(v) for v in d["box"]) for d in report["drawn"]] == [tuple(round(v) for v in DIAGRAM)], f"chỉ sơ đồ có nhãn được vẽ (được {len(report['drawn'])} hình)")
            labels = [row["src"] for row in report["blocks"]]
            check(any("Attention" in s for s in labels) and not any(s.strip() == "0.5" for s in labels), f"nhãn chữ được dịch, số giữ nguyên: {labels}")
            check(report["blocks"] and all(row["dst"].startswith("[VI]") for row in report["blocks"]), "hàng bản đồ đoạn mang bản dịch")
            check("[VI]" in vi_text(mono, 0, DIAGRAM), "mono: nhãn dịch nằm trong khung sơ đồ")
            check("[VI]" not in vi_text(mono, 0, pymupdf.Rect(0, 0, 595, 290)), "mono: không vẽ ra ngoài hình")
            check("[VI]" not in vi_text(mono, 1, pymupdf.Rect(0, 0, 595, 842)), "mono: trang chỉ có ảnh không bị đụng")
            right = pymupdf.Rect(DIAGRAM.x0 + 595, DIAGRAM.y0, DIAGRAM.x1 + 595, DIAGRAM.y1)
            check("[VI]" in vi_text(side, 0, right) and "[VI]" not in vi_text(side, 0, DIAGRAM), "song ngữ hai nửa: chỉ vẽ ở nửa bản dịch")
            check("[VI]" in vi_text(alt, 1, DIAGRAM) and "[VI]" not in vi_text(alt, 0, DIAGRAM), "song ngữ xen trang: chỉ vẽ ở trang bản dịch")
            check(not list(tmp.glob("*.tmp")), "không còn file tạm")

            short = tmp / "short.vi.mono.pdf"
            with pymupdf.open(str(src)) as d:
                d.select([1])
                d.save(str(short))
            before = hashlib.sha256(short.read_bytes()).hexdigest()
            report = translate_figures(src, [short], figures, translator, 2, log=quiet)
            check(report["skipped_outputs"] == [short.name] and hashlib.sha256(short.read_bytes()).hexdigest() == before, "PDF thiếu trang bị bỏ qua, file giữ nguyên")

            from types import SimpleNamespace

            import pdf_translate.imagepage.figures as figures_module
            from pdf_translate.pipeline import _figure_step

            def broken(*_a, **_k):
                raise RuntimeError("lỗi giả lập")

            saved, figures_module.translate_figures = figures_module.translate_figures, broken
            before = hashlib.sha256(mono.read_bytes()).hexdigest()
            result, timing = {}, {}
            try:
                _figure_step(src, [mono], None, state, glossary, settings, TranslateOptions(out_dir=tmp), SimpleNamespace(log=quiet), timing, result, {}, 2, tmp)
            finally:
                figures_module.translate_figures = saved
            check(result.get("figures", {}).get("error") == "lỗi giả lập" and hashlib.sha256(mono.read_bytes()).hexdigest() == before and "figures_s" in timing,
                  "lỗi trong bước hình được ghi vào result, PDF giữ nguyên")

            again = tmp / "again.vi.mono.pdf"
            shutil.copyfile(src, again)
            calls = state.stats["requests"]
            translate_figures(src, [again], figures, PageTranslator(state, glossary, cache_path=tmp / "imagepage-cache.json"), 2, log=quiet)
            check(state.stats["requests"] == calls and "[VI]" in vi_text(again, 0, DIAGRAM), "dịch lại dùng bộ nhớ đệm, không gọi LLM")
    finally:
        server.shutdown()
    print("tất cả qua" if not FAILURES else f"{len(FAILURES)} lỗi")
    return 1 if FAILURES else 0


if __name__ == "__main__":
    sys.exit(main())
