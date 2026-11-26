"""Kiểm backend RapidOCR của đường trang ảnh (`imagepage/rapid.py`) và việc chọn engine đọc ảnh.

  uv run python tests/imagepage-rapid-check.py

Không cần model: chọn engine theo nền tảng và theo PDF_TRANSLATE_IMAGE_OCR (giá trị lạ là lỗi, engine bị ép mà không chạy được thì
không lặng lẽ đổi engine), lọc dòng chữ Hán/kana/Hangul, khung từ chia theo số ký tự khi model không có khung từ, ngưỡng trang dày chữ
của từng engine.
Cần model RapidOCR (lần đầu tải khoảng 31 MB; không tải được thì bỏ qua kèm lý do): ảnh slide dựng bằng Pillow, `recognize` trả đúng
kiểu của `vision.recognize`, đọc đúng chữ, khung dòng và khung từ nằm trong ảnh, khung từ nằm trong khung dòng.
"""
import os
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
from pdf_translate import rapid_engine  # noqa: E402
from pdf_translate.imagepage import rapid, vision  # noqa: E402

FAILURES: list[str] = []
ENV = vision.IMAGE_OCR_ENV


def check(ok: bool, what: str) -> None:
    print(("  ok   " if ok else "  LỖI ") + what)
    if not ok:
        FAILURES.append(what)


def with_env(value: str | None, fn):
    old = os.environ.pop(ENV, None)
    if value is not None:
        os.environ[ENV] = value
    try:
        return fn()
    finally:
        os.environ.pop(ENV, None)
        if old is not None:
            os.environ[ENV] = old


def check_backend_choice() -> None:
    print("chọn engine đọc ảnh")
    saved = vision.vision_available, vision.rapid_available
    try:
        for have_vision, have_rapid, forced, want in [
            (True, True, None, "vision"), (False, True, None, "rapid"), (False, False, None, None), (True, False, None, "vision"),
            (True, True, "rapid", "rapid"), (True, True, "vision", "vision"), (False, True, "vision", None), (True, False, "rapid", None),
        ]:
            vision.vision_available, vision.rapid_available = (lambda v=have_vision: v), (lambda r=have_rapid: r)
            got = with_env(forced, vision.image_backend)
            check(got == want, f"Vision {'có' if have_vision else 'không'}, RapidOCR {'có' if have_rapid else 'không'}, ép {forced or 'không'}: {got}")
        try:
            with_env("paddle", vision.image_backend)
            check(False, "giá trị lạ của biến môi trường phải là lỗi")
        except ValueError as e:
            check("vision hoặc rapid" in str(e), "giá trị lạ của biến môi trường báo lỗi nêu hai giá trị hợp lệ")
        vision.vision_available, vision.rapid_available = (lambda: False), (lambda: False)
        check(not vision.ocr_available(), "không engine nào: ocr_available() là False")
        try:
            vision.recognize(np.zeros((10, 10, 3), np.uint8))
            check(False, "recognize không có engine phải là lỗi")
        except RuntimeError:
            check(True, "recognize không có engine báo lỗi rõ")
    finally:
        vision.vision_available, vision.rapid_available = saved


def fake_result(items):
    """Kết quả của RapidOCR: items = [(chữ, (x0, y0, x1, y1), có khung từ)]."""
    boxes = [np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], float) for _, (x0, y0, x1, y1), _ in items]
    words = []
    for text, (x0, y0, x1, y1), native in items:
        if native:
            span = (x1 - x0) / len(text)
            words.append([(w, 0.9, np.array([[x0 + text.index(w) * span, y0], [x0 + (text.index(w) + len(w)) * span, y0], [x0 + (text.index(w) + len(w)) * span, y1], [x0 + text.index(w) * span, y1]])) for w in text.split()])
        else:
            words.append([])
    return SimpleNamespace(boxes=boxes, txts=[t for t, _, _ in items], scores=[0.9] * len(items), word_results=words)


def check_raw_lines() -> None:
    print("raw_lines (không cần model)")
    image = np.full((200, 400, 3), 255, np.uint8)
    engine = lambda _img, return_word_box=True: fake_result([("Hello world", (10, 10, 210, 40), True), ("品 mixed", (10, 50, 110, 80), True), ("カタカナ", (10, 90, 110, 120), False), ("one two", (10, 130, 110, 160), False)])  # noqa: E731
    lines = rapid_engine.raw_lines(image, engine)
    check([l[0] for l in lines] == ["Hello world", "one two"], f"bỏ dòng có chữ Hán và kana, giữ thứ tự engine: {[l[0] for l in lines]}")
    check(lines[0][4] and [w for w, _ in lines[0][3]] == ["Hello", "world"], "khung từ của model được giữ (cờ native)")
    check(not lines[1][4] and [w for w, _ in lines[1][3]] == ["one", "two"] and lines[1][3][1][1][0] > lines[1][3][0][1][2] - 1e-6,
          "không có khung từ của model: chia khung dòng theo số ký tự, từ sau nằm sau từ trước")
    check(rapid_engine.raw_lines(image, lambda _i, return_word_box=True: SimpleNamespace(boxes=None, txts=None, scores=None, word_results=None)) == [], "ảnh không có chữ cho danh sách rỗng")


def check_dense_threshold() -> None:
    print("ngưỡng trang dày chữ theo engine")

    def scan(count: int, height_frac: float) -> vision.PageScan:
        h = 2000
        lines = [vision.Line("x", 0.9, (0, i * 10, 100, i * 10 + height_frac * h), (0, 0, 0, 0)) for i in range(count)]
        return vision.PageScan(0, np.zeros((h, 1400, 3), np.uint8), 612, 792, (0, 0), (1, 1), lines)

    saved = vision.vision_available, vision.rapid_available
    vision.vision_available, vision.rapid_available = (lambda: True), (lambda: True)
    try:
        for forced, count, frac, want, what in [
            ("rapid", 34, 0.0164, False, "slide 34 dòng, dòng trung vị 1,64%"), ("rapid", 50, 0.0127, True, "scan 50 dòng, dòng trung vị 1,27%"),
            ("rapid", 104, 0.0191, True, "scan 104 dòng, dòng trung vị 1,91%"), ("rapid", 60, 0.03, False, "60 dòng chữ lớn 3%"),
            ("vision", 25, 0.015, True, "Vision: 25 dòng 1,5% là trang dày chữ"), ("vision", 19, 0.015, False, "Vision: 19 dòng chưa đủ"),
        ]:
            got = with_env(forced, lambda: vision.is_document_page(scan(count, frac)))
            check(got == want, f"{forced}: {what} → {'dày chữ' if got else 'không'}")
    finally:
        vision.vision_available, vision.rapid_available = saved


def slide_image() -> tuple[np.ndarray, list[str]]:
    texts = ["Quarterly revenue report", "Growth exceeded expectations", "Customers renewed early this year"]
    img = Image.new("RGB", (1280, 720), (245, 245, 235))
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=52)
    for i, text in enumerate(texts):
        draw.text((80, 120 + i * 150), text, fill=(20, 30, 60), font=font)
    return np.array(img)[:, :, ::-1].copy(), texts  # BGR


def check_recognize() -> None:
    print("recognize bằng model thật trên ảnh slide")
    image, texts = slide_image()
    lines = rapid.recognize(image)
    h, w = image.shape[:2]
    check(len(lines) == len(texts), f"đọc được {len(lines)} dòng (cần {len(texts)})")
    check(all(isinstance(t, str) and isinstance(c, float) and len(b) == 4 and all(isinstance(x, vision.Word) for x in ws) for t, c, b, ws in lines), "mỗi dòng là (chữ, độ tin, khung, [Word]) như vision.recognize")
    got = " ".join(t.lower() for t, *_ in lines)
    check(all(word.lower() in got for text in texts for word in text.split()), f"mọi từ được đọc đúng: {got!r}")
    check(all(0 <= b[0] < b[2] <= w and 0 <= b[1] < b[3] <= h for _, _, b, _ in lines), "khung dòng nằm trong ảnh")
    check(all(b[0] - 1e-6 <= wd.bbox_px[0] < wd.bbox_px[2] <= b[2] + 1e-6 and b[1] - 1e-6 <= wd.bbox_px[1] < wd.bbox_px[3] <= b[3] + 1e-6 for _, _, b, ws in lines for wd in ws), "khung từ nằm trong khung dòng")
    ys = [b[1] for _, _, b, _ in lines]
    check(ys == sorted(ys), "các dòng của slide một cột đi từ trên xuống")
    for (text, _, b, _), want in zip(lines, texts):
        check(b[3] - b[1] < 0.9 * 52 * 1.6, f"khung dòng {want!r} đã thu về mực chữ (cao {b[3] - b[1]:.0f}px cho cỡ chữ 52)")


def main() -> int:
    check_backend_choice()
    check_raw_lines()
    check_dense_threshold()
    try:
        rapid_engine.get_engine(unclip_ratio=rapid.UNCLIP_RATIO, threads=None)
    except Exception as exc:  # noqa: BLE001
        print(f"phần có model bỏ qua: không có model RapidOCR ({exc})")
    else:
        check_recognize()
    print("ĐẠT" if not FAILURES else f"{len(FAILURES)} lỗi")
    return 1 if FAILURES else 0


if __name__ == "__main__":
    sys.exit(main())
