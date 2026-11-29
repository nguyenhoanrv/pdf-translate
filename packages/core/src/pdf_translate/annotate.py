"""Exports the app's highlights and notes into a PDF as annotations (to open in Preview), using PyMuPDF.

  pdf-translate annotate <pdf> --notes <out>/notes.json --side src|dst --out <file> [--map <out>/paragraphs.json]

`notes.json`: {"version": 2, "highlights": [{"id", "paragraph_id", "side": "src|dst", "page", "rects": [[x0, y0, x1, y1]], "text", "offset",
"color": "yellow|blue|red|green", "note", "created_at", "needs_review"}]}, coordinates normalised to 0..1 with the origin at top left.
Other versions are rejected.

The annotation colour is the app's highlight colour (token `hl-*`, without the transparency: PDF viewers blend highlights with the text
underneath themselves): yellow is a key point, blue is to review, red is a wrong translation, green is to remember. A highlight with no
colour or an unknown colour is skipped with a reason.

A highlight made on the `--side` side is drawn rectangle by rectangle as saved, except a "needs review" highlight (its text is no longer
found after a rebuild), which is drawn over the whole paragraph. A highlight made on the other side is converted into a highlight of the
whole matching paragraph (box taken from `paragraphs.json`). The note (`note`) becomes the annotation's content.
"""

import json
from pathlib import Path

import pymupdf

from .contracts.notes import Box4, Highlight
from .contracts_io import field_valid, valid

MAX_RECTS = 500
NOTES_VERSION = 2
COLORS = {  # RGB of the tokens hl-yellow, hl-blue, hl-red, hl-green (the redesign prototype's design/styles.css, now only in git history)
    "yellow": (255, 205, 0),
    "blue": (56, 132, 255),
    "red": (240, 68, 56),
    "green": (52, 168, 83),
}


class AnnotateError(RuntimeError):
    pass


def _load(path: Path, what: str) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except OSError as e:
        raise AnnotateError(f"không đọc được {what} {path}: {e}") from e
    except ValueError as e:
        raise AnnotateError(f"{what} {path} không phải JSON: {e}") from e
    if not isinstance(data, dict):
        raise AnnotateError(f"{what} {path} sai dạng")
    return data


def _valid_box(box) -> bool:
    return valid(Box4, box) and box[2] > box[0] and box[3] > box[1]  # 4 numbers (bools not accepted), then a non-empty box


def _to_page(page: pymupdf.Page, box, unrotated: bool = False) -> pymupdf.Rect:
    """Normalised box → rectangle in the page's unrotated coordinates (PyMuPDF annotations use this frame).

    Highlight rectangles are saved by the app in the page's rotated view (`unrotated=False`); paragraph boxes in
    `paragraphs.json` are written by the core in the unrotated CropBox (`unrotated=True`)."""
    x0, y0, x1, y1 = (min(max(float(v), 0.0), 1.0) for v in box)
    if unrotated:
        base = page.rect * page.derotation_matrix  # the unrotated page
        return pymupdf.Rect(base.x0 + x0 * base.width, base.y0 + y0 * base.height, base.x0 + x1 * base.width, base.y0 + y1 * base.height)
    w, h = page.rect.width, page.rect.height
    return pymupdf.Rect(x0 * w, y0 * h, x1 * w, y1 * h) * page.derotation_matrix


def _load_highlights(notes_path: Path) -> list:
    """The highlight list of `notes.json`; raises AnnotateError for another version or a missing list."""
    notes = _load(notes_path, "file ghi chú")
    if notes.get("version") != NOTES_VERSION:
        raise AnnotateError(
            f"file ghi chú {notes_path} có phiên bản {notes.get('version')!r}, "
            f"lệnh này chỉ đọc phiên bản {NOTES_VERSION} (highlight có màu)"
        )
    highlights = notes.get("highlights")
    if not isinstance(highlights, list):
        raise AnnotateError("file ghi chú không có danh sách highlights")
    return highlights


def _load_paragraphs(map_file: Path) -> dict[str, dict]:
    """The paragraph map's paragraphs by id; empty when the file is missing or broken."""
    paragraphs: dict[str, dict] = {}
    if map_file.is_file():
        try:
            paragraphs = {str(p.get("id")): p for p in _load(map_file, "bản đồ đoạn").get("paragraphs", []) if isinstance(p, dict)}
        except AnnotateError:
            paragraphs = {}
    return paragraphs


def _add_highlight(doc: pymupdf.Document, h: dict, side: str, paragraphs: dict[str, dict]) -> str | None:
    """Adds one highlight's annotation to `doc`. Returns the reason it was skipped, or None once added."""
    color = h.get("color")
    if not field_valid(Highlight, "color", color) or not isinstance(color, str):
        return f"màu {color!r} không hợp lệ (cần {', '.join(COLORS)})"
    page_no = h.get("page")
    if not field_valid(Highlight, "page", page_no) or not isinstance(page_no, int) or not 1 <= page_no <= len(doc):
        return f"trang {page_no!r} ngoài tài liệu"
    rects = [r for r in (h.get("rects") or [])[:MAX_RECTS] if _valid_box(r)]
    whole = h.get("side") != side or bool(h.get("needs_review")) or not rects
    if whole:
        para = paragraphs.get(str(h.get("paragraph_id")))
        boxes = (
            (para.get("src_box") and ([para["src_box"]] if side == "src" else para.get("dst_boxes") or [para["src_box"]])) if para else None
        )
        rects = [b for b in (boxes or []) if _valid_box(b)]
        if not rects:
            return "không có hình chữ nhật hay đoạn tương ứng"
        if para and para.get("page") != page_no and isinstance(para.get("page"), int) and 1 <= para["page"] <= len(doc):
            page_no = para["page"]
    page = doc[page_no - 1]
    quads = [_to_page(page, r, unrotated=whole) for r in rects]
    annot = page.add_highlight_annot(quads=[q.quad for q in quads])
    if annot is None:
        return "không thêm được annotation"
    note = h.get("note")
    annot.set_colors(stroke=tuple(c / 255 for c in COLORS[color]))
    info = {"title": "pdf-translate"}
    if isinstance(note, str) and note.strip():
        info["content"] = note.strip()
    annot.set_info(**info)
    annot.update()
    return None


def annotate(pdf: Path, notes_path: Path, side: str, out: Path, map_path: Path | None = None) -> dict:
    """Writes the annotated PDF to `out`. Returns {"annotations": number added, "skipped": [{"id", "reason"}]}."""
    if side not in ("src", "dst"):
        raise AnnotateError("--side phải là src hoặc dst")
    highlights = _load_highlights(notes_path)
    paragraphs = _load_paragraphs(map_path or notes_path.with_name("paragraphs.json"))
    skipped: list[dict] = []
    added = 0
    with pymupdf.open(str(pdf)) as doc:
        for i, h in enumerate(highlights):
            hid = str(h.get("id", f"#{i}")) if isinstance(h, dict) else f"#{i}"
            reason = _add_highlight(doc, h, side, paragraphs) if isinstance(h, dict) else "mục sai dạng"
            if reason is None:
                added += 1
            else:
                skipped.append({"id": hid, "reason": reason})
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_name(out.name + ".tmp")
        doc.save(str(tmp), garbage=3, deflate=True)
    tmp.replace(out)
    return {"annotations": added, "skipped": skipped}


def run(args) -> int:
    report = annotate(args.pdf, args.notes, args.side, args.out, args.map)
    print(json.dumps(report, ensure_ascii=False))
    return 0
