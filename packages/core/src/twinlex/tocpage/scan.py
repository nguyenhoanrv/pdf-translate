"""Scanned pages: the source text lives in the image, so it must be measured and erased on pixels; there is no text to redact.

- `measure`: measure from the image itself what the OCR text layer does not know or guesses wrong: font size (matching the ink
  width), italics, ink color.
- `paint`: erase the source text by copying a clean patch of paper from the same row (keeping the paper grain) or by inpainting,
  and paste the ink strokes of the page number at the new position instead of retyping them from OCR (OCR often misreads
  digits). Patches are JPEG-compressed if the source image is JPEG.
Every text box here is a polygon rotated by the page skew (`Frame`), so a tilted scan still erases the right line without
touching the neighbouring ones.
"""

import math
import statistics
from typing import cast

import cv2
import numpy as np
import pymupdf

from .detect import Cell, Entry, Frame, TocPage

INK_DIST = 40  # a pixel this far from the paper color counts as ink
ASCENT, DESCENT = 0.95, 0.40  # ink ascent and descent around the baseline, relative to font size
H_PAD = 0.3  # widen the text box on both sides, relative to font size
SLANTS = (0.0, 0.08, 0.16, 0.24, 0.32)  # slants tried when detecting italics
ITALIC_SLANT = 0.15
ITALIC_GAIN = 1.04  # the right slant makes vertical strokes at least this many times sharper than no slant
MIN_INK = 20
SIZE_RANGE = (0.6, 1.7)  # an ink-measured size this far from the OCR size means OCR misread the text: discard


def native_dpi(page) -> int:
    """Real resolution of the scanned image on the page (pixels per inch), so patches are not blurrier than the source image."""
    best = 0.0
    for img in page.get_images(full=True):
        best = max(best, img[2] / (page.rect.width / 72))
    return int(min(max(best, 150), 400)) if best else 200


def source_is_jpeg(page) -> bool:
    images = page.get_images(full=True)
    try:
        return bool(images) and page.parent.extract_image(images[0][0]).get("ext") in ("jpeg", "jpg")
    except Exception:  # noqa: BLE001 - if it cannot be read, use PNG, which is safe
        return False


class Raster:
    """Page image at its real resolution, with coordinate conversions between the straightened frame (pt) and pixels."""

    def __init__(self, page, frame: Frame):
        self.dpi = native_dpi(page)
        self.k = self.dpi / 72
        pix = page.get_pixmap(dpi=self.dpi, alpha=False)
        self.img = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, 3).copy()
        self.h, self.w = pix.h, pix.w
        self.frame = frame

    def quad(self, x0: float, y0: float, x1: float, y1: float) -> np.ndarray:
        """The four corners (pixels, in the page image) of a text box (pt, straightened frame)."""
        pts = [self.frame.to_page(x, y) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
        return np.array([(x * self.k, y * self.k) for x, y in pts], np.float32)

    def cell_quad(self, c: Cell) -> np.ndarray:
        """Text box computed from the baseline and font size (ascenders, descenders), not from the OCR box height, because OCR
        boxes are usually shorter than the ink."""
        return self.quad(c.x0 - H_PAD * c.size, c.base - ASCENT * c.size, c.x1 + H_PAD * c.size, c.base + DESCENT * c.size)

    def window(self, quad: np.ndarray) -> tuple[int, int, int, int, np.ndarray]:
        """(x0, y0, x1, y1, polygon mask) of the bounding box around `quad`, clipped to the image."""
        x0, y0 = max(0, int(quad[:, 0].min())), max(0, int(quad[:, 1].min()))
        x1, y1 = min(self.w, int(quad[:, 0].max()) + 1), min(self.h, int(quad[:, 1].max()) + 1)
        mask = np.zeros((max(0, y1 - y0), max(0, x1 - x0)), np.uint8)
        if mask.size:
            cv2.fillPoly(mask, [np.round(quad - [x0, y0]).astype(np.int32)], 1)
        return x0, y0, x1, y1, mask.astype(bool)

    def ink(self, crop: np.ndarray, inside: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """(ink mask, paper color) in `crop`, computed only inside the polygon `inside`."""
        gray = crop.mean(axis=2)
        pool = gray[inside] if inside.any() else gray.ravel()
        bright = crop[inside & (gray >= np.percentile(pool, 60))] if inside.any() else crop.reshape(-1, 3)
        paper = np.median(bright, axis=0) if len(bright) else np.array([255, 255, 255], np.float32)
        dist = np.linalg.norm(crop.astype(np.float32) - paper.astype(np.float32), axis=2)
        return (dist > INK_DIST) & inside, paper


def _slant_of(ink: np.ndarray) -> tuple[float, float]:
    """(best slant, sharpness of vertical strokes relative to no slant) of an ink block."""
    h = ink.shape[0]
    src = ink.astype(np.float32)
    scores = {}
    for s in SLANTS:
        m = np.float32([[1, s, -s * 0.75 * h], [0, 1, 0]])  # pyright: ignore[reportArgumentType] - numpy annotates float32() for scalars, a nested list gives an array; shear the top to the left: right-leaning text becomes upright
        warped = cv2.warpAffine(src, m, (src.shape[1] + h, h))  # pyright: ignore[reportCallIssue, reportArgumentType] - cv2's MatLike does not list numpy float32 arrays
        scores[s] = float((warped.sum(axis=0) ** 2).sum())
    best = max(scores, key=scores.__getitem__)
    return best, scores[best] / max(scores[0.0], 1e-6)


def measure(page, toc: TocPage, fonts) -> None:
    """Measure from the image: font size (matching the ink width), italics, ink color. Written straight into the cells of `toc`;
    page numbers use the font size of the entry titles at the same level."""
    raster = Raster(page, toc.frame)

    def look(cell: Cell) -> tuple[float | None, bool | None]:
        x0, y0, x1, y1, inside = raster.window(raster.cell_quad(cell))
        if inside.size == 0:
            return None, None
        crop = raster.img[y0:y1, x0:x1]
        ink, _ = raster.ink(crop, inside)
        if ink.sum() < MIN_INK:
            return None, None
        dark = crop[ink][np.argsort(crop[ink].mean(axis=1))[: max(8, int(0.2 * ink.sum()))]]
        cell.color = cast(tuple[float, float, float], tuple(float(v) / 255 for v in dark.mean(axis=0)))  # an RGB image: three channels
        cols = np.where(ink.any(axis=0))[0]
        width_pt = (cols.max() - cols.min() + 1) / raster.k
        em = fonts.get(cell).text_length(cell.text.strip(), fontsize=1)
        size = width_pt / em if em > 0 and len(cell.text.strip()) >= 3 else None
        if size is not None and not (SIZE_RANGE[0] <= size / cell.size <= SIZE_RANGE[1]):
            size = None
        rows = np.where(ink.any(axis=1))[0]
        italic = None
        if len(rows) >= 6 and len(cols) >= 12:
            s, gain = _slant_of(ink[rows.min() : rows.max() + 1, cols.min() : cols.max() + 1])
            italic = s >= ITALIC_SLANT and gain >= ITALIC_GAIN
        return size, italic

    groups: dict[int, list[Entry]] = {}
    for e in toc.entries:
        groups.setdefault(round(e.lines[0].x0 / 4), []).append(e)
    for entries in groups.values():
        looks = [(c, *look(c)) for e in entries for c in e.lines]
        sizes = [s for _, s, _ in looks if s]
        votes = [i for _, _, i in looks if i is not None]
        size = statistics.median(sizes) if len(sizes) >= 2 else statistics.median(c.size for e in entries for c in e.lines)
        italic = (sum(votes) * 2 > len(votes)) if len(votes) >= 3 else None  # small group: follow each cell's own estimate
        own = {id(c): i for c, _, i in looks}
        for e in entries:
            for c in e.lines:
                c.size = size
                guess = italic if italic is not None else own.get(id(c))
                if guess is not None:
                    c.italic = guess
            e.page.size = size
            look(e.page)  # only for the ink color
            e.page.size = size
    for h in toc.headings:
        size, italic = look(h.line)
        if size:
            h.line.size = size
        if italic is not None:
            h.line.italic = italic


def _donor(raster: Raster, ink_page: np.ndarray, box: tuple[int, int, int, int]) -> int | None:
    """x of the nearest blank paper patch in the same row, to copy over the text (keeping the paper grain)."""
    x0, y0, x1, y1 = box
    w = x1 - x0
    for step in range(1, raster.w // 12):
        for sign in (1, -1):
            dx = x0 + sign * step * 12
            if dx < 0 or dx + w > raster.w:
                continue
            if ink_page[y0:y1, dx : dx + w].mean() < 0.002:
                return dx
    return None


def _fill(raster: Raster, ink_page: np.ndarray, box: tuple[int, int, int, int], mask: np.ndarray, inside: np.ndarray) -> np.ndarray:
    """Image patch with the text erased for `box`. Copy clean paper from the same row (color-shifted to match the paper around
    the text) and feather the edges; inpaint when there is none."""
    x0, y0, x1, y1 = box
    crop = raster.img[y0:y1, x0:x1]
    donor_x = _donor(raster, ink_page, box)
    if donor_x is None:
        return cv2.inpaint(crop, mask.astype(np.uint8) * 255, 3, cv2.INPAINT_TELEA)
    donor = raster.img[y0:y1, donor_x : donor_x + (x1 - x0)].astype(np.float32)
    target_bg = crop[~mask]
    shift = (np.median(target_bg, axis=0) - np.median(donor.reshape(-1, 3), axis=0)) if len(target_bg) else 0
    donor = np.clip(donor + shift, 0, 255)
    feather = cv2.GaussianBlur(mask.astype(np.float32), (0, 0), 1.5)[..., None]
    return np.clip(crop * (1 - feather) + donor * feather, 0, 255).astype(np.uint8)


def _encode(image: np.ndarray, jpeg: bool, alpha: np.ndarray | None = None) -> bytes:
    bgr = cv2.cvtColor(image, cv2.COLOR_RGB2BGR)
    if alpha is not None:
        ok, buf = cv2.imencode(".png", np.dstack([bgr, alpha]))
    elif jpeg:
        ok, buf = cv2.imencode(".jpg", bgr, [cv2.IMWRITE_JPEG_QUALITY, 90])
    else:
        ok, buf = cv2.imencode(".png", bgr)
    return buf.tobytes() if ok else b""


def paint(page, frame: Frame, erase: list[Cell], moves: list[tuple[Cell, float, float]]) -> None:
    """Erase the source text of the `erase` cells from the page image, then paste the ink strokes of the cells in `moves` at their
    new position (x, baseline)."""
    raster = Raster(page, frame)
    jpeg = source_is_jpeg(page)
    gray = raster.img.mean(axis=2).astype(np.uint8)
    background = cv2.medianBlur(gray, 41)
    ink_page = gray.astype(np.int16) < background.astype(np.int16) - 35
    patches: list[tuple[pymupdf.Rect, bytes]] = []
    for cell in erase:
        x0, y0, x1, y1, inside = raster.window(raster.cell_quad(cell))
        if inside.size == 0:
            continue
        crop = raster.img[y0:y1, x0:x1]
        ink, _ = raster.ink(crop, inside)
        mask = cv2.dilate(ink.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool) & inside
        clean = _fill(raster, ink_page, (x0, y0, x1, y1), mask, inside)
        patches.append((pymupdf.Rect(x0 / raster.k, y0 / raster.k, x1 / raster.k, y1 / raster.k), _encode(clean, jpeg)))
    pasted: list[tuple[pymupdf.Rect, bytes]] = []
    for cell, new_x, new_base in moves:
        x0, y0, x1, y1, inside = raster.window(raster.cell_quad(cell))
        if inside.size == 0:
            continue
        crop = raster.img[y0:y1, x0:x1]
        ink, _ = raster.ink(crop, inside)
        alpha = cv2.GaussianBlur(cv2.dilate(ink.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), 0.8)
        dxs, dys = new_x - cell.x0, new_base - cell.base  # offset in the straightened frame, converted to the page frame
        c, s = math.cos(frame.angle), math.sin(frame.angle)
        dx, dy = dxs * c - dys * s, dxs * s + dys * c
        rect = pymupdf.Rect(x0 / raster.k + dx, y0 / raster.k + dy, x1 / raster.k + dx, y1 / raster.k + dy)
        pasted.append((rect, _encode(crop, False, (alpha * 255).astype(np.uint8))))
    for rect, data in patches + pasted:
        if data:
            page.insert_image(rect, stream=data)
