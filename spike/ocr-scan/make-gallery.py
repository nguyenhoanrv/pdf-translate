"""Trang so sánh bản dịch (LLM giả) của đường scan: trang gốc và bản mono của từng cách OCR, kèm độ phủ chữ của trang.

  uv run python spike/ocr-scan/make-gallery.py
"""
import html
import json
from pathlib import Path

import pypdfium2 as pdfium

ROOT = Path(__file__).resolve().parents[2]
O = ROOT / "spike/out/ocr-scan"
OUT = O / "gallery"
VARIANTS = [("tess", "Tesseract (hiện tại)"), ("tess-deskew", "Tesseract + deskew"), ("plugin-deskew", "RapidOCR plugin + deskew"), ("pymupdf", "RapidOCR + PyMuPDF")]
PICKS = [("synth-scan", 7, "BERT tr.2, giả scan nghiêng 0,8°"), ("synth-scan", 2, "Attention tr.4, giả scan nghiêng 1,2°"),
         ("synth-scan", 10, "BERT tr.10, giả scan nghiêng 0,9°"), ("real-scan", 3, "Attention scan thật, tr.4"), ("synth-scan", 6, "BERT tr.1, ảnh sạch")]


def render(pdf: Path, index: int, dst: Path) -> str:
    doc = pdfium.PdfDocument(str(pdf))
    try:
        page = doc[index]
        page.render(scale=640 / page.get_width()).to_pil().convert("RGB").save(dst, quality=80)
    finally:
        doc.close()
    return dst.name


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    scores = {}
    for d in ("real-scan", "synth-scan"):
        for line in (O / f"e2e/{d}.score.jsonl").read_text().splitlines():
            row = json.loads(line)
            scores[(d, Path(row["pdf"]).parent.name.split("-", 2)[-1])] = {"pages": row["pages"], "all": row["all"]}
    rows = []
    for d, index, label in PICKS:
        cells = [f'<figure><img src="{render(O / f"{d}.pdf", index, OUT / f"{d}-{index}-src.jpg")}"><figcaption>Gốc</figcaption></figure>']
        for v, name in VARIANTS:
            img = render(O / f"e2e/{d}-{v}/{d}.vi.mono.pdf", index, OUT / f"{d}-{index}-{v}.jpg")
            r = scores[(d, v)]["pages"][index]["recall"]
            cells.append(f'<figure><img src="{img}"><figcaption>{html.escape(name)}<br><b>{r:.1f}%</b> chữ còn trong bản dịch</figcaption></figure>')
        rows.append(f"<h2>{html.escape(label)}</h2><div class=row>{''.join(cells)}</div>")
    totals = "".join(f"<tr><td>{html.escape(name)}</td>" + "".join(f"<td>{scores[(d, v)]['all']['recall']:.1f}%</td>" for d in ("real-scan", "synth-scan")) + "</tr>"
                     for v, name in VARIANTS)
    (OUT / "index.html").write_text(f"""<!doctype html><html lang=vi><meta charset=utf-8><title>Đường scan: Tesseract hay RapidOCR</title>
<style>body{{font:15px/1.5 system-ui,sans-serif;margin:24px;color:#222}}.row{{display:flex;gap:10px;overflow-x:auto}}figure{{margin:0;flex:0 0 300px}}
img{{width:300px;border:1px solid #ccc}}figcaption{{font-size:13px;text-align:center}}table{{border-collapse:collapse}}td,th{{border:1px solid #ccc;padding:4px 10px}}</style>
<h1>Đường PDF scan + BabelDOC: Tesseract hay RapidOCR</h1>
<p>Dịch bằng LLM giả: bản dịch là "[VI] " cộng chữ nguồn, nên chữ còn lại trong bản mono là chữ BabelDOC nhận được từ lớp OCR. Trang còn nguyên tiếng Anh ở cột Tesseract là trang BabelDOC bỏ qua vì lớp chữ nghiêng theo trang scan. Cột RapidOCR + PyMuPDF chạy trước khi thêm sắp thứ tự đọc (XY-cut), nên trang hai cột bị vụn thành từng dòng.</p>
<table><tr><th>Cách OCR</th><th>Scan thật (4 trang)</th><th>Bộ thử (12 trang)</th></tr>{totals}</table>
{''.join(rows)}</html>""")
    print(OUT / "index.html")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
