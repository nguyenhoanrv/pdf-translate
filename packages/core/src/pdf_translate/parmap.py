"""Paragraph map `paragraphs.json`: for each paragraph, its box on the source page, its box on the translated page, the source
text and the translated text.

Ordinary text paragraphs come from the IL files BabelDOC writes in debug mode (no BabelDOC code is imported):
  - `translate_tracking.json`: each translation item has `input` (exactly the text the proxy received, the source of
    `source_key`), `output` and `pdf_unicode` (source text);
  - `il_translated.json`: the paragraphs (`pdf_paragraph`) with the source `box`, `debug_id` and `unicode` (translated text);
  - `typsetting.json`: the same paragraphs after the translation is typeset, `box` is the real box on the translated page.
Tracking items are joined to IL paragraphs by `output == unicode` (same page first, then in order); see
plans/reports/spike-261121-ban-do-doan-va-dung-lai.md.

Coordinates are normalized to 0..1 relative to the page CropBox, origin at the top left.
"""

import collections
import hashlib
import json
import re
from datetime import datetime
from pathlib import Path

from . import __version__
from .cjk import join_cjk, strip_cjk_spaces
from .memory import atomic_write_text, source_key

FILE_NAME = "paragraphs.json"
VERSION = 1
STYLE_TAG_RE = re.compile(r"</?style[^>]*>")
PLACEHOLDER_RE = re.compile(r"\{v(\d+)\}")


class ILError(RuntimeError):
    pass


def paragraph_id(page: int, index: int, src_text: str) -> str:
    """Paragraph id: page number, position within the page and a short hash of the source text (the position avoids collisions
    when the same text repeats on one page)."""
    return f"p{page}-{index:02d}-{hashlib.sha1(src_text.encode('utf-8')).hexdigest()[:6]}"


def normalize_box(box: dict | list, crop: dict) -> list[float]:
    """PDF box (bottom-left origin, points) → [x0, y0, x1, y1] in 0..1, top-left origin, relative to the CropBox `crop`."""
    if isinstance(box, dict):
        x0, y0, x1, y1 = box["x"], box["y"], box["x2"], box["y2"]
    else:
        x0, y0, x1, y1 = box
    w, h = crop["x2"] - crop["x"], crop["y2"] - crop["y"]
    if w <= 0 or h <= 0:
        raise ILError("CropBox rỗng")
    clamp = lambda v: round(min(max(v, 0.0), 1.0), 5)  # noqa: E731
    return [clamp((x0 - crop["x"]) / w), clamp((crop["y2"] - y1) / h), clamp((x1 - crop["x"]) / w), clamp((crop["y2"] - y0) / h)]


def clean_translation(output: str, placeholders: list[dict]) -> str:
    """Readable translated text: `<style>` tags removed, `{vN}` replaced with the original formula characters."""
    formulas = {str(p.get("id")): p.get("formula_chars", "") for p in placeholders if p.get("type") == "formula"}
    text = STYLE_TAG_RE.sub("", output)
    text = PLACEHOLDER_RE.sub(lambda m: formulas.get(m.group(1), ""), text)
    return re.sub(r"[ \t]+", " ", text).strip()


def _char_boxes(node, out: list) -> None:
    """Boxes of every character (`char_unicode` with `box`) in a typeset paragraph, walking recursively through lines and
    same-style groups."""
    if isinstance(node, dict):
        if "char_unicode" in node and isinstance(node.get("box"), dict):
            out.append(node["box"])
        else:
            for v in node.values():
                if isinstance(v, (dict, list)):
                    _char_boxes(v, out)
    elif isinstance(node, list):
        for v in node:
            _char_boxes(v, out)


def typeset_box(paragraph: dict) -> dict:
    """Real box of the translated text: union of the paragraph box and the box of each typeset character. Small paragraphs
    (labels inside figures) have a paragraph box thinner than the text, so using only the paragraph box would make the highlight
    and the click area a narrow strip."""
    box = paragraph["box"]
    chars: list = []
    _char_boxes(paragraph.get("pdf_paragraph_composition"), chars)
    if not chars:
        return box
    return {
        "x": min([box["x"], *(c["x"] for c in chars)]),
        "y": min([box["y"], *(c["y"] for c in chars)]),
        "x2": max([box["x2"], *(c["x2"] for c in chars)]),
        "y2": max([box["y2"], *(c["y2"] for c in chars)]),
    }


def _load(work_dir: Path, name: str, started_at: float) -> dict:
    path = work_dir / name
    try:
        if path.stat().st_mtime < started_at:
            raise ILError(f"{name} cũ hơn lần chạy này")
        return json.loads(path.read_text(encoding="utf-8"))
    except OSError as e:
        raise ILError(f"không đọc được {name}: {e}") from e
    except ValueError as e:
        raise ILError(f"{name} không phải JSON: {e}") from e


def tracking_pairs(work_dir: Path, started_at: float = 0.0) -> list[tuple[str, str]]:
    """(source text the proxy received, translation) of every translation item in the BabelDOC pass. Used to fill in the
    translation memory when part of the translation comes from BabelDOC's cache (on a cache hit the proxy never sees the request,
    so it cannot record it)."""
    tracking = _load(work_dir, "translate_tracking.json", started_at)
    try:
        return [
            (str(p["input"]), str(p["output"]))
            for kind in ("page", "cross_page", "cross_column")
            for pg in tracking.get(kind, [])
            for p in pg["paragraph"]
        ]
    except (KeyError, TypeError) as e:
        raise ILError(f"cấu trúc translate_tracking.json đã đổi ({type(e).__name__}: {e})") from e


def read_il_paragraphs(work_dir: Path, started_at: float = 0.0) -> list[dict]:
    """The `kind: "body"` paragraphs from the working folder of a BabelDOC pass run with debug. Raises ILError when files are
    missing or their structure changed."""
    tracking = _load(work_dir, "translate_tracking.json", started_at)
    il = _load(work_dir, "il_translated.json", started_at)
    try:
        typeset = _load(work_dir, "typsetting.json", started_at)
    except ILError:
        typeset = {"page": []}  # typeset boxes missing: use the source box for both sides
    try:
        items = [
            (kind, pi, p)
            for kind in ("page", "cross_page", "cross_column")
            for pi, pg in enumerate(tracking.get(kind, []))
            for p in pg["paragraph"]
        ]
        by_output: dict[str, list[list]] = collections.defaultdict(list)
        for kind, pi, p in items:
            by_output[p["output"]].append([pi, p, False])  # False: not used yet
        dst_boxes = {
            (pi, p["debug_id"]): typeset_box(p) for pi, pg in enumerate(typeset["page"]) for p in pg["pdf_paragraph"] if p.get("debug_id")
        }
        records: list[dict] = []
        for pi, pg in enumerate(il["page"]):
            crop = pg["cropbox"]["box"]
            page_no = int(pg.get("page_number", pi)) + 1  # the IL holds only translated pages: the array position is not the page number
            index = 0
            for p in pg["pdf_paragraph"]:
                if not p.get("debug_id") or p.get("unicode") not in by_output:
                    continue  # untranslated paragraph (label inside a figure, number)
                candidates = [c for c in by_output[p["unicode"]] if not c[2]]
                if not candidates:
                    continue
                chosen = next((c for c in candidates if c[0] == pi), candidates[0])
                chosen[2] = True
                item = chosen[1]
                index += 1
                src_text = strip_cjk_spaces(
                    " ".join(str(item.get("pdf_unicode", "")).split())
                )  # Japanese: spaces at line breaks are not part of the text
                records.append(
                    {
                        "id": paragraph_id(page_no, index, src_text),
                        "page": page_no,
                        "kind": "body",
                        "layout_label": p.get(
                            "layout_label"
                        ),  # BabelDOC layout label: "title" (paper title, section heading), "text", "caption"...
                        "src_box": normalize_box(p["box"], crop),
                        "dst_boxes": [
                            normalize_box(dst_boxes[(pi, p["debug_id"])] if (pi, p["debug_id"]) in dst_boxes else p["box"], crop)
                        ],
                        "src_text": src_text,
                        "dst_text": clean_translation(p["unicode"], item.get("placeholders") or []),
                        "source_key": source_key(str(item.get("input", ""))),
                        "src_raw": str(
                            item.get("input", "")
                        ).strip(),  # source text exactly as the proxy received it (with placeholders), for manual edits and guard checks
                        "dst_raw": str(p["unicode"]).strip(),  # translation with placeholders: the text the app's edit box shows
                    }
                )
    except (KeyError, TypeError, IndexError) as e:
        raise ILError(f"cấu trúc IL của BabelDOC đã đổi ({type(e).__name__}: {e})") from e
    return records


def fix_rotation(rows: list[dict], kind: str, pdf: Path) -> list[dict]:
    """Bring rows of rotated pages (/Rotate) back to the unrotated frame like every other paragraph in the map (unrotated CropBox).

    Image-page blocks are read by Apple Vision from the rendered image, so they are in the displayed (rotated) frame: the box is
    converted to the unrotated frame. Contents-page rows come from PyMuPDF text (already in the unrotated frame), so only the
    page size needs fixing."""
    import pymupdf

    if not rows:
        return rows
    fixed: list[dict] = []
    with pymupdf.open(str(pdf)) as doc:
        for row in rows:
            page = doc[row["page"]] if 0 <= row["page"] < len(doc) else None
            if page is None or not page.rotation:
                fixed.append(row)
                continue
            base = page.rect * page.derotation_matrix
            out = {**row, "page_w": base.width, "page_h": base.height}
            if kind == "image":
                r = pymupdf.Rect(*row["box"]) * page.derotation_matrix
                r.normalize()
                out["box"] = [r.x0, r.y0, r.x1, r.y1]
            fixed.append(out)
    return fixed


def unrotate_box(box: list[float], degrees: float, width: float, height: float) -> list[float]:
    """Normalized box (0..1, top-left origin) in a page image straightened with Pillow `rotate(degrees)` → its bounding box in the
    image before rotation.

    Pillow rotates counter-clockwise around the image center, keeping the size; the y axis points down, so a point (x, y) measured
    from the center goes to (x cos + y sin, -x sin + y cos), and the inverse is (x' cos - y' sin, x' sin + y' cos). `width`,
    `height`: page size in points."""
    import math

    cos, sin = math.cos(math.radians(degrees)), math.sin(math.radians(degrees))
    xs, ys = [], []
    for nx, ny in ((box[0], box[1]), (box[2], box[1]), (box[0], box[3]), (box[2], box[3])):
        x, y = nx * width - width / 2, ny * height - height / 2
        xs.append((x * cos - y * sin + width / 2) / width)
        ys.append((x * sin + y * cos + height / 2) / height)
    clamp = lambda v: round(min(max(v, 0.0), 1.0), 5)  # noqa: E731
    return [clamp(min(xs)), clamp(min(ys)), clamp(max(xs)), clamp(max(ys))]


def unrotate_src_boxes(records: list[dict], angles: dict[int, float], pdf: Path) -> list[dict]:
    """Bring the `src_box` of scanned pages that OCRmyPDF straightened back to the original image frame, where the app shows the
    user's PDF.

    `angles`: {1-based page number: straightening angle (degrees)} written by `ocr_pdf`. `pdf` is the OCRed PDF, used for the page
    size. `dst_boxes` stay as they are: the translation is built on the straightened image, so that frame is the correct one.
    Pages without an angle, with angle 0, or with /Rotate set (the rendered image is rotated and no longer shares a frame with
    boxes normalized to the unrotated CropBox) are unchanged."""
    import pymupdf

    todo = {page for page, angle in angles.items() if abs(angle) > 1e-6}
    if not todo or not any(r["page"] in todo for r in records):
        return records
    sizes: dict[int, tuple[float, float]] = {}
    with pymupdf.open(str(pdf)) as doc:
        for page in todo:
            if 1 <= page <= len(doc) and not doc[page - 1].rotation:
                sizes[page] = (doc[page - 1].rect.width, doc[page - 1].rect.height)
    return [
        {**r, "src_box": unrotate_box(r["src_box"], angles[r["page"]], *sizes[r["page"]])} if r["page"] in sizes else r for r in records
    ]


def records_from_rows(kind: str, rows: list[dict], after: list[dict] | None = None) -> list[dict]:
    """`toc` or `image` paragraphs from the rows provided by `tocpage` and `imagepage`.

    Each row: {"page": 0-based index, "box": [x0, y0, x1, y1] in PDF points with top-left origin, "page_w", "page_h", "src", "dst",
    "source_key", "src_raw", "dst_raw"} (`src_raw`, `dst_raw`: the text the proxy received and its raw translation; when missing,
    `src` and `dst` are used). Both sides use the same box, because the translation is redrawn exactly where the source text was.
    `after`: paragraphs that already exist (for example BabelDOC paragraphs of the same page); the in-page position continues after
    them so paragraph ids do not collide."""
    records: list[dict] = []
    counters: collections.Counter = collections.Counter()
    for r in after or []:
        counters[r["page"] - 1] = max(counters[r["page"] - 1], int(str(r["id"]).split("-")[1]))
    for row in sorted(rows, key=lambda r: (r["page"], r["box"][1], r["box"][0])):
        w, h = row["page_w"], row["page_h"]
        if w <= 0 or h <= 0:
            continue
        x0, y0, x1, y1 = row["box"]
        clamp = lambda v: round(min(max(v, 0.0), 1.0), 5)  # noqa: E731
        box = [clamp(x0 / w), clamp(y0 / h), clamp(x1 / w), clamp(y1 / h)]
        src = " ".join(str(row["src"]).split())
        counters[row["page"]] += 1
        records.append(
            {
                "id": paragraph_id(row["page"] + 1, counters[row["page"]], src),
                "page": row["page"] + 1,
                "kind": kind,
                "layout_label": None,
                "src_box": box,
                "dst_boxes": [box],
                "src_text": src,
                "dst_text": " ".join(re.sub(r"</?b>", "", str(row["dst"])).split()),
                "source_key": row["source_key"],
                "src_raw": str(row.get("src_raw", row["src"])).strip(),
                "dst_raw": str(row.get("dst_raw", row["dst"])).strip(),
            }
        )
    return records


def title_of(records: list[dict]) -> tuple[str, str] | None:
    """(paper title, translation) from the first run of consecutive `layout_label: "title"` paragraphs on page 1 (a title often
    spans two lines and becomes two paragraphs).

    The largest text line on page 1 is not used: it is usually the arXiv stamp rotated along the left margin."""
    first = sorted((r for r in records if r.get("page") == 1 and r.get("kind") == "body"), key=lambda r: int(str(r["id"]).split("-")[1]))
    picked: list[dict] = []
    for r in first:
        if r.get("layout_label") == "title":
            picked.append(r)
        elif picked:
            break
    src = join_cjk([str(r.get("src_text", "")) for r in picked])  # a Japanese title over two lines: join without a space
    if not src:
        return None
    return src, " ".join(" ".join(str(r.get("dst_text", "")) for r in picked).split())


def merge_records(body: list[dict], extra: list[dict], replace_pages: set[int] | None = None) -> list[dict]:
    """Merge paragraphs of all kinds. `body` paragraphs on pages in `replace_pages` (1-based page numbers) are dropped: those pages
    were redrawn by `tocpage`."""
    skip = replace_pages or set()
    return [r for r in body if r["page"] not in skip] + extra


def write_map(out_dir: Path, source_pdf: str, records: list[dict], run_started_at: float, book_rev: int | None = None) -> Path:
    """Write `paragraphs.json` atomically, paragraphs sorted by page and then by position within the page.

    `book_rev` (book translated chapter by chapter): the book's commit count, the same value as in `result.json`, so it is known
    that both files belong to the same commit."""
    ordered = sorted(records, key=lambda r: (r["page"], int(r["id"].split("-")[1])))
    payload = {
        "version": VERSION,
        "source_pdf": source_pdf,
        "run_started_at": datetime.fromtimestamp(run_started_at).astimezone().isoformat(timespec="seconds"),
        "generator": f"pdf-translate {__version__}",
        "paragraphs": ordered,
    }
    if book_rev is not None:
        payload["book_rev"] = book_rev
    path = out_dir / FILE_NAME
    # Shape: packages/contracts/schema/paragraphs.schema.json. Written by hand, not through `contracts_io.dump`: an append
    # translation merges the paragraphs of the old map, which `read_map` does not validate one by one, so validating here would let
    # an old map with an unexpected paragraph (being carried over unchanged) break the append translation.
    atomic_write_text(path, json.dumps(payload, ensure_ascii=False, indent=1))
    return path


def read_map(out_dir: Path) -> dict | None:
    """The paragraph map if it has `version` 1 and a `paragraphs` array; paragraphs are not validated here (same as in Rust):
    whoever uses a field validates that field."""
    try:
        data = json.loads((out_dir / FILE_NAME).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) and data.get("version") == VERSION and isinstance(data.get("paragraphs"), list) else None
