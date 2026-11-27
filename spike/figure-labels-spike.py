"""Thử dịch chữ trong hình bitmap của trang thường, không gọi LLM.

  uv run python spike/figure-labels-spike.py [pdf ...]

Với mỗi ảnh đủ lớn trong trang có lớp chữ: render vùng ảnh 300 dpi, OCR, dựng khối bằng `imagepage.layout.analyze`, rồi vẽ
bản dịch giả ("VI " + chữ gốc) lên bản sao của PDF bằng `imagepage.render.render_page`. In bảng ảnh và ghi PNG trước/sau
vào spike/out/figure-labels/.
"""
import sys
import time
from pathlib import Path

import numpy as np
import pymupdf

from pdf_translate.imagepage.layout import analyze
from pdf_translate.imagepage.render import Fonts, render_page
from pdf_translate.imagepage.vision import Line, PageScan, image_only_pages, reading_order, recognize

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "spike/out/figure-labels"
DPI = 300
MIN_SIDE = 80  # pt
DEFAULT = ["samples/attention/attention-is-all-you-need.pdf", "samples/bert/bert.pdf", "samples/screen-time/screen-time-sleep.pdf",
           "samples/slides/opus-effort-levels.pdf"]


def crop_scan(page, index: int, box: pymupdf.Rect) -> PageScan:
    pix = page.get_pixmap(clip=box, dpi=DPI, alpha=False)
    rgb = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, pix.n)[:, :, :3]
    img = np.ascontiguousarray(rgb[:, :, ::-1])  # BGR như PageScan
    return PageScan(index, img, page.rect.width, page.rect.height, (box.x0, box.y0), (box.width / pix.w, box.height / pix.h))


def text_chars_inside(page, box: pymupdf.Rect) -> int:
    return sum(len(w[4]) for w in page.get_text("words") if pymupdf.Rect(w[:4]).intersects(box))


def main() -> None:
    pdfs = [Path(p) for p in (sys.argv[1:] or DEFAULT)]
    OUT.mkdir(parents=True, exist_ok=True)
    fonts = Fonts()
    for pdf in pdfs:
        skip = set(image_only_pages(pdf))
        src = pymupdf.open(str(pdf))
        dst = pymupdf.open(str(pdf))
        touched = set()
        for i, page in enumerate(src):
            if i in skip or page.rotation:
                continue
            for info in page.get_image_info(xrefs=True):
                box = pymupdf.Rect(info["bbox"]) & page.rect
                if box.is_empty or min(box.width, box.height) < MIN_SIDE:
                    continue
                vec = text_chars_inside(page, box)
                t = time.monotonic()
                scan = crop_scan(page, i, box)
                for text, conf, b, words in recognize(scan.image):
                    if (b[3] - b[1]) > 1.5 * (b[2] - b[0]) and len(text.strip()) > 1:
                        continue  # chữ dọc (nhãn trục xoay): vẽ lại ngang sẽ tràn hình
                    scan.lines.append(Line(text, conf, b, scan.to_pt(b), words))
                scan.lines = reading_order(scan.lines)
                ocr_s = time.monotonic() - t
                letters = [ln for ln in scan.lines if sum(c.isalpha() for c in ln.text) >= 2]
                layout = analyze(scan)
                for b in layout.blocks:
                    if sum(c.isalpha() for c in b.text) < 3:
                        b.translate = False  # ký hiệu thanh sai số, chữ lẻ OCR đọc nhầm
                todo = [b for b in layout.blocks if b.translate]
                print(f"{pdf.name} p{i + 1} box={tuple(round(v) for v in box)} px={scan.image.shape[1]}x{scan.image.shape[0]} "
                      f"chữ-lớp={vec} dòng={len(scan.lines)} dòng-chữ={len(letters)} khối-dịch={len(todo)} ocr={ocr_s:.1f}s")
                print("   ", " | ".join(b.text for b in todo)[:300])
                if vec > 20 or len(letters) < 2 or not todo:
                    continue
                r = render_page(scan, layout, {b.id: "VI " + b.text for b in todo}, dst[i], fonts)
                touched.add(i)
                print(f"    vẽ {len(r.drawn)} khối, xóa {r.erased} vùng, cảnh báo {[w['type'] for w in r.warnings]}")
        for i in sorted(touched):
            for tag, doc in (("goc", src), ("ve", dst)):
                doc[i].get_pixmap(dpi=110).save(str(OUT / f"{pdf.stem}-p{i + 1}-{tag}.png"))
        src.close()
        dst.close()


if __name__ == "__main__":
    main()
