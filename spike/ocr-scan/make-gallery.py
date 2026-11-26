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
VARIANTS = [("tess", "Tesseract (cũ, không deskew)"), ("tess-deskew", "Tesseract + deskew (mốc)"), ("plugin-deskew", "RapidOCR plugin + deskew (thử)"), ("pymupdf", "RapidOCR + PyMuPDF"),
            ("prod", "RapidOCR trong lõi (đường thật)")]
DATASETS = [("real-scan", "Scan thật (4 trang)"), ("synth-scan", "Bộ thử (12 trang)"), ("extra-scan", "Nhóm thêm (14 trang)")]
PICKS = [("synth-scan", 7, "BERT tr.2, giả scan nghiêng 0,8°"), ("synth-scan", 2, "Attention tr.4, giả scan nghiêng 1,2°"),
         ("synth-scan", 10, "BERT tr.10, giả scan nghiêng 0,9°"), ("real-scan", 3, "Attention scan thật, tr.4"), ("synth-scan", 6, "BERT tr.1, ảnh sạch"),
         ("extra-scan", 0, "Bảng: Attention tr.6 (Table 1)"), ("extra-scan", 2, "Bảng: BERT tr.6 (kết quả GLUE)"), ("extra-scan", 12, "Ba cột chữ 9 pt, giả scan"),
         ("extra-scan", 5, "Công thức và hình: Attention tr.3"), ("extra-scan", 8, "Nghiêng 2°: Attention tr.6"), ("extra-scan", 9, "Nghiêng −2°: BERT tr.4")]


def render(pdf: Path, index: int, dst: Path) -> str:
    doc = pdfium.PdfDocument(str(pdf))
    try:
        page = doc[index]
        page.render(scale=640 / page.get_width()).to_pil().convert("RGB").save(dst, quality=80)
    finally:
        doc.close()
    return dst.name


def group_table() -> str:
    import importlib.util
    import statistics

    spec = importlib.util.spec_from_file_location("scan_ab", ROOT / "spike/ocr-scan/scan-ab.py")
    scan_ab = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(scan_ab)
    merged = {}
    for variant in ("tess-deskew", "prod"):
        for name, _ in DATASETS:
            for g, v in scan_ab._group_stats(O, name, variant).items():
                m = merged.setdefault(variant, {}).setdefault(g, {"recalls": [], "per_page": []})
                m["recalls"] += v["recalls"]
                m["per_page"] += v["per_page"]
    rows = []
    for g in sorted(merged["prod"]):
        b, c = merged["tess-deskew"][g], merged["prod"][g]
        rb, rc = sum(b["recalls"]) / len(b["recalls"]), sum(c["recalls"]) / len(c["recalls"])
        median = statistics.median(cp / max(1, bp) for bp, cp in zip(b["per_page"], c["per_page"])) - 1
        rows.append(f"<tr><td>{html.escape(g)}</td><td>{len(b['recalls'])}</td><td>{rb:.1f}%</td><td>{rc:.1f}%</td><td>{rc - rb:+.1f}</td><td>{sum(b['per_page'])}</td><td>{sum(c['per_page'])}</td><td>{median:+.0%}</td></tr>")
    return ("<table><tr><th>Nhóm</th><th>Trang</th><th>Phủ chữ mốc</th><th>Phủ chữ lõi</th><th>Chênh</th><th>Đoạn dài mốc</th><th>Đoạn dài lõi</th><th>Trung vị tỉ lệ</th></tr>"
            + "".join(rows) + "</table>")


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    scores = {}
    for d, _ in DATASETS:
        for line in (O / f"e2e/{d}.score.jsonl").read_text().splitlines():
            row = json.loads(line)
            scores[(d, Path(row["pdf"]).parent.name.split("-", 2)[-1])] = {"pages": row["pages"], "all": row["all"]}
    rows = []
    for d, index, label in PICKS:
        cells = [f'<figure><img src="{render(O / f"{d}.pdf", index, OUT / f"{d}-{index}-src.jpg")}"><figcaption>Gốc</figcaption></figure>']
        for v, name in VARIANTS:
            if (d, v) not in scores:
                continue
            img = render(O / f"e2e/{d}-{v}/{d}.vi.mono.pdf", index, OUT / f"{d}-{index}-{v}.jpg")
            r = scores[(d, v)]["pages"][index]["recall"]
            cells.append(f'<figure><img src="{img}"><figcaption>{html.escape(name)}<br><b>{r:.1f}%</b> chữ còn trong bản dịch</figcaption></figure>')
        rows.append(f"<h2>{html.escape(label)}</h2><div class=row>{''.join(cells)}</div>")
    totals = "".join(f"<tr><td>{html.escape(name)}</td>" + "".join(f"<td>{scores[(d, v)]['all']['recall']:.1f}%</td>" if (d, v) in scores else "<td>–</td>" for d, _ in DATASETS) + "</tr>"
                     for v, name in VARIANTS)
    totals_head = "".join(f"<th>{html.escape(label)}</th>" for _, label in DATASETS)
    groups = group_table()
    (OUT / "index.html").write_text(f"""<!doctype html><html lang=vi><meta charset=utf-8><title>Đường scan: Tesseract hay RapidOCR</title>
<style>body{{font:15px/1.5 system-ui,sans-serif;margin:24px;color:#222}}.row{{display:flex;gap:10px;overflow-x:auto}}figure{{margin:0;flex:0 0 300px}}
img{{width:300px;border:1px solid #ccc}}figcaption{{font-size:13px;text-align:center}}table{{border-collapse:collapse}}td,th{{border:1px solid #ccc;padding:4px 10px}}</style>
<h1>Đường PDF scan + BabelDOC: Tesseract hay RapidOCR (đã đưa vào lõi)</h1>
<p>Dịch bằng LLM giả: bản dịch là "[VI] " cộng chữ nguồn, nên chữ còn lại trong bản mono là chữ BabelDOC nhận được từ lớp OCR. Trang còn nguyên tiếng Anh ở cột Tesseract là trang BabelDOC bỏ qua vì lớp chữ nghiêng theo trang scan. Cột RapidOCR + PyMuPDF chạy trước khi thêm sắp thứ tự đọc (XY-cut), nên trang hai cột bị vụn thành từng dòng. "RapidOCR trong lõi" là đường thật của pipeline (plugin <code>pdf_translate.ocr_rapid</code>), chạy khi máy không có Tesseract.</p>
<table><tr><th>Cách OCR</th>{totals_head}</tr>{totals}</table>
<h2>Theo nhóm trang: mốc và đường thật</h2>
<p>Chốt chặn của <code>scan-ab.py gate tess-deskew prod</code>: một nhóm thua mốc quá 1 điểm phủ chữ, hoặc có số đoạn dài (từ 4 từ, trung vị theo trang) nhiều hơn mốc quá 15%, là không đạt.</p>
{groups}
{''.join(rows)}</html>""")
    print(OUT / "index.html")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
