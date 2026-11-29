"""Helpers shared by the OCR tests (Apple Vision image pages, RapidOCR scan path, deskewed paragraph boxes).

- `require_vision()` / `require_rapid_model()` skip the calling test when the engine cannot run on this machine.
- `hide_tesseract(monkeypatch)` drops every PATH directory holding `tesseract` for the rest of the test (subprocesses too).
- `tilt_scan(src, tmp, degrees)` builds a one-page scanned PDF from page 2 of `src` (150 dpi, rotated with Pillow, JPEG).
"""

from __future__ import annotations

import os
import shutil
from pathlib import Path

import pymupdf
import pytest
from PIL import Image

SLIDES = "slides/opus-effort-levels.pdf"  # relative to samples/, for the `sample` fixture
BERT = "bert/bert.pdf"


def require_vision() -> None:
    from pdf_translate.imagepage.vision import vision_available

    if not vision_available():
        pytest.skip("Apple Vision không có trên máy này")


def require_rapid_model() -> None:
    """Skip unless the RapidOCR engine of the scan path builds (model present or downloadable)."""
    from pdf_translate import ocr_rapid

    try:
        ocr_rapid._engine()
    except Exception as exc:  # noqa: BLE001 - any failure to build the engine means "no model here"
        pytest.skip(f"không có model RapidOCR ({exc})")


def hide_tesseract(monkeypatch: pytest.MonkeyPatch) -> None:
    dirs = [d for d in os.environ["PATH"].split(os.pathsep) if d and not (Path(d) / "tesseract").exists()]
    monkeypatch.setenv("PATH", os.pathsep.join(dirs))
    assert shutil.which("tesseract") is None, "không giấu được tesseract khỏi PATH"


def tilt_scan(src: Path, tmp: Path, degrees: float) -> tuple[Path, Image.Image]:
    """One-page scanned PDF from page 2 of `src`, rendered at 150 dpi, rotated with Pillow, then saved as JPEG."""
    with pymupdf.open(str(src)) as doc:
        page = doc[1]
        pix = page.get_pixmap(dpi=150)
        size = page.rect
    img = Image.frombytes("RGB", (pix.w, pix.h), pix.samples)
    tilted = img.rotate(degrees, resample=Image.BICUBIC, fillcolor=(255, 255, 255)) if degrees else img
    jpg = tmp / f"tilt{degrees:+.1f}.jpg"
    tilted.save(jpg, quality=80, dpi=(150, 150))
    pdf = tmp / f"tilt{degrees:+.1f}.pdf"
    out = pymupdf.open()
    out.new_page(width=size.width, height=size.height).insert_image(pymupdf.Rect(0, 0, size.width, size.height), filename=str(jpg))
    out.save(str(pdf))
    return pdf, tilted
