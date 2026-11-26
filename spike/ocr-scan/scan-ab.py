"""So ba cách OCR cho đường PDF scan + BabelDOC: Tesseract (hiện tại), RapidOCR qua plugin OCRmyPDF, RapidOCR ghi lớp chữ bằng PyMuPDF.

  uv run --with rapidocr==3.10.0 --with onnxruntime==1.32.0 --with regex python spike/ocr-scan/scan-ab.py <lệnh> ...

Lệnh:
  corpus OUT                     dựng synth-scan.pdf (12 trang BERT/Attention ảnh sạch và giả scan) và real-scan.pdf (4 trang
                                 Attention scan thật), kèm đáp án *.truth.json (chữ từng trang)
  ocr VARIANT SRC DST            OCR một PDF bằng tess | plugin | pymupdf, in thời gian; --hide-tesseract giấu tesseract khỏi PATH
  translate VARIANT -- ARGS      chạy `pdf-translate ARGS` với ocr_pdf của pipeline thay bằng VARIANT
  score TRUTH PDF...             so chữ của từng PDF (lớp chữ OCR hoặc bản dịch của LLM giả, bỏ tiền tố "[VI] ") với đáp án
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
PLUGIN = HERE / "ocrmypdf_rapid.py"
CORPUS = ROOT / "spike/out/ocr-linux/corpus"
sys.path.insert(0, str(ROOT / "src"))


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
    print(f"synth-scan.pdf: {len(truth)} trang, real-scan.pdf: {len(real)} trang -> {out}")
    return 0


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
        _ocrmypdf(src, raw, lang, ["--plugin", str(PLUGIN)], hide_tesseract)
        return text_on_top(raw, dst)


def ocr_plugin_deskew(src: Path, dst: Path, lang: str = "eng", hide_tesseract: bool = False) -> int:
    from pdf_translate.ocr import text_on_top

    with tempfile.TemporaryDirectory(prefix="scan-ab-") as tmp:
        raw = Path(tmp) / "ocr.pdf"
        _ocrmypdf(src, raw, lang, ["--plugin", str(PLUGIN), "--deskew"], hide_tesseract)
        return text_on_top(raw, dst)


def ocr_pymupdf(src: Path, dst: Path, lang: str = "eng", hide_tesseract: bool = False) -> int:
    """Không qua OCRmyPDF: lấy ảnh trang như đường trang ảnh, đọc bằng RapidOCR, ghi lớp chữ ẩn bằng write_text_layer_pdf."""
    import pymupdf
    from pdf_translate.imagepage.vision import Line, Word, page_image, write_text_layer_pdf

    plugin = _load("ocrmypdf_rapid", PLUGIN)
    with pymupdf.open(str(src)) as doc:
        todo = [i for i, page in enumerate(doc) if len(page.get_text().strip()) < 50]  # như --skip-text
    lines_by_page = {}
    for index in todo:
        scan = page_image(src, index)
        lines_by_page[index] = [Line(t, c, box, scan.to_pt(box), [Word(w, b) for w, b in words]) for t, c, box, words in plugin.read_lines(scan.image)]
    write_text_layer_pdf(src, lines_by_page, dst)
    return len(lines_by_page)


VARIANTS = {"tess": ocr_tess, "tess-deskew": ocr_tess_deskew, "plugin": ocr_plugin, "plugin-deskew": ocr_plugin_deskew, "pymupdf": ocr_pymupdf}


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
    pipeline.ocr_pdf = lambda src, dst, lang="eng": fn(Path(src), Path(dst), lang, hide_tesseract=not variant.startswith("tess"))
    from pdf_translate.cli import main as cli_main

    sys.argv = ["pdf-translate", *rest]
    return cli_main() or 0


# ------------------------------------------------------------------------------------------------ score
def cmd_score(args) -> int:
    import pymupdf

    score = _load("score", ROOT / "spike/ocr-linux/score.py")
    truth = json.loads(Path(args.truth).read_text())
    for pdf in args.pdfs:
        with pymupdf.open(pdf) as doc:
            # BabelDOC ghi dấu cách thành glyph mã 3 (\x03)
            texts = [doc[i].get_text().replace("\x03", " ").replace("[VI]", " ") for i in range(len(doc))]
        if len(texts) != len(truth):
            print(f"{pdf}: {len(texts)} trang, đáp án {len(truth)} trang")
            return 1
        rows = []
        for t, pred in zip(truth, texts):
            gt, pr = score.toks(t["text"], loose=True), score.toks(pred, loose=True)
            hit = sum((gt & pr).values())
            rows.append({"id": t["id"], "recall": 100 * hit / max(1, sum(gt.values())), "precision": 100 * hit / max(1, sum(pr.values()))})
        mean = lambda k, rs: sum(r[k] for r in rs) / max(1, len(rs))  # noqa: E731
        groups = {"all": rows, "clean": [r for r, t in zip(rows, truth) if "scan" not in t["tags"] and "attention-scan" not in t["tags"]],
                  "scan": [r for r, t in zip(rows, truth) if "scan" in t["tags"] or "attention-scan" in t["tags"]]}
        summary = {g: {"recall": round(mean("recall", rs), 1), "precision": round(mean("precision", rs), 1), "pages": len(rs)} for g, rs in groups.items() if rs}
        print(json.dumps({"pdf": pdf, **summary, "pages": [{k: (round(v, 1) if isinstance(v, float) else v) for k, v in r.items()} for r in rows]} if args.pages
                         else {"pdf": pdf, **summary}, ensure_ascii=False))
    return 0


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
    args = ap.parse_args()
    return {"corpus": cmd_corpus, "ocr": cmd_ocr, "score": cmd_score}[args.cmd](args)


if __name__ == "__main__":
    raise SystemExit(main())
