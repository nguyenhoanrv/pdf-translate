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


def check_japanese_words() -> None:
    print("nguồn tiếng Nhật: gom khung ký tự thành từ")

    def poly(x0, y0, x1, y1):
        return np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], dtype=float)

    def chars(text: str, x0: float, y0: float, width: float = 20.0, height: float = 20.0):
        """RapidOCR trả mỗi ký tự một khung khi dòng có kanji: (chữ, độ tin, khung)."""
        return [(c, 0.99, poly(x0 + i * width, y0, x0 + (i + 1) * width, y0 + height)) for i, c in enumerate(text)]

    line = "APIの設計と機械学習"
    fake = SimpleNamespace(boxes=[poly(50, 50, 50 + 20 * len(line), 70), poly(50, 120, 250, 140)], txts=[line, "Hello world"], scores=[0.9, 0.9],
                           word_results=[chars(line, 50, 50), [("Hello", 0.9, poly(50, 120, 130, 140)), ("world", 0.9, poly(150, 120, 250, 140))]])
    saved = ocr_rapid._engine
    ocr_rapid._engine = lambda det_only=False: (lambda image, **kw: fake)
    try:
        image = np.zeros((200, 600, 3), dtype=np.uint8)
        ja = ocr_rapid.read_lines(image, "ja")
        en = ocr_rapid.read_lines(image)
    finally:
        ocr_rapid._engine = saved
    check([l[0] for l in ja] == [line, "Hello world"], "ja giữ dòng có kanji")
    check([l[0] for l in en] == ["Hello world"], "en vẫn bỏ dòng CJK")
    words = [w for w, _ in ja[0][3]]
    check(words == ["API", "の設計と機械学習"], f"'APIの設計と機械学習' ra từ 'API' và 'の設計と機械学習', không còn khung một ký tự ({words})")
    boxes = dict((w, b) for w, b in ja[0][3])
    check(boxes["API"] == (50.0, 50.0, 110.0, 70.0) and boxes["の設計と機械学習"] == (110.0, 50.0, 270.0, 70.0), "khung từ là hợp khung các ký tự")
    check([w for w, _ in ja[1][3]] == ["Hello", "world"], "hai từ Latin cách nhau dấu cách thật vẫn là hai từ")
    from pdf_translate import rapid_engine

    check(rapid_engine.script_runs("APIの設計 2024年版 v1.0") == ["API", "の設計", "2024", "年版", "v1.0"], "không có khung từ: chia theo hệ chữ")
    fallback = SimpleNamespace(boxes=[poly(50, 50, 250, 70)], txts=["APIの設計"], scores=[0.9], word_results=None)
    ocr_rapid._engine = lambda det_only=False: (lambda image, **kw: fallback)
    try:
        got = ocr_rapid.read_lines(image, "ja")
    finally:
        ocr_rapid._engine = saved
    check([w for w, _ in got[0][3]] == ["API", "の設計"], "không có khung từ của model: 'API' và 'の設計'")


def check_language() -> None:
    print("ngôn ngữ")
    try:
        ocr_pdf(BERT, Path("/nonexistent/out.pdf"), lang="vie")
        check(False, "ocr_pdf từ chối mã ngôn ngữ ngoài eng, jpn")
    except ValueError as exc:
        check("eng, jpn" in str(exc), "ocr_pdf từ chối mã ngôn ngữ ngoài eng, jpn")
    run = subprocess.run([sys.executable, "-m", "pdf_translate.cli", "translate", str(BERT), "--ocr-lang", "vie"], capture_output=True, text=True)
    check(run.returncode == 2 and "chỉ hỗ trợ eng hoặc jpn" in run.stderr, "CLI báo lỗi rõ ràng với --ocr-lang ngoài eng, jpn")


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


JA_GUIDEBOOK = ROOT / "samples/ja/digital-guidebook.pdf"
JA_SHA = "4e374786cb30ac3b25cf0c476b2e5c81b21fba3c062fbdf9661a7bb2bd19a8a2"


def raster_pdf(src: Path, pages: list[int], dpi: int, dst: Path) -> Path:
    """Scan giả: các trang `pages` (từ 0) của `src` dựng thành ảnh dpi cho trước, bỏ lớp chữ."""
    with pymupdf.open(str(src)) as doc:
        out = pymupdf.open()
        for i in pages:
            pix = doc[i].get_pixmap(dpi=dpi)
            page = out.new_page(width=doc[i].rect.width, height=doc[i].rect.height)
            page.insert_image(page.rect, pixmap=pix)
        out.save(str(dst), deflate=True)
    return dst


def check_japanese_scan(tmp: Path) -> None:
    import difflib
    import hashlib
    import unicodedata

    print("bản scan tiếng Nhật (sách hướng dẫn của Cơ quan Số)")
    if not JA_GUIDEBOOK.is_file() or hashlib.sha256(JA_GUIDEBOOK.read_bytes()).hexdigest() != JA_SHA:
        print("  skip: thiếu samples/ja/digital-guidebook.pdf hoặc sai sha256")
        return
    from pdf_translate.tocpage import find_toc_pages

    def norm(text: str) -> str:
        return re.sub(r"[\s.…‥・·]", "", unicodedata.normalize("NFKC", text))  # NFKC, bỏ khoảng trắng và chấm dẫn

    def accuracy(a: str, b: str) -> float:
        sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
        return 100 * sum(m.size for m in sm.get_matching_blocks()) / max(1, len(a))

    body = raster_pdf(JA_GUIDEBOOK, [6, 7, 8, 9], 200, tmp / "ja-body.pdf")
    ocr_pdf(body, tmp / "ja-body-ocr.pdf", lang="jpn")
    eng_only = raster_pdf(JA_GUIDEBOOK, [6], 200, tmp / "ja-one.pdf")
    ocr_pdf(eng_only, tmp / "ja-one-eng.pdf", lang="eng")
    with pymupdf.open(str(JA_GUIDEBOOK)) as truth, pymupdf.open(str(tmp / "ja-body-ocr.pdf")) as got, pymupdf.open(str(tmp / "ja-one-eng.pdf")) as eng:
        accs = [accuracy(norm(truth[6 + i].get_text()), norm(got[i].get_text())) for i in range(4)]
        check(all(a >= 95 for a in accs), f"trang thân 7–10: độ đúng ký tự (chữ Nhật, chữ, số; sau NFKC, bỏ khoảng trắng) {[round(a, 1) for a in accs]} (≥ 95%)")
        check(not re.search(r"[\u3040-\u30ff\u4e00-\u9fff]", eng[0].get_text()), "-l eng: dòng chữ Nhật bị lọc (đường tiếng Anh không đổi)")
        check(len(re.findall(r"[\u3040-\u30ff\u4e00-\u9fff]", got[0].get_text())) > 300, "-l jpn tới được raw_lines: lớp chữ có chữ Nhật")
        text = got[0].get_text()
        check("API" not in text.replace("AI", "") and not re.search(r"\bA\s+I\b", text), "chữ Latin 'AI' không bị tách thành 'A I'")
        check(not re.search(r"[\u3040-\u30ff\u4e00-\u9fff] [\u3040-\u30ff\u4e00-\u9fff]", text), "không có dấu cách giữa hai chữ Nhật trong lớp chữ")
        orig = {t.index: t for t in find_toc_pages(JA_GUIDEBOOK, [3, 4, 5])}
    # trang 目次 4–6 ở 300 dpi (200 dpi làm OCR bỏ chấm dẫn và số trang, trang 4 không được nhận ra: xem báo cáo phase 7)
    toc = raster_pdf(JA_GUIDEBOOK, [3, 4, 5], 300, tmp / "ja-toc.pdf")
    ocr_pdf(toc, tmp / "ja-toc-ocr.pdf", lang="jpn")
    found = {t.index + 3: t for t in find_toc_pages(tmp / "ja-toc-ocr.pdf", None, deskew=True)}
    check(sorted(found) == [3, 4, 5], f"OCR: nhận ra cả ba trang 目次 4–6 ({sorted(p + 1 for p in found)})")
    total = hit = 0
    for index, page in orig.items():
        for entry in page.entries:
            total += 1
            number = unicodedata.normalize("NFKC", entry.page.text.strip())
            if index in found and any(
                unicodedata.normalize("NFKC", x.page.text.strip()) == number and difflib.SequenceMatcher(None, norm(entry.title), norm(x.title)).ratio() >= 0.85 for x in found[index].entries
            ):
                hit += 1
    check(total >= 70 and hit >= 0.75 * total, f"trang 目次 qua OCR: {hit}/{total} mục khớp tên mục (≥ 85% giống) và số trang của lớp chữ gốc (≥ 75%)")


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
    check_japanese_words()
    check_language()
    reason = model_available()
    if reason:
        print(f"phần tích hợp bỏ qua: không có model RapidOCR ({reason})")
    else:
        hide_tesseract()
        with tempfile.TemporaryDirectory(prefix="ocr-rapid-check-") as tmp:
            check_deskew_direction(Path(tmp))
            check_scan_pipeline(Path(tmp))
            check_japanese_scan(Path(tmp))
    print("ĐẠT" if not FAILURES else f"{len(FAILURES)} lỗi")
    return 1 if FAILURES else 0


if __name__ == "__main__":
    sys.exit(main())
