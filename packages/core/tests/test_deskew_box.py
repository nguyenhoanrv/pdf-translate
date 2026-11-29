"""Test that the paragraph boxes (`src_box` in paragraphs.json) of a skewed scanned page line up with the original PDF the app shows on the
left.

  uv run pytest -q packages/core/tests/test_deskew_box.py

OCRmyPDF `--deskew` rotates the page image around its center with Pillow `rotate(angle)` before OCR, so the translation and the text layer
sit in the straightened image frame, while the app opens the original, still skewed PDF: a paragraph box 300 pt from the page center is off
by 300 × sin 1° ≈ 5 pt. `parmap.unrotate_src_boxes` brings `src_box` back to the original frame using the angle `ocr_pdf` recorded
(`deskew=`).

No model needed (unit): the inverse rotation has the right sign and the right center compared with real Pillow; only `src_box` of pages with
an angle changes.
Needs the RapidOCR model (skipped with a reason otherwise) and samples/bert/bert.pdf: page 2 of samples/bert/bert.pdf rendered at 150 dpi,
rotated by ±1° and 0°, OCRed with `ocr_pdf`:
  - the angle is recorded for page 1 (catches OCRmyPDF renaming the page image files) and has the opposite sign of the skew;
  - the center of each word of the text layer after inverse rotation is off by ≤ 1 pt (median) from the word's true position on the skewed
    image, while without inverse rotation it is off by ≥ 2 pt;
  - the whole pipeline with a fake LLM: the top-left corner of a paragraph box is closer to the paragraph's first word on the skewed image
    than the box without inverse rotation.
"""

import math
import re
import statistics

import pymupdf
import pytest
from PIL import Image, ImageDraw

from pdf_translate import parmap
from pdf_translate.ocr import ocr_pdf
from support.image_ocr import BERT, hide_tesseract, require_rapid_model, tilt_scan


@pytest.fixture
def bert(sample, monkeypatch):
    """Integration part: samples/bert/bert.pdf, the RapidOCR model available, Tesseract hidden from PATH."""
    path = sample(BERT)
    require_rapid_model()
    hide_tesseract(monkeypatch)
    return path


def forward(x: float, y: float, degrees: float, w: float, h: float) -> tuple[float, float]:
    """Point (x, y) in the original image → position after Pillow `rotate(degrees)` (same convention as parmap.unrotate_box, forward)."""
    c, s = math.cos(math.radians(degrees)), math.sin(math.radians(degrees))
    px, py = x - w / 2, y - h / 2
    return px * c + py * s + w / 2, -px * s + py * c + h / 2


def test_unrotate_against_pillow(check):
    w, h = 600, 800
    marks = [(80, 90), (520, 100), (300, 400), (90, 700), (500, 720)]
    for degrees in (-2.0, -1.0, 0.8, 1.0, 2.0):
        img = Image.new("L", (w, h), 255)
        draw = ImageDraw.Draw(img)
        for x, y in marks:
            draw.rectangle((x - 2, y - 2, x + 2, y + 2), fill=0)
        rotated = img.rotate(degrees, resample=Image.BICUBIC, fillcolor=255)
        worst = 0.0
        for x, y in marks:
            fx, fy = forward(x, y, degrees, w, h)
            sx, sy, total = 0.0, 0.0, 0.0  # centroid of the dark area around the expected position
            for yy in range(int(fy) - 6, int(fy) + 7):
                for xx in range(int(fx) - 6, int(fx) + 7):
                    weight = 255 - rotated.getpixel((xx, yy))
                    sx, sy, total = sx + weight * xx, sy + weight * yy, total + weight
            cx, cy = sx / total, sy / total
            box = parmap.unrotate_box([cx / w, cy / h, cx / w, cy / h], degrees, w, h)
            worst = max(worst, math.hypot(box[0] * w - x, box[1] * h - y))
        check(worst <= 0.6, f"{degrees:+.1f}°: tâm dấu sau xoay ngược lệch tối đa {worst:.2f} px so với vị trí ban đầu (≤ 0,6)")


def test_records(check, tmp_path):
    """Only src_box of pages with an angle changes."""
    pdf = tmp_path / "blank.pdf"
    doc = pymupdf.open()
    for _ in range(3):
        doc.new_page(width=600, height=800)
    doc.save(str(pdf))
    doc.close()
    box = [0.1, 0.2, 0.9, 0.3]
    records = [{"page": p, "src_box": list(box), "dst_boxes": [list(box)]} for p in (1, 2, 3)]
    out = parmap.unrotate_src_boxes(records, {1: 1.0, 2: 0.0}, pdf)
    check(out[0]["src_box"] != box and out[0]["dst_boxes"] == [box], "trang góc 1°: src_box đổi, dst_boxes giữ nguyên")
    check(out[1] == records[1] and out[2] == records[2], "trang góc 0 và trang không có góc không đổi")
    check(records[0]["src_box"] == box, "không sửa danh sách đầu vào")
    check(parmap.unrotate_src_boxes(records, {}, pdf) == records, "không có góc nào: trả nguyên")


def words_of(page) -> list[tuple[str, tuple[float, float, float, float]]]:
    out = []
    for x0, y0, x1, y1, text, *_ in page.get_text("words", sort=False):
        token = "".join(re.findall(r"[a-z0-9]+", text.lower()))
        if token:
            out.append((token, (x0, y0, x1, y1)))
    return out


def center(b):
    return (b[0] + b[2]) / 2, (b[1] + b[3]) / 2


def nearest_pairs(ocr_words, truth_words, limit=12.0):
    """Pair each OCR word of ≥ 4 chars with the nearest true word of the same text (in the straightened frame) if it is ≤ limit pt away."""
    by_token: dict[str, list] = {}
    for token, b in truth_words:
        by_token.setdefault(token, []).append(b)
    pairs = []
    for token, b in ocr_words:
        if len(token) < 4 or token not in by_token:
            continue
        cx, cy = center(b)
        best = min(by_token[token], key=lambda t: math.hypot(center(t)[0] - cx, center(t)[1] - cy))
        if math.hypot(center(best)[0] - cx, center(best)[1] - cy) <= limit:
            pairs.append((b, best))
    return pairs


@pytest.mark.samples
def test_word_offsets(check, bert, tmp_path):
    """Word centers after inverse rotation compared with the true positions on the skewed image."""
    tmp = tmp_path
    with pymupdf.open(str(bert)) as src:
        truth = words_of(src[1])
        w, h = src[1].rect.width, src[1].rect.height

    def run(degrees: float):
        scan, _ = tilt_scan(bert, tmp, degrees)
        out, angles = tmp / f"ocr{degrees:+.1f}.pdf", {}
        ocr_pdf(scan, out, deskew=angles)
        with pymupdf.open(str(out)) as doc:
            return angles, words_of(doc[0])

    # fixed offset of the OCR text boxes from PyMuPDF's text boxes (a few points higher/lower), measured on the straight image, then
    # subtracted
    angles0, ocr0 = run(0.0)
    pairs0 = nearest_pairs(ocr0, truth)
    bias = (
        statistics.median(center(a)[0] - center(b)[0] for a, b in pairs0),
        statistics.median(center(a)[1] - center(b)[1] for a, b in pairs0),
    )
    check(len(pairs0) > 200, f"ảnh thẳng: ghép được {len(pairs0)} từ với chữ thật (> 200)")
    for degrees in (1.0, -1.0):
        angles, ocr = run(degrees)
        check(
            1 in angles and abs(angles[1] + degrees) < 0.35,
            f"ảnh xoay {degrees:+.1f}°: góc ghi cho trang 1 là {angles.get(1)} (ngược dấu, lệch < 0,35°)",
        )
        angle = angles.get(1, 0.0)
        fixed, raw = [], []
        for b, t in nearest_pairs(ocr, truth):
            ub = parmap.unrotate_box([b[0] / w, b[1] / h, b[2] / w, b[3] / h], angle, w, h)
            ucx, ucy = (ub[0] + ub[2]) / 2 * w, (ub[1] + ub[3]) / 2 * h
            tx, ty = forward(*center(t), degrees, w, h)  # true position of the word on the skewed image
            fixed.append(math.hypot(ucx - tx - bias[0], ucy - ty - bias[1]))
            raw.append(math.hypot(center(b)[0] - tx - bias[0], center(b)[1] - ty - bias[1]))
        med_fixed, med_raw = statistics.median(fixed), statistics.median(raw)
        check(
            med_fixed <= 1.0,
            f"{degrees:+.1f}°: sau xoay ngược lệch trung vị {med_fixed:.2f} pt, 90% dưới "
            f"{sorted(fixed)[int(0.9 * len(fixed))]:.2f} pt (≤ 1 pt, {len(fixed)} từ)",
        )
        check(med_raw >= 2.0, f"{degrees:+.1f}°: trước khi xoay ngược lệch trung vị {med_raw:.2f} pt (≥ 2 pt, để bài kiểm có giá trị)")


@pytest.mark.samples
@pytest.mark.slow
def test_pipeline(check, bert, tmp_path, stub_llm, monkeypatch):
    """Whole pipeline (fake LLM): paragraph boxes in paragraphs.json."""
    from pdf_translate import cli

    degrees = 1.0
    scan, _ = tilt_scan(bert, tmp_path, degrees)
    out = tmp_path / "pipeline"
    seen: list[tuple[dict, list[dict], list[dict]]] = []
    original = parmap.unrotate_src_boxes

    def spy(records, angles, pdf):
        result = original(records, angles, pdf)
        seen.append((dict(angles), records, result))
        return result

    monkeypatch.setattr(parmap, "unrotate_src_boxes", spy)
    stub = stub_llm()
    monkeypatch.setenv("OPENAI_API_KEY", "stub")
    code = cli.main(["translate", str(scan), "--ocr", "force", "--out", str(out), "--model", "openai/stub", "--api-base", stub.url])
    check(not code, f"translate thoát 0 (được {code})")
    check(
        len(seen) == 1 and 1 in seen[0][0] and abs(seen[0][0][1] + degrees) < 0.35,
        f"pipeline gọi xoay ngược một lần với góc của trang 1 ({seen[0][0] if seen else None})",
    )
    if len(seen) != 1:
        return
    _, before, after = seen[0]
    body = [(b, a) for b, a in zip(before, after) if b["kind"] == "body"]
    check(
        len(body) >= 6 and all(a["src_box"] != b["src_box"] and a["dst_boxes"] == b["dst_boxes"] for b, a in body),
        f"{len(body)} đoạn: src_box đổi, dst_boxes giữ nguyên",
    )
    written = {r["id"]: r for r in parmap.read_map(out)["paragraphs"]}
    check(all(written[a["id"]]["src_box"] == a["src_box"] for _, a in body), "paragraphs.json ghi đúng src_box đã xoay ngược")
    with pymupdf.open(str(bert)) as src:
        truth = words_of(src[1])
        w, h = src[1].rect.width, src[1].rect.height
    tokens = [t for t, _ in truth]

    def find(seq):
        hits = [i for i in range(len(tokens) - len(seq) + 1) if tokens[i : i + len(seq)] == seq]
        return hits[0] if len(hits) == 1 else None

    def iou(box, hull):
        ix = max(0.0, min(box[2], hull[2]) - max(box[0], hull[0]))
        iy = max(0.0, min(box[3], hull[3]) - max(box[1], hull[1]))
        inter = ix * iy
        return inter / ((box[2] - box[0]) * (box[3] - box[1]) + (hull[2] - hull[0]) * (hull[3] - hull[1]) - inter)

    fixed, raw = [], []
    for b, a in body:
        words = re.findall(r"[a-z0-9]+", a["src_text"].lower())
        if len(words) < 12:
            continue
        start, last = find(words[:4]), find(words[-4:])
        if start is None or last is None or last + 4 <= start:
            continue
        corners = [
            forward(x, y, degrees, w, h)
            for _, bb in truth[start : last + 4]
            for x, y in ((bb[0], bb[1]), (bb[2], bb[1]), (bb[0], bb[3]), (bb[2], bb[3]))
        ]
        hull = (
            min(c[0] for c in corners),
            min(c[1] for c in corners),
            max(c[0] for c in corners),
            max(c[1] for c in corners),
        )  # bounding box of the paragraph on the skewed image
        fixed.append(iou([a["src_box"][0] * w, a["src_box"][1] * h, a["src_box"][2] * w, a["src_box"][3] * h], hull))
        raw.append(iou([b["src_box"][0] * w, b["src_box"][1] * h, b["src_box"][2] * w, b["src_box"][3] * h], hull))
    check(len(fixed) >= 4, f"ghép được {len(fixed)} đoạn dài với hộp bao của chữ thật trên ảnh nghiêng (≥ 4)")
    if fixed:
        mf, mr = statistics.median(fixed), statistics.median(raw)
        check(
            mf > mr and mf >= 0.85,
            f"độ chồng (IoU) của ô với hộp bao chữ thật trên ảnh nghiêng: trung vị "
            f"{mf:.2f} sau xoay ngược so với {mr:.2f} trước đó (cần hơn và ≥ 0,85)",
        )
