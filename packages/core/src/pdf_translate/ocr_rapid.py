"""Plugin OCRmyPDF dùng RapidOCR (PP-OCRv6 small) thay Tesseract, qua API `generate_ocr` của OCRmyPDF 17.

  ocrmypdf --plugin pdf_translate.ocr_rapid -l eng --skip-text --deskew in.pdf out.pdf

OCRmyPDF lo phần còn lại như với Tesseract: render trang, xoay thẳng, dựng lớp chữ ẩn bằng fpdf2 rồi ghép vào PDF gốc.
Vì cùng một bộ dựng lớp chữ, `pdf_translate.ocr.text_on_top` dùng được nguyên như cũ.

Cấu hình theo plans/reports/eval-261125-1239-ocr-linux-thay-apple-vision.md và eval-261125-2133-duong-scan-rapidocr.md:
tắt bộ phân loại góc, bỏ dòng chữ CJK (chỉ với `-l eng`; `-l jpn` giữ chữ Nhật và gom khung ký tự thành từ), giữ `Det.unclip_ratio` mặc định
vì trang scan là trang tài liệu dày chữ (1,8 làm dòng kề lấn nhau), sắp thứ tự đọc bằng XY-cut vì BabelDOC dựng đoạn theo thứ tự chữ trong
PDF. `Rec.rec_batch_num` = 1: mặc định là 6 dòng mỗi lần, mà các dòng cùng lượt bị đệm tới dòng rộng nhất; đo trên 3 trang (257 dòng, cùng
model, cùng chữ) thì đọc đủ giảm từ 22 xuống 8,5 giây CPU.

Engine, model và cách đọc dòng chữ dùng chung nằm ở `rapid_engine.py`.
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
    """(chữ, độ tin, khung dòng, [(từ, khung từ)]) theo pixel của ảnh BGR, sắp theo thứ tự đọc. `lang` "en" bỏ dòng CJK; "ja" giữ chữ Nhật
    (xem `raw_lines`)."""
    lines = [line[:4] for line in rapid_engine.raw_lines(image, _engine(), lang)]
    return [lines[i] for i in reading_order([line[2] for line in lines])]


def reading_order(boxes: list[tuple[float, float, float, float]]) -> list[int]:
    """Thứ tự đọc của các khung dòng bằng XY-cut đệ quy: mỗi lần cắt ở khoảng trống rộng nhất, ngang hay dọc, rồi đọc
    phần trên trước phần dưới, phần trái trước phần phải. RapidOCR trả dòng theo y trên toàn trang, nên trang hai cột
    ra trái-phải-trái-phải; BabelDOC dựng đoạn theo thứ tự chữ trong PDF và cắt mỗi dòng thành một đoạn.

    Hai cột thẳng hàng theo dòng thì giữa các hàng cũng có khoảng trống ngang, nhưng hẹp hơn rãnh giữa hai cột, nên
    chọn khoảng trống rộng nhất sẽ tách cột trước. Khung dò của RapidOCR rộng hơn chữ, hai dòng liền nhau hay chạm
    nhau; thu mỗi khung 20% chiều cao theo chiều dọc khi tìm khoảng trống ngang.
    """

    def widest_gap(lo_hi: list[tuple[float, float]]) -> tuple[float, float]:
        """(độ rộng, điểm giữa) của khoảng trống rộng nhất giữa các đoạn [lo, hi]; (0, 0) khi không có."""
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
        if dx > 3 * max(1.0, np.linalg.norm(p[3] - p[0])):  # chỉ dòng dài, khung từ ngắn cho góc nhiễu
            angles.append(math.degrees(math.atan2(dy, dx)))
    return float(np.median(angles)) if len(angles) >= 3 else 0.0


def _record_deskew(input_file: Path, angle: float) -> None:
    """Ghi góc đã dùng để xoay thẳng một trang vào file do `ocr.ocr_pdf` đặt tên (biến DESKEW_LOG_ENV), mỗi trang một dòng JSON.

    OCRmyPDF xoay ảnh trang quanh tâm bằng đúng góc này, nên khung của lớp chữ khác khung của PDF gốc; bản đồ đoạn cần góc để
    đưa ô đoạn về khung PDF gốc mà app hiển thị. Số trang (từ 1) lấy từ tên file ảnh `000003_rasterize.png` của OCRmyPDF 17: bài kiểm
    packages/core/tests/test_deskew_box.py báo ngay khi tên đổi. Không có biến môi trường hay tên không khớp thì không ghi gì."""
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
        """Độ nghiêng của trang (độ) cho --deskew: trung vị góc cạnh trên các khung dòng mà bộ dò của RapidOCR tìm được.

        Ảnh có trục y hướng xuống, nên dòng dốc xuống bên phải cho góc dương; OCRmyPDF xoay ảnh bằng Pillow
        `rotate(góc)` (ngược chiều kim đồng hồ), đúng chiều để dựng thẳng lại.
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
        )  # ngôn ngữ từ `-l` của OCRmyPDF (ocr.ocr_pdf đặt theo ngôn ngữ nguồn)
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
    # Plugin Tesseract có sẵn luôn kiểm tra chương trình tesseract lúc khởi động (check_options), kể cả khi dùng engine
    # khác. Không chặn được cả plugin (set_blocked): lõi OCRmyPDF 17 vẫn đọc options.tesseract do plugin đó đăng ký.
    # Nên chỉ thay riêng hàm check_options của nó bằng hàm rỗng.
    pm = getattr(plugin_manager, "pluggy_manager", plugin_manager)
    for impl in pm.hook.check_options.get_hookimpls():
        if impl.plugin_name == "ocrmypdf.builtin_plugins.tesseract_ocr":
            impl.function = lambda options: None


@hookimpl
def get_ocr_engine(options):
    return RapidOcrEngine()
