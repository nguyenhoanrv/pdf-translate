"""Spike: Vision OCR lines -> blocks -> inpaint text pixels -> draw replacement text with sampled color.
usage: overlay.py src.pdf ocr_dir out.pdf [translations.json]
translations.json maps page -> list of block strings (same order as blocks); missing -> redraw English."""
import json
import sys
from pathlib import Path

import cv2
import numpy as np
import pymupdf

FONTS = Path.home() / ".cache/babeldoc/fonts"
REG, BOLD = str(FONTS / "NotoSans-Regular.ttf"), str(FONTS / "NotoSans-Bold.ttf")

src, ocr_dir, out = sys.argv[1], Path(sys.argv[2]), sys.argv[3]
tr = json.load(open(sys.argv[4])) if len(sys.argv) > 4 else {}


def group(lines):
    """Lines -> blocks: same left edge (±1.5% w), similar height, vertical gap < 0.9 line height."""
    lines = sorted(lines, key=lambda l: (l["y"], l["x"]))
    blocks = []
    for l in lines:
        for b in blocks:
            last = b[-1]
            if (abs(l["x"] - last["x"]) < 0.015 and abs(l["h"] - last["h"]) < 0.35 * last["h"]
                    and 0 <= l["y"] - (last["y"] + last["h"]) < 0.9 * last["h"]):
                b.append(l)
                break
        else:
            blocks.append([l])
    return blocks


def colors(img, x0, y0, x1, y1):
    pad = 4
    ring = np.concatenate([img[max(0, y0 - pad):y0, x0:x1].reshape(-1, 3), img[y1:y1 + pad, x0:x1].reshape(-1, 3),
                           img[y0:y1, max(0, x0 - pad):x0].reshape(-1, 3), img[y0:y1, x1:x1 + pad].reshape(-1, 3)])
    bg = np.median(ring, axis=0)
    box = img[y0:y1, x0:x1].reshape(-1, 3).astype(float)
    dist = np.linalg.norm(box - bg, axis=1)
    ink = box[dist > 0.5 * dist.max()] if dist.max() > 30 else box
    fg = np.median(ink, axis=0)
    return bg, fg, (dist > 60).mean()


doc = pymupdf.open(src)
outdoc = pymupdf.open()
for page in doc:
    n = page.number + 1
    xref = page.get_images()[0][0]
    pix = pymupdf.Pixmap(doc, xref)
    img = cv2.cvtColor(np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, pix.n)[:, :, :3], cv2.COLOR_RGB2BGR).copy()
    H, W = img.shape[:2]
    blocks = group(json.load(open(ocr_dir / f"p{n}.json")))
    mask = np.zeros((H, W), np.uint8)
    draws = []
    for i, b in enumerate(blocks):
        x0 = int(min(l["x"] for l in b) * W); x1 = int(max(l["x"] + l["w"] for l in b) * W)
        y0 = int(min(l["y"] for l in b) * H); y1 = int(max(l["y"] + l["h"] for l in b) * H)
        bg, fg, ink = colors(img, x0, y0, x1, y1)
        for l in b:  # mask only pixels that look like text inside each line box
            lx0, lx1 = int(l["x"] * W) - 3, int((l["x"] + l["w"]) * W) + 3
            ly0, ly1 = int(l["y"] * H) - 3, int((l["y"] + l["h"]) * H) + 3
            region = img[ly0:ly1, lx0:lx1].astype(float)
            ring = np.concatenate([img[ly0 - 3:ly0, lx0:lx1].reshape(-1, 3), img[ly1:ly1 + 3, lx0:lx1].reshape(-1, 3)]).astype(float)
            if ring.std(axis=0).max() < 6:  # flat background (cards, chips): paint the line box with its colour
                img[ly0:ly1, lx0:lx1] = np.median(ring, axis=0)
                continue
            m = (np.linalg.norm(region - bg, axis=2) > 25).astype(np.uint8) * 255
            mask[ly0:ly1, lx0:lx1] |= cv2.dilate(m, np.ones((7, 7), np.uint8))
        en = " ".join(l["text"] for l in b)
        print(json.dumps(en), file=sys.stderr)
        text = tr.get(en) or en
        lh = np.median([l["h"] for l in b])
        draws.append((x0, y0, x1, y1, fg, ink, lh, text, len(b)))
    clean = cv2.inpaint(img, mask, 5, cv2.INPAINT_TELEA)
    ok, png = cv2.imencode(".png", clean)
    pw, ph = page.rect.width, page.rect.height
    op = outdoc.new_page(width=pw, height=ph)
    op.insert_image(op.rect, stream=png.tobytes())
    sx, sy = pw / W, ph / H
    for x0, y0, x1, y1, fg, ink, lh, text, nlines in draws:
        bold = ink > 0.22
        font = BOLD if bold else REG
        size = lh * ph * 0.78  # cap height of Vision boxes ~ 1.28x font size
        rect = pymupdf.Rect(x0 * sx, y0 * sy - 1, x1 * sx + 2, y1 * sy + 2)
        color = tuple(float(c) / 255 for c in fg[::-1])
        # grow the box to the right a bit for longer Vietnamese, then shrink font until it fits
        for _ in range(30):
            r = op.insert_textbox(rect + (0, 0, 0.12 * rect.width, 0.6 * size), text, fontsize=size, fontfile=font,
                                  fontname="B" if bold else "R", color=color, lineheight=1.18)
            if r >= 0:
                print(round(size,1), r, color, text[:30], file=sys.stderr)
                break
            size *= 0.94
outdoc.save(out, garbage=3, deflate=True)
