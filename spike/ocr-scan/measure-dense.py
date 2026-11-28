"""Đo ngưỡng trang tài liệu dày chữ (`vision.is_document_page`) cho từng engine đọc ảnh trên bộ mẫu.

  uv run python spike/ocr-scan/measure-dense.py [--syn-step 10]

Mỗi ảnh in số dòng và chiều cao dòng trung vị / chiều cao trang của Apple Vision và RapidOCR (`imagepage/rapid.py`), theo nhóm
(doc-* = trang scan bài báo, old-* = slide cũ và scan, syn-* = slide tự sinh). Ngưỡng hiện tại: dưới 2% và từ 20 dòng là trang dày chữ.
"""
import argparse
import statistics
import sys
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "packages" / "core" / "src"))
CORPUS = ROOT / "spike/out/ocr-linux/corpus"


def measure(lines, height):
    return len(lines), float(np.median([(b[3] - b[1]) / height for _, _, b, _ in lines])) if lines else 0.0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--syn-step", type=int, default=10)
    args = ap.parse_args()
    from pdf_translate.imagepage import rapid, vision

    files = sorted(p for p in CORPUS.glob("*.jpg") if not p.stem.startswith("syn-")) + sorted(CORPUS.glob("syn-*.jpg"))[::args.syn_step]
    groups: dict[str, list] = {}
    for path in files:
        image = cv2.imread(str(path), cv2.IMREAD_COLOR)
        h = image.shape[0]
        v = measure(vision._recognize_vision(image, ("en-US",)), h)
        r = measure(rapid.recognize(image), h)
        group = path.stem.rsplit("-", 1)[0] if not path.stem.startswith("syn-") else "syn"
        groups.setdefault(group, []).append((path.stem, v, r))
        print(f"{path.stem:<14} vision {v[0]:3d} dòng {100 * v[1]:.2f}% | rapid {r[0]:3d} dòng {100 * r[1]:.2f}%", flush=True)
    print()
    for group, rows in groups.items():
        for name, idx in (("vision", 1), ("rapid", 2)):
            lines = [r[idx][0] for r in rows]
            heights = [100 * r[idx][1] for r in rows]
            dense = sum(l >= 20 and h < 2.0 for l, h in zip(lines, heights))
            print(f"{group:<9} {name:<6} dòng {min(lines)}-{max(lines)}, chiều cao dòng trung vị {min(heights):.2f}-{max(heights):.2f}%, {dense}/{len(rows)} trang bị coi là dày chữ")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
