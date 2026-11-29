"""OCRmyPDF plugin that uses RapidOCR (PP-OCRv6 small) instead of Tesseract, through OCRmyPDF 17's `generate_ocr` API.

  ocrmypdf --plugin pdf_translate.ocr_rapid -l eng --skip-text --deskew in.pdf out.pdf

OCRmyPDF handles the rest as it does with Tesseract: rendering pages, deskewing, building the invisible text layer with fpdf2 and
merging it into the original PDF. Because it is the same text-layer builder, `pdf_translate.ocr.text_on_top` works unchanged.

Configuration follows plans/reports/eval-261125-1239-ocr-linux-thay-apple-vision.md and eval-261125-2133-duong-scan-rapidocr.md:
the angle classifier is off, CJK text lines are dropped (only with `-l eng`; `-l jpn` keeps Japanese and groups character boxes
into words), `Det.unclip_ratio` keeps its default because scanned pages are dense document pages (1.8 makes adjacent lines
overlap), and reading order is sorted with XY-cut because BabelDOC builds paragraphs in the order of the text in the PDF.
`Rec.rec_batch_num` = 1: the default is 6 lines per batch, and lines in the same batch are padded to the widest one; measured on
3 pages (257 lines, same model, same text), a full read dropped from 22 to 8.5 CPU seconds.

The shared engine, model and text line reading live in `rapid_engine.py`.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

from ocrmypdf import hookimpl
from ocrmypdf.hocrtransform import BoundingBox, OcrClass, OcrElement
from ocrmypdf.pluginspec import OcrEngine, OrientationConfidence

from . import rapid_engine

DESKEW_LOG_ENV = "PDF_TRANSLATE_DESKEW_LOG"
_PAGE_PREFIX = re.compile(r"^(\d+)_")

_engine = rapid_engine.get_engine


def read_lines(
    image, lang: str = "en"
) -> list[tuple[str, float, tuple[float, float, float, float], list[tuple[str, tuple[float, float, float, float]]]]]:
    """(text, confidence, line box, [(word, word box)]) in pixels of the BGR image, sorted in reading order. `lang` "en" drops CJK
    lines; "ja" keeps Japanese (see `raw_lines`)."""
    lines = [line[:4] for line in rapid_engine.raw_lines(image, _engine(), lang)]
    return [lines[i] for i in reading_order([line[2] for line in lines])]


def reading_order(boxes: list[tuple[float, float, float, float]]) -> list[int]:
    """Reading order of the line boxes by recursive XY-cut: each step cuts at the widest gap, horizontal or vertical, then reads
    the top part before the bottom part and the left part before the right part. RapidOCR returns lines by y across the whole
    page, so a two-column page comes out left-right-left-right; BabelDOC builds paragraphs in the order of the text in the PDF
    and would cut every line into its own paragraph.

    When two columns are aligned line by line there are also horizontal gaps between the rows, but they are narrower than the
    gutter between the columns, so picking the widest gap splits the columns first. RapidOCR's detection boxes are taller than
    the text and adjacent lines often touch; each box is shrunk vertically by 20% of its height when looking for horizontal gaps.
    """

    def widest_gap(lo_hi: list[tuple[float, float]]) -> tuple[float, float]:
        """(width, midpoint) of the widest gap between the intervals [lo, hi]; (0, 0) when there is none."""
        best, end = (0.0, 0.0), None
        for lo, hi in sorted(lo_hi):
            if end is not None and lo - end > best[0]:
                best = (lo - end, (end + lo) / 2)
            end = hi if end is None else max(end, hi)
        return best

    def split(idx: list[int]) -> list[int]:
        if len(idx) > 1:
            shrink = {i: 0.2 * (boxes[i][3] - boxes[i][1]) for i in idx}
            spans = {1: [(boxes[i][1] + shrink[i], boxes[i][3] - shrink[i]) for i in idx], 0: [(boxes[i][0], boxes[i][2]) for i in idx]}
            (width, cut), axis = max((widest_gap(spans[a]), a) for a in (1, 0))
            if width > 0:
                first = [i for i, (lo, hi) in zip(idx, spans[axis]) if (lo + hi) / 2 < cut]
                second = [i for i in idx if i not in set(first)]
                return split(first) + split(second)
        return sorted(idx, key=lambda i: (boxes[i][1], boxes[i][0]))

    return split(list(range(len(boxes))))


def _page_angle(input_file: Path) -> float:
    import math

    import cv2
    import numpy as np

    r = _engine(det_only=True)(cv2.imread(str(input_file), cv2.IMREAD_COLOR), use_det=True, use_cls=False, use_rec=False)
    if r.boxes is None:
        return 0.0
    angles = []
    for poly in r.boxes:
        p = np.asarray(poly, dtype=float).reshape(-1, 2)
        dx, dy = p[1] - p[0]
        if dx > 3 * max(1.0, np.linalg.norm(p[3] - p[0])):  # long lines only, short word boxes give noisy angles
            angles.append(math.degrees(math.atan2(dy, dx)))
    return float(np.median(angles)) if len(angles) >= 3 else 0.0


def _record_deskew(input_file: Path, angle: float) -> None:
    """Record the angle used to straighten a page into the file named by `ocr.ocr_pdf` (variable DESKEW_LOG_ENV), one JSON line
    per page.

    OCRmyPDF rotates the page image around its center by exactly this angle, so the text layer's frame differs from the original
    PDF's frame; the paragraph map needs the angle to bring paragraph boxes back into the original PDF frame the app displays.
    The page number (1-based) comes from OCRmyPDF 17's image file name `000003_rasterize.png`: the test
    packages/core/tests/test_deskew_box.py fails as soon as the name changes. Without the environment variable, or when the name
    does not match, nothing is written."""
    path = os.environ.get(DESKEW_LOG_ENV)
    match = _PAGE_PREFIX.match(Path(input_file).name)
    if not path or not match:
        return
    with open(path, "a", encoding="utf-8") as f:
        f.write(json.dumps({"page": int(match.group(1)), "angle": angle}) + "\n")


class RapidOcrEngine(OcrEngine):
    @staticmethod
    def version() -> str:
        from importlib.metadata import version

        return version("rapidocr")

    @staticmethod
    def creator_tag(options) -> str:
        return f"RapidOCR {RapidOcrEngine.version()}"

    def __str__(self) -> str:
        return f"RapidOCR {self.version()}"

    @staticmethod
    def languages(options) -> set[str]:
        return {"eng", "jpn"}

    @staticmethod
    def get_orientation(input_file: Path, options) -> OrientationConfidence:
        return OrientationConfidence(angle=0, confidence=0.0)

    @staticmethod
    def get_deskew(input_file: Path, options) -> float:
        """Page skew (degrees) for --deskew: median angle of the top edges of the line boxes RapidOCR's detector finds.

        The image's y axis points down, so a line sloping down to the right gives a positive angle; OCRmyPDF rotates the image
        with Pillow `rotate(angle)` (counter-clockwise), which is the right direction to straighten it.
        """
        angle = _page_angle(input_file)
        _record_deskew(input_file, angle)
        return angle

    @staticmethod
    def supports_generate_ocr() -> bool:
        return True

    @staticmethod
    def generate_ocr(input_file: Path, options, page_number: int = 0) -> tuple[OcrElement, str]:
        import cv2
        from PIL import Image

        with Image.open(input_file) as img:
            dpi = img.info.get("dpi", (300, 300))
            dpi = float(dpi[0] if isinstance(dpi, tuple) else dpi)
        image = cv2.imread(str(input_file), cv2.IMREAD_COLOR)
        h, w = image.shape[:2]  # pyright: ignore[reportOptionalMemberAccess] - cv2.imread is annotated optional; OCRmyPDF hands a page image it just wrote
        page = OcrElement(ocr_class=OcrClass.PAGE, bbox=BoundingBox(0, 0, w, h), dpi=dpi, page_number=page_number)
        texts = []
        code = (
            "jpn" if "jpn" in (getattr(options, "languages", None) or []) else "eng"
        )  # language from OCRmyPDF's `-l` (ocr.ocr_pdf sets it from the source language)
        for text, conf, (x0, y0, x1, y1), words in read_lines(image, "ja" if code == "jpn" else "en"):
            line = OcrElement(ocr_class=OcrClass.LINE, bbox=BoundingBox(x0, y0, x1, y1), confidence=conf, language=code)
            for word, (a, b, c, d) in words:
                line.children.append(OcrElement(ocr_class=OcrClass.WORD, bbox=BoundingBox(a, b, c, d), text=word, confidence=conf))
            page.children.append(line)
            texts.append(text)
        return page, "\n".join(texts) + "\n"

    @staticmethod
    def generate_hocr(input_file: Path, output_hocr: Path, output_text: Path, options) -> None:
        raise NotImplementedError("RapidOcrEngine chỉ hỗ trợ generate_ocr() (bộ dựng fpdf2)")

    @staticmethod
    def generate_pdf(input_file: Path, output_pdf: Path, output_text: Path, options) -> None:
        raise NotImplementedError("RapidOcrEngine chỉ hỗ trợ generate_ocr() (bộ dựng fpdf2)")


@hookimpl
def initialize(plugin_manager):
    # The built-in Tesseract plugin always checks for the tesseract program at startup (check_options), even when another
    # engine is used. The whole plugin cannot be blocked (set_blocked): the OCRmyPDF 17 core still reads options.tesseract,
    # which that plugin registers. So only its check_options function is replaced with a no-op.
    pm = getattr(plugin_manager, "pluggy_manager", plugin_manager)
    for impl in pm.hook.check_options.get_hookimpls():
        if impl.plugin_name == "ocrmypdf.builtin_plugins.tesseract_ocr":
            impl.function = lambda options: None


@hookimpl
def get_ocr_engine(options):
    return RapidOcrEngine()
