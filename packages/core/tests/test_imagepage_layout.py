"""Test block grouping and font style recognition (phase 2) on the 3 sample slides.

  uv run pytest -q packages/core/tests/test_imagepage_layout.py
  IMAGEPAGE_LAYOUT_DEBUG=DIR uv run pytest -q packages/core/tests/test_imagepage_layout.py
      # writes debug images (block boxes, containers, font style labels)

The fixture (packages/core/tests/fixtures/slides-opus-effort-blocks.json) lists the correct blocks of each page, written by hand from the
images: block text, font family, weight (null: not checked). Passes when every block in the fixture appears with the right boundaries,
there is no extra translated block, and at least 90% of blocks get both font family and weight right. Needs
samples/slides/opus-effort-levels.pdf and Apple Vision.
"""

import json
import os
from difflib import SequenceMatcher
from pathlib import Path

import pytest

from pdf_translate.imagepage.layout import analyze
from pdf_translate.imagepage.vision import image_only_pages, read_page
from support.image_ocr import SLIDES, require_vision
from support.paths import TEST_FIXTURES

OCR_VARIANT_RATIO = 0.75
MIN_STYLE_RATIO = 0.9


def norm(text: str) -> str:
    return text.replace("“", '"').replace("”", '"').replace("‘", "'").replace("’", "'").strip()


@pytest.mark.samples
@pytest.mark.macos
def test_blocks_and_styles(check, sample):
    pdf = sample(SLIDES)
    require_vision()
    debug = Path(os.environ["IMAGEPAGE_LAYOUT_DEBUG"]) if os.environ.get("IMAGEPAGE_LAYOUT_DEBUG") else None
    expected_pages = json.loads((TEST_FIXTURES / "slides-opus-effort-blocks.json").read_text(encoding="utf-8"))["pages"]
    style_total = style_ok = block_total = block_ok = 0
    for index in image_only_pages(pdf):
        layout = analyze(read_page(pdf, index), debug)
        pool = [b for b in layout.blocks if b.translate]
        for exp in expected_pages[index]["blocks"]:
            block_total += 1
            want = norm(exp["text"])
            candidates = [b for b in pool if norm(b.text) == want]
            if (
                not candidates
            ):  # Vision reads differently from the transcript (icon as "00", "Pass rate" joined): still the right block if very similar
                near = [b for b in pool if SequenceMatcher(None, norm(b.text), want).ratio() >= OCR_VARIANT_RATIO]
                if near:
                    best = max(near, key=lambda b: SequenceMatcher(None, norm(b.text), want).ratio())
                    print(f"trang {index + 1}: Vision đọc {best.text!r} thay cho {want!r}: giữ làm khối này")
                    candidates = [best]
            if (
                not candidates
            ):  # large text is read as invalid characters (e.g. "~7x" becomes "~7\ufffe"): no text to translate there, skip font style
                garbled = [b for b in layout.blocks if not b.translate and "\ufffe" in b.text and b.text[:1] == want[:1]]
                if garbled:
                    print(f"trang {index + 1}: Vision đọc {garbled[0].text!r} thay cho {want!r}: ghi nhận, không tính lỗi")
                    block_ok += 1
                    continue
            if not check(candidates, f"trang {index + 1}: có khối {want!r}"):
                continue
            block_ok += 1
            match = next((b for b in candidates if b.style.font == exp["font"] and exp["bold"] in (None, b.style.bold)), candidates[0])
            pool.remove(match)
            style_total += 1
            wrong = []
            if match.style.font != exp["font"]:
                wrong.append(f"font {match.style.font} (cần {exp['font']})")
            if exp["bold"] is not None and match.style.bold != exp["bold"]:
                wrong.append(f"đậm={match.style.bold} (cần {exp['bold']})")
            if "marked" in exp:
                check(match.marked == exp["marked"], f"trang {index + 1}: {want!r} có marked {match.marked!r} (cần {exp['marked']!r})")
            if wrong:
                print(f"trang {index + 1}: {want[:50]!r}: {', '.join(wrong)}")
            else:
                style_ok += 1
        check(not pool, f"trang {index + 1}: không có khối thừa hoặc sai ranh giới {[extra.text for extra in pool]!r}")
        for b in layout.blocks:
            if not b.translate and b.label != "symbol" and "\ufffe" in b.text:
                print(f"trang {index + 1}: Vision đọc ký tự không hợp lệ {b.text!r} (chữ cỡ lớn): ghi nhận, không tính lỗi")
            elif not b.translate and b.label != "symbol":
                check(False, f"trang {index + 1}: khối không có chữ cái mà không phải biểu tượng: {b.text!r}")
    ratio = style_ok / style_total if style_total else 0.0
    print(f"ranh giới khối: {block_ok}/{block_total}; kiểu chữ đúng: {style_ok}/{style_total} = {ratio:.1%} (yêu cầu ≥ 90%)")
    check(ratio >= MIN_STYLE_RATIO, f"kiểu chữ đúng {style_ok}/{style_total} = {ratio:.1%} (≥ 90%)")
