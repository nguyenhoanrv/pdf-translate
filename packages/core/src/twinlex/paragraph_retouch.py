"""Repair two layout defects BabelDOC leaves in its output PDFs, using the paragraphs of the paragraph map (before it is written).

1. Shrunk headings. BabelDOC lays a heading out in its source box, which is only as wide as the English text; the Vietnamese
   heading is longer, so BabelDOC shrinks the font (14 pt can come out at 9 pt) instead of using the free width of the column.
   A one-line `title` paragraph drawn below `SHRUNK` of its source size is erased and redrawn at the source size, weight, serif
   style and color, widened to the right up to the column edge or the first thing in the way. If it still does not fit, it shrinks
   down to `MIN_SCALE`, then wraps when there is room below; otherwise BabelDOC's version stays. Headings with italic, superscript or
   formula parts are left alone: the redraw uses one plain font.
2. Reference lists. BabelDOC merges the entries into one paragraph and reflows it, while the URL underlines (vector strokes) stay at
   their old positions and every link annotation is dropped. A reference paragraph is replaced with the same region of the source
   page: original text, underlines in place, links clickable. A paragraph counts as a reference when it sits in a references section
   (after a heading such as "References" or "参考文献", up to the next heading) and looks like an entry (a year, a URL, a DOI or a
   leading number), or, outside such a section, when it is a numbered list whose every entry has a URL. A paragraph the user edited
   by hand keeps its translation. The map keeps the machine translation in `dst_raw` (the translation memory and the edit box rely
   on it); only `dst_text` and the boxes follow what is drawn.

Every change is tried on a copy of the page first and kept only if no other word of the page disappears or gets drawn over. The
pages keep their page objects (only their content is replaced), so the outline and the links pointing at them survive. All outputs
are written to temporary files and replace the originals only when every one of them succeeded. Only PDFs with a text layer, on
unrotated pages: scanned documents and rotated pages are left alone. The returned paragraphs carry the new boxes, so the app's
cross-highlighting matches the redrawn PDF.
"""

import logging
import os
import re
import shutil
import tempfile
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import cast

import pymupdf

from . import resource_path
from .tocpage.render import FONT_FILES, _first_is_source, apply_to_dual

log = logging.getLogger(__name__)

SHRUNK = 0.9  # a heading drawn below 90% of its source size is redrawn
MIN_SCALE = 0.8  # a redrawn heading may shrink down to 80% of its source size before wrapping
LINE_GAP = 1.2  # line height of a wrapped heading, relative to the font size
SAME_COLUMN = 8.0  # paragraphs starting within this many points of the heading's left edge are in its column (pt)
LINE_PAD = 1.0  # how much a reference region grows when erasing leftover underline strokes (pt)
MAX_ENTRY = 400  # longest reference entry (characters) for a numbered list outside a references section
HEADING_EMPHASIS = 1.1  # a references heading is bold or at least this much larger than the page's body text
URL_RE = re.compile(r"(?:https?://|www\.)\S+", re.IGNORECASE)
DOI_RE = re.compile(r"\bdoi\b|\b10\.\d{4,9}/", re.IGNORECASE)
YEAR_RE = re.compile(r"(?<!\d)(?:1[89]|20)\d{2}(?!\d)")
MARKER_RE = re.compile(r"\[(\d{1,3})\]")
ENTRY_START_RE = re.compile(r"\s*(?:\[\d{1,3}\]|\d{1,3}\.\s|\(\d{1,3}\)\s)")
REF_HEADING_RE = re.compile(
    r"\s*(?:(?:\d{1,2}|[IVX]{1,4}|[A-Z])\.?\s+)?"
    r"(?:references?(?:\s+and\s+notes)?|reference\s+(?:list|materials?)|bibliography|works\s+cited|literature\s+cited|"
    r"further\s+reading|citations|sources|"
    r"tài\s+liệu\s+tham\s+khảo|参考文献|引用文献)\s*:?\s*",
    re.IGNORECASE,
)
BOLD_NAME_RE = re.compile(r"bold|black|heavy|semibold|demi", re.IGNORECASE)
SERIF_NAME_RE = re.compile(r"serif|times|roman|georgia|garamond|minion|cambria|palatino|book", re.IGNORECASE)
ITALIC_NAME_RE = re.compile(r"italic|oblique", re.IGNORECASE)
MATH_NAME_RE = re.compile(r"cmmi|cmsy|cmex|msam|msbm|eur[mbs]|rsfs|math|symbol|stix", re.IGNORECASE)


@dataclass
class PageSwap:
    """A page whose translated side changed, in the shape `tocpage.render.apply_to_dual` expects."""

    index: int
    width: float
    height: float
    links: list[dict] = field(default_factory=list)


def is_reference_entry(text: str) -> bool:
    """Inside a references section: a paragraph that looks like an entry (a year, a URL, a DOI or a leading number)."""
    return bool(YEAR_RE.search(text) or URL_RE.search(text) or DOI_RE.search(text) or ENTRY_START_RE.match(text))


def is_reference_list(text: str) -> bool:
    """Outside a references section: one or more entries `[n] ...`, numbered consecutively from the start of the text, each with a
    URL and no longer than `MAX_ENTRY`. A body paragraph that cites `[1]` and `[2]` mid-sentence does not start with a marker."""
    markers = list(MARKER_RE.finditer(text))
    if not markers or text[: markers[0].start()].strip():
        return False
    numbers = [int(m.group(1)) for m in markers]
    if numbers != list(range(numbers[0], numbers[0] + len(numbers))):
        return False
    bounds = [m.start() for m in markers] + [len(text)]
    entries = [text[a:b] for a, b in zip(bounds, bounds[1:])]
    return all(URL_RE.search(e) and len(e) <= MAX_ENTRY for e in entries)


def _unrotated(page: pymupdf.Page) -> pymupdf.Rect:
    return page.rect * page.derotation_matrix


def to_rect(page: pymupdf.Page, box: list[float]) -> pymupdf.Rect:
    """Paragraph-map box (0..1 of the unrotated CropBox, top-left origin) → PyMuPDF page rectangle."""
    base = _unrotated(page)
    x0, y0, x1, y1 = box
    return pymupdf.Rect(base.x0 + x0 * base.width, base.y0 + y0 * base.height, base.x0 + x1 * base.width, base.y0 + y1 * base.height)


def to_box(page: pymupdf.Page, rect: pymupdf.Rect) -> list[float]:
    """Inverse of `to_rect`, clamped to 0..1 and rounded like `parmap.normalize_box`."""
    base = _unrotated(page)
    clamp = lambda v: round(min(max(v, 0.0), 1.0), 5)  # noqa: E731
    return [
        clamp((rect.x0 - base.x0) / base.width),
        clamp((rect.y0 - base.y0) / base.height),
        clamp((rect.x1 - base.x0) / base.width),
        clamp((rect.y1 - base.y0) / base.height),
    ]


def _spans(page: pymupdf.Page, rect: pymupdf.Rect | None = None) -> list[dict]:
    return [
        s
        for b in cast(dict, page.get_text("dict", clip=rect))["blocks"]
        for line in b.get("lines", [])
        for s in line["spans"]
        if s["text"].strip()
    ]


def _dominant(spans: list[dict]) -> dict:
    """The span style covering the most characters."""
    weight: dict[float, int] = {}
    for s in spans:
        weight[round(s["size"], 1)] = weight.get(round(s["size"], 1), 0) + len(s["text"].strip())
    size = max(weight, key=lambda k: weight[k])
    return next(s for s in spans if round(s["size"], 1) == size)


# ---- which paragraphs are references -------------------------------------------------------------------------------------------


def _reference_headings(src: pymupdf.Document, last_page: int) -> list[tuple[int, pymupdf.Rect]]:
    """(page index, line rectangle) of every references heading on the source pages up to `last_page`: a whole line matching
    `REF_HEADING_RE`, bold or larger than the page's body text (a contents-page entry "References" is neither)."""
    found: list[tuple[int, pymupdf.Rect]] = []
    for index in range(min(last_page + 1, len(src))):
        page = src[index]
        plain = cast(str, page.get_text())
        if not any(REF_HEADING_RE.fullmatch(line) for line in plain.splitlines()):  # cheap test before the detailed layout
            continue
        blocks = cast(dict, page.get_text("dict"))["blocks"]
        body = _dominant(_spans(page))["size"]
        for b in blocks:
            for line in b.get("lines", []):
                spans = [s for s in line["spans"] if s["text"].strip()]
                if not spans or not REF_HEADING_RE.fullmatch("".join(s["text"] for s in line["spans"])):
                    continue
                main = _dominant(spans)
                bold = bool(main["flags"] & 16) or bool(BOLD_NAME_RE.search(main["font"]))
                if bold or main["size"] >= HEADING_EMPHASIS * body:
                    found.append((index, pymupdf.Rect(line["bbox"])))
    return found


def reference_ids(src: pymupdf.Document, records: list[dict]) -> set[str]:
    """Ids of the body paragraphs to restore from the source page (see the module docstring)."""
    body = [r for r in records if r.get("kind") == "body"]
    order = sorted(range(len(body)), key=lambda k: (body[k]["page"], k))  # map order is reading order within a page
    body = [body[k] for k in order]
    if not body:
        return set()
    ids: set[str] = set()
    for page_index, line in _reference_headings(src, max(r["page"] for r in body) - 1):
        page = src[page_index]
        centre = (line.tl + line.br) / 2

        def after(r: dict) -> bool:
            if r["page"] - 1 != page_index:
                return r["page"] - 1 > page_index
            box = to_rect(page, r["src_box"])
            return box.y0 >= line.y1 - 1 and box.x0 < line.x1 and box.x1 > line.x0  # below the heading, in its column

        for r in body:
            box = to_rect(src[r["page"] - 1], r["src_box"]) if 0 < r["page"] <= len(src) else None
            if box is not None and r["page"] - 1 == page_index and box.contains(centre):
                continue  # the heading itself
            if not after(r):
                continue
            if r.get("layout_label") == "title":
                break  # the next heading ends the section
            if is_reference_entry(r["src_text"]):
                ids.add(r["id"])
    ids.update(r["id"] for r in body if is_reference_list(r["src_text"]))
    return ids


# ---- shrunk headings -----------------------------------------------------------------------------------------------------------


@dataclass
class Heading:
    """What a redrawn heading needs: where its source line starts, its style, its text and the room it may take."""

    x0: float
    baseline: float
    size: float
    bold: bool
    serif: bool
    color: tuple[float, float, float]
    text: str


def _heading_style(src_page: pymupdf.Page, src_rect: pymupdf.Rect, text: str) -> Heading | None:
    """Style of a one-line source heading; None when the source has several lines, no text in the box, or parts one plain font cannot
    show (italic, superscript or subscript, formula fonts)."""
    spans = _spans(src_page, src_rect)
    if not spans or len({round(s["origin"][1]) for s in spans}) != 1:
        return None
    if any(
        s["flags"] & 3 or ITALIC_NAME_RE.search(s["font"]) or MATH_NAME_RE.search(s["font"]) for s in spans
    ):  # 1: superscript, 2: italic
        return None
    main = _dominant(spans)
    first = min(spans, key=lambda s: s["origin"][0])
    c = main["color"]
    return Heading(
        x0=first["origin"][0],
        baseline=first["origin"][1],
        size=main["size"],
        bold=bool(main["flags"] & 16) or bool(BOLD_NAME_RE.search(main["font"])),
        serif=(bool(main["flags"] & 4) or bool(SERIF_NAME_RE.search(main["font"]))) and "sans" not in main["font"].lower(),
        color=((c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255),
        text=text,
    )


def _obstacles(page: pymupdf.Page, skip: list[pymupdf.Rect]) -> list[pymupdf.Rect]:
    """Everything drawn on the output page (text blocks, images, vector drawings) except what lies in `skip` (the heading itself)."""
    found = [pymupdf.Rect(b[:4]) for b in page.get_text("blocks")]
    found += [pymupdf.Rect(d["rect"]) for d in page.get_drawings()]
    found += [pymupdf.Rect(i["bbox"]) for i in page.get_image_info()]
    return [r for r in found if not r.is_empty and not any(r.intersects(s) for s in skip)]


def _width(font: pymupdf.Font, text: str, size: float) -> float:
    return font.text_length(text, fontsize=size)  # pyright: ignore[reportArgumentType] - pymupdf annotates fontsize as int; it takes any number


def _wrap(font: pymupdf.Font, text: str, size: float, width: float) -> list[str] | None:
    lines: list[str] = []
    for word in text.split():
        if lines and _width(font, f"{lines[-1]} {word}", size) <= width:
            lines[-1] = f"{lines[-1]} {word}"
        elif _width(font, word, size) <= width:
            lines.append(word)
        else:
            return None  # one word wider than the room
    return lines


def plan_heading(h: Heading, font: pymupdf.Font, right: float, bottom: float) -> tuple[float, list[str]] | None:
    """Font size and lines for heading `h` with room up to x = `right` and y = `bottom`: one line at the source size, else one line shrunk
    down to `MIN_SCALE`, else wrapped (largest size first); None when nothing fits."""
    width = right - h.x0
    steps = [h.size * (1 - k * 0.04) for k in range(int((1 - MIN_SCALE) / 0.04) + 1)]
    for size in steps:
        if _width(font, h.text, size) <= width:
            return size, [h.text]
    for size in steps:
        lines = _wrap(font, h.text, size, width)
        if lines and h.baseline + (len(lines) - 1) * LINE_GAP * size - font.descender * size <= bottom:
            return size, lines
    return None


def _column_right(page: pymupdf.Page, h: Heading, records: list[dict], self_id: str) -> float:
    """Right edge of the heading's column: the widest source paragraph starting at the heading's left edge, else the page width minus
    the left margin."""
    edges = [
        to_rect(page, r["src_box"]).x1
        for r in records
        if r["id"] != self_id and r.get("kind") == "body" and abs(to_rect(page, r["src_box"]).x0 - h.x0) <= SAME_COLUMN
    ]
    base = _unrotated(page)
    return max(edges) if edges else base.x1 - (h.x0 - base.x0)


@dataclass
class Edit:
    """One change made on a page: the paragraph's own boxes on the output page (its words may go), the regions it erased, the rectangle
    it drew in, the links it added and the paragraph's new box."""

    own: list[pymupdf.Rect]
    erased: list[pymupdf.Rect]
    drawn: pymupdf.Rect
    links: list[dict]
    box: list[float]


def _redraw_heading(out_page: pymupdf.Page, src_page: pymupdf.Page, record: dict, records: list[dict]) -> Edit | None:
    """Redraws one shrunk heading on `out_page`; None when it was left as BabelDOC drew it."""
    dst_rects = [to_rect(out_page, b) for b in record["dst_boxes"]]
    h = _heading_style(src_page, to_rect(src_page, record["src_box"]), record["dst_text"].strip())
    out_spans = [s for r in dst_rects for s in _spans(out_page, r)]
    if h is None or not h.text or not out_spans or _dominant(out_spans)["size"] >= SHRUNK * h.size:
        return None
    font_file = str(resource_path("data", "fonts", FONT_FILES[(h.serif, h.bold)]))
    font = pymupdf.Font(fontfile=font_file)
    if not all(c.isspace() or font.has_glyph(ord(c)) for c in h.text):
        return None
    top, low = h.baseline - font.ascender * h.size, h.baseline - font.descender * h.size
    others = _obstacles(out_page, dst_rects)
    right = min(
        [_column_right(out_page, h, records, record["id"])]
        + [r.x0 - 2 for r in others if r.y1 > top and r.y0 < low and r.x0 > h.x0 + 1]  # things on the heading's line, to its right
    )
    bottom = min([_unrotated(out_page).y1] + [r.y0 - 1 for r in others if r.y0 >= low - 0.5 and r.x1 > h.x0 and r.x0 < right])
    planned = plan_heading(h, font, right, bottom)
    if planned is None:
        return None
    size, lines = planned
    for r in dst_rects:
        out_page.add_redact_annot(r, fill=False)  # pyright: ignore[reportArgumentType] - pymupdf takes fill=False for no fill
    out_page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)  # pyright: ignore[reportAttributeAccessIssue] - pymupdf re-exports its C constants at runtime
    name = "twH" + ("S" if h.serif else "N") + ("B" if h.bold else "R")
    out_page.insert_font(fontname=name, fontfile=font_file)
    for i, line in enumerate(lines):
        out_page.insert_text((h.x0, h.baseline + i * LINE_GAP * size), line, fontname=name, fontsize=size, color=h.color)
    width = max(_width(font, line, size) for line in lines)
    drawn = pymupdf.Rect(
        h.x0, h.baseline - font.ascender * size, h.x0 + width, h.baseline + (len(lines) - 1) * LINE_GAP * size - font.descender * size
    )
    return Edit(dst_rects, dst_rects, drawn, [], to_box(out_page, drawn))


# ---- reference lists -----------------------------------------------------------------------------------------------------------


def _restore_references(out_page: pymupdf.Page, src_doc: pymupdf.Document, index: int, record: dict) -> Edit:
    """Replaces a reference paragraph with the same region of source page `index`; the source links of the region come back in the
    returned edit (the caller adds them to the real page)."""
    src_page = src_doc[index]
    src_rect = to_rect(src_page, record["src_box"])
    region = [src_rect, *(to_rect(out_page, b) for b in record["dst_boxes"])]
    for r in region:  # the reflowed text: exactly the paragraph's boxes, so lines of neighbouring paragraphs stay
        out_page.add_redact_annot(r, fill=False)  # pyright: ignore[reportArgumentType] - pymupdf takes fill=False for no fill
    out_page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)  # pyright: ignore[reportAttributeAccessIssue] - pymupdf re-exports its C constants at runtime
    # the leftover underline strokes: a stroke counts as covered only with its line width included, and an underline ends right at the
    # box edge, so the boxes grow a little; only drawings fully inside go, larger rules and backgrounds stay
    for r in region:
        out_page.add_redact_annot(r + (-LINE_PAD, -LINE_PAD, LINE_PAD, LINE_PAD), fill=False)  # pyright: ignore[reportArgumentType] - pymupdf takes fill=False for no fill
    out_page.apply_redactions(
        images=pymupdf.PDF_REDACT_IMAGE_NONE,  # pyright: ignore[reportAttributeAccessIssue] - pymupdf re-exports its C constants at runtime
        graphics=pymupdf.PDF_REDACT_LINE_ART_REMOVE_IF_COVERED,  # pyright: ignore[reportAttributeAccessIssue]
        text=pymupdf.PDF_REDACT_TEXT_NONE,  # pyright: ignore[reportAttributeAccessIssue]
    )
    out_page.show_pdf_page(src_rect, src_doc, index, clip=src_rect)
    links = [_clean(link) for link in src_page.get_links() if pymupdf.Rect(link["from"]).intersects(src_rect)]
    return Edit(region[1:], region, src_rect, links, record["src_box"])


# ---- checking a change before keeping it ---------------------------------------------------------------------------------------


def _mostly_inside(rect: pymupdf.Rect, regions: list[pymupdf.Rect]) -> bool:
    if rect.is_empty:
        return any(r.contains((rect.tl + rect.br) / 2) for r in regions)
    return any((rect & r).get_area() >= 0.5 * rect.get_area() for r in regions)


def _words(page: pymupdf.Page) -> list[tuple[pymupdf.Rect, tuple[str, int, int]]]:
    """Each word's rectangle and its identity: the text and where it starts, rounded to whole points."""
    return [(pymupdf.Rect(w[:4]), (str(w[4]), round(float(w[0])), round(float(w[1])))) for w in page.get_text("words")]


def _safe(before: pymupdf.Page, after: pymupdf.Page, edit: Edit) -> bool:
    """Whether a change spared the rest of the page: every word not (mostly) inside the paragraph's own boxes is still there, at the
    same place, and nothing new was drawn over it."""
    others = [(rect, word) for rect, word in _words(before) if not _mostly_inside(rect, edit.own)]
    if Counter(word for _, word in others) - Counter(word for _, word in _words(after)):
        return False
    inner = edit.drawn + (0.5, 0.5, -0.5, -0.5)
    return not any(rect.intersects(inner) for rect, _ in others)


# ---- putting pages back without replacing their page objects ------------------------------------------------------------------


def _clean(link: dict) -> dict:
    return {k: v for k, v in link.items() if k not in ("xref", "id")}


def _links(page: pymupdf.Page) -> list[dict]:
    return [_clean(link) for link in page.get_links()]


def _transplant(doc: pymupdf.Document, donor: pymupdf.Document, donor_index: int, index: int) -> None:
    """Gives page `index` of `doc` the content of page `donor_index` of `donor`, keeping the page object: outline entries and links
    pointing at the page stay valid, its annotations stay (the caller fixes its links). Deleting and re-inserting the page instead
    makes PyMuPDF drop the outline entries and links that point at it."""
    doc.insert_pdf(donor, from_page=donor_index, to_page=donor_index, links=False, annots=False)
    new, old = doc[len(doc) - 1].xref, doc[index].xref
    for key in ("Contents", "Resources", "MediaBox", "CropBox", "Rotate"):
        kind, value = doc.xref_get_key(new, key)
        doc.xref_set_key(old, key, "null" if kind == "null" else value)
    doc.delete_page(len(doc) - 1)


def _replace_links(page: pymupdf.Page, area: pymupdf.Rect, links: list[dict], dx: float = 0.0, page_map=lambda p: p) -> None:
    """Drops the links whose start lies in `area` and adds `links`, shifted right by `dx`, with their target page mapped by `page_map`."""
    for link in page.get_links():
        if area.contains((pymupdf.Rect(link["from"]).tl + pymupdf.Rect(link["from"]).br) / 2):
            page.delete_link(link)
    for link in links:
        moved = dict(link)
        moved["from"] = pymupdf.Rect(link["from"]) + (dx, 0, dx, 0)
        target = link.get("page")
        if link.get("kind") == pymupdf.LINK_GOTO and isinstance(target, int) and target >= 0:
            moved["page"] = page_map(target)
        try:
            page.insert_link(moved)
        except Exception as e:  # noqa: BLE001 - one odd link must not stop the page
            log.warning("không gắn lại được một liên kết: %s", e)


def _retouch_dual(path: Path, dest: Path, src: pymupdf.Document, mono: pymupdf.Document, pages: list[int], scratch: Path) -> None:
    """Writes `dest` = bilingual PDF `path` with the translated half (or page) of `pages` taken from the edited `mono`. The new pages
    are laid out by `apply_to_dual` in a copy, then only their content is moved into the original pages."""
    copy = scratch / f"layout-{path.name}"
    shutil.copyfile(path, copy)
    work = pymupdf.open()
    for i in pages:
        work.insert_pdf(mono, from_page=i, to_page=i, links=False, annots=False)
    apply_to_dual(copy, src, work, [PageSwap(i, mono[i].rect.width, mono[i].rect.height) for i in pages])  # pyright: ignore[reportArgumentType] - PageSwap has the fields apply_to_dual reads
    work.close()
    doc, fresh = pymupdf.open(str(path)), pymupdf.open(str(copy))
    try:
        alternate = len(doc) == 2 * len(src)
        for i in pages:
            reference = cast(str, src[i].get_text())
            if alternate:  # the side is decided on the untouched file, as apply_to_dual did on its identical copy
                first_is_source = _first_is_source(cast(str, doc[2 * i].get_text()), cast(str, doc[2 * i + 1].get_text()), reference, True)
                offset = 1 if first_is_source else 0
                slot = 2 * i + offset
                _transplant(doc, fresh, slot, slot)
                _replace_links(doc[slot], doc[slot].rect, _links(mono[i]), page_map=lambda p, o=offset: 2 * p + o)
            else:
                w, h = mono[i].rect.width, mono[i].rect.height
                halves = (pymupdf.Rect(0, 0, w, h), pymupdf.Rect(w, 0, 2 * w, h))
                left, right = (cast(str, doc[i].get_text(clip=r)) for r in halves)
                source_left = _first_is_source(left, right, reference, True)
                _transplant(doc, fresh, i, i)
                translated = halves[1] if source_left else halves[0]
                _replace_links(doc[i], translated, _links(mono[i]), dx=translated.x0)
        doc.save(str(dest), garbage=1, deflate=True)
    finally:
        doc.close()
        fresh.close()


# ---- the step ------------------------------------------------------------------------------------------------------------------


def _fix_page(
    mono: pymupdf.Document, src: pymupdf.Document, index: int, candidates: list[tuple[dict, bool]], page_records: list[dict], report: dict
) -> bool:
    """Tries each candidate paragraph of page `index` (with whether it is a reference) on a copy of the page, keeps the changes that
    spared the rest of the page (see `_safe`), then moves the result into `mono`'s page. Updates the kept paragraphs and `report`;
    returns whether the page changed."""
    current = pymupdf.open()
    current.insert_pdf(mono, from_page=index, to_page=index, links=False, annots=False)
    links: list[dict] = []
    erased: list[pymupdf.Rect] = []
    for rec, is_ref in candidates:
        trial = pymupdf.open()
        trial.insert_pdf(current, links=False, annots=False)
        edit = _restore_references(trial[0], src, index, rec) if is_ref else _redraw_heading(trial[0], src[index], rec, page_records)
        if edit is None or not _safe(current[0], trial[0], edit):
            trial.close()
            if edit is not None:
                report["skipped"].append(rec["page"])
            continue
        current.close()
        current = trial
        links += edit.links
        erased += edit.erased
        if is_ref:
            rec.update(dst_boxes=[edit.box], dst_text=rec["src_text"])  # dst_raw stays: memory and edit box use it
            report["references"].append(rec["page"])
        else:
            rec["dst_boxes"] = [edit.box]
            report["headings"].append(rec["page"])
    if erased:
        _transplant(mono, current, 0, index)
        page = mono[index]
        for link in page.get_links():  # links of the erased text (BabelDOC keeps few) go; the source's come back
            if any(pymupdf.Rect(link["from"]).intersects(r) for r in erased):
                page.delete_link(link)
        _replace_links(page, pymupdf.Rect(), links)
    current.close()
    return bool(erased)


def retouch(
    source: Path, outputs: list[Path], records: list[dict], progress_log=print, keep: set[str] | frozenset[str] = frozenset()
) -> tuple[list[dict], dict]:
    """Fixes shrunk headings and reference lists in `outputs` (BabelDOC's mono and bilingual PDFs, made from `source`). `keep`: source
    keys of paragraphs the user edited by hand (their translation stays). Returns the paragraphs with updated boxes and the report
    (`headings`, `references`, `skipped`: 1-based page numbers, one entry per paragraph). On any error the outputs are untouched."""
    report: dict = {"headings": [], "references": [], "skipped": []}
    mono_path = next((p for p in outputs if ".mono." in p.name), None)
    if mono_path is None:
        return records, report
    updated = [dict(r) for r in records]
    with pymupdf.open(str(source)) as src, pymupdf.open(str(mono_path)) as mono:
        if len(mono) != len(src):  # BabelDOC kept only some pages: the page mapping is unknown, leave it alone
            progress_log(f"   {mono_path.name}: số trang khác PDF gốc, bỏ qua bước sửa tiêu đề và tài liệu tham khảo")
            return records, report
        duals = [p for p in outputs if ".dual." in p.name]
        for path in list(duals):
            with pymupdf.open(str(path)) as probe:
                if len(probe) not in (len(src), 2 * len(src)):
                    progress_log(f"   {path.name}: số trang khác PDF gốc, bỏ qua bước sửa tiêu đề và tài liệu tham khảo")
                    return records, report  # mono and bilingual must stay alike, or the app's two views disagree
        references = reference_ids(src, updated)
        by_page: dict[int, list[tuple[dict, bool]]] = {}
        for rec in updated:
            index = rec["page"] - 1
            if rec.get("kind") != "body" or not 0 <= index < len(mono) or src[index].rotation or mono[index].rotation:
                continue
            if rec["id"] in references and rec["source_key"] not in keep:
                by_page.setdefault(index, []).append((rec, True))
            elif rec.get("layout_label") == "title" and rec["id"] not in references:
                by_page.setdefault(index, []).append((rec, False))
        changed = [
            index
            for index, candidates in sorted(by_page.items())
            if _fix_page(mono, src, index, candidates, [r for r in updated if r["page"] == index + 1], report)
        ]
        if not changed:
            return records, report
        with tempfile.TemporaryDirectory(prefix=".retouch-", dir=mono_path.parent) as tmp:
            scratch = Path(tmp)
            ready = [(scratch / mono_path.name, mono_path)]
            mono.save(str(ready[0][0]), garbage=1, deflate=True)
            for path in duals:
                ready.append((scratch / path.name, path))
                _retouch_dual(path, ready[-1][0], src, mono, changed, scratch)
            for new, target in ready:  # every output is ready: swap them in together
                os.replace(new, target)
    return updated, report
