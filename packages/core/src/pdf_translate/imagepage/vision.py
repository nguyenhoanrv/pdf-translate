"""Đọc chữ của trang chỉ có ảnh: Apple Vision (macOS, qua pyobjc) hoặc RapidOCR (`rapid.py`, mọi nền tảng).

Một trang "chỉ có ảnh" là trang gần như không có lớp chữ mà ảnh phủ gần hết diện tích (slide xuất thành ảnh, ảnh chụp,
trang scan). Mỗi trang cho ra `PageScan`: ảnh trang (BGR), phép đổi pixel → điểm PDF và các dòng chữ Vision đọc được.
Toạ độ luôn có gốc ở góc trên trái, trục y hướng xuống (như PyMuPDF), để khớp với ảnh.
"""

import os
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import cast

import numpy as np

from .. import resource_path
from ..ocr import MIN_CHARS_PER_PAGE, chars_per_page

MIN_IMAGE_COVERAGE = 0.6  # ảnh phải phủ ít nhất ngần này diện tích trang
FULL_PAGE_IMAGE = 0.95  # một ảnh phủ kín từng này thì lấy đúng ảnh gốc thay vì render trang
RENDER_DPI = 300
MAX_RENDER_SIDE = 6000  # px, để trang khổ lớn không ngốn bộ nhớ

_WORD = re.compile(r"\S+")


@dataclass
class Word:
    text: str
    bbox_px: tuple[float, float, float, float]


@dataclass
class Line:
    text: str
    conf: float
    bbox_px: tuple[float, float, float, float]  # x0, y0, x1, y1 trên ảnh
    bbox_pt: tuple[float, float, float, float]  # cùng khung theo điểm PDF
    words: list[Word] = field(default_factory=list)


@dataclass
class PageScan:
    index: int
    image: np.ndarray  # BGR, uint8
    page_w: float  # điểm PDF
    page_h: float
    origin: tuple[float, float]  # điểm PDF của pixel (0, 0)
    pt_per_px: tuple[float, float]
    lines: list[Line] = field(default_factory=list)

    def to_pt(self, box: tuple[float, float, float, float]) -> tuple[float, float, float, float]:
        (ox, oy), (sx, sy) = self.origin, self.pt_per_px
        return (ox + box[0] * sx, oy + box[1] * sy, ox + box[2] * sx, oy + box[3] * sy)


DENSE_LINE_HEIGHT = 0.02  # chiều cao dòng trung vị / chiều cao trang dưới mức này (cùng với đủ số dòng) là trang tài liệu dày chữ nhỏ
DENSE_MIN_LINES = {
    "vision": 20,
    "rapid": 40,
}  # RapidOCR thu khung dòng nhỏ hơn và tách dòng dày hơn Vision, nên slide nhiều chữ có tới 34 dòng


def is_document_page(scan: "PageScan") -> bool:
    """Trang scan của sách hoặc bài báo (nhiều dòng chữ nhỏ), khác slide hay ảnh chụp (ít dòng, chữ lớn).

    Đo trên 13 trang mẫu và cả bộ 200 ảnh (`spike/ocr-scan/measure-dense.py`): với Vision, trang scan có dòng trung vị 1,2 đến 1,5% chiều
    cao trang và 46 đến 53 dòng, slide 2,7 đến 5%. Với RapidOCR trang scan có 50 đến 150 dòng (dòng trung vị tới 1,94%) còn slide tối đa 34
    dòng (có slide dòng trung vị 1,64%), nên ngưỡng 20 dòng của Vision làm slide bị nhận nhầm; 40 dòng tách được cả hai nhóm."""
    if len(scan.lines) < DENSE_MIN_LINES.get(image_backend() or "vision", DENSE_MIN_LINES["vision"]):
        return False
    height = scan.image.shape[0]
    return float(np.median([(ln.bbox_px[3] - ln.bbox_px[1]) / height for ln in scan.lines])) < DENSE_LINE_HEIGHT


def vision_available() -> bool:
    """True khi chạy được Apple Vision: macOS và có pyobjc-framework-Vision."""
    if sys.platform != "darwin":
        return False
    try:
        import Vision  # noqa: F401  # pyright: ignore[reportMissingImports] - pyobjc-framework-vision is a macOS-only dependency
    except ImportError:
        return False
    return hasattr(Vision, "VNRecognizeTextRequest")


def rapid_available() -> bool:
    """True khi có thư viện RapidOCR (model tự tải ở lần đọc đầu tiên)."""
    try:
        import onnxruntime  # noqa: F401
        import rapidocr  # noqa: F401
        import regex  # noqa: F401
    except ImportError:
        return False
    return True


IMAGE_OCR_ENV = "PDF_TRANSLATE_IMAGE_OCR"
BACKEND_NAMES = {"vision": "Apple Vision", "rapid": "RapidOCR"}


def image_backend() -> str | None:
    """Engine đọc chữ trang ảnh: "vision" hoặc "rapid", None nếu không có cái nào chạy được.

    Mặc định Apple Vision khi có (macOS), nơi khác RapidOCR. `PDF_TRANSLATE_IMAGE_OCR=vision|rapid` ép một trong hai (để thử RapidOCR
    ngay trên Mac); engine bị ép mà không chạy được thì trả None chứ không lặng lẽ đổi sang engine kia. Giá trị khác là lỗi."""
    forced = os.environ.get(IMAGE_OCR_ENV, "").strip().lower()
    if forced and forced not in BACKEND_NAMES:
        raise ValueError(f"{IMAGE_OCR_ENV}={forced!r}: chỉ nhận vision hoặc rapid")
    available = {"vision": vision_available, "rapid": rapid_available}
    if forced:
        return forced if available[forced]() else None
    return next((name for name, ok in available.items() if ok()), None)


def ocr_available() -> bool:
    return image_backend() is not None


def _coverage(page) -> float:
    """Tỉ lệ diện tích trang được các ảnh phủ (hợp của các khung ảnh, đo trên lưới thô)."""
    import pymupdf

    rect = page.rect
    n = 100
    grid = np.zeros((n, n), bool)
    for info in page.get_image_info():
        box = pymupdf.Rect(info["bbox"]) & rect
        if box.is_empty:
            continue
        x0, x1 = int((box.x0 - rect.x0) / rect.width * n), int(np.ceil((box.x1 - rect.x0) / rect.width * n))
        y0, y1 = int((box.y0 - rect.y0) / rect.height * n), int(np.ceil((box.y1 - rect.y0) / rect.height * n))
        grid[y0:y1, x0:x1] = True
    return float(grid.mean())


def image_only_pages(pdf: Path, counts: list[int] | None = None) -> list[int]:
    """Chỉ số các trang chỉ có ảnh: dưới 50 ký tự lớp chữ và ảnh phủ ít nhất 60% diện tích. Theo từng trang, khác `is_scanned` theo cả tài
    liệu.

    `counts` là số ký tự lớp chữ từng trang nếu đã đo (`ocr.chars_per_page`)."""
    import pymupdf

    counts = counts if counts is not None else chars_per_page(pdf)
    with pymupdf.open(str(pdf)) as doc:
        # trang xoay (/Rotate) chưa hỗ trợ: toạ độ chèn chữ và ảnh của PyMuPDF không theo hướng nhìn thấy, nên để đường cũ lo
        return [
            i
            for i, page in enumerate(doc)  # pyright: ignore[reportArgumentType] - pymupdf.Document iterates its pages (no __iter__ in its annotations)
            if i < len(counts) and counts[i] < MIN_CHARS_PER_PAGE and not page.rotation and _coverage(page) >= MIN_IMAGE_COVERAGE
        ]


def _pixmap_to_bgr(pix) -> np.ndarray:
    import cv2
    import pymupdf

    if pix.colorspace is None or pix.colorspace.n != 3:
        pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
    if pix.alpha:
        pix = pymupdf.Pixmap(pix, 0)
    rgb = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, 3)
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)


def _single_full_image(doc, page):
    """(xref, bbox) khi trang là đúng một ảnh thẳng, phủ kín trang và không có mặt nạ trong suốt; ngược lại None."""
    import pymupdf

    if page.rotation:
        return None
    infos = page.get_image_info(xrefs=True)
    big = [i for i in infos if (pymupdf.Rect(i["bbox"]) & page.rect).get_area() >= FULL_PAGE_IMAGE * page.rect.get_area()]
    if len(infos) != 1 or len(big) != 1:
        return None
    info = big[0]
    a, b, c, d = info["transform"][:4]
    if a <= 0 or d <= 0 or abs(b) > 1e-3 * a or abs(c) > 1e-3 * d or info.get("has-mask") or not info.get("xref"):
        return None
    return info["xref"], pymupdf.Rect(info["bbox"])


def page_image(pdf: Path, index: int) -> PageScan:
    """Ảnh của một trang: đúng ảnh gốc (độ phân giải thật) nếu trang là một ảnh phủ kín, không thì render 300 dpi."""
    import pymupdf

    with pymupdf.open(str(pdf)) as doc:
        page = doc[index]
        w, h = page.rect.width, page.rect.height
        full = _single_full_image(doc, page)
        if full:
            xref, bbox = full
            img = _pixmap_to_bgr(pymupdf.Pixmap(doc, xref))
            return PageScan(index, img, w, h, (bbox.x0, bbox.y0), (bbox.width / img.shape[1], bbox.height / img.shape[0]))
    import pypdfium2 as pdfium

    scale = min(RENDER_DPI / 72, MAX_RENDER_SIDE / max(w, h))
    pdoc = pdfium.PdfDocument(str(pdf))
    try:
        img = np.ascontiguousarray(pdoc[index].render(scale=scale).to_numpy()[:, :, :3])  # pyright: ignore[reportArgumentType] - pypdfium2 annotates scale as int; it takes any number; BGR theo mặc định của pypdfium2
    finally:
        pdoc.close()
    return PageScan(index, img, w, h, (0.0, 0.0), (w / img.shape[1], h / img.shape[0]))


def _utf16_range(text: str, start: int, end: int) -> tuple[int, int]:
    """NSRange đếm theo đơn vị UTF-16, khác chỉ số Python khi chuỗi có ký tự ngoài BMP."""
    lo = len(text[:start].encode("utf-16-le")) // 2
    return lo, len(text[start:end].encode("utf-16-le")) // 2


def _rect_px(obs, width: int, height: int) -> tuple[float, float, float, float]:
    """CGRect chuẩn hoá (gốc dưới trái) → khung pixel (gốc trên trái)."""
    r = obs.boundingBox()
    x0, y0 = r.origin.x * width, (1.0 - r.origin.y - r.size.height) * height
    return (x0, y0, x0 + r.size.width * width, y0 + r.size.height * height)


def recognize(
    image: np.ndarray, languages: tuple[str, ...] = ("en-US",)
) -> list[tuple[str, float, tuple[float, float, float, float], list[Word]]]:
    """Đọc chữ một ảnh BGR bằng engine của `image_backend()`. Trả về (chữ, độ tin, khung px, các từ) theo thứ tự engine trả."""
    backend = image_backend()
    if backend is None:
        raise RuntimeError("không có engine đọc chữ trang ảnh (cần Apple Vision trên macOS hoặc RapidOCR)")
    if backend == "rapid":
        from .rapid import recognize as recognize_rapid

        return recognize_rapid(image, languages)
    return _recognize_vision(image, languages)


RETRY_SCALE = 1.5  # đọc lại ảnh phóng to: Vision đọc cả trang một lần có khi bỏ sót hẳn dòng chữ nhỏ mà ảnh phóng to lại thấy
RETRY_REPLACE_BELOW = 0.6  # dòng đọc lượt đầu có độ tin thấp hơn mức này sẽ bị thay bằng dòng lượt hai nếu lượt hai tin hơn


def _overlap_share(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    """Phần diện tích của khung `a` nằm trong khung `b`."""
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    area = max(1e-9, (a[2] - a[0]) * (a[3] - a[1]))
    return max(0.0, w) * max(0.0, h) / area


def _recognize_vision(
    image: np.ndarray, languages: tuple[str, ...]
) -> list[tuple[str, float, tuple[float, float, float, float], list[Word]]]:
    """Đọc cả trang, rồi đọc lại ảnh phóng to để bổ sung dòng lượt đầu bỏ sót và thay dòng đọc kém (độ tin thấp)."""
    import cv2

    lines = _vision_pass(image, languages)
    big = cv2.resize(image, None, fx=RETRY_SCALE, fy=RETRY_SCALE, interpolation=cv2.INTER_CUBIC)
    back = 1.0 / RETRY_SCALE
    for text, conf, box, words in _vision_pass(big, languages):
        box = cast(tuple[float, float, float, float], tuple(v * back for v in box))
        words = [Word(w.text, cast(tuple[float, float, float, float], tuple(v * back for v in w.bbox_px))) for w in words]
        hits = [i for i, line in enumerate(lines) if _overlap_share(box, line[2]) > 0.3 or _overlap_share(line[2], box) > 0.3]
        if not hits:
            lines.append((text, conf, box, words))
        elif len(hits) == 1 and lines[hits[0]][1] < RETRY_REPLACE_BELOW and conf > lines[hits[0]][1]:
            lines[hits[0]] = (text, conf, box, words)
    return lines


def _vision_pass(image: np.ndarray, languages: tuple[str, ...]) -> list[tuple[str, float, tuple[float, float, float, float], list[Word]]]:
    import cv2
    import Foundation  # pyright: ignore[reportMissingImports] - pyobjc-framework-vision is a macOS-only dependency
    import objc  # pyright: ignore[reportMissingImports] - pyobjc-framework-vision is a macOS-only dependency
    import Vision  # pyright: ignore[reportMissingImports] - pyobjc-framework-vision is a macOS-only dependency

    height, width = image.shape[:2]
    ok, png = cv2.imencode(".png", image)
    if not ok:
        raise RuntimeError("không mã hoá được ảnh trang để gửi cho Vision")
    out = []
    with objc.autorelease_pool():
        request = Vision.VNRecognizeTextRequest.alloc().init()  # pyright: ignore[reportAttributeAccessIssue] - pyobjc builds the Vision module at runtime
        request.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)  # pyright: ignore[reportAttributeAccessIssue] - pyobjc builds the Vision module at runtime
        request.setUsesLanguageCorrection_(True)
        request.setRecognitionLanguages_(list(languages))
        data = Foundation.NSData.dataWithBytes_length_(png.tobytes(), len(png))  # pyright: ignore[reportAttributeAccessIssue] - pyobjc builds the Foundation module at runtime
        handler = Vision.VNImageRequestHandler.alloc().initWithData_options_(data, None)  # pyright: ignore[reportAttributeAccessIssue] - pyobjc builds the Vision module at runtime
        ok, error = handler.performRequests_error_([request], None)
        if not ok:
            raise RuntimeError(f"Vision lỗi: {error}")
        for obs in request.results() or []:
            candidates = obs.topCandidates_(1)
            if not candidates:
                continue
            cand = candidates[0]
            text = str(cand.string())
            if not text.strip():
                continue
            line_box = _rect_px(obs, width, height)
            words = []
            for m in _WORD.finditer(text):
                lo, length = _utf16_range(text, m.start(), m.end())
                try:
                    word_obs, _ = cand.boundingBoxForRange_error_(Foundation.NSMakeRange(lo, length), None)  # pyright: ignore[reportAttributeAccessIssue] - pyobjc builds the Foundation module at runtime
                    box = _rect_px(word_obs, width, height) if word_obs is not None else None
                except Exception:  # noqa: BLE001 - Vision không phải lúc nào cũng cho khung từ; phase sau chịu được thiếu
                    box = None
                if box is None:  # chia khung dòng theo tỉ lệ số ký tự
                    span = (line_box[2] - line_box[0]) / max(1, len(text))
                    box = (line_box[0] + m.start() * span, line_box[1], line_box[0] + m.end() * span, line_box[3])
                words.append(Word(m.group(0), box))
            out.append((text, float(cand.confidence()), line_box, words))
    return out


def reading_order(lines: list[Line]) -> list[Line]:
    """Từ trên xuống, trái sang phải. Các dòng cùng hàng (tâm dọc lệch dưới nửa chiều cao dòng thấp hơn) xếp theo x.
    Không chia toạ độ y cho chiều cao dòng để gom hàng: hai dòng sát nhau có khung chồng vài pixel sẽ bị đảo thứ tự."""
    rows: list[list[Line]] = []
    for line in sorted(lines, key=lambda ln: (ln.bbox_px[1] + ln.bbox_px[3]) / 2):
        cy = (line.bbox_px[1] + line.bbox_px[3]) / 2
        if rows:
            last = rows[-1][-1]
            last_cy = (last.bbox_px[1] + last.bbox_px[3]) / 2
            if abs(cy - last_cy) < 0.5 * min(line.bbox_px[3] - line.bbox_px[1], last.bbox_px[3] - last.bbox_px[1]):
                rows[-1].append(line)
                continue
        rows.append([line])
    return [ln for row in rows for ln in sorted(row, key=lambda ln: ln.bbox_px[0])]


def read_page(pdf: Path, index: int, languages: tuple[str, ...] = ("en-US",)) -> PageScan:
    """Ảnh của trang và các dòng chữ Vision đọc được, theo thứ tự từ trên xuống, trái sang phải."""
    scan = page_image(pdf, index)
    for text, conf, box, words in recognize(scan.image, languages):
        scan.lines.append(Line(text, conf, box, scan.to_pt(box), words))
    scan.lines = reading_order(scan.lines)
    return scan


def layer_font(source_lang: str = "en") -> Path:
    """Font của lớp chữ ẩn. Tiếng Anh: NotoSans đóng gói. Tiếng Nhật: font có kana và kanji của BabelDOC (GoNotoKurrent), vì NotoSans không
    có chúng và chữ Nhật thành NUL, làm lượt 0 đọc ra chuỗi rỗng."""
    if source_lang == "en":
        return resource_path("data", "fonts", "NotoSans-Regular.ttf")
    from babeldoc.assets.assets import get_font_and_metadata

    path, _ = get_font_and_metadata("GoNotoKurrent-Regular.ttf")  # pyright: ignore[reportGeneralTypeIssues] - BabelDOC returns the font it downloads (or raises), annotated as optional
    return Path(path)


def write_text_layer_pdf(src: Path, lines_by_page: dict[int, list[Line]], dst: Path, source_lang: str = "en") -> None:
    """PDF gốc cộng lớp chữ ẩn (render mode 3) đặt đúng khung từng dòng.

    Lớp này là đầu vào của lượt 0 (`extract_glossary` đọc chữ từ PDF) và là bằng chứng gỡ lỗi: kéo chọn chữ trong
    trình xem sẽ thấy Vision đọc gì ở đâu. Cỡ chữ chọn sao cho chữ vừa bề rộng khung dòng.
    """
    import pymupdf

    font_file = layer_font(source_lang)
    measure = pymupdf.Font(fontfile=str(font_file))
    with pymupdf.open(str(src)) as doc:
        for index, lines in lines_by_page.items():
            page = doc[index]
            page.insert_font(fontname="Layer", fontfile=str(font_file))
            for line in lines:
                x0, y0, x1, y1 = line.bbox_pt
                text = line.text
                width = max(1.0, measure.text_length(text, fontsize=1.0))  # pyright: ignore[reportArgumentType] - pymupdf annotates fontsize as int; it takes any number
                size = min(max((x1 - x0) / width, 0.6 * (y1 - y0)), 1.1 * (y1 - y0))
                page.insert_text((x0, y1 - 0.2 * size), text, fontsize=size, fontname="Layer", render_mode=3)
        try:
            doc.subset_fonts()
        except Exception:  # noqa: BLE001 - không subset được thì file chỉ nặng hơn
            pass
        doc.save(str(dst), garbage=3, deflate=True)
