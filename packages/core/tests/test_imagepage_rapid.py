"""Test the RapidOCR backend of the image-page route (`imagepage/rapid.py`) and the choice of image OCR engine.

  uv run pytest -q packages/core/tests/test_imagepage_rapid.py

No model needed: engine choice by platform and by PDF_TRANSLATE_IMAGE_OCR (an unknown value is an error; a forced engine that cannot run
does not silently switch engines), filtering of Han/kana/Hangul lines, word boxes split by character count when the model has no word boxes,
the dense-text-page threshold of each engine.
Needs the RapidOCR model (about 31 MB downloaded the first time; skipped with a reason if it cannot be downloaded): a slide image built with
Pillow, `recognize` returns the same type as `vision.recognize`, reads the right text, line and word boxes lie inside the image, word boxes
lie inside line boxes.
"""

from types import SimpleNamespace

import numpy as np
import pytest
from PIL import Image, ImageDraw, ImageFont

from pdf_translate import rapid_engine
from pdf_translate.imagepage import rapid, vision

ENV = vision.IMAGE_OCR_ENV


@pytest.fixture
def with_env(monkeypatch):
    """with_env(value, fn): fn() with the engine selection variable set to `value` (None: unset)."""

    def run(value, fn):
        if value is None:
            monkeypatch.delenv(ENV, raising=False)
        else:
            monkeypatch.setenv(ENV, value)
        return fn()

    return run


def test_backend_choice(check, with_env, monkeypatch):
    for have_vision, have_rapid, forced, want in [
        (True, True, None, "vision"),
        (False, True, None, "rapid"),
        (False, False, None, None),
        (True, False, None, "vision"),
        (True, True, "rapid", "rapid"),
        (True, True, "vision", "vision"),
        (False, True, "vision", None),
        (True, False, "rapid", None),
    ]:
        monkeypatch.setattr(vision, "vision_available", lambda v=have_vision: v)
        monkeypatch.setattr(vision, "rapid_available", lambda r=have_rapid: r)
        got = with_env(forced, vision.image_backend)
        check(
            got == want,
            f"Vision {'có' if have_vision else 'không'}, RapidOCR {'có' if have_rapid else 'không'}, ép {forced or 'không'}: {got}",
        )
    try:
        with_env("paddle", vision.image_backend)
        check(False, "giá trị lạ của biến môi trường phải là lỗi")
    except ValueError as e:
        check("vision hoặc rapid" in str(e), "giá trị lạ của biến môi trường báo lỗi nêu hai giá trị hợp lệ")
    monkeypatch.setattr(vision, "vision_available", lambda: False)
    monkeypatch.setattr(vision, "rapid_available", lambda: False)
    monkeypatch.delenv(ENV, raising=False)
    check(not vision.ocr_available(), "không engine nào: ocr_available() là False")
    try:
        vision.recognize(np.zeros((10, 10, 3), np.uint8))
        check(False, "recognize không có engine phải là lỗi")
    except RuntimeError:
        check(True, "recognize không có engine báo lỗi rõ")


def fake_result(items):
    """RapidOCR results: items = [(text, (x0, y0, x1, y1), has word boxes)]."""
    boxes = [np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], float) for _, (x0, y0, x1, y1), _ in items]
    words = []
    for text, (x0, y0, x1, y1), native in items:
        if native:
            span = (x1 - x0) / len(text)
            words.append(
                [
                    (
                        w,
                        0.9,
                        np.array(
                            [
                                [x0 + text.index(w) * span, y0],
                                [x0 + (text.index(w) + len(w)) * span, y0],
                                [x0 + (text.index(w) + len(w)) * span, y1],
                                [x0 + text.index(w) * span, y1],
                            ]
                        ),
                    )
                    for w in text.split()
                ]
            )
        else:
            words.append([])
    return SimpleNamespace(boxes=boxes, txts=[t for t, _, _ in items], scores=[0.9] * len(items), word_results=words)


def test_raw_lines(check):
    image = np.full((200, 400, 3), 255, np.uint8)
    engine = lambda _img, return_word_box=True: fake_result(  # noqa: E731
        [
            ("Hello world", (10, 10, 210, 40), True),
            ("品 mixed", (10, 50, 110, 80), True),
            ("カタカナ", (10, 90, 110, 120), False),
            ("one two", (10, 130, 110, 160), False),
        ]
    )
    lines = rapid_engine.raw_lines(image, engine)
    check(
        [ln[0] for ln in lines] == ["Hello world", "one two"], f"bỏ dòng có chữ Hán và kana, giữ thứ tự engine: {[ln[0] for ln in lines]}"
    )
    check(lines[0][4] and [w for w, _ in lines[0][3]] == ["Hello", "world"], "khung từ của model được giữ (cờ native)")
    check(
        not lines[1][4] and [w for w, _ in lines[1][3]] == ["one", "two"] and lines[1][3][1][1][0] > lines[1][3][0][1][2] - 1e-6,
        "không có khung từ của model: chia khung dòng theo số ký tự, từ sau nằm sau từ trước",
    )
    check(
        rapid_engine.raw_lines(
            image, lambda _i, return_word_box=True: SimpleNamespace(boxes=None, txts=None, scores=None, word_results=None)
        )
        == [],
        "ảnh không có chữ cho danh sách rỗng",
    )


def test_dense_threshold(check, with_env, monkeypatch):
    def scan(count: int, height_frac: float) -> vision.PageScan:
        h = 2000
        lines = [vision.Line("x", 0.9, (0, i * 10, 100, i * 10 + height_frac * h), (0, 0, 0, 0)) for i in range(count)]
        return vision.PageScan(0, np.zeros((h, 1400, 3), np.uint8), 612, 792, (0, 0), (1, 1), lines)

    monkeypatch.setattr(vision, "vision_available", lambda: True)
    monkeypatch.setattr(vision, "rapid_available", lambda: True)
    for forced, count, frac, want, what in [
        ("rapid", 34, 0.0164, False, "slide 34 dòng, dòng trung vị 1,64%"),
        ("rapid", 50, 0.0127, True, "scan 50 dòng, dòng trung vị 1,27%"),
        ("rapid", 104, 0.0191, True, "scan 104 dòng, dòng trung vị 1,91%"),
        ("rapid", 60, 0.03, False, "60 dòng chữ lớn 3%"),
        ("vision", 25, 0.015, True, "Vision: 25 dòng 1,5% là trang dày chữ"),
        ("vision", 19, 0.015, False, "Vision: 19 dòng chưa đủ"),
    ]:
        got = with_env(forced, lambda: vision.is_document_page(scan(count, frac)))
        check(got == want, f"{forced}: {what} → {'dày chữ' if got else 'không'}")


def slide_image() -> tuple[np.ndarray, list[str]]:
    texts = ["Quarterly revenue report", "Growth exceeded expectations", "Customers renewed early this year"]
    img = Image.new("RGB", (1280, 720), (245, 245, 235))
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=52)
    for i, text in enumerate(texts):
        draw.text((80, 120 + i * 150), text, fill=(20, 30, 60), font=font)
    return np.array(img)[:, :, ::-1].copy(), texts  # BGR


def test_recognize(check):
    try:
        rapid_engine.get_engine(unclip_ratio=rapid.UNCLIP_RATIO, threads=None)
    except Exception as exc:  # noqa: BLE001 - any failure to build the engine means "no model here"
        pytest.skip(f"không có model RapidOCR ({exc})")
    image, texts = slide_image()
    lines = rapid.recognize(image)
    h, w = image.shape[:2]
    check(len(lines) == len(texts), f"đọc được {len(lines)} dòng (cần {len(texts)})")
    check(
        all(
            isinstance(t, str) and isinstance(c, float) and len(b) == 4 and all(isinstance(x, vision.Word) for x in ws)
            for t, c, b, ws in lines
        ),
        "mỗi dòng là (chữ, độ tin, khung, [Word]) như vision.recognize",
    )
    got = " ".join(t.lower() for t, *_ in lines)
    check(all(word.lower() in got for text in texts for word in text.split()), f"mọi từ được đọc đúng: {got!r}")
    check(all(0 <= b[0] < b[2] <= w and 0 <= b[1] < b[3] <= h for _, _, b, _ in lines), "khung dòng nằm trong ảnh")
    check(
        all(
            b[0] - 1e-6 <= wd.bbox_px[0] < wd.bbox_px[2] <= b[2] + 1e-6 and b[1] - 1e-6 <= wd.bbox_px[1] < wd.bbox_px[3] <= b[3] + 1e-6
            for _, _, b, ws in lines
            for wd in ws
        ),
        "khung từ nằm trong khung dòng",
    )
    ys = [b[1] for _, _, b, _ in lines]
    check(ys == sorted(ys), "các dòng của slide một cột đi từ trên xuống")
    for (text, _, b, _), want in zip(lines, texts):
        check(b[3] - b[1] < 0.9 * 52 * 1.6, f"khung dòng {want!r} đã thu về mực chữ (cao {b[3] - b[1]:.0f}px cho cỡ chữ 52)")
