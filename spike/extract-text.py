"""Print the text layer of selected pages of a PDF, for reviewing translation quality.

Usage: python extract-text.py <file.pdf> <page-number-1-based> [more page numbers...]
"""
import sys
from pathlib import Path

import pypdfium2 as pdfium

path = Path(sys.argv[1])
doc = pdfium.PdfDocument(str(path))
for arg in sys.argv[2:]:
    index = int(arg) - 1
    if index >= len(doc):
        print(f"--- page {arg}: beyond {len(doc)} pages ---")
        continue
    text = doc[index].get_textpage().get_text_range()
    print(f"--- {path.name} page {arg} ({len(text)} chars) ---")
    print(text)
