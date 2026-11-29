"""Turn a page's Vision lines into translation blocks with their text style.

Each block is one unit of meaning (paragraph, button, table cell, label) inside one flat container (card, button, cell, page
background) and has its own style: background colour, text colour, font family (sans or serif), weight, font size, alignment.
Coordinates here are pixels of the page image (top-left origin); the drawing stage converts to PDF points with `PageScan.to_pt`.

Flow: split lines (large gaps between words, geometric symbols) → find containers by flood fill → measure the text ink and compare
with the four Noto fonts to get family, weight, font size → merge lines into blocks → alignment, labels, widenable space, reading
order.
"""

import os
import re
import threading
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import cast

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .. import resource_path
from ..cjk import has_cjk, is_cjk, join_cjk
from .vision import Line, PageScan, Word

DEBUG_ENV = "PDF_TRANSLATE_DEBUG_IMAGEPAGE"
FONT_FILES = {
    ("sans", False): "NotoSans-Regular.ttf",
    ("sans", True): "NotoSans-Bold.ttf",
    ("serif", False): "NotoSerif-Regular.ttf",
    ("serif", True): "NotoSerif-Bold.ttf",
}
SYMBOLS = set("●○•◦·›»‹«▪■□★☆→←↑↓✓✔✗✘◆◇▶◀▲▼|¦")  # a token made only of these characters is a symbol: not translated, not erased
LETTER = re.compile(r"[^\W\d_]")
GAP_SPLIT = 1.6  # a gap between two words (relative to line height) at or above this splits them into two lines
SIZE_TOLERANCE = 1.15  # two lines belong to one block when their font sizes differ by less than 15%
CJK_SIZE_TOLERANCE = 1.3  # Japanese: per-line sizes vary more (a line with few tall strokes measures smaller than its paragraph)
COLOR_TOLERANCE = 70.0  # maximum text colour distance (RGB) within one block
MAX_PITCH = 1.55  # distance between two lines of one block, relative to font size; more than this is a new paragraph
ALIGN_TOLERANCE = 0.6  # allowed margin offset, relative to font size
BOLD_STROKE = 0.128  # stroke / em size at or above this is bold (regular 0.10 to 0.123; bold 0.13 to 0.17)
SHORT_LETTERS = 8  # a block with this many letters or fewer counts as short
SHORT_PRIOR = 0.05  # extra score for sans in short normal-size blocks
DISPLAY_RATIO = 1.6  # a font size at or above this times the page's median size is large display text
FAMILY_PRIOR = 0.02  # bonus for sans when choosing the font family
REGULAR_STROKE = 0.12  # a word with stroke ≤ this is definitely regular
BOLD_DEFINITE = 0.14  # a word with stroke ≥ this is definitely bold
MIXED_GAP = 0.035  # bold mixed with regular only when the strokes of the two definite groups differ by at least this
MIN_BOLD_CHARS = 3  # shorter words lack enough strokes to measure weight: they follow their neighbour


@dataclass
class Style:
    font: str  # "sans" | "serif"
    bold: bool
    fg: tuple[int, int, int]  # RGB
    bg: tuple[int, int, int]
    size_px: float  # font size (em) in image pixels, matching the ink height with the chosen Noto font
    width_ratio: float  # Noto text width / original text width at the same height (>1: Noto is wider)
    fit: float  # fit score of the chosen font, 0 to 1


@dataclass
class Container:
    id: int
    bbox_px: tuple[int, int, int, int]
    color: tuple[int, int, int]  # RGB
    flat: bool  # False when flood fill failed (photo background, gradient): bbox is the whole page
    is_page: bool
    mask: np.ndarray | None = field(default=None, repr=False)  # flat region, True where the background colour matches


@dataclass
class Block:
    id: int
    lines: list[Line]
    text: str
    marked: str  # like `text`, but in a block mixing bold and regular the bold runs are wrapped in <b>…</b>
    bbox_px: tuple[int, int, int, int]  # union of the lines' ink boxes
    bbox_pt: tuple[float, float, float, float]
    container: int
    style: Style
    align: str  # left | center | right
    label: str  # title | text | button | table_cell | label | symbol
    translate: bool
    pitch_px: float  # distance between two consecutive baselines
    baseline_px: float  # baseline of the first line
    ink_boxes: list[tuple[int, int, int, int]] = field(default_factory=list)  # ink box of each line
    limit_px: tuple[int, int, int, int] = (0, 0, 0, 0)  # maximum free area around the block within its container
    limit_known: bool = True  # False when the container is not flat, so the free area is only an estimate


@dataclass
class PageLayout:
    containers: list[Container]
    blocks: list[Block]  # in reading order


@dataclass
class _Info:
    line: Line
    ink: tuple[int, int, int, int]
    container: int
    fg: tuple[int, int, int]
    bg: tuple[int, int, int]
    fits: dict  # (family, bold) -> (score, size, width ratio, baseline)
    ratios: list[float | None] = field(default_factory=list)  # stroke / em size of each word
    symbol: bool = False

    @property
    def family(self) -> str:
        if not self.fits:
            return "sans"
        score = {
            f: max(self.fits[(f, b)][0] for b in (False, True) if (f, b) in self.fits)
            for f in ("sans", "serif")
            if any((f, b) in self.fits for b in (False, True))
        }
        score["sans"] = score.get("sans", -1.0) + FAMILY_PRIOR  # short text hardly tells serif from sans: lean to sans
        return max(score, key=score.__getitem__)

    @property
    def bold_state(self) -> str:
        """'bold', 'regular' or 'mixed' (part of the line bold, e.g. a lead-in like "Note:"). Serif text has no bold-regular mix."""
        if not self.ratios or len(self.ratios) != len(self.line.words):
            return "regular"
        return classify_weight(self.line.words, self.ratios, allow_mixed=self.family == "sans")[0]

    @property
    def best(self):
        fam = self.family
        return (fam, self.bold_state == "bold")

    def size(self, key=None) -> float:
        key = key or self.best
        return (
            self.fits[key][1]
            if key in self.fits
            else (float(np.median([v[1] for v in self.fits.values()])) if self.fits else float(self.ink[3] - self.ink[1]))
        )

    def baseline(self, key=None) -> float:
        key = key or self.best
        return (
            self.fits[key][3]
            if key in self.fits
            else (float(np.median([v[3] for v in self.fits.values()])) if self.fits else float(self.ink[3]))
        )


# --------------------------------------------------------------------------------------------------------------------
# Splitting lines


def _sub_line(scan: PageScan, line: Line, words: list[Word]) -> Line:
    x0, x1 = min(w.bbox_px[0] for w in words), max(w.bbox_px[2] for w in words)
    box = (x0, line.bbox_px[1], x1, line.bbox_px[3])
    return Line(join_cjk([w.text for w in words]), line.conf, box, scan.to_pt(box), words)


def split_lines(scan: PageScan) -> list[tuple[Line, bool]]:
    """Split Vision lines at large gaps (two merged columns) and at symbol tokens. Returns (line, is symbol)."""
    out: list[tuple[Line, bool]] = []
    for line in scan.lines:
        words = line.words
        if not words:
            out.append((line, False))
            continue
        height = line.bbox_px[3] - line.bbox_px[1]
        runs: list[tuple[list[Word], bool]] = []
        for i, w in enumerate(words):
            is_sym = bool(w.text) and set(w.text) <= SYMBOLS
            gap = w.bbox_px[0] - words[i - 1].bbox_px[2] if i else 0.0
            if runs and runs[-1][1] == is_sym and gap <= GAP_SPLIT * height:
                runs[-1][0].append(w)
            else:
                runs.append(([w], is_sym))
        if len(runs) == 1 and not runs[0][1]:
            out.append((line, False))
        else:
            out.extend((_sub_line(scan, line, ws), sym) for ws, sym in runs)
    return out


# --------------------------------------------------------------------------------------------------------------------
# Containers


def _patch_color(img: np.ndarray, x: int, y: int) -> np.ndarray:
    return np.median(img[max(0, y - 2) : y + 3, max(0, x - 2) : x + 3].reshape(-1, 3), axis=0)


class _Containers:
    """Finds the flat region containing a line by flood fill from points just outside the line box."""

    def __init__(self, img: np.ndarray):
        self.img = img
        self.h, self.w = img.shape[:2]
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        sigma = float(np.median(np.abs(gray.astype(np.float32) - cv2.medianBlur(gray, 3))))
        self.tol = int(np.clip(5 + 6 * sigma, 5, 16))
        self.flood_img = cv2.GaussianBlur(img, (0, 0), 1.2) if sigma > 0.6 else img
        self.items: list[Container] = []

    def _seeds(self, box) -> tuple[list[tuple[int, int]], np.ndarray]:
        """Flood-fill seed points and the estimated background colour of the line.

        The background colour is the most populated colour cluster inside the Vision box (correct even when a button hugs the text and
        the ring around the box already lies outside the button). Seeds are taken at the corners and edge midpoints inside the box,
        then just outside it, and only points whose colour is close to that background are kept."""
        x0, y0, x1, y1 = box
        ix0, iy0, ix1, iy1 = max(0, int(x0)), max(0, int(y0)), min(self.w, int(x1) + 1), min(self.h, int(y1) + 1)
        crop = self.img[iy0:iy1, ix0:ix1].reshape(-1, 3)
        if len(crop):
            bins = (crop >> 3).astype(np.int32)  # background = the most populated colour cluster; text pixels spread over many shades
            key = bins[:, 0] * 1024 + bins[:, 1] * 32 + bins[:, 2]
            top = np.bincount(key).argmax()
            med = crop[key == top].mean(axis=0)
        else:
            med = np.array([255, 255, 255.0])
        cx, cy, h = (x0 + x1) / 2, (y0 + y1) / 2, y1 - y0
        pts = [(x0 + 2, y0 + 2), (x1 - 2, y0 + 2), (x0 + 2, y1 - 2), (x1 - 2, y1 - 2), (cx, y0 + 2), (cx, y1 - 2)]
        for d in (max(2.0, 0.1 * h), max(4.0, 0.3 * h)):
            pts += [(x0 - d, cy), (x1 + d, cy), (cx, y0 - d), (cx, y1 + d)]
        pts = [(int(x), int(y)) for x, y in pts if 0 <= x < self.w and 0 <= y < self.h]
        limit = max(2 * self.tol, 10)
        # flood fill compares against the seed's exact colour, so pick the point closest to the background colour within its 5x5
        # neighbourhood (not a JPEG noise pixel)
        best: list[tuple[float, tuple[int, int]]] = []
        for x, y in pts:
            patch = self.img[max(0, y - 2) : y + 3, max(0, x - 2) : x + 3]
            dist = np.linalg.norm(patch.astype(np.float32) - med, axis=2)
            j = np.unravel_index(int(dist.argmin()), dist.shape)
            best.append((float(dist[j]), (max(0, x - 2) + int(j[1]), max(0, y - 2) + int(j[0]))))
        best.sort(key=lambda t: t[0])
        near = [p for d, p in best if d <= limit]
        return near or [p for _, p in best], med

    def find(self, box) -> Container:
        seeds, med = self._seeds(box)
        if not seeds:
            return self._fallback(box)
        order = list(range(len(seeds)))  # already sorted by closeness to the background colour
        for idx in order[:3]:
            sx, sy = seeds[idx]
            for c in self.items:
                if c.mask is not None and c.mask[sy, sx]:
                    return c
        sx, sy = seeds[order[0]]
        mask = np.zeros((self.h + 2, self.w + 2), np.uint8)
        flags = 4 | cv2.FLOODFILL_MASK_ONLY | cv2.FLOODFILL_FIXED_RANGE | (255 << 8)
        cv2.floodFill(self.flood_img, mask, (sx, sy), 0, (self.tol,) * 3, (self.tol,) * 3, flags)
        region = mask[1:-1, 1:-1] > 0
        ys, xs = np.where(region)
        line_area = max(1.0, (box[2] - box[0]) * (box[3] - box[1]))
        # the flat region must enclose the line (text punches holes in it, so its area may be no larger than the line's, as with a
        # button hugging its text)
        if len(xs) < 0.5 * line_area or not (
            xs.min() <= box[0] + 2 and xs.max() + 1 >= box[2] - 2 and ys.min() <= box[1] + 2 and ys.max() + 1 >= box[3] - 2
        ):
            return self._fallback(box)
        bbox = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
        is_page = (bbox[2] - bbox[0]) >= 0.9 * self.w and (bbox[3] - bbox[1]) >= 0.9 * self.h
        color = tuple(int(v) for v in np.median(self.img[max(0, sy - 2) : sy + 3, max(0, sx - 2) : sx + 3].reshape(-1, 3), axis=0)[::-1])
        c = Container(len(self.items), bbox, color, True, is_page, region)  # type: ignore[arg-type]
        self.items.append(c)
        return c

    def _fallback(self, box) -> Container:
        """Non-flat background (photo, gradient): the container is the whole page, the background colour comes from the ring around the
        line."""
        for c in self.items:
            if not c.flat:
                return c
        ring = _ring(self.img, box, 4)
        color = tuple(int(v) for v in np.median(ring, axis=0)[::-1]) if len(ring) else (255, 255, 255)
        c = Container(len(self.items), (0, 0, self.w, self.h), color, False, True, None)  # type: ignore[arg-type]
        self.items.append(c)
        return c


def _ring(img: np.ndarray, box, pad: int) -> np.ndarray:
    h, w = img.shape[:2]
    x0, y0, x1, y1 = (int(round(v)) for v in box)
    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(w, x1), min(h, y1)
    parts = [img[max(0, y0 - pad) : y0, x0:x1], img[y1 : y1 + pad, x0:x1], img[y0:y1, max(0, x0 - pad) : x0], img[y0:y1, x1 : x1 + pad]]
    return np.concatenate([p.reshape(-1, 3) for p in parts if p.size]) if any(p.size for p in parts) else np.empty((0, 3))


# --------------------------------------------------------------------------------------------------------------------
# Text ink and font recognition


def _drop_intruders(alpha: np.ndarray, top_zone: int, bottom_zone: int) -> np.ndarray:
    """Erase ink of a neighbouring line that intrudes into the box (descenders of g, y, p from the line above; ascenders of b, d, l
    from the line below).

    Vision boxes of two adjacent lines sometimes overlap by a few pixels. Intruding ink is a band of consecutive rows at the box edge,
    lying entirely in the overlap, followed by empty rows and then more ink (the line's real text). A single band is real text and is
    kept."""
    rows = (alpha > 0.4).any(axis=1)
    bands, start = [], None
    for r, on in enumerate(rows):
        if on and start is None:
            start = r
        elif not on and start is not None:
            bands.append((start, r))
            start = None
    if start is not None:
        bands.append((start, len(rows)))
    if len(bands) < 2:
        return alpha
    out = alpha.copy()
    if top_zone > 0 and bands[0][1] <= top_zone:
        out[: bands[0][1]] = 0.0
        bands = bands[1:]
    if bottom_zone > 0 and len(bands) >= 2 and bands[-1][0] >= len(rows) - bottom_zone:
        out[bands[-1][0] :] = 0.0
    return out


def _ink(
    img: np.ndarray, box, bg_rgb, words: list[Word] | None = None, clip: tuple[float | None, float | None] = (None, None)
) -> tuple[np.ndarray, tuple[int, int, int, int], tuple[int, int, int]] | None:
    """(ink map 0..1 cropped tight to the text, ink box, RGB text colour) of a line; None if no ink is found.
    `clip` = (bottom of the line above, top of the line below) when their boxes overlap this one, to drop intruding ink from them.

    Horizontally only the word boxes (widened by 2 px) are used, so a symbol standing next to the line is not counted as its ink."""
    h, w = img.shape[:2]
    x0, y0, x1, y1 = box
    if words:
        x0, x1 = min(wd.bbox_px[0] for wd in words), max(wd.bbox_px[2] for wd in words)
        pad = 2
    else:
        pad = int(0.12 * (y1 - y0)) + 2
    cx0, cx1, cy0, cy1 = max(0, int(x0) - pad), min(w, int(x1) + pad + 1), max(0, int(y0)), min(h, int(y1) + 1)
    crop = img[cy0:cy1, cx0:cx1].astype(np.float32)
    if crop.size == 0:
        return None
    bg = np.array(bg_rgb[::-1], np.float32)
    dist = np.linalg.norm(crop - bg, axis=2)
    top = float(np.percentile(dist, 99.5))
    if top < 18:
        return None
    fg = np.median(crop[dist >= 0.75 * top], axis=0)
    v = fg - bg
    alpha = np.clip(((crop - bg) @ v) / float(v @ v), 0.0, 1.0)
    top_zone = int(clip[0] - cy0) if clip[0] is not None else 0
    bottom_zone = int(cy1 - clip[1]) if clip[1] is not None else 0
    if top_zone > 0 or bottom_zone > 0:
        alpha = _drop_intruders(alpha, top_zone, bottom_zone)
    ys, xs = np.where(alpha > 0.4)
    if len(xs) < 4:
        return None
    ink_box = (cx0 + int(xs.min()), cy0 + int(ys.min()), cx0 + int(xs.max()) + 1, cy0 + int(ys.max()) + 1)
    tight = alpha[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
    return tight, ink_box, cast(tuple[int, int, int], tuple(int(c) for c in fg[::-1]))  # a BGR image: three channels


@lru_cache(maxsize=64)
def _font(key: tuple[str, bool], size: float) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(resource_path("data", "fonts", FONT_FILES[key])), size)


_FONT_LOCK = threading.Lock()  # FreeType is not guaranteed safe when several threads share one font face


def _render(text: str, key, size: float) -> tuple[np.ndarray, float] | None:
    """Render `text` in a Noto font at `size` px. Returns (tight ink map, row of the baseline in that map)."""
    with _FONT_LOCK:
        font = _font(key, size)
        left, top, right, bottom = font.getbbox(text, anchor="ls")
        pad = int(size * 0.5) + 2
        im = Image.new("L", (right - left + 2 * pad, bottom - top + 2 * pad), 0)  # pyright: ignore[reportArgumentType] - Pillow annotates getbbox as floats; FreeType boxes are whole pixels
        ImageDraw.Draw(im).text((pad - left, pad - top), text, font=font, fill=255, anchor="ls")
    arr = np.asarray(im, np.float32) / 255.0
    ys, xs = np.where(arr > 0.4)
    if len(xs) < 4:
        return None
    return arr[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1], float((pad - top) - ys.min())


def _fit_region(text: str, tight: np.ndarray) -> dict:
    """For each Noto font: render `text` matching the ink height, then compare with the original ink. Returns {(family, bold): (score,
    em size px, width ratio, baseline row)}."""
    ih, iw = tight.shape
    sigma = max(0.8, 0.02 * ih)
    ref = cv2.GaussianBlur(tight, (0, 0), sigma)
    ref_c = ref - ref.mean()
    ref_norm = float(np.linalg.norm(ref_c)) or 1.0
    out = {}
    for key in FONT_FILES:
        size = ih * 1.2
        first = _render(text, key, size)
        if first is None:
            continue
        size *= ih / first[0].shape[0]
        second = _render(text, key, size)
        if second is None:
            continue
        crop, base = second
        resized = cv2.resize(crop, (iw, ih), interpolation=cv2.INTER_AREA)
        blur = cv2.GaussianBlur(resized, (0, 0), sigma)
        bc = blur - blur.mean()
        out[key] = (
            float((bc * ref_c).sum() / ((float(np.linalg.norm(bc)) or 1.0) * ref_norm)),
            size,
            crop.shape[1] / iw,
            base * ih / crop.shape[0],
        )
    return out


def stroke_px(tight: np.ndarray) -> float:
    """Stroke width in pixels: median distance to the edge along the glyph skeleton, times 2 (a fixed bias of about +1 px, already
    accounted for in the thresholds)."""
    binary = (tight > 0.5).astype(np.uint8)
    dist = cv2.distanceTransform(binary, cv2.DIST_L2, 5)
    ridge = (dist >= cv2.dilate(dist, np.ones((3, 3), np.uint8)) - 1e-6) & (binary > 0) & (dist > 0.9)
    return float(2 * np.median(dist[ridge])) if ridge.any() else 0.0


def classify_weight(words: list[Word], ratios: list[float | None], allow_mixed: bool = True) -> tuple[str, list[bool]]:
    """Weight of a run of words from each word's stroke width: ('bold' | 'regular' | 'mixed', per-word bold flags).

    'mixed' (a bold lead-in with regular text) only when both definitely bold and definitely regular words are present and the two
    groups' strokes are far enough apart; otherwise the whole run follows the stroke average weighted by word length. A word that
    could not be measured takes the value of the nearest measured word."""
    weights = [sum(c.isalnum() for c in w.text) for w in words]
    known = [(r, wt) for r, wt in zip(ratios, weights) if r is not None]
    if not known:
        return "regular", [False] * len(ratios)
    mean = sum(r * wt for r, wt in known) / max(1, sum(wt for _, wt in known))
    hi = [r for r, _ in known if r >= BOLD_DEFINITE]
    lo = [r for r, _ in known if r <= REGULAR_STROKE]
    if allow_mixed and hi and lo and float(np.median(hi)) - float(np.median(lo)) >= MIXED_GAP:
        cut = (BOLD_DEFINITE + REGULAR_STROKE) / 2
        idx = [i for i, r in enumerate(ratios) if r is not None]
        flags = [
            ratios[i] >= cut if ratios[i] is not None else ratios[min(idx, key=lambda k: abs(k - i))] >= cut  # type: ignore[operator]
            for i in range(len(ratios))
        ]
        return "mixed", flags
    state = "bold" if mean >= BOLD_STROKE else "regular"
    return state, [state == "bold"] * len(ratios)


def fit_line(words: list[Word], text: str, tight: np.ndarray, ink_box) -> tuple[dict, list[float | None]]:
    """Compare each word of the line with the four fonts, then combine by word length; measure each word's weight by stroke width.

    Returns (fits like `_fit_region` but accumulated over the whole line, stroke / em size of each word; None when a word is too short
    to measure)."""
    ox, oy = ink_box[0], ink_box[1]
    height, width = tight.shape
    totals: dict = {}
    weight = 0
    strokes: list[tuple[float, int] | None] = []  # (stroke width px, alphanumeric character count) of each word
    short: list[tuple[int, float]] = []  # words too short to measure, a fallback when no word in the line is long enough
    spans = words or [Word(text, (ink_box[0], ink_box[1], ink_box[2], ink_box[3]))]
    for w in spans:
        x0, x1 = max(0, int(w.bbox_px[0]) - 2 - ox), min(width, int(w.bbox_px[2]) + 3 - ox)
        strokes.append(None)
        if x1 - x0 < 3:
            continue
        part = tight[:, x0:x1]
        ys, xs = np.where(part > 0.4)
        if len(xs) < 4:
            continue
        region = part[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
        label = w.text.strip()
        if not label or region.shape[0] < 4 or region.shape[1] < 3:
            continue
        fits = _fit_region(label, region)
        if not fits:
            continue
        n = len(label)
        weight += n
        base_y = oy + ys.min()
        for key, (score, size, wr, base) in fits.items():
            t = totals.setdefault(key, [0.0, [], [], []])
            t[0] += score * n
            t[1].append(size)
            t[2].append(wr)
            t[3].append(base_y + base)
        alnum = sum(c.isalnum() for c in label)
        if alnum:
            px = stroke_px(region)
            if alnum >= MIN_BOLD_CHARS:
                strokes[-1] = (px, alnum)
            else:
                short.append((len(strokes) - 1, px))
    if not any(strokes) and short:  # the line has only short words ("ML", "1x"): measure on them anyway
        for idx, px in short:
            strokes[idx] = (px, 1)
    out = {k: (t[0] / max(1, weight), float(np.median(t[1])), float(np.median(t[2])), float(np.median(t[3]))) for k, t in totals.items()}
    em = out[("sans", False)][1] if ("sans", False) in out else float(height)
    return out, [None if v is None else v[0] / em for v in strokes]


def _overlap_clip(line: Line, others: list[Line]) -> tuple[float | None, float | None]:
    """(bottom of the line above, top of the line below) if their boxes overlap the box of `line` (same column), otherwise None."""
    x0, y0, x1, y1 = line.bbox_px
    top = bottom = None
    for o in others:
        if o is line or min(x1, o.bbox_px[2]) - max(x0, o.bbox_px[0]) <= 0:
            continue
        if o.bbox_px[1] < y0 < o.bbox_px[3] < y1:
            top = max(top or 0.0, o.bbox_px[3])
        elif y0 < o.bbox_px[1] < y1 < o.bbox_px[3]:
            bottom = min(bottom if bottom is not None else 1e18, o.bbox_px[1])
    return top, bottom


def _measure(
    scan: PageScan, containers: _Containers, line: Line, symbol: bool, clip: tuple[float | None, float | None] = (None, None)
) -> _Info:
    img = scan.image
    box = line.bbox_px
    container = containers.find(box) if not symbol else None
    if container is not None and container.flat:
        bg = container.color
    else:
        ring = _ring(img, box, 4)
        bg = (
            cast(tuple[int, int, int], tuple(int(v) for v in np.median(ring, axis=0)[::-1])) if len(ring) else (255, 255, 255)
        )  # a BGR image: three channels
    cid = container.id if container is not None else -1
    ink = _ink(img, box, bg, line.words, clip)
    if ink is None:
        x0, y0, x1, y1 = (int(round(v)) for v in box)
        return _Info(line, (x0, y0, x1, y1), cid, (0, 0, 0), bg, {}, [], symbol)
    tight, ink_box, fg = ink
    if symbol:
        return _Info(line, ink_box, cid, fg, bg, {}, [], True)
    fits, ratios = fit_line(line.words, line.text, tight, ink_box)
    return _Info(line, ink_box, cid, fg, bg, fits, ratios, False)


# --------------------------------------------------------------------------------------------------------------------
# Merging lines into blocks


def _area(box) -> float:
    return float(max(0, box[2] - box[0]) * max(0, box[3] - box[1]))


def _color_dist(a, b) -> float:
    return float(np.linalg.norm(np.array(a, float) - np.array(b, float)))


def _cjk_paragraph_step(
    group: list[_Info], mode: str | None, li: _Info, size: float, tol: float, pitch: float
) -> tuple[bool, str | None, float] | None:
    """Japanese paragraphs: the first line is indented by one character, middle lines are justified, the last line is short and flush
    with the body's left margin. The general rule (align with the first line) breaks the paragraph at the second line because the left
    margin shifts, and at the last line because its right margin is shorter. None: let the general rule decide."""
    ref = group[0]
    right = max(i.ink[2] for i in group)
    if len(group) == 1:
        indent = ref.ink[0] - li.ink[0]
        if mode is None and 0.5 * size <= indent <= 2.5 * size and li.ink[2] <= right + tol:
            return True, "right", pitch  # first line indented, the next one outdented to the body margin
        return None
    if mode != "right":
        return None
    body_left = min(i.ink[0] for i in group[1:])
    if group[-1].ink[2] < right - tol:
        return False, mode, 0.0  # a short last line has closed the paragraph
    if abs(li.ink[0] - body_left) > tol:
        return False, mode, 0.0  # an indented line starts a new paragraph
    if li.ink[2] <= right + tol:
        return True, mode, pitch  # a middle line (wide enough) or the last line (short)
    return False, mode, 0.0


def _compatible(group: list[_Info], mode: str | None, li: _Info) -> tuple[bool, str | None, float]:
    """Whether line `li` can join the end of the group. Returns (ok, alignment mode, baseline distance)."""
    last = group[-1]
    if li.symbol or last.symbol or li.container != last.container:
        return False, mode, 0.0
    sa, sb = last.size(), li.size()
    if max(sa, sb) / max(1e-6, min(sa, sb)) > (CJK_SIZE_TOLERANCE if has_cjk(li.line.text) and has_cjk(last.line.text) else SIZE_TOLERANCE):
        return False, mode, 0.0
    if _color_dist(last.fg, li.fg) > COLOR_TOLERANCE:
        return False, mode, 0.0
    if {last.bold_state, li.bold_state} == {"bold", "regular"}:
        return False, mode, 0.0
    size = (sa + sb) / 2
    pitch = li.baseline() - last.baseline()
    if not (0.8 * size <= pitch <= MAX_PITCH * size):
        return False, mode, 0.0
    if len(group) >= 2:
        prev_pitch = last.baseline() - group[-2].baseline()
        if pitch > 1.25 * prev_pitch + 0.1 * size:
            return False, mode, 0.0
    tol = ALIGN_TOLERANCE * size
    ref = group[0]
    if has_cjk(li.line.text) and has_cjk(last.line.text):
        verdict = _cjk_paragraph_step(group, mode, li, size, tol, pitch)
        if verdict is not None:
            return verdict
    checks = {
        "left": abs(li.ink[0] - ref.ink[0]) <= tol,
        "center": abs((li.ink[0] + li.ink[2]) / 2 - (ref.ink[0] + ref.ink[2]) / 2) <= tol,
        "right": abs(li.ink[2] - ref.ink[2]) <= tol,
    }
    if mode is not None:
        return checks[mode], mode, pitch
    for m in ("left", "center", "right"):
        if checks[m]:
            return True, m, pitch
    return False, mode, 0.0


def _merge(infos: list[_Info]) -> list[list[_Info]]:
    groups: list[list[_Info]] = []
    modes: list[str | None] = []
    for li in sorted(infos, key=lambda i: (i.baseline(), i.ink[0])):
        best, best_pitch, best_mode = None, 1e18, None
        for gi, group in enumerate(groups):
            ok, mode, pitch = _compatible(group, modes[gi], li)
            if ok and pitch < best_pitch:
                best, best_pitch, best_mode = gi, pitch, mode
        if best is None:
            groups.append([li])
            modes.append(None)
        else:
            groups[best].append(li)
            modes[best] = best_mode
    return groups


def _join(lines: list[Line]) -> str:
    parts: list[str] = []
    for line in lines:
        t = line.text.strip()
        if parts and parts[-1].endswith("-") and t[:1].islower() and len(parts[-1]) > 1 and parts[-1][-2].isalpha():
            parts[-1] += t  # a word broken across lines with a hyphen: join it, keep the hyphen
        else:
            parts.append(t)
    text = join_cjk(parts)  # Japanese has no space between lines; Latin text still gets one space
    return re.sub(r"~\s+(?=\d)", "~", text)


def _short_label(text: str) -> bool:
    """Short label: at most 4 words; Japanese has no spaces, so characters are counted instead (at most 12)."""
    return len(text) <= 12 if has_cjk(text) else len(text.split()) <= 4


def _mark_bold(words: list[Word], flags: list[bool]) -> str:
    """The block's text with consecutive bold words wrapped in <b>…</b> (across line breaks too)."""
    out: list[str] = []
    open_run = False
    prev = ""
    for w, flag in zip(words, flags):
        gap = (
            "" if not prev or is_cjk(prev[-1:]) or is_cjk(w.text[:1]) else " "
        )  # one space between two Latin words; none where Japanese text meets
        if flag and not open_run:
            out.append(gap + "<b>")
            open_run = True
        elif not flag and open_run:
            out.append("</b>" + gap)
            open_run = False
        else:
            out.append(gap)
        out.append(w.text)
        prev = w.text
    text = "".join(out)
    if open_run:
        text += "</b>"
    return re.sub(r"~\s+(?=\d)", "~", text)


def _align(group: list[_Info], container: Container, size: float) -> str:
    tol = ALIGN_TOLERANCE * size
    if len(group) >= 2:
        lefts = [i.ink[0] for i in group]
        centers = [(i.ink[0] + i.ink[2]) / 2 for i in group]
        rights = [i.ink[2] for i in group]
        if max(lefts) - min(lefts) <= tol:
            return "left"
        if max(centers) - min(centers) <= tol:
            return "center"
        if max(rights) - min(rights) <= tol:
            return "right"
        return "left"
    x0, _, x1, _ = group[0].ink
    cx0, _, cx1, _ = container.bbox_px
    width = cx1 - cx0
    if (x1 - x0) < 0.85 * width and abs((x0 + x1) / 2 - (cx0 + cx1) / 2) <= 0.03 * width:
        return "center"
    return "left"


# --------------------------------------------------------------------------------------------------------------------
# Free space, labels, reading order


def _free_limits(container: Container, rect: tuple[int, int, int, int], pad: int) -> tuple[int, int, int, int]:
    """The largest rectangle around `rect` whose pixels are all still the container's flat background (other blocks' text are
    obstacles)."""
    x0, y0, x1, y1 = rect
    cx0, cy0, cx1, cy1 = container.bbox_px
    mask = container.mask
    if mask is None:
        return rect
    h, w = mask.shape

    def run(strip: np.ndarray, axis: int) -> int:
        """Number of consecutive columns (or rows) from the start of the strip that are still background; tolerates 2% noise pixels."""
        ok = strip.mean(axis=axis) >= 0.98
        bad = np.where(~ok)[0]
        return int(bad[0]) if len(bad) else len(ok)

    ry0, ry1 = max(0, y0), min(h, y1 + 1)
    rx0, rx1 = max(0, x0), min(w, x1 + 1)
    right = min(cx1, w)
    ox1 = min(w, x1 + pad)
    n = run(mask[ry0:ry1, ox1:right], 0) if ox1 < right else 0
    lim_x1 = ox1 + n if ox1 < right else x1
    ox0 = max(0, x0 - pad)
    n = run(mask[ry0:ry1, max(cx0, 0) : ox0][:, ::-1], 0) if ox0 > cx0 else 0
    lim_x0 = ox0 - n if ox0 > cx0 else x0
    oy1 = min(h, y1 + pad)
    n = run(mask[oy1 : min(cy1, h), rx0:rx1], 1) if oy1 < cy1 else 0
    lim_y1 = oy1 + n if oy1 < cy1 else y1
    oy0 = max(0, y0 - pad)
    n = run(mask[max(cy0, 0) : oy0, rx0:rx1][::-1], 1) if oy0 > cy0 else 0
    lim_y0 = oy0 - n if oy0 > cy0 else y0
    return (min(lim_x0, x0), min(lim_y0, y0), max(lim_x1, x1), max(lim_y1, y1))


def _reading_order(blocks: list[Block]) -> list[Block]:
    """XY-cut: split by horizontal then vertical gaps, read each region top to bottom, left to right."""
    if len(blocks) <= 1:
        return list(blocks)
    sizes = sorted(b.style.size_px for b in blocks)
    min_gap = 0.5 * sizes[len(sizes) // 2]

    def cut(items: list[Block], axis: int) -> list[list[Block]] | None:
        lo, hi = (1, 3) if axis == 1 else (0, 2)  # axis 1: cut along y; axis 0: cut along x
        ordered = sorted(items, key=lambda b: b.bbox_px[lo])
        groups, current, reach = [], [ordered[0]], ordered[0].bbox_px[hi]
        for b in ordered[1:]:
            if b.bbox_px[lo] - reach >= min_gap:
                groups.append(current)
                current = []
            current.append(b)
            reach = max(reach, b.bbox_px[hi])
        groups.append(current)
        return groups if len(groups) > 1 else None

    def order(items: list[Block]) -> list[Block]:
        if len(items) <= 1:
            return items
        for axis in (1, 0):
            parts = cut(items, axis)
            if parts:
                return [b for part in parts for b in order(part)]
        return sorted(items, key=lambda b: (b.bbox_px[1], b.bbox_px[0]))

    return order(blocks)


def _grid_cells(containers: list[Container]) -> set[int]:
    """The container sits in a grid: at least two other containers touch it and line up with it by row or column (table cells). A row
    of buttons has gaps, so it does not count."""
    cells = [c for c in containers if c.flat and not c.is_page]
    touch = 4

    def adjacent(c: Container, o: Container) -> bool:
        cx0, cy0, cx1, cy1 = c.bbox_px
        ox0, oy0, ox1, oy1 = o.bbox_px
        same_col = abs(ox0 - cx0) <= 3 and abs(ox1 - cx1) <= 3 and (abs(oy0 - cy1) <= touch or abs(cy0 - oy1) <= touch)
        same_row = abs(oy0 - cy0) <= 3 and abs(oy1 - cy1) <= 3 and (abs(ox0 - cx1) <= touch or abs(cx0 - ox1) <= touch)
        return same_col or same_row

    return {c.id for c in cells if sum(adjacent(c, o) for o in cells if o is not c) >= 2}


# --------------------------------------------------------------------------------------------------------------------


def _group_style(group: list[_Info], page_size: float) -> tuple[tuple[str, bool], float, float, str | None]:
    """Text style of a group of text lines (not symbols): ((font family, bold), fit score, width ratio, text with <b> tags or None)."""
    marked = None
    family_score = {"sans": 0.0, "serif": 0.0}
    for i in group:
        for fam in family_score:
            best = [i.fits[(fam, b)][0] for b in (False, True) if (fam, b) in i.fits]
            family_score[fam] += max(best, default=0.0) * len(i.line.text)
    family_score["sans"] += FAMILY_PRIOR * sum(len(i.line.text) for i in group)
    letters = sum(sum(c.isalpha() for c in i.line.text) for i in group)
    if letters <= SHORT_LETTERS and float(np.median([i.size() for i in group])) < DISPLAY_RATIO * page_size:
        family_score["sans"] += SHORT_PRIOR * sum(
            len(i.line.text) for i in group
        )  # short normal-size text: weak serif evidence, lean to sans
    family = max(family_score, key=family_score.__getitem__)
    words = [w for i in group for w in i.line.words]
    ratios = [r for i in group for r in (i.ratios if len(i.ratios) == len(i.line.words) else [None] * len(i.line.words))]
    state, flags = classify_weight(words, ratios, allow_mixed=family == "sans")
    bold = state == "bold"
    key = (family, bold)
    if state == "mixed":  # bold mixed with regular (bold lead-in): draw regular, keep the bold parts with <b> tags
        marked = _mark_bold(words, flags)
    usable = [i for i in group if key in i.fits]
    fit = max(0.0, sum(i.fits[key][0] * len(i.line.text) for i in usable) / max(1, sum(len(i.line.text) for i in usable)))
    width_ratio = float(np.median([i.fits[key][2] for i in usable] or [1.0]))
    return key, fit, width_ratio, marked


def _group_block(scan: PageScan, group: list[_Info], by_id: dict[int, Container], page_size: float) -> Block:
    """The block (without id, limit or final label yet) of a merged group of lines."""
    group.sort(key=lambda i: (i.baseline(), i.ink[0]))
    symbol = group[0].symbol
    marked = None
    if symbol:
        key = ("sans", False)
        fit, width_ratio = 0.0, 1.0
    else:
        key, fit, width_ratio, marked = _group_style(group, page_size)
    size = float(np.median([i.size(key) for i in group]))
    pitches = [group[n + 1].baseline(key) - group[n].baseline(key) for n in range(len(group) - 1)]
    pitch = float(np.median(pitches)) if pitches else 1.25 * size
    ink_boxes = [i.ink for i in group]
    bbox = (min(b[0] for b in ink_boxes), min(b[1] for b in ink_boxes), max(b[2] for b in ink_boxes), max(b[3] for b in ink_boxes))
    container = by_id.get(group[0].container) if not symbol else None
    lines = [i.line for i in group]
    text = _join(lines)
    style = Style(key[0], key[1], group[0].fg, group[0].bg, size, width_ratio, fit)
    return Block(
        -1,
        lines,
        text,
        marked or text,
        bbox,
        scan.to_pt(bbox),
        container.id if container else -1,
        style,
        "left" if symbol else _align(group, cast(Container, container), size),  # a text line always lies in a container (`find`)
        "symbol" if symbol else "text",
        bool(LETTER.search(text)) and not symbol,
        pitch,
        group[0].baseline(key),
        ink_boxes,
    )


def _limit_and_label(blocks: list[Block], containers: list[Container], by_id: dict[int, Container]) -> None:
    """Set the widenable area (`limit_px`) and the label (title, table cell, button, short label) of each block."""
    median_size = float(np.median([b.style.size_px for b in blocks if b.translate] or [1.0]))
    grid = _grid_cells(containers)
    for b in blocks:
        container = by_id.get(b.container)
        pad = max(3, int(0.2 * b.style.size_px))
        if container is not None and container.flat:
            b.limit_px = _free_limits(container, b.bbox_px, pad)
        else:
            grow = int(0.5 * b.style.size_px)
            b.limit_px = (b.bbox_px[0] - grow, b.bbox_px[1] - grow, b.bbox_px[2] + grow, b.bbox_px[3] + grow)
            b.limit_known = False
        if b.label == "symbol":
            continue
        single = len(b.lines) == 1
        if b.style.size_px >= 1.6 * median_size:
            b.label = "title"
        elif container is not None and container.id in grid:
            b.label = "table_cell"
        elif (
            container is not None
            and container.flat
            and not container.is_page
            and single
            and _area(container.bbox_px) <= 6 * _area(b.bbox_px)
        ):
            b.label = "button"
        elif single and _short_label(b.text):
            b.label = "label"


def analyze(scan: PageScan, debug_dir: Path | None = None) -> PageLayout:
    """Vision lines of `scan` → blocks with text style, container and free space, in reading order."""
    containers = _Containers(scan.image)
    split = split_lines(scan)
    infos = [_measure(scan, containers, line, sym, _overlap_clip(line, [o for o, _ in split])) for line, sym in split]
    groups = _merge([i for i in infos if not i.symbol])
    for i in infos:
        if i.symbol:
            groups.append([i])

    by_id = {c.id: c for c in containers.items}
    page_size = float(np.median([i.size() for i in infos if not i.symbol] or [1.0]))
    blocks = [_group_block(scan, group, by_id, page_size) for group in groups]
    if blocks:
        _limit_and_label(blocks, containers.items, by_id)
    blocks = _reading_order(blocks)
    for n, b in enumerate(blocks):
        b.id = n
    layout = PageLayout(containers.items, blocks)
    if debug_dir is not None:
        draw_debug(scan, layout, debug_dir / f"page-{scan.index + 1}-layout.png")
    return layout


def debug_dir_for(out_dir: Path) -> Path | None:
    """Folder for debug images when the environment variable PDF_TRANSLATE_DEBUG_IMAGEPAGE=1 is set."""
    if os.environ.get(DEBUG_ENV, "").strip() in ("", "0"):
        return None
    d = out_dir / "imagepage-debug"
    d.mkdir(parents=True, exist_ok=True)
    return d


def draw_debug(scan: PageScan, layout: PageLayout, path: Path) -> None:
    """Debug image: container boxes (blue), block boxes (green), widenable areas (yellow), style labels."""
    img = scan.image.copy()
    for c in layout.containers:
        if c.flat and not c.is_page:
            cv2.rectangle(img, c.bbox_px[:2], c.bbox_px[2:], (255, 120, 0), 2)
    scale = max(1.0, scan.image.shape[1] / 1334)
    for b in layout.blocks:
        color = (0, 160, 0) if b.translate else (160, 160, 160)
        cv2.rectangle(img, (b.limit_px[0], b.limit_px[1]), (b.limit_px[2], b.limit_px[3]), (0, 200, 255), 1)
        for ib in b.ink_boxes:
            cv2.rectangle(img, ib[:2], ib[2:], color, 2)
        tag = f"{b.id} {b.label} {b.style.font[:2]}{'B' if b.style.bold else ''} {b.align[0]} {b.style.size_px:.0f}"
        cv2.putText(
            img, tag, (b.bbox_px[0], max(12, b.bbox_px[1] - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.45 * scale, (0, 0, 255), max(1, int(scale))
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(path), img)
