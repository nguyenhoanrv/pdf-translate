"""Kiểm đường đọc chữ bằng Apple Vision (phase 1): tỉ lệ từ đúng so với bản chép tay, phát hiện trang chỉ có ảnh, lớp chữ ẩn.

  uv run python tests/imagepage-vision-check.py [pdf] [fixture] [--min 0.98] [--keep DIR]

Mặc định: samples/slides/opus-effort-levels.pdf với tests/fixtures/slides-opus-effort.txt (mỗi trang mở đầu bằng
dòng "## page N"). Tỉ lệ là số từ trong bản chép tay mà Vision đọc đúng chia cho tổng số từ chép tay, không kể thứ tự;
từ thừa Vision đọc thêm (biểu tượng, nét vẽ) chỉ được liệt kê.
"""
import argparse
import re
import sys
import tempfile
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
from pdf_translate.imagepage.vision import image_only_pages, read_page, vision_available, write_text_layer_pdf  # noqa: E402


def tokens(text: str) -> Counter:
    text = text.replace("“", '"').replace("”", '"').replace("‘", "'").replace("’", "'")
    return Counter(re.findall(r"\S+", text))


def fixture_pages(path: Path) -> list[str]:
    parts = re.split(r"^## page \d+\s*$", path.read_text(encoding="utf-8"), flags=re.M)
    return [p.strip() for p in parts[1:]]


def check_detection(failures: list[str]) -> None:
    for rel, expect in (("samples/bert/bert.pdf", "none"), ("samples/scan/attention-scanned.pdf", "all")):
        pdf = ROOT / rel
        if not pdf.is_file():
            print(f"bỏ qua {rel}: không có file")
            continue
        import pypdfium2 as pdfium

        total = len(pdfium.PdfDocument(str(pdf)))
        pages = image_only_pages(pdf)
        ok = pages == [] if expect == "none" else pages == list(range(total))
        print(f"image_only_pages({rel}) = {len(pages)}/{total} trang: {'đạt' if ok else 'SAI'}")
        if not ok:
            failures.append(f"image_only_pages {rel}: {pages}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf", nargs="?", type=Path, default=ROOT / "samples/slides/opus-effort-levels.pdf")
    ap.add_argument("fixture", nargs="?", type=Path, default=ROOT / "tests/fixtures/slides-opus-effort.txt")
    ap.add_argument("--min", type=float, default=0.98, help="tỉ lệ từ đúng tối thiểu (mặc định 0.98)")
    ap.add_argument("--keep", type=Path, help="giữ PDF lớp chữ ẩn trong thư mục này")
    args = ap.parse_args()
    if not vision_available():
        print("Apple Vision không có trên máy này: bỏ qua")
        return 0

    failures: list[str] = []
    pages = image_only_pages(args.pdf)
    expected_pages = fixture_pages(args.fixture)
    print(f"{args.pdf.name}: trang chỉ có ảnh = {[p + 1 for p in pages]}, fixture có {len(expected_pages)} trang")
    if pages != list(range(len(expected_pages))):
        failures.append(f"image_only_pages = {pages}")

    right = total = 0
    scans = {}
    for i in pages:
        scan = read_page(args.pdf, i)
        scans[i] = scan
        want, got = tokens(expected_pages[i]), tokens(" ".join(l.text for l in scan.lines))
        missing, extra = want - got, got - want
        page_right = sum(want.values()) - sum(missing.values())
        right, total = right + page_right, total + sum(want.values())
        print(f"trang {i + 1}: {len(scan.lines)} dòng, {page_right}/{sum(want.values())} từ đúng ({page_right / sum(want.values()):.1%})")
        if missing:
            print(f"   thiếu hoặc sai: {sorted(missing.elements())}")
        if extra:
            print(f"   thừa: {sorted(extra.elements())}")
        if any(len(l.words) == 0 for l in scan.lines):
            failures.append(f"trang {i + 1} có dòng không có từ")
    ratio = right / total if total else 0.0
    print(f"tổng: {right}/{total} từ đúng = {ratio:.2%} (yêu cầu ≥ {args.min:.0%})")
    if ratio < args.min:
        failures.append(f"tỉ lệ từ đúng {ratio:.2%}")

    with tempfile.TemporaryDirectory() as tmp:
        out = (args.keep or Path(tmp)) / "text-layer.pdf"
        out.parent.mkdir(parents=True, exist_ok=True)
        write_text_layer_pdf(args.pdf, {i: sc.lines for i, sc in scans.items()}, out)
        from pdf_translate.glossary import page_texts

        layer = page_texts(out)
        for i in pages:
            vision_text = " ".join(l.text for l in scans[i].lines)
            if tokens(layer[i]) and sum((tokens(vision_text) - tokens(layer[i])).values()) > 0.05 * sum(tokens(vision_text).values()):
                failures.append(f"lớp chữ ẩn trang {i + 1} thiếu chữ so với Vision")
        print(f"lớp chữ ẩn: {sum(len(t) for t in layer)} ký tự; mẫu: {layer[0][:90]!r}")

    check_detection(failures)
    for f in failures:
        print("LỖI:", f)
    print("ĐẠT" if not failures else "KHÔNG ĐẠT")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
