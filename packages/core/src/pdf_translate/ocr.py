"""OCR for scanned PDFs: detect image-only PDFs, run OCRmyPDF, then move the text layer above the image.

The text recognition engine is RapidOCR (plugin pdf_translate.ocr_rapid), not Tesseract: the scan translation keeps 97.0% of the
text versus 94.7% for Tesseract + deskew on the 12-page test set, and the machine needs no extra program installed
(plans/reports/eval-261125-2133-duong-scan-rapidocr.md). OCRmyPDF still handles page splitting, deskewing, building the text layer
and merging it into the PDF.

OCRmyPDF draws the invisible text layer BEFORE the image in the content stream, so when BabelDOC replaces that layer with visible
translated text (OCR workaround mode: white box + black text), the translation sits under the image and does not show.
text_on_top() reverses the drawing order so the text layer sits above the image.

`--deskew` straightens the page image before recognition. Without it, a scanned page tilted by as little as 0.3-1 degrees gets a
text layer tilted the same way, and BabelDOC skips tilted text so the whole page is left untranslated
(plans/reports/eval-261125-2133-duong-scan-rapidocr.md). The straightened image lives in the OCRed PDF, so later steps build pages
from that PDF rather than from the original scan.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

MIN_CHARS_PER_PAGE = 50


def chars_per_page(pdf: Path) -> list[int]:
    import pypdfium2 as pdfium

    doc = pdfium.PdfDocument(str(pdf))
    return [len(doc[i].get_textpage().get_text_range().strip()) for i in range(len(doc))]


def is_scanned(pdf: Path) -> bool:
    """Scanned if at least 80% of the pages have almost no text layer."""
    counts = chars_per_page(pdf)
    if not counts:
        return False
    return sum(c < MIN_CHARS_PER_PAGE for c in counts) >= 0.8 * len(counts)


def ocrmypdf_command() -> list[str]:
    """Command that runs OCRmyPDF: `python -m ocrmypdf` with the running Python itself when it has OCRmyPDF (always true for the
    repo and the bundled core), otherwise the `ocrmypdf` executable on PATH.

    The running Python is preferred because the `pdf_translate.ocr_rapid` plugin must be importable inside the OCRmyPDF process,
    and another OCRmyPDF on PATH (Homebrew, `uv tool`) runs on a different Python whose binary libraries do not match the core's
    `PYTHONPATH`."""
    import importlib.util

    if importlib.util.find_spec("ocrmypdf") is not None:
        return [sys.executable, "-m", "ocrmypdf"]
    found = shutil.which("ocrmypdf")
    if found is None:
        raise FileNotFoundError("không tìm thấy ocrmypdf; cài thêm: uv tool install ocrmypdf")
    return [found]


def ocr_pdf(src: Path, dst: Path, lang: str = "eng", deskew: dict[int, float] | None = None) -> int:
    """OCR src into dst (text layer above the image). Return the number of pages whose text layer was moved. `lang`: OCR code of
    the source language (`eng`, `jpn`; see `source_lang.OCR_CODES`).

    `deskew`, if given, is filled with {1-based page number: angle the page image was straightened by (degrees, as in Pillow
    `rotate`)} for the pages just OCRed; pages that already had a text layer (skipped by --skip-text) are absent."""
    from .source_lang import from_ocr_code

    from_ocr_code(lang)  # ValueError if this is not the code of a supported source language
    with tempfile.TemporaryDirectory(prefix="pdf-translate-ocr-") as tmp:
        raw = Path(tmp) / "ocr.pdf"
        angles = Path(tmp) / "deskew.jsonl"
        env = {**os.environ, "PDF_TRANSLATE_DESKEW_LOG": str(angles)}
        subprocess.run(
            [*ocrmypdf_command(), "--plugin", "pdf_translate.ocr_rapid", "-l", lang, "--skip-text", "--deskew", str(src), str(raw)],
            check=True,
            stdout=sys.stderr,
            env=env,
        )  # stdout is reserved for the --progress-json JSONL
        if deskew is not None and angles.is_file():
            for line in angles.read_text(encoding="utf-8").splitlines():
                row = json.loads(line)
                deskew[int(row["page"])] = float(row["angle"])
        return text_on_top(raw, dst)


def text_on_top(src: Path, dst: Path) -> int:
    import pikepdf
    from pikepdf import Name, Operator, parse_content_stream, unparse_content_stream

    moved = 0
    with pikepdf.open(str(src)) as pdf:
        for page in pdf.pages:
            groups, current, depth = [], [], 0
            for operands, op in parse_content_stream(page):
                current.append((operands, op))
                if op == Operator("q"):
                    depth += 1
                elif op == Operator("Q"):
                    depth -= 1
                if depth == 0:
                    groups.append(current)
                    current = []
            if current:
                groups.append(current)
            xobjects = page.Resources.get("/XObject", pikepdf.Dictionary())

            def is_text_group(group):
                for operands, op in group:
                    if op == Operator("Do") and operands:
                        xo = xobjects.get(operands[0])
                        if xo is not None and xo.get("/Subtype") == Name.Form:
                            return True
                return False

            text_groups = [g for g in groups if is_text_group(g)]
            other_groups = [g for g in groups if not is_text_group(g)]
            if text_groups and groups != other_groups + text_groups:
                page.Contents = pdf.make_stream(unparse_content_stream([i for g in other_groups + text_groups for i in g]))
                moved += 1
        pdf.save(str(dst))
    return moved
