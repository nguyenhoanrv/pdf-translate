"""Move OCRmyPDF's text-layer XObject above the page image so BabelDOC's OCR workaround can draw over it.

OCRmyPDF draws the (invisible) OCR text layer before the scanned image. BabelDOC replaces that text with
visible translated text plus white boxes, which then sit underneath the image and never show. Swapping the
draw order puts the text on top.

Usage: python ocr-text-on-top.py <in.pdf> <out.pdf>
"""
import sys
from pathlib import Path

import pikepdf
from pikepdf import Name, Operator, parse_content_stream, unparse_content_stream

src, dst = Path(sys.argv[1]), Path(sys.argv[2])
moved = 0
with pikepdf.open(str(src)) as pdf:
    for page in pdf.pages:
        instructions = parse_content_stream(page)
        # Split the stream into top-level q ... Q groups (plus any loose instructions).
        groups, current, depth = [], [], 0
        for operands, op in instructions:
            current.append((operands, op))
            if op == Operator("q"):
                depth += 1
            elif op == Operator("Q"):
                depth -= 1
            if depth == 0:
                groups.append(current)
                current = []
        if current:
            groups.append(current)

        xobjects = page.Resources.get("/XObject", pikepdf.Dictionary())

        def is_text_group(group):
            for operands, op in group:
                if op == Operator("Do") and operands:
                    xo = xobjects.get(operands[0])
                    if xo is not None and xo.get("/Subtype") == Name.Form:
                        return True
            return False

        text_groups = [g for g in groups if is_text_group(g)]
        other_groups = [g for g in groups if not is_text_group(g)]
        if text_groups and groups != other_groups + text_groups:
            new_stream = unparse_content_stream([i for g in other_groups + text_groups for i in g])
            page.Contents = pdf.make_stream(new_stream)
            moved += 1
    pdf.save(str(dst))
print(f"wrote {dst}; reordered text layer on {moved} page(s)")
