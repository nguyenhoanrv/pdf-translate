"""Dựng ba PDF tổng hợp cho bài kiểm lõi đóng gói khi máy không có `samples/` (máy build của CI): không cần mạng hay Chrome.

  uv run python packages/core/tests/support/make-ci-samples.py <thư mục ra>

Ra ba file có tên cố định, mỗi file đi một đường dịch khác của lõi:
  - text.pdf: bài báo hai cột có tiêu đề, mục, công thức và một câu nhiều ký hiệu (đường PDF có chữ);
  - scan.pdf: trang trên raster hoá ở 150 dpi, xám, nghiêng nhẹ, chèn làm ảnh, không còn lớp chữ (đường OCR, `--ocr force`);
  - slides.pdf: hai slide nền tối 960×540 pt chỉ có ảnh (đường trang ảnh).
Chữ là văn bản viết riêng cho bài này. PDF này chỉ để kiểm lõi chạy được trên một nền, không thay cho PDF thật khi đánh giá chất lượng.
"""

import io
import sys
from pathlib import Path

import pymupdf
from PIL import Image

TITLE = "Sparse Routing for Efficient Document Translation"
ABSTRACT = (
    "We describe a routing method that sends each paragraph of a long document to one of several small translation "
    "models. The router is trained on layout features and on a short summary of the surrounding text, so that tables, "
    "captions and body text reach the model that handles them best. On a set of technical reports the method keeps "
    "translation quality close to a single large model while using less than half of the compute."
)
SECTIONS = [
    (
        "1 Introduction",
        [
            "Long technical documents mix several kinds of text. Body paragraphs carry the argument, captions describe figures, and "
            "tables hold short phrases that make little sense without their headers. A single model translates all of them in the "
            "same way, which wastes effort on easy text and loses accuracy on hard text.",
            "Our approach first groups the page into blocks, then predicts for every block which model should translate it. The "
            "prediction uses the position of the block, its font size and a summary of the previous page.",
        ],
    ),
    (
        "2 Method",
        [
            "Let x be the feature vector of a block and let W be the router weights. The router picks the model k that maximises "
            "the score below, where b is a learned bias for each model:",
            "FORMULA",
            "Training minimises the expected cost of the chosen model plus a penalty when its output differs from a reference "
            "translation. We update W with plain gradient descent and stop when the validation cost no longer improves.",
        ],
    ),
    (
        "3 Results",
        [
            "SYMBOLS",
            "Across forty reports the routed system reached a quality score of 0.91 against 0.92 for the large model, while the "
            "average time per page dropped from 3.1 seconds to 1.4 seconds. Most of the saving came from captions and table cells, "
            "which the router sent to the smallest model.",
        ],
    ),
]
FORMULA = "k* = argmax_k ( W_k · x + b_k ),   Σ_k p(k | x) = 1"
SYMBOLS = "The router keeps latency ≤ 2 s per page, uses α = 0.5 and β ≈ 0.01, and every route k ∈ K is checked → logged."
SLIDES = [
    (
        "Why route paragraphs?",
        [
            "One large model for every block is slow",
            "Captions and tables need different handling",
            "Small models are good enough for easy text",
        ],
    ),
    (
        "Results at a glance",
        ["Quality 0.91 versus 0.92 for the large model", "1.4 s per page instead of 3.1 s", "Biggest saving on captions and table cells"],
    ),
]


def text_pdf() -> pymupdf.Document:
    doc = pymupdf.open()
    page = doc.new_page(width=612, height=792)
    page.insert_textbox(pymupdf.Rect(72, 60, 540, 100), TITLE, fontsize=17, fontname="tibo", align=pymupdf.TEXT_ALIGN_CENTER)
    page.insert_textbox(pymupdf.Rect(72, 100, 540, 120), "Anonymous Authors", fontsize=11, fontname="tiro", align=pymupdf.TEXT_ALIGN_CENTER)
    page.insert_textbox(pymupdf.Rect(110, 130, 502, 130 + 92), ABSTRACT, fontsize=9.5, fontname="tiro", align=pymupdf.TEXT_ALIGN_JUSTIFY)
    columns = [pymupdf.Rect(72, 235, 300, 740), pymupdf.Rect(312, 235, 540, 740)]
    col, y = 0, columns[0].y0
    for heading, paragraphs in SECTIONS:
        blocks = [(heading, "tibo", 11, 8)] + [
            (FORMULA if p == "FORMULA" else SYMBOLS if p == "SYMBOLS" else p, "tiro", 10, 8) for p in paragraphs
        ]
        for text, font, size, gap in blocks:
            rect = columns[col]
            height = _height(text, font, size, rect.width)
            if y + height > rect.y1 and col == 0:
                col, y = 1, columns[1].y0
                rect = columns[col]
            align = (
                pymupdf.TEXT_ALIGN_CENTER if text == FORMULA else pymupdf.TEXT_ALIGN_LEFT if font == "tibo" else pymupdf.TEXT_ALIGN_JUSTIFY
            )
            page.insert_textbox(
                pymupdf.Rect(rect.x0, y, rect.x1, y + height + 4), text, fontsize=size, fontname=_font(page, text, font), align=align
            )
            y += height + gap
    page.insert_textbox(pymupdf.Rect(72, 752, 540, 770), "1", fontsize=9, fontname="tiro", align=pymupdf.TEXT_ALIGN_CENTER)
    return doc


def _font(page: pymupdf.Page, text: str, font: str) -> str:
    """Phông dựng sẵn của PDF (Times) chỉ mã hoá chữ Latin; câu có Σ, ≤, ∈ dùng Droid Sans Fallback có sẵn trong MuPDF."""
    if text.isascii():
        return font
    page.insert_font(fontname="sym", fontbuffer=pymupdf.Font("cjk").buffer)
    return "sym"


def _height(text: str, font: str, size: float, width: float) -> float:
    """Chiều cao khối chữ khi ngắt dòng trong `width`, đo bằng chính pymupdf trên một trang nháp."""
    for lines in range(1, 40):
        scratch = pymupdf.open()
        page = scratch.new_page()
        if (
            page.insert_textbox(pymupdf.Rect(0, 0, width, lines * size * 1.25 + 2), text, fontsize=size, fontname=_font(page, text, font))
            >= 0
        ):
            return lines * size * 1.25
    raise ValueError(f"khối chữ quá dài: {text[:40]}")


def image_page(doc: pymupdf.Document, img: Image.Image, width: float, height: float) -> None:
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=88)
    doc.new_page(width=width, height=height).insert_image(pymupdf.Rect(0, 0, width, height), stream=buf.getvalue())


def scan_pdf(text: pymupdf.Document) -> pymupdf.Document:
    pix = text[0].get_pixmap(dpi=150, colorspace=pymupdf.csGRAY)
    img = Image.frombytes("L", (pix.width, pix.height), pix.samples)
    img = img.rotate(0.8, resample=Image.Resampling.BICUBIC, fillcolor=255)  # giấy đặt hơi lệch trên máy scan
    doc = pymupdf.open()
    image_page(doc, img, 612, 792)
    return doc


def slides_pdf() -> pymupdf.Document:
    draft, out = pymupdf.open(), pymupdf.open()
    for title, bullets in SLIDES:
        page = draft.new_page(width=960, height=540)
        page.draw_rect(page.rect, color=None, fill=(0.07, 0.09, 0.14))
        page.draw_rect(pymupdf.Rect(60, 150, 66, 400), color=None, fill=(0.35, 0.65, 1.0))
        page.insert_text((60, 110), title, fontsize=40, fontname="hebo", color=(1, 1, 1))
        for i, bullet in enumerate(bullets):
            page.insert_text((90, 190 + i * 75), bullet, fontsize=26, fontname="helv", color=(0.82, 0.88, 0.97))
        pix = page.get_pixmap(dpi=144)
        image_page(out, Image.frombytes("RGB", (pix.width, pix.height), pix.samples), 960, 540)
    return out


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("dùng: make-ci-samples.py <thư mục ra>")
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    text = text_pdf()
    text.save(out / "text.pdf")
    scan_pdf(text).save(out / "scan.pdf")
    slides_pdf().save(out / "slides.pdf")
    for name in ("text.pdf", "scan.pdf", "slides.pdf"):
        print(out / name)


if __name__ == "__main__":
    main()
