"""Rasterize the first N pages of a text PDF into an image-only PDF to simulate a scanned book."""
import sys
from pathlib import Path
import pypdfium2 as pdfium
from PIL import Image

src, dst, n_pages, dpi = Path(sys.argv[1]), Path(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
pdf = pdfium.PdfDocument(str(src))
images = []
for i in range(min(n_pages, len(pdf))):
    page = pdf[i]
    bitmap = page.render(scale=dpi / 72)
    img = bitmap.to_pil().convert("L").convert("RGB")  # grayscale like a real scan
    images.append(img)
images[0].save(str(dst), "PDF", resolution=dpi, save_all=True, append_images=images[1:])
print(f"wrote {dst} with {len(images)} pages at {dpi} dpi, source had {len(pdf)} pages")
