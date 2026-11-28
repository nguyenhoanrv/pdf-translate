"""So ba cách OCR cho đường PDF scan + BabelDOC: Tesseract (hiện tại), RapidOCR qua plugin OCRmyPDF (`plugin`), đường thật của pipeline (`prod`), RapidOCR ghi lớp chữ bằng PyMuPDF.

  uv run python spike/ocr-scan/scan-ab.py <lệnh> ...

Lệnh:
  corpus OUT                     dựng synth-scan.pdf (12 trang BERT/Attention ảnh sạch và giả scan), real-scan.pdf (4 trang
                                 Attention scan thật) và extra-scan.pdf (nhóm bảng, ba cột, công thức dày, nghiêng ±2°, giả scan
                                 150 dpi), kèm đáp án *.truth.json (chữ từng trang, lấy từ lớp chữ của PDF gốc)
  ocr VARIANT SRC DST            OCR một PDF bằng tess | plugin | pymupdf, in thời gian; --hide-tesseract giấu tesseract khỏi PATH
  translate VARIANT -- ARGS      chạy `pdf-translate ARGS` với ocr_pdf của pipeline thay bằng VARIANT
  score TRUTH PDF...             so chữ của từng PDF (lớp chữ OCR hoặc bản dịch của LLM giả, bỏ tiền tố "[VI] ") với đáp án
  gate BASE CAND                 so hai biến thể đã chạy run-e2e.sh theo từng nhóm trang: thoát mã 1 nếu có nhóm thua mốc quá
                                 1 điểm phủ chữ hoặc có số đoạn dài (từ 4 từ, trung vị theo trang) nhiều hơn mốc quá 15%
"""
import argparse
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
PLUGIN = "pdf_translate.ocr_rapid"
CORPUS = ROOT / "spike/out/ocr-linux/corpus"
sys.path.insert(0, str(ROOT / "packages" / "core" / "src"))


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# ------------------------------------------------------------------------------------------------ corpus
def cmd_corpus(args) -> int:
    import pymupdf

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    pages = sorted(CORPUS.glob("doc-*.json"), key=lambda p: (p.stem.split("-")[1], int(p.stem.rsplit("p", 1)[1])))
    doc, truth = pymupdf.open(), []
    for meta_path in pages:
        meta = json.loads(meta_path.read_text())
        dpi = next(int(t[3:]) for t in meta["tags"] if t.startswith("dpi"))
        w, h = meta["width"] * 72 / dpi, meta["height"] * 72 / dpi
        page = doc.new_page(width=w, height=h)
        page.insert_image(page.rect, filename=str(meta_path.with_suffix(".jpg")))
        truth.append({"id": meta["id"], "tags": meta["tags"], "text": meta["text"] or " ".join(x["text"] for x in meta["words"])})
    doc.save(str(out / "synth-scan.pdf"), garbage=3, deflate=True)
    (out / "synth-scan.truth.json").write_text(json.dumps(truth, ensure_ascii=False, indent=1))
    shutil.copyfile(ROOT / "samples/scan/attention-scanned.pdf", out / "real-scan.pdf")
    real = [json.loads((CORPUS / f"old-scan-p{i}.json").read_text()) for i in range(1, 5)]
    (out / "real-scan.truth.json").write_text(json.dumps([{"id": m["id"], "tags": m["tags"], "text": m["text"]} for m in real], ensure_ascii=False, indent=1))
    extra = build_extra(out / "extra-scan.pdf")
    (out / "extra-scan.truth.json").write_text(json.dumps(extra, ensure_ascii=False, indent=1))
    print(f"synth-scan.pdf: {len(truth)} trang, real-scan.pdf: {len(real)} trang, extra-scan.pdf: {len(extra)} trang -> {out}")
    return 0


ATTENTION = ROOT / "samples/attention/attention-is-all-you-need.pdf"
BERT = ROOT / "samples/bert/bert.pdf"


def _fake_scan(out_doc, page_pix, size, degrees: float) -> None:
    """Thêm một trang giả scan: ảnh render 150 dpi, xoay bằng Pillow, JPEG chất lượng 85, vào trang cùng khổ với bản gốc."""
    import io

    from PIL import Image

    img = Image.frombytes("RGB", (page_pix.w, page_pix.h), page_pix.samples)
    if degrees:
        img = img.rotate(degrees, resample=Image.BICUBIC, fillcolor=(255, 255, 255))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=85, dpi=(150, 150))
    page = out_doc.new_page(width=size[0], height=size[1])
    page.insert_image(page.rect, stream=buf.getvalue())


def _three_column_pdf(path: Path) -> None:
    """Hai trang ba cột chữ nhỏ (9 pt) dựng bằng pymupdf.Story từ các đoạn của Attention (mở bài và nền tảng)."""
    import html as htmllib

    import pymupdf

    paras = []
    with pymupdf.open(str(ATTENTION)) as src:
        for index in (1, 2, 3):
            for block in src[index].get_text("blocks"):
                text = " ".join(block[4].split())
                if block[6] == 0 and len(text) > 120:
                    paras.append(text)
    story = pymupdf.Story("<style>body{font-family:serif;font-size:9pt;text-align:justify}p{margin:0 0 5pt 0}</style>" + "".join(f"<p>{htmllib.escape(p)}</p>" for p in paras))
    media = pymupdf.paper_rect("letter")
    width = (media.width - 72 - 2 * 14) / 3
    columns = [pymupdf.Rect(36 + i * (width + 14), 50, 36 + i * (width + 14) + width, media.height - 50) for i in range(3)]
    writer = pymupdf.DocumentWriter(str(path))
    more = 1
    while more:
        device = writer.begin_page(media)
        for rect in columns:
            if not more:
                break
            more, _ = story.place(rect)
            story.draw(device)
        writer.end_page()
    writer.close()


def build_extra(dst: Path) -> list[dict]:
    """Nhóm trang mà bộ 12 trang chưa có, mỗi trang giả scan 150 dpi và có đáp án từ lớp chữ của PDF gốc:
    bảng (trang có chú thích "Table N:"), ba cột, công thức dày (trang 3-5 của Attention), nghiêng ±2°."""
    import re

    import pymupdf

    def pick_tables(pdf: Path, want: int) -> list[int]:
        with pymupdf.open(str(pdf)) as doc:
            hits = [i for i, page in enumerate(doc) if re.search(r"^Table \d+:", page.get_text(), re.M)]
        return hits[:want]

    jobs = [(ATTENTION, i, 0.3 * (-1) ** n, "bảng") for n, i in enumerate(pick_tables(ATTENTION, 2))]
    jobs += [(BERT, i, 0.3 * (-1) ** n, "bảng") for n, i in enumerate(pick_tables(BERT, 3))]
    jobs += [(ATTENTION, i, 0.2, "công thức") for i in (2, 3, 4)]
    jobs += [(ATTENTION, 5, 2.0, "nghiêng 2°"), (BERT, 3, -2.0, "nghiêng 2°"), (BERT, 5, 2.0, "nghiêng 2°"), (BERT, 8, -2.0, "nghiêng 2°")]
    truth, out = [], pymupdf.open()
    for pdf, index, degrees, group in jobs:
        with pymupdf.open(str(pdf)) as src:
            page = src[index]
            _fake_scan(out, page.get_pixmap(dpi=150), (page.rect.width, page.rect.height), degrees)
            truth.append({"id": f"{pdf.stem[:4]}-p{index + 1}-{group.split()[0]}", "group": group, "tags": ["extra", f"rot{degrees:+.1f}"], "text": page.get_text()})
    with tempfile.TemporaryDirectory(prefix="scan-ab-3col-") as tmp:
        cols_pdf = Path(tmp) / "cols.pdf"
        _three_column_pdf(cols_pdf)
        with pymupdf.open(str(cols_pdf)) as src:
            for index in range(min(2, len(src))):
                page = src[index]
                _fake_scan(out, page.get_pixmap(dpi=150), (page.rect.width, page.rect.height), 0.3 * (-1) ** index)
                truth.append({"id": f"3col-p{index + 1}", "group": "ba cột", "tags": ["extra", "rot"], "text": page.get_text()})
    out.save(str(dst), garbage=3, deflate=True)
    return truth


# ------------------------------------------------------------------------------------------------ OCR variants
def _env(hide_tesseract: bool) -> dict:
    env = dict(os.environ)
    if hide_tesseract:
        tess = shutil.which("tesseract")
        if tess:
            hidden = str(Path(tess).resolve().parent), str(Path(tess).parent)
            env["PATH"] = os.pathsep.join(p for p in env["PATH"].split(os.pathsep) if p not in hidden)
    return env


def _ocrmypdf(src: Path, raw: Path, lang: str, extra: list[str], hide_tesseract: bool) -> None:
    jobs = os.environ.get("OCR_JOBS", "2")
    cmd = [sys.executable, "-m", "ocrmypdf", "-l", lang, "--skip-text", "--jobs", jobs, *extra, str(src), str(raw)]
    subprocess.run(cmd, check=True, stdout=sys.stderr, env=_env(hide_tesseract))


def ocr_tess(src: Path, dst: Path, lang: str = "eng", hide_tesseract: bool = False) -> int:
    from pdf_translate.ocr import text_on_top

    with tempfile.TemporaryDirectory(prefix="scan-ab-") as tmp:
        raw = Path(tmp) / "ocr.pdf"
        _ocrmypdf(src, raw, lang, [], hide_tesseract)
        return text_on_top(raw, dst)


def ocr_tess_deskew(src: Path, dst: Path, lang: str = "eng", hide_tesseract: bool = False) -> int:
    from pdf_translate.ocr import text_on_top

    with tempfile.TemporaryDirectory(prefix="scan-ab-") as tmp:
        raw = Path(tmp) / "ocr.pdf"
        _ocrmypdf(src, raw, lang, ["--deskew"], hide_tesseract)
        return text_on_top(raw, dst)


def ocr_plugin(src: Path, dst: Path, lang: str = "eng", hide_tesseract: bool = False) -> int:
    from pdf_translate.ocr import text_on_top

    with tempfile.TemporaryDirectory(prefix="scan-ab-") as tmp:
        raw = Path(tmp) / "ocr.pdf"
        _ocrmypdf(src, raw, lang, ["--plugin", PLUGIN], hide_tesseract)
        return text_on_top(raw, dst)


def ocr_plugin_deskew(src: Path, dst: Path, lang: str = "eng", hide_tesseract: bool = False) -> int:
    from pdf_translate.ocr import text_on_top

    with tempfile.TemporaryDirectory(prefix="scan-ab-") as tmp:
        raw = Path(tmp) / "ocr.pdf"
        _ocrmypdf(src, raw, lang, ["--plugin", PLUGIN, "--deskew"], hide_tesseract)
        return text_on_top(raw, dst)


def ocr_prod(src: Path, dst: Path, lang: str = "eng", hide_tesseract: bool = False) -> int:
    """Đường thật của pipeline (pdf_translate.ocr.ocr_pdf), không vá gì; --hide-tesseract giấu tesseract khỏi PATH."""
    from pdf_translate.ocr import ocr_pdf

    saved = os.environ["PATH"]
    os.environ["PATH"] = _env(hide_tesseract)["PATH"]
    try:
        return ocr_pdf(src, dst, lang)
    finally:
        os.environ["PATH"] = saved


def ocr_pymupdf(src: Path, dst: Path, lang: str = "eng", hide_tesseract: bool = False) -> int:
    """Không qua OCRmyPDF: lấy ảnh trang như đường trang ảnh, đọc bằng RapidOCR, ghi lớp chữ ẩn bằng write_text_layer_pdf."""
    import pymupdf
    from pdf_translate.imagepage.vision import Line, Word, page_image, write_text_layer_pdf

    import pdf_translate.ocr_rapid as plugin
    with pymupdf.open(str(src)) as doc:
        todo = [i for i, page in enumerate(doc) if len(page.get_text().strip()) < 50]  # như --skip-text
    lines_by_page = {}
    for index in todo:
        scan = page_image(src, index)
        lines_by_page[index] = [Line(t, c, box, scan.to_pt(box), [Word(w, b) for w, b in words]) for t, c, box, words in plugin.read_lines(scan.image)]
    write_text_layer_pdf(src, lines_by_page, dst)
    return len(lines_by_page)


VARIANTS = {"prod": ocr_prod, "tess": ocr_tess, "tess-deskew": ocr_tess_deskew, "plugin": ocr_plugin, "plugin-deskew": ocr_plugin_deskew, "pymupdf": ocr_pymupdf}


def cmd_ocr(args) -> int:
    start = time.monotonic()
    n = VARIANTS[args.variant](Path(args.src), Path(args.dst), hide_tesseract=args.hide_tesseract)
    print(json.dumps({"variant": args.variant, "pages": n, "seconds": round(time.monotonic() - start, 1)}))
    return 0


def cmd_translate(argv: list[str]) -> int:
    variant = argv[0]
    rest = argv[argv.index("--") + 1:]
    import pdf_translate.pipeline as pipeline

    fn = VARIANTS[variant]
    if variant == "prod":  # đường thật của pipeline, không vá; chạy không có Tesseract để chắc không còn phụ thuộc ngầm
        os.environ["PATH"] = _env(True)["PATH"]
    else:
        pipeline.ocr_pdf = lambda src, dst, lang="eng": fn(Path(src), Path(dst), lang, hide_tesseract=not variant.startswith("tess"))
    from pdf_translate.cli import main as cli_main

    sys.argv = ["pdf-translate", *rest]
    return cli_main() or 0


# ------------------------------------------------------------------------------------------------ score
def group_of(truth_entry: dict) -> str:
    """Nhóm trang để chốt chặn: nhóm ghi trong đáp án (bộ extra), không thì suy từ nhãn của bộ 12 trang và bộ scan thật."""
    if truth_entry.get("group"):
        return truth_entry["group"]
    tags = truth_entry["tags"]
    return "scan thật" if "attention-scan" in tags else "giả scan nghiêng nhẹ" if "scan" in tags else "ảnh sạch"


def page_recalls(truth: list[dict], pdf: str) -> list[dict] | None:
    """Phủ chữ và độ chính xác của từng trang PDF so với đáp án; None nếu số trang không khớp."""
    import pymupdf

    score = _load("score", ROOT / "spike/ocr-linux/score.py")
    with pymupdf.open(pdf) as doc:
        # BabelDOC ghi dấu cách thành glyph mã 3 (\x03)
        texts = [doc[i].get_text().replace("\x03", " ").replace("[VI]", " ") for i in range(len(doc))]
    if len(texts) != len(truth):
        print(f"{pdf}: {len(texts)} trang, đáp án {len(truth)} trang")
        return None
    rows = []
    for t, pred in zip(truth, texts):
        gt, pr = score.toks(t["text"], loose=True), score.toks(pred, loose=True)
        hit = sum((gt & pr).values())
        rows.append({"id": t["id"], "recall": 100 * hit / max(1, sum(gt.values())), "precision": 100 * hit / max(1, sum(pr.values()))})
    return rows


def cmd_score(args) -> int:
    truth = json.loads(Path(args.truth).read_text())
    mean = lambda k, rs: sum(r[k] for r in rs) / max(1, len(rs))  # noqa: E731
    for pdf in args.pdfs:
        rows = page_recalls(truth, pdf)
        if rows is None:
            return 1
        groups = {"all": rows}
        for t, r in zip(truth, rows):
            groups.setdefault(group_of(t), []).append(r)
        summary = {g: {"recall": round(mean("recall", rs), 1), "precision": round(mean("precision", rs), 1), "pages": len(rs)} for g, rs in groups.items() if rs}
        print(json.dumps({"pdf": pdf, **summary, "pages": [{k: (round(v, 1) if isinstance(v, float) else v) for k, v in r.items()} for r in rows]} if args.pages
                         else {"pdf": pdf, **summary}, ensure_ascii=False))
    return 0


DATASETS = ("real-scan", "synth-scan", "extra-scan")
GATE_RECALL_POINTS = 1.0  # một nhóm thua mốc quá ngần này điểm phủ chữ là không đạt
GATE_PARAGRAPHS = 0.15  # hoặc có số đoạn nhiều hơn mốc quá ngần này
# Chỉ đếm đoạn từ 4 từ trở lên: đoạn ngắn hơn phần lớn là nhãn trong hình (Add & Norm, Scale, Linear...). RapidOCR đọc được nhiều
# nhãn hình hơn Tesseract (trang 3 và 4 của Attention: 19 so với 36, 13 so với 21 đoạn), và đó là chữ thật của trang, không phải
# đoạn văn bị cắt vụn; số đoạn dài của hai bên ở các trang đó bằng nhau (6 và 6, 9 và 9).
LONG_PARAGRAPH_WORDS = 4


def _group_stats(base_dir: Path, name: str, variant: str) -> dict[str, dict] | None:
    """{nhóm: {recall, paragraphs, pages}} của một biến thể trên một bộ thử; None nếu biến thể chưa chạy bộ này."""
    out = base_dir / "e2e" / f"{name}-{variant}"
    mono, paragraphs = out / f"{name}.vi.mono.pdf", out / "paragraphs.json"
    if not mono.exists() or not paragraphs.exists():
        return None
    truth = json.loads((base_dir / f"{name}.truth.json").read_text())
    rows = page_recalls(truth, str(mono))
    if rows is None:
        raise SystemExit(f"{mono}: số trang không khớp đáp án")
    per_page = {}
    for p in json.loads(paragraphs.read_text())["paragraphs"]:
        if len(p["src_text"].split()) >= LONG_PARAGRAPH_WORDS:
            per_page[p["page"]] = per_page.get(p["page"], 0) + 1
    stats: dict[str, dict] = {}
    for i, (t, r) in enumerate(zip(truth, rows)):
        g = stats.setdefault(group_of(t), {"recalls": [], "per_page": []})
        g["recalls"].append(r["recall"])
        g["per_page"].append(per_page.get(i + 1, 0))
    return {g: {"recalls": v["recalls"], "per_page": v["per_page"]} for g, v in stats.items()}


def cmd_gate(args) -> int:
    """Chốt chặn theo nhóm: CAND không được xấu hơn BASE quá ngưỡng ở nhóm nào (gộp các bộ thử cùng nhóm).

    Số đoạn so bằng trung vị tỉ lệ đoạn dài theo từng trang (CAND / BASE), không bằng tổng: một trang mà mốc bỏ sót cả khối chữ
    (Tesseract bỏ sót phần lớn khối tác giả ở trang 1 của Attention) làm tổng của cả nhóm nhỏ vọt lên dù đó là chữ thật.
    Đoạn bị cắt vụn là lỗi có hệ thống, làm trung vị tăng.
    """
    import statistics

    base_dir = ROOT / "spike/out/ocr-scan"
    merged: dict[str, dict[str, dict]] = {args.base: {}, args.cand: {}}
    for variant in (args.base, args.cand):
        for name in DATASETS:
            stats = _group_stats(base_dir, name, variant)
            if stats is None:
                print(f"thiếu: {name}-{variant} chưa chạy (run-e2e.sh)")
                return 2
            for g, v in stats.items():
                m = merged[variant].setdefault(g, {"recalls": [], "per_page": []})
                m["recalls"] += v["recalls"]
                m["per_page"] += v["per_page"]
    failed = []
    print(f"{'nhóm':<24}{'trang':>6}  {'phủ chữ ' + args.base:>22}{'phủ chữ ' + args.cand:>22}{'chênh':>8}  {'đoạn dài ' + args.base:>21}{'đoạn dài ' + args.cand:>21}{'chênh tổng':>11}{'trung vị':>9}")
    for g in sorted(merged[args.base]):
        b, c = merged[args.base][g], merged[args.cand][g]
        rb, rc = sum(b["recalls"]) / len(b["recalls"]), sum(c["recalls"]) / len(c["recalls"])
        median = statistics.median(cp / max(1, bp) for bp, cp in zip(b["per_page"], c["per_page"])) - 1
        total = sum(c["per_page"]) / max(1, sum(b["per_page"])) - 1
        bad = rc < rb - GATE_RECALL_POINTS or median > GATE_PARAGRAPHS
        if bad:
            failed.append(g)
        print(f"{g:<24}{len(b['recalls']):>6}  {rb:>21.1f}%{rc:>21.1f}%{rc - rb:>+8.1f}  {sum(b['per_page']):>21}{sum(c['per_page']):>21}{total:>+11.0%}{median:>+9.0%}  {'KHÔNG ĐẠT' if bad else 'đạt'}")
    print("ĐẠT mọi nhóm" if not failed else f"KHÔNG ĐẠT: {', '.join(failed)}")
    return 1 if failed else 0


def main() -> int:
    if len(sys.argv) > 1 and sys.argv[1] == "translate":
        return cmd_translate(sys.argv[2:])
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("corpus")
    c.add_argument("out")
    o = sub.add_parser("ocr")
    o.add_argument("variant", choices=sorted(VARIANTS))
    o.add_argument("src")
    o.add_argument("dst")
    o.add_argument("--hide-tesseract", action="store_true")
    s = sub.add_parser("score")
    s.add_argument("truth")
    s.add_argument("pdfs", nargs="+")
    s.add_argument("--pages", action="store_true")
    g = sub.add_parser("gate")
    g.add_argument("base")
    g.add_argument("cand")
    args = ap.parse_args()
    return {"corpus": cmd_corpus, "ocr": cmd_ocr, "score": cmd_score, "gate": cmd_gate}[args.cmd](args)


if __name__ == "__main__":
    raise SystemExit(main())
