"""Build the five small PDFs that the golden check translates (tools/golden/fixtures/*.pdf).

  uv run python tools/golden/make-fixtures.py [out-dir]

The PDF bytes are committed and golden.py never rebuilds them: another PyMuPDF version may write different bytes,
and the golden baselines are only valid for the exact files they were recorded from. Run this script only when a
fixture must change on purpose, then re-record every baseline.

  - text.pdf:   two text pages. Page 1 is the two-column paper of packages/core/tests/support/make-ci-samples.py, page 2 is a second
                text page, so the append case can translate page 1 and then append page 2.
  - scan.pdf:   page 1 of text.pdf rasterised and slightly skewed, with no text layer (OCR path), JPEG quality 75.
  - slides.pdf: two image-only dark slides (image-page path).
  - toc.pdf:    one contents page with a page-number column, `build_source("ragged")` of packages/core/tests/support/toc.py.
  - ja.pdf:     two pages of horizontal Japanese technical text, fonts subset so the file stays small.

All text is written for this project; nothing is copied from third-party documents.
"""
import importlib.util
import io
import sys
from pathlib import Path

import pymupdf
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SUPPORT = ROOT / "packages" / "core" / "tests" / "support"
LIMIT = 200 * 1024

PAGE2 = [
    ("4 Discussion",
     "The router makes mistakes when a block mixes a caption with body text, because the layout features of the two kinds "
     "look alike. A second pass that rereads the neighbouring blocks fixes most of these cases at a small extra cost."),
    ("5 Limitations",
     "We only tested reports written in English and translated into one target language. Documents with many scanned pages "
     "need an OCR step first, and the quality of that step bounds the quality of the whole system."),
    ("6 Conclusion",
     "Routing each paragraph to a suitable model keeps translation quality high while cutting the compute of long documents. "
     "Future work will train the router on more document types and add a cheap check of the chosen model before translation."),
]

JA_PAGES = [
    ("1 はじめに",
     ["長い技術文書には、本文、図の説明、表の短い語句など、性質の異なる文章が混在している。",
      "本稿では、段落ごとに小さな翻訳モデルを選ぶ経路選択の方法を提案する。経路選択器は段落の位置と文字の大きさを特徴量として用いる。",
      "実験では、大きな単一モデルとほぼ同じ品質を保ちながら、計算量を半分以下に抑えることができた。"]),
    ("2 手法と評価",
     ["経路選択器の重みは勾配降下法で学習し、検証データでの損失が改善しなくなった時点で学習を止める。",
      "四十件の報告書で評価したところ、一ページあたりの処理時間は三・一秒から一・四秒に短縮された。",
      "今後は、より多くの種類の文書で経路選択器を学習させ、翻訳前に選んだモデルを確認する仕組みを加える予定である。"]),
]


def load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def text_pdf(ci) -> pymupdf.Document:
    doc = ci.text_pdf()
    page = doc.new_page(width=612, height=792)
    y = 72.0
    for heading, body in PAGE2:
        page.insert_textbox(pymupdf.Rect(72, y, 540, y + 16), heading, fontsize=11, fontname="tibo")
        y += 18
        height = ci._height(body, "tiro", 10, 468)
        page.insert_textbox(pymupdf.Rect(72, y, 540, y + height + 4), body, fontsize=10, fontname="tiro", align=pymupdf.TEXT_ALIGN_JUSTIFY)
        y += height + 14
    page.insert_textbox(pymupdf.Rect(72, 752, 540, 770), "2", fontsize=9, fontname="tiro", align=pymupdf.TEXT_ALIGN_CENTER)
    return doc


def scan_pdf(text: pymupdf.Document) -> pymupdf.Document:
    """Same page as make-ci-samples.scan_pdf (150 dpi, grey, 0.8 degree skew) but a lower JPEG quality, to stay under the size limit."""
    pix = text[0].get_pixmap(dpi=150, colorspace=pymupdf.csGRAY)
    img = Image.frombytes("L", (pix.width, pix.height), pix.samples).rotate(0.8, resample=Image.Resampling.BICUBIC, fillcolor=255)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=75)
    doc = pymupdf.open()
    doc.new_page(width=612, height=792).insert_image(pymupdf.Rect(0, 0, 612, 792), stream=buf.getvalue())
    return doc


def ja_pdf() -> pymupdf.Document:
    doc = pymupdf.open()
    font = pymupdf.Font("japan")
    for heading, paragraphs in JA_PAGES:
        page = doc.new_page(width=595, height=842)
        page.insert_font(fontname="ja", fontbuffer=font.buffer)
        page.insert_text((72, 90), heading, fontname="ja", fontsize=16)
        y = 120.0
        for paragraph in paragraphs:
            rect = pymupdf.Rect(72, y, 523, y + 80)
            left = page.insert_textbox(rect, paragraph, fontname="ja", fontsize=11, lineheight=1.6)
            if left < 0:
                raise ValueError(f"paragraph does not fit: {paragraph[:20]}")
            y += 80 - left + 12
    return doc


def main() -> None:
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent / "fixtures"
    out.mkdir(parents=True, exist_ok=True)
    ci = load("make_ci_samples", SUPPORT / "make-ci-samples.py")
    toc = load("toc_fixtures", SUPPORT / "toc.py")
    text = text_pdf(ci)
    docs = {"text.pdf": text, "scan.pdf": scan_pdf(text), "slides.pdf": ci.slides_pdf(), "toc.pdf": toc.build_source("ragged"), "ja.pdf": ja_pdf()}
    for name, doc in docs.items():
        doc.subset_fonts()  # the symbol fallback font of text.pdf is a full CJK font otherwise
        path = out / name
        doc.save(path, garbage=4, deflate=True)
        size = path.stat().st_size
        if size > LIMIT:
            sys.exit(f"{name} is {size} bytes, over the {LIMIT} byte limit")
        print(f"{name}: {size} bytes")


if __name__ == "__main__":
    main()
