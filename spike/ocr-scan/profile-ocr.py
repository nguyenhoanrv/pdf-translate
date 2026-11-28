"""Đo thời gian từng bước của OCR scan (plugin RapidOCR trong OCRmyPDF), để chọn chỗ tăng tốc theo số đo.

  uv run python spike/ocr-scan/profile-ocr.py SRC.pdf [--jobs 1] [--threads 1] [--pages 4]

Chạy OCRmyPDF trong tiến trình này (jobs mặc định 1 để số đo từng bước không lẫn song song), bọc `get_deskew` và
`generate_ocr` của plugin để cộng giây; phần còn lại của tổng là việc của OCRmyPDF (render, xoay, dựng PDF, tối ưu ảnh).
"""
import argparse
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "packages" / "core" / "src"))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("src", type=Path)
    ap.add_argument("--jobs", type=int, default=1)
    ap.add_argument("--pages", help="vd 1-4, như --pages của ocrmypdf")
    ap.add_argument("--optimize", type=int, default=1)
    args = ap.parse_args()

    import ocrmypdf

    from pdf_translate import ocr_rapid

    totals = {"get_deskew": 0.0, "generate_ocr": 0.0}
    lock = threading.Lock()

    def timed(name, fn):
        def wrapper(*a, **kw):
            start = time.monotonic()
            try:
                return fn(*a, **kw)
            finally:
                with lock:
                    totals[name] += time.monotonic() - start
        return staticmethod(wrapper)

    cls = ocr_rapid.RapidOcrEngine
    cls.get_deskew = timed("get_deskew", cls.get_deskew)
    cls.generate_ocr = timed("generate_ocr", cls.generate_ocr)
    ocr_rapid._engine()  # nạp model trước, không tính vào số đo
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "out.pdf"
        start = time.monotonic()
        ocrmypdf.ocr(args.src, out, plugins=["pdf_translate.ocr_rapid"], language="eng", skip_text=True, deskew=True, jobs=args.jobs,
                     progress_bar=False, optimize=args.optimize, pages=args.pages)
        total = time.monotonic() - start
    other = total - totals["get_deskew"] - totals["generate_ocr"]
    print(f"{args.src.name} jobs={args.jobs} optimize={args.optimize}: tổng {total:.1f}s | get_deskew {totals['get_deskew']:.1f}s | "
          f"generate_ocr {totals['generate_ocr']:.1f}s | phần còn lại của OCRmyPDF {other:.1f}s (chỉ đúng khi jobs=1)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
