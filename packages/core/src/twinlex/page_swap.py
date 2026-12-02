"""Replace what a PDF page shows without replacing the page object.

Deleting a page and inserting a new one makes PyMuPDF drop the outline entries and the links on other pages that point at it. The
post-processing steps that redraw pages (contents pages, retouched paragraphs) build the new page elsewhere, then move only its
content into the existing page and set its links explicitly.
"""

import logging
from collections.abc import Callable

import pymupdf

log = logging.getLogger(__name__)

PAGE_KEYS = ("Contents", "Resources", "MediaBox", "CropBox", "Rotate")


def clean_links(page: pymupdf.Page) -> list[dict]:
    """The page's links, without the fields that tie them to this document (ready for `insert_link` on another page)."""
    return [{k: v for k, v in link.items() if k not in ("xref", "id")} for link in page.get_links()]


def transplant(doc: pymupdf.Document, donor: pymupdf.Document, donor_index: int, index: int) -> None:
    """Give page `index` of `doc` the content of page `donor_index` of `donor`, keeping the page object: outline entries and links
    pointing at the page stay valid, its annotations stay (the caller fixes its links)."""
    doc.insert_pdf(donor, from_page=donor_index, to_page=donor_index, links=False, annots=False)
    new, old = doc[len(doc) - 1].xref, doc[index].xref
    for key in PAGE_KEYS:
        kind, value = doc.xref_get_key(new, key)
        doc.xref_set_key(old, key, "null" if kind == "null" else value)
    doc.delete_page(len(doc) - 1)


def replace_links(
    page: pymupdf.Page, area: pymupdf.Rect, links: list[dict], dx: float = 0.0, page_map: Callable[[int], int] = lambda p: p
) -> None:
    """Drop the links whose start lies in `area` and add `links`, shifted right by `dx`, with their target page mapped by `page_map`."""
    for link in page.get_links():
        start = pymupdf.Rect(link["from"])
        if area.contains((start.tl + start.br) / 2):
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
