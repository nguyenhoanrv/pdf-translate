"""Test the Apple Vision text reading route (phase 1): correct word ratio against the hand transcript, detection of image-only pages, the
hidden text layer.

  uv run pytest -q packages/core/tests/test_imagepage_vision.py

Default: samples/slides/opus-effort-levels.pdf with packages/core/tests/fixtures/slides-opus-effort.txt (each page starts with a
"## page N" line). The ratio is the number of transcript words Vision reads correctly divided by the total number of transcript words,
ignoring order; extra words Vision reads (icons, strokes) are only listed.

Environment variables (replacing the old script's command-line arguments), e.g. to measure the slide decks of
packages/core/tests/support/make-slide-samples.py:
  IMAGEPAGE_VISION_PDF=samples/slides/dark-deck.pdf IMAGEPAGE_VISION_FIXTURE=packages/core/tests/fixtures/slides-dark-deck.txt
  IMAGEPAGE_VISION_MIN=0.98 (minimum correct word ratio), IMAGEPAGE_VISION_KEEP=DIR (keep the hidden-text-layer PDF).
The image-only page detection on BERT and the scanned Attention does not need Vision.
"""

import os
import re
from collections import Counter
from pathlib import Path

import pypdfium2 as pdfium
import pytest

from pdf_translate.glossary import page_texts
from pdf_translate.imagepage.vision import image_only_pages, read_page, write_text_layer_pdf
from support.image_ocr import SLIDES, require_vision
from support.paths import REPO, TEST_FIXTURES

DEFAULT_MIN_RATIO = 0.98
MAX_LAYER_MISSING = 0.05  # the hidden text layer misses at most 5% of the words Vision read


def tokens(text: str) -> Counter:
    text = text.replace("“", '"').replace("”", '"').replace("‘", "'").replace("’", "'")
    return Counter(re.findall(r"\S+", text))


def fixture_pages(path: Path) -> list[str]:
    parts = re.split(r"^## page \d+\s*$", path.read_text(encoding="utf-8"), flags=re.M)
    return [p.strip() for p in parts[1:]]


def env_path(name: str) -> Path | None:
    value = os.environ.get(name)
    if not value:
        return None
    path = Path(value)
    return path if path.is_absolute() else REPO / path


@pytest.mark.samples
@pytest.mark.macos
def test_word_accuracy_and_text_layer(check, sample, tmp_path):
    pdf = env_path("IMAGEPAGE_VISION_PDF") or sample(SLIDES)
    fixture = env_path("IMAGEPAGE_VISION_FIXTURE") or TEST_FIXTURES / "slides-opus-effort.txt"
    min_ratio = float(os.environ.get("IMAGEPAGE_VISION_MIN") or DEFAULT_MIN_RATIO)
    keep = env_path("IMAGEPAGE_VISION_KEEP")
    require_vision()

    pages = image_only_pages(pdf)
    expected_pages = fixture_pages(fixture)
    print(f"{pdf.name}: trang chỉ có ảnh = {[p + 1 for p in pages]}, fixture có {len(expected_pages)} trang")
    check(pages == list(range(len(expected_pages))), f"image_only_pages = {pages} khớp {len(expected_pages)} trang của fixture")

    right = total = 0
    scans = {}
    for i in pages:
        scan = read_page(pdf, i)
        scans[i] = scan
        want, got = tokens(expected_pages[i]), tokens(" ".join(ln.text for ln in scan.lines))
        missing, extra = want - got, got - want
        page_right = sum(want.values()) - sum(missing.values())
        right, total = right + page_right, total + sum(want.values())
        print(f"trang {i + 1}: {len(scan.lines)} dòng, {page_right}/{sum(want.values())} từ đúng ({page_right / sum(want.values()):.1%})")
        if missing:
            print(f"   thiếu hoặc sai: {sorted(missing.elements())}")
        if extra:
            print(f"   thừa: {sorted(extra.elements())}")
        check(not any(len(ln.words) == 0 for ln in scan.lines), f"trang {i + 1}: mỗi dòng có từ")
    ratio = right / total if total else 0.0
    print(f"tổng: {right}/{total} từ đúng = {ratio:.2%} (yêu cầu ≥ {min_ratio:.0%})")
    check(ratio >= min_ratio, f"tỉ lệ từ đúng {right}/{total} = {ratio:.2%} (≥ {min_ratio:.0%})")

    out = (keep or tmp_path) / "text-layer.pdf"
    out.parent.mkdir(parents=True, exist_ok=True)
    write_text_layer_pdf(pdf, {i: sc.lines for i, sc in scans.items()}, out)
    layer = page_texts(out)
    for i in pages:
        vision_text = " ".join(ln.text for ln in scans[i].lines)
        lacking = tokens(layer[i]) and sum((tokens(vision_text) - tokens(layer[i])).values()) > MAX_LAYER_MISSING * sum(
            tokens(vision_text).values()
        )
        check(not lacking, f"lớp chữ ẩn trang {i + 1} không thiếu chữ so với Vision (≤ 5%)")
    print(f"lớp chữ ẩn: {sum(len(t) for t in layer)} ký tự; mẫu: {layer[0][:90]!r}")


@pytest.mark.samples
@pytest.mark.parametrize(("rel", "expect"), [("bert/bert.pdf", "none"), ("scan/attention-scanned.pdf", "all")])
def test_image_only_detection(check, sample, rel, expect):
    pdf = sample(rel)
    total = len(pdfium.PdfDocument(str(pdf)))
    pages = image_only_pages(pdf)
    ok = pages == [] if expect == "none" else pages == list(range(total))
    check(ok, f"image_only_pages({rel}) = {len(pages)}/{total} trang ({'không trang nào' if expect == 'none' else 'mọi trang'})")
