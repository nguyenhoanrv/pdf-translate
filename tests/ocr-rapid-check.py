"""Kiểm engine OCR RapidOCR của đường PDF scan (src/pdf_translate/ocr_rapid.py), không cần Tesseract.

  uv run python tests/ocr-rapid-check.py

Phần đơn vị (không cần model): thứ tự đọc XY-cut, lọc dòng CJK, từ chối ngôn ngữ khác tiếng Anh.
Phần tích hợp (cần model RapidOCR; lần đầu tải khoảng 31 MB, không tải được thì bỏ qua kèm lý do): dựng PDF scan hai cột
nghiêng 0,8 độ từ trang 2 của samples/bert/bert.pdf, chạy `ocr_pdf` với Tesseract bị giấu khỏi PATH, rồi kiểm:
  - chiều của get_deskew đúng chiều mà Pillow `rotate` dùng để dựng thẳng;
  - lớp chữ nằm ngang sau khi xoay thẳng;
  - cột trái được đọc hết trước cột phải;
  - phủ chữ so với lớp chữ gốc của bert.pdf;
  - text_on_top đã đảo lớp chữ lên trên ảnh.
"""
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pymupdf
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
from pdf_translate import ocr_rapid  # noqa: E402
from pdf_translate.ocr import ocr_pdf  # noqa: E402

BERT = ROOT / "samples/bert/bert.pdf"
FAILURES: list[str] = []


def check(ok: bool, what: str) -> None:
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        FAILURES.append(what)


def box(x0, y0, x1, y1):
    return (float(x0), float(y0), float(x1), float(y1))


def rows(x0, x1, y0, count, step=30, height=20):
    return [box(x0, y0 + i * step, x1, y0 + i * step + height) for i in range(count)]


# ------------------------------------------------------------------------------------------------ đơn vị
def check_reading_order() -> None:
    print("thứ tự đọc")
    order = ocr_rapid.reading_order
    one = rows(50, 550, 50, 6)
    check(order(one) == list(range(6)), "một cột: từ trên xuống")
    check(order(one[::-1]) == list(range(5, -1, -1)), "một cột: thứ tự vào không quan trọng")

    left, right = rows(50, 280, 50, 6), rows(320, 550, 50, 6)
    interleaved = [b for pair in zip(left, right) for b in pair]  # RapidOCR trả theo y: trái, phải, trái, phải...
    got = order(interleaved)
    check(got == [0, 2, 4, 6, 8, 10, 1, 3, 5, 7, 9, 11], "hai cột thẳng hàng theo dòng: hết cột trái rồi mới sang cột phải")

    title = box(50, 10, 550, 35)
    boxes = [title, *interleaved]
    check(order(boxes) == [0, 1, 3, 5, 7, 9, 11, 2, 4, 6, 8, 10, 12], "tiêu đề phủ ngang hai cột đứng trước cả hai cột")

    top_l, top_r = rows(50, 280, 50, 4), rows(320, 550, 50, 4)
    caption = box(50, 190, 550, 210)
    bot_l, bot_r = rows(50, 280, 230, 4), rows(320, 550, 230, 4)
    parts = [top_l, top_r, [caption], bot_l, bot_r]
    boxes = [b for part in parts for b in part]
    names = [i for i, part in enumerate(parts) for _ in part]
    expect = [0] * len(top_l) + [1] * len(top_r) + [2] + [3] * len(bot_l) + [4] * len(bot_r)
    shuffled = sorted(range(len(boxes)), key=lambda i: (boxes[i][1], boxes[i][0]))  # như RapidOCR: y rồi x
    got = [names[shuffled[i]] for i in order([boxes[i] for i in shuffled])]
    check(got == expect, "chú thích hình ở giữa: cột trên, chú thích, rồi cột dưới")
    check(order([]) == [] and order([box(0, 0, 10, 10)]) == [0], "không có dòng và một dòng")


def check_cjk_filter_and_words() -> None:
    print("lọc dòng CJK và khung từ")

    def poly(x0, y0, x1, y1):
        return np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], dtype=float)

    texts = ["Hello world", "你好世界", "Katakana カタカナ", "Hangul 한국어", "Right column", "Second line"]
    boxes = [poly(50, 50, 250, 70), poly(50, 90, 250, 110), poly(50, 130, 250, 150), poly(50, 170, 250, 190), poly(320, 50, 520, 70), poly(50, 210, 250, 230)]
    fake = SimpleNamespace(boxes=boxes, txts=texts, scores=[0.9] * 6, word_results=None)
    saved = ocr_rapid._engine
    ocr_rapid._engine = lambda det_only=False: (lambda image, **kw: fake)
    try:
        lines = ocr_rapid.read_lines(np.zeros((300, 600, 3), dtype=np.uint8))
    finally:
        ocr_rapid._engine = saved
    kept = [line[0] for line in lines]
    check(kept == ["Hello world", "Right column", "Second line"], f"bỏ dòng Hán, Kana, Hangul; còn lại đúng thứ tự đọc (được {kept})")
    words = [(w, b) for w, b in lines[0][3]]
    check([w for w, _ in words] == ["Hello", "world"] and words[0][1][0] == 50 and words[1][1][2] <= 250.001, "không có khung từ thì chia khung dòng theo số ký tự")


def check_language() -> None:
    print("ngôn ngữ")
    try:
        ocr_pdf(BERT, Path("/nonexistent/out.pdf"), lang="vie")
        check(False, "ocr_pdf từ chối ngôn ngữ khác tiếng Anh")
    except ValueError as exc:
        check("tiếng Anh" in str(exc), "ocr_pdf từ chối ngôn ngữ khác tiếng Anh")
    run = subprocess.run([sys.executable, "-m", "pdf_translate.cli", "translate", str(BERT), "--ocr-lang", "vie"], capture_output=True, text=True)
    check(run.returncode == 2 and "chỉ hỗ trợ tiếng Anh" in run.stderr, "CLI báo lỗi rõ ràng với --ocr-lang khác eng")


# ------------------------------------------------------------------------------------------------ tích hợp
def hide_tesseract() -> None:
    """Bỏ mọi thư mục có chương trình tesseract khỏi PATH của tiến trình này (và tiến trình con)."""
    dirs = [d for d in os.environ["PATH"].split(os.pathsep) if d and not (Path(d) / "tesseract").exists()]
    os.environ["PATH"] = os.pathsep.join(dirs)
    assert shutil.which("tesseract") is None, "không giấu được tesseract khỏi PATH"


def words_of(text: str) -> Counter:
    return Counter(re.findall(r"[a-z0-9]+", text.lower()))


def tilt_scan(tmp: Path, degrees: float) -> tuple[Path, Image.Image]:
    """PDF scan một trang từ trang 2 của bert.pdf, render 150 dpi, xoay bằng Pillow rồi lưu JPEG."""
    with pymupdf.open(str(BERT)) as src:
        page = src[1]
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


def check_deskew_direction(tmp: Path) -> None:
    print("chiều của get_deskew")
    engine = ocr_rapid.RapidOcrEngine
    angles = {}
    for deg in (-1.0, 1.0):
        _, tilted = tilt_scan(tmp, deg)
        png = tmp / f"deskew{deg:+.1f}.png"
        tilted.save(png)
        angles[deg] = engine.get_deskew(png, None)
        # OCRmyPDF xoay ảnh bằng Pillow rotate(góc): làm đúng như vậy rồi đo lại, phải thẳng
        fixed = tmp / f"fixed{deg:+.1f}.png"
        tilted.rotate(angles[deg], resample=Image.BICUBIC, fillcolor=(255, 255, 255)).save(fixed)
        residual = engine.get_deskew(fixed, None)
        check(abs(residual) < 0.35, f"ảnh xoay {deg:+.1f}°: sau Pillow rotate(get_deskew) còn lệch {residual:+.2f}° (< 0,35°)")
    check(angles[-1.0] > 0.5 and angles[1.0] < -0.5, f"ảnh xoay -1° và +1° cho góc ngược dấu: {angles[-1.0]:+.2f}° và {angles[1.0]:+.2f}°")


def check_scan_pipeline(tmp: Path) -> None:
    print("PDF scan hai cột nghiêng 0,8°, không có Tesseract")
    scan, _ = tilt_scan(tmp, 0.8)
    out = tmp / "ocr.pdf"
    moved = ocr_pdf(scan, out)
    check(moved == 1, f"text_on_top đã đảo lớp chữ lên trên ảnh ở 1 trang (được {moved})")
    with pymupdf.open(str(out)) as doc:
        page = doc[0]
        dirs = [math.degrees(math.atan2(line["dir"][1], line["dir"][0])) for b in page.get_text("dict")["blocks"] if b["type"] == 0 for line in b["lines"]]
        check(len(dirs) >= 40 and all(abs(a) < 0.35 for a in dirs), f"lớp chữ nằm ngang (lớn nhất {max(map(abs, dirs), default=-1):.2f}°, {len(dirs)} dòng)")
        mid = page.rect.width / 2
        words = page.get_text("words", sort=False)  # thứ tự ghi trong lớp chữ, là thứ tự BabelDOC đọc
        sides = ["L" if (w[0] + w[2]) / 2 < mid else "R" for w in words]
        last_left = max((i for i, s in enumerate(sides) if s == "L"), default=-1)
        first_right = min((i for i, s in enumerate(sides) if s == "R"), default=len(sides))
        right_before = sum(1 for i, s in enumerate(sides) if s == "R" and i < last_left)
        check(len(sides) > 300 and right_before <= 0.03 * sides.count("R"), f"đọc hết cột trái trước cột phải ({right_before}/{sides.count('R')} từ cột phải đứng trước từ cuối cột trái)")
        check(first_right > 0.3 * len(sides), "dòng đầu cột phải đứng sau phần lớn cột trái")
        got = words_of(page.get_text())
    with pymupdf.open(str(BERT)) as truth:
        want = words_of(truth[1].get_text())
    recall = 100 * sum((want & got).values()) / sum(want.values())
    check(recall >= 95, f"phủ chữ so với lớp chữ gốc của bert.pdf: {recall:.1f}% (≥ 95%)")


def model_available() -> str | None:
    """None nếu engine dựng được (đã có model hoặc tải được); ngược lại là lý do."""
    try:
        ocr_rapid._engine()
    except Exception as exc:  # noqa: BLE001
        return str(exc)
    return None


def main() -> int:
    check_reading_order()
    check_cjk_filter_and_words()
    check_language()
    reason = model_available()
    if reason:
        print(f"phần tích hợp bỏ qua: không có model RapidOCR ({reason})")
    else:
        hide_tesseract()
        with tempfile.TemporaryDirectory(prefix="ocr-rapid-check-") as tmp:
            check_deskew_direction(Path(tmp))
            check_scan_pipeline(Path(tmp))
    print("ĐẠT" if not FAILURES else f"{len(FAILURES)} lỗi")
    return 1 if FAILURES else 0


if __name__ == "__main__":
    sys.exit(main())
