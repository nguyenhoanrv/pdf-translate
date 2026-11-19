"""Render the same page of an original PDF and its translated PDF side by side as one PNG.

Usage: python render-compare.py <original.pdf> <translated.pdf> <page-number-1-based> <out.png> [dpi]
"""
import sys
from pathlib import Path

import pypdfium2 as pdfium
from PIL import Image

orig, trans, page_no, out = Path(sys.argv[1]), Path(sys.argv[2]), int(sys.argv[3]), Path(sys.argv[4])
dpi = int(sys.argv[5]) if len(sys.argv) > 5 else 110


def render(path: Path, index: int) -> Image.Image:
    doc = pdfium.PdfDocument(str(path))
    if index >= len(doc):
        raise SystemExit(f"{path} has only {len(doc)} pages")
    return doc[index].render(scale=dpi / 72).to_pil().convert("RGB")


left, right = render(orig, page_no - 1), render(trans, page_no - 1)
height = max(left.height, right.height)
canvas = Image.new("RGB", (left.width + right.width + 20, height), "white")
canvas.paste(left, (0, 0))
canvas.paste(right, (left.width + 20, 0))
out.parent.mkdir(parents=True, exist_ok=True)
canvas.save(out)
print(f"wrote {out} ({canvas.width}x{canvas.height})")
