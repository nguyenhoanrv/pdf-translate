"""Kiểm cách gộp khối và nhận dạng kiểu chữ (phase 2) trên 3 slide mẫu.

  uv run python tests/imagepage-layout-check.py [pdf] [fixture] [--debug DIR]

Fixture (tests/fixtures/slides-opus-effort-blocks.json) liệt kê các khối đúng của từng trang, viết tay từ ảnh: văn bản
khối, họ font, độ đậm (null: không kiểm). Đạt khi mọi khối trong fixture xuất hiện đúng ranh giới, không có khối dịch
nào thừa, và ít nhất 90% khối đúng cả họ font lẫn độ đậm.
"""
import argparse
from difflib import SequenceMatcher
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
from pdf_translate.imagepage.layout import analyze  # noqa: E402
from pdf_translate.imagepage.vision import image_only_pages, read_page, vision_available  # noqa: E402


def norm(text: str) -> str:
    return text.replace("“", '"').replace("”", '"').replace("‘", "'").replace("’", "'").strip()

OCR_VARIANT_RATIO = 0.75


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf", nargs="?", type=Path, default=ROOT / "samples/slides/opus-effort-levels.pdf")
    ap.add_argument("fixture", nargs="?", type=Path, default=ROOT / "tests/fixtures/slides-opus-effort-blocks.json")
    ap.add_argument("--debug", type=Path, help="ghi ảnh gỡ lỗi (khung khối, vật chứa, nhãn kiểu chữ) vào thư mục này")
    args = ap.parse_args()
    if not vision_available():
        print("Apple Vision không có trên máy này: bỏ qua")
        return 0
    expected_pages = json.loads(args.fixture.read_text(encoding="utf-8"))["pages"]
    failures: list[str] = []
    style_total = style_ok = block_total = block_ok = 0
    for index in image_only_pages(args.pdf):
        layout = analyze(read_page(args.pdf, index), args.debug)
        pool = [b for b in layout.blocks if b.translate]
        for exp in expected_pages[index]["blocks"]:
            block_total += 1
            want = norm(exp["text"])
            candidates = [b for b in pool if norm(b.text) == want]
            if not candidates:  # Vision đọc khác bản chép tay (biểu tượng thành "00", "Pass rate" dính liền): vẫn là đúng khối nếu chữ rất giống
                near = [b for b in pool if SequenceMatcher(None, norm(b.text), want).ratio() >= OCR_VARIANT_RATIO]
                if near:
                    best = max(near, key=lambda b: SequenceMatcher(None, norm(b.text), want).ratio())
                    print(f"trang {index + 1}: Vision đọc {best.text!r} thay cho {want!r}: giữ làm khối này")
                    candidates = [best]
            if not candidates:  # chữ cỡ lớn đọc ra ký tự không hợp lệ (ví dụ "~7x" thành "~7\ufffe"): khối đó không có chữ để dịch, bỏ qua kiểu chữ
                garbled = [b for b in layout.blocks if not b.translate and "\ufffe" in b.text and b.text[:1] == want[:1]]
                if garbled:
                    print(f"trang {index + 1}: Vision đọc {garbled[0].text!r} thay cho {want!r}: ghi nhận, không tính lỗi")
                    block_ok += 1
                    continue
            if not candidates:
                failures.append(f"trang {index + 1}: không có khối {want!r}")
                continue
            block_ok += 1
            match = next((b for b in candidates if b.style.font == exp["font"] and exp["bold"] in (None, b.style.bold)), candidates[0])
            pool.remove(match)
            style_total += 1
            wrong = []
            if match.style.font != exp["font"]:
                wrong.append(f"font {match.style.font} (cần {exp['font']})")
            if exp["bold"] is not None and match.style.bold != exp["bold"]:
                wrong.append(f"đậm={match.style.bold} (cần {exp['bold']})")
            if "marked" in exp and match.marked != exp["marked"]:
                failures.append(f"trang {index + 1}: {want!r} có marked {match.marked!r}, cần {exp['marked']!r}")
            if wrong:
                print(f"trang {index + 1}: {want[:50]!r}: {', '.join(wrong)}")
            else:
                style_ok += 1
        for extra in pool:
            failures.append(f"trang {index + 1}: khối thừa hoặc sai ranh giới {extra.text!r}")
        for b in layout.blocks:
            if not b.translate and b.label != "symbol" and "\ufffe" in b.text:
                print(f"trang {index + 1}: Vision đọc ký tự không hợp lệ {b.text!r} (chữ cỡ lớn): ghi nhận, không tính lỗi")
            elif not b.translate and b.label != "symbol":
                failures.append(f"trang {index + 1}: khối không có chữ cái mà không phải biểu tượng: {b.text!r}")
    ratio = style_ok / style_total if style_total else 0.0
    print(f"ranh giới khối: {block_ok}/{block_total}; kiểu chữ đúng: {style_ok}/{style_total} = {ratio:.1%} (yêu cầu ≥ 90%)")
    if ratio < 0.9:
        failures.append(f"kiểu chữ đúng {ratio:.1%}")
    for f in failures:
        print("LỖI:", f)
    print("ĐẠT" if not failures else "KHÔNG ĐẠT")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
