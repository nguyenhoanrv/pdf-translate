"""OCR cho PDF scan: phát hiện PDF chỉ có ảnh, chạy OCRmyPDF, rồi đưa lớp chữ lên trên ảnh.

Engine đọc chữ là RapidOCR (plugin pdf_translate.ocr_rapid), không phải Tesseract: bản dịch scan giữ được 97,0% chữ so với
94,7% của Tesseract + deskew trên bộ thử 12 trang, và máy không phải cài thêm chương trình nào
(plans/reports/eval-261125-2133-duong-scan-rapidocr.md). OCRmyPDF vẫn lo tách trang, xoay thẳng, dựng lớp chữ và ghép vào PDF.

OCRmyPDF vẽ lớp chữ ẩn TRƯỚC ảnh trong content stream, nên khi BabelDOC thay lớp chữ đó bằng chữ dịch nhìn thấy
được (chế độ OCR workaround: ô trắng + chữ đen), chữ dịch nằm dưới ảnh và không hiện ra. text_on_top() đảo thứ tự
vẽ để lớp chữ nằm trên ảnh.

`--deskew` xoay thẳng ảnh trang trước khi đọc. Không có nó, trang scan nghiêng dù chỉ 0,3-1 độ có lớp chữ nghiêng theo,
và BabelDOC bỏ qua chữ nghiêng nên cả trang không được dịch (plans/reports/eval-261125-2133-duong-scan-rapidocr.md).
Ảnh đã xoay thẳng nằm trong PDF đã OCR, nên các bước sau dựng trang từ PDF đó chứ không từ bản scan gốc.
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
    """Scan nếu ít nhất 80% số trang gần như không có lớp chữ."""
    counts = chars_per_page(pdf)
    if not counts:
        return False
    return sum(c < MIN_CHARS_PER_PAGE for c in counts) >= 0.8 * len(counts)


def ocrmypdf_command() -> list[str]:
    """Lệnh chạy OCRmyPDF: `python -m ocrmypdf` bằng chính Python đang chạy khi nó có OCRmyPDF (luôn đúng với repo và lõi đóng gói),
    không thì tệp `ocrmypdf` trên PATH.

    Ưu tiên Python đang chạy vì plugin `pdf_translate.ocr_rapid` phải nạp được trong tiến trình OCRmyPDF, và một bản OCRmyPDF khác
    trên PATH (Homebrew, `uv tool`) chạy bằng Python khác với thư viện nhị phân không khớp `PYTHONPATH` của lõi."""
    import importlib.util

    if importlib.util.find_spec("ocrmypdf") is not None:
        return [sys.executable, "-m", "ocrmypdf"]
    found = shutil.which("ocrmypdf")
    if found is None:
        raise FileNotFoundError("không tìm thấy ocrmypdf; cài thêm: uv tool install ocrmypdf")
    return [found]


def ocr_pdf(src: Path, dst: Path, lang: str = "eng", deskew: dict[int, float] | None = None) -> int:
    """OCR src thành dst (lớp chữ nằm trên ảnh). Trả về số trang được đảo lớp chữ. `lang`: mã OCR của ngôn ngữ nguồn (`eng`, `jpn`; xem
    `source_lang.OCR_CODES`).

    `deskew`, nếu truyền, được điền {số trang từ 1: góc đã xoay thẳng ảnh trang (độ, theo Pillow `rotate`)} của các trang vừa OCR;
    trang đã có lớp chữ (bị --skip-text bỏ qua) không có mặt."""
    from .source_lang import from_ocr_code

    from_ocr_code(lang)  # ValueError nếu không phải mã của một ngôn ngữ nguồn đã hỗ trợ
    with tempfile.TemporaryDirectory(prefix="pdf-translate-ocr-") as tmp:
        raw = Path(tmp) / "ocr.pdf"
        angles = Path(tmp) / "deskew.jsonl"
        env = {**os.environ, "PDF_TRANSLATE_DESKEW_LOG": str(angles)}
        subprocess.run(
            [*ocrmypdf_command(), "--plugin", "pdf_translate.ocr_rapid", "-l", lang, "--skip-text", "--deskew", str(src), str(raw)],
            check=True,
            stdout=sys.stderr,
            env=env,
        )  # stdout để dành cho JSONL của --progress-json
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
