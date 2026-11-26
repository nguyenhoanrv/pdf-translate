"""Plugin OCRmyPDF dùng RapidOCR (PP-OCRv6 small) thay Tesseract, qua API `generate_ocr` của OCRmyPDF 17.

  ocrmypdf --plugin pdf_translate.ocr_rapid -l eng --skip-text --deskew in.pdf out.pdf

OCRmyPDF lo phần còn lại như với Tesseract: render trang, xoay thẳng, dựng lớp chữ ẩn bằng fpdf2 rồi ghép vào PDF gốc.
Vì cùng một bộ dựng lớp chữ, `pdf_translate.ocr.text_on_top` dùng được nguyên như cũ.

Cấu hình theo plans/reports/eval-261125-1239-ocr-linux-thay-apple-vision.md và eval-261125-2133-duong-scan-rapidocr.md:
tắt bộ phân loại góc, bỏ dòng chữ CJK, giữ `Det.unclip_ratio` mặc định vì trang scan là trang tài liệu dày chữ (1,8 làm
dòng kề lấn nhau), sắp thứ tự đọc bằng XY-cut vì BabelDOC dựng đoạn theo thứ tự chữ trong PDF.

Model (khoảng 31 MB) tự tải ở lần dùng đầu tiên vào ~/.cache/pdf-translate/rapidocr.
"""
from __future__ import annotations

import contextlib
import fcntl
import sys
import threading
from pathlib import Path

from ocrmypdf import hookimpl
from ocrmypdf.hocrtransform import BoundingBox, OcrClass, OcrElement
from ocrmypdf.pluginspec import OcrEngine, OrientationConfidence

MODEL_DIR = Path("~/.cache/pdf-translate/rapidocr").expanduser()

_LOCAL = threading.local()
_BUILD_LOCK = threading.Lock()


@contextlib.contextmanager
def _download_lock():
    """Khoá giữa các luồng và các tiến trình làm việc của OCRmyPDF: hai bên cùng tải model lần đầu sẽ ghi đè lên nhau và
    để lại file onnx hỏng."""
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    with _BUILD_LOCK, open(MODEL_DIR / ".lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def _engine(det_only: bool = False):
    """Engine theo từng luồng làm việc của OCRmyPDF, riêng cho đọc chữ và cho chỉ dò khung (get_deskew).

    RapidOCR nhớ cờ use_det/use_rec của lời gọi trước, nên không dùng chung một engine giữa các luồng hay giữa hai việc.
    Mỗi engine chạy ONNX một luồng: OCRmyPDF đã chạy song song theo trang, và tài liệu plugin yêu cầu engine không tự
    thêm song song.
    """
    key = "det" if det_only else "full"
    if getattr(_LOCAL, key, None) is None:
        from rapidocr import RapidOCR

        with _download_lock():
            if not any(MODEL_DIR.glob("*.onnx")):
                print(f"Lần đầu OCR scan: đang tải model RapidOCR (khoảng 31 MB) vào {MODEL_DIR}", file=sys.stderr, flush=True)
            try:
                engine = RapidOCR(params={"Global.log_level": "error", "Global.use_cls": False, "Global.use_rec": not det_only,
                                          "Global.model_root_dir": str(MODEL_DIR),
                                          "EngineConfig.onnxruntime.intra_op_num_threads": 1})
            except Exception as exc:
                if any(MODEL_DIR.glob("*.onnx")):
                    raise
                raise RuntimeError(f"không tải được model OCR RapidOCR vào {MODEL_DIR} (lần OCR scan đầu tiên cần mạng): {exc}") from exc
            if not det_only:
                _warm_up(engine)
        setattr(_LOCAL, key, engine)
    return getattr(_LOCAL, key)


def _warm_up(engine) -> None:
    """RapidOCR chỉ tải và nạp model nhận dạng ở lần đọc đầu tiên có chữ; chạy lần đó ngay trong khoá tải để các luồng khác
    không thấy file model còn dở."""
    import cv2
    import numpy as np

    image = np.full((64, 256, 3), 255, dtype=np.uint8)
    cv2.putText(image, "OCR 2024", (8, 44), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0, 0, 0), 2)
    engine(image)


def read_lines(image) -> list[tuple[str, float, tuple[float, float, float, float], list[tuple[str, tuple[float, float, float, float]]]]]:
    """(chữ, độ tin, khung dòng, [(từ, khung từ)]) theo pixel của ảnh BGR, đã bỏ dòng CJK và sắp theo thứ tự đọc."""
    import numpy as np
    import regex

    cjk = regex.compile(r"[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]")
    r = _engine()(image, return_word_box=True)
    if r.boxes is None:
        return []

    def box(poly):
        p = np.asarray(poly, dtype=float).reshape(-1, 2)
        return float(p[:, 0].min()), float(p[:, 1].min()), float(p[:, 0].max()), float(p[:, 1].max())

    out = []
    for i, (poly, text, score) in enumerate(zip(r.boxes, r.txts, r.scores)):
        if not text.strip() or cjk.search(text):
            continue
        words = []
        if r.word_results and i < len(r.word_results) and r.word_results[i]:
            words = [(t, box(b)) for t, _, b in r.word_results[i] if t.strip()]
        if not words:  # không có khung từ: chia khung dòng theo số ký tự
            x0, y0, x1, y1 = box(poly)
            span = (x1 - x0) / max(1, len(text))
            pos = 0
            for w in text.split():
                start = text.index(w, pos)
                words.append((w, (x0 + start * span, y0, x0 + (start + len(w)) * span, y1)))
                pos = start + len(w)
        out.append((text, float(score), box(poly), words))
    return [out[i] for i in reading_order([line[2] for line in out])]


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
        return {"eng"}

    @staticmethod
    def get_orientation(input_file: Path, options) -> OrientationConfidence:
        return OrientationConfidence(angle=0, confidence=0.0)

    @staticmethod
    def get_deskew(input_file: Path, options) -> float:
        """Độ nghiêng của trang (độ) cho --deskew: trung vị góc cạnh trên các khung dòng mà bộ dò của RapidOCR tìm được.

        Ảnh có trục y hướng xuống, nên dòng dốc xuống bên phải cho góc dương; OCRmyPDF xoay ảnh bằng Pillow
        `rotate(góc)` (ngược chiều kim đồng hồ), đúng chiều để dựng thẳng lại.
        """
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
        h, w = image.shape[:2]
        page = OcrElement(ocr_class=OcrClass.PAGE, bbox=BoundingBox(0, 0, w, h), dpi=dpi, page_number=page_number)
        texts = []
        for text, conf, (x0, y0, x1, y1), words in read_lines(image):
            line = OcrElement(ocr_class=OcrClass.LINE, bbox=BoundingBox(x0, y0, x1, y1), confidence=conf, language="eng")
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
