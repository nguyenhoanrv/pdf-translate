"""Chữ trong hình bitmap của trang có lớp chữ: BabelDOC dịch chữ vector trong hình nhưng không đọc được chữ nằm trong ảnh
(sơ đồ kiến trúc, nhãn trục đồ thị, bảng chụp thành ảnh). Bước này chạy sau BabelDOC: tìm ảnh đủ lớn trong trang thường,
OCR vùng ảnh, dịch các khối qua lớp tiếng Việt hiện có rồi xóa chữ gốc và vẽ chữ dịch lên đúng vùng đó.

Dùng lại nguyên đường trang ảnh: `PageScan` của vùng ảnh có `origin` là góc trên trái của khung và `pt_per_px` theo ảnh render,
nên `layout.analyze`, `PageTranslator` và `render_page` không cần biết đó là một phần trang. Ngưỡng đo trên Attention, BERT và
bài PLOS screen-time (plans/261127-1408-luat-dich-van-khoa-hoc/reports/spike-chu-trong-hinh.md).
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import cast

import numpy as np

from ..events import cancel_requested
from ..memory import source_key
from .layout import analyze
from .render import Fonts, render_page
from .translate import PageTranslator
from .vision import Line, PageScan, image_only_pages, reading_order, recognize

MIN_SIDE_PT = 80  # ảnh có cạnh ngắn dưới mức này là logo, biểu tượng
MAX_LAYER_CHARS = 20  # lớp chữ trong khung ảnh nhiều hơn mức này: hình có chữ vector, BabelDOC đã dịch
VERTICAL_RATIO = 1.5  # dòng OCR cao hơn từng này lần bề rộng là chữ dọc (nhãn trục xoay): vẽ lại ngang sẽ tràn hình
MIN_BLOCK_LETTERS = 3  # khối ít chữ cái hơn là ký hiệu (thanh sai số OCR đọc thành "H", "HO") hay chữ lẻ: giữ nguyên
MIN_LETTER_LINES = 2  # cần ít nhất ngần này dòng có từ 2 chữ cái trở lên mới coi là hình có chữ
CODE_SYMBOLS = set('{}[]=;"<>')
CODE_LINE_SYMBOLS = 2  # dòng có từ ngần này ký hiệu mã trở lên là dòng mã
CODE_SHARE = 0.5  # hình có từ tỉ lệ này dòng mã trở lên là đoạn mã chụp thành ảnh (mã giữ nguyên, không dịch)
DPI = 300
HINT = (
    "Each item is one text label inside a figure (diagram, chart axis, legend, or a table drawn as an image) on page {page} of {total} "
    "of a technical document. Translate it as a short label; keep symbols, units, variable names and proper names unchanged. "
    "Use ASCII punctuation. If an item is source code, a command or a data listing, return it unchanged."
)


@dataclass
class Figure:
    page: int  # chỉ số trang, từ 0
    box: tuple[float, float, float, float]  # khung ảnh theo điểm PDF


def find_figures(pdf: Path, pages: list[int] | None = None) -> list[Figure]:
    """Ảnh đủ lớn, không có chữ vector, trong các trang có lớp chữ (trang chỉ có ảnh và trang xoay đã có đường riêng hoặc chưa hỗ trợ)."""
    import pymupdf

    skip = set(image_only_pages(pdf))
    found: list[Figure] = []
    with pymupdf.open(str(pdf)) as doc:
        indexes = [i for i in (pages if pages is not None else range(len(doc))) if 0 <= i < len(doc)]
        for i in indexes:
            page = doc[i]
            if i in skip or page.rotation:
                continue
            words = page.get_text("words")
            seen: set[tuple[float, ...]] = set()
            for info in page.get_image_info():
                box = pymupdf.Rect(info["bbox"]) & page.rect
                key = tuple(round(v, 1) for v in box)
                if box.is_empty or min(box.width, box.height) < MIN_SIDE_PT or key in seen:
                    continue
                seen.add(key)
                if sum(len(w[4]) for w in words if pymupdf.Rect(w[:4]).intersects(box)) > MAX_LAYER_CHARS:
                    continue
                found.append(Figure(i, (box.x0, box.y0, box.x1, box.y1)))
    return found


def figure_scan(pdf: Path, fig: Figure, languages: tuple[str, ...] = ("en-US",)) -> PageScan:
    """Ảnh 300 dpi của vùng hình (render cả nội dung vẽ đè lên ảnh) và các dòng OCR đã bỏ chữ dọc."""
    import pymupdf

    with pymupdf.open(str(pdf)) as doc:
        page = doc[fig.page]
        box = pymupdf.Rect(fig.box)
        pix = page.get_pixmap(clip=box, dpi=DPI, alpha=False)
        rgb = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, pix.n)[:, :, :3]
        scan = PageScan(
            fig.page,
            np.ascontiguousarray(rgb[:, :, ::-1]),
            page.rect.width,
            page.rect.height,
            (box.x0, box.y0),
            (box.width / pix.w, box.height / pix.h),
        )
    for text, conf, b, words in recognize(scan.image, languages):
        if (b[3] - b[1]) > VERTICAL_RATIO * (b[2] - b[0]) and len(text.strip()) > 1:
            continue
        scan.lines.append(Line(text, conf, b, scan.to_pt(b), words))
    scan.lines = reading_order(scan.lines)
    return scan


def has_labels(scan: PageScan) -> bool:
    """Hình có nhãn chữ cần dịch: đủ dòng có chữ cái, và không phải đoạn mã chụp thành ảnh."""
    lines = [ln.text for ln in scan.lines if sum(c.isalpha() for c in ln.text) >= 2]
    if len(lines) < MIN_LETTER_LINES:
        return False
    code = sum(1 for text in [ln.text for ln in scan.lines] if sum(c in CODE_SYMBOLS for c in text) >= CODE_LINE_SYMBOLS)
    return code < CODE_SHARE * len(scan.lines)


def ascii_punctuation(text: str) -> str:
    """Dấu câu toàn khổ (：，（） của nguồn Nhật) về ASCII: font vẽ nhãn không có chúng và sẽ vẽ ra ô vuông."""
    return "".join(chr(ord(c) - 0xFEE0) if 0xFF01 <= ord(c) <= 0xFF5E and not c.isalnum() else c for c in text)


def _targets(doc, src, index: int) -> tuple[int, float] | None:
    """(trang, độ dời x) của bản dịch trang `index` trong một PDF kết quả: mono, song ngữ một trang rộng gấp đôi, hoặc song ngữ xen kẽ."""
    import pymupdf

    from ..tocpage.render import _first_is_source

    w, h = src[index].rect.width, src[index].rect.height
    reference = src[index].get_text()
    if len(doc) == len(src) and abs(doc[index].rect.width - w) < 1:
        return index, 0.0
    if len(doc) == len(src) and abs(doc[index].rect.width - 2 * w) < 1:
        left = doc[index].get_text(clip=pymupdf.Rect(0, 0, w, h))
        right = doc[index].get_text(clip=pymupdf.Rect(w, 0, 2 * w, h))
        return index, (w if _first_is_source(left, right, reference, True) else 0.0)
    if len(doc) == 2 * len(src):
        first_is_source = _first_is_source(doc[2 * index].get_text(), doc[2 * index + 1].get_text(), reference, True)
        return 2 * index + (1 if first_is_source else 0), 0.0
    return None


def _save(doc, path: Path) -> None:
    import os

    try:
        doc.subset_fonts()
    except Exception:  # noqa: BLE001 - không subset được thì file chỉ nặng hơn
        pass
    tmp = path.with_name(path.name + ".tmp")
    try:
        doc.save(str(tmp), garbage=1, deflate=True)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def translate_figures(  # noqa: PLR0913 - positional interface that the pipeline and the tests call
    pdf: Path,
    outputs: list[Path],
    figures: list[Figure],
    translator: PageTranslator,
    total_pages: int,
    languages: tuple[str, ...] = ("en-US",),
    log: Callable[[str], None] = print,
) -> dict:
    """OCR, dịch rồi vẽ lại từng hình vào mọi PDF trong `outputs` (mono, song ngữ hai nửa hoặc xen trang), hình này xong mới tới hình sau
    để chỉ giữ một ảnh 300 dpi trong bộ nhớ. Mọi lời gọi PyMuPDF, pdfium và OCR ở luồng gọi.

    Hình dịch lỗi (nhà cung cấp lỗi) được bỏ qua và ghi vào `failed`, các hình khác vẫn được vẽ. PDF có số trang khác PDF gốc (BabelDOC chỉ
    giữ phần trang được dịch) không bị đụng và được ghi vào `skipped_outputs`. File chỉ được ghi lại khi có hình được vẽ, qua file tạm.
    Trả về {"found", "drawn", "failed", "skipped_outputs", "warnings", "untranslated", "blocks"}; `blocks` là hàng cho bản đồ đoạn."""
    import dataclasses

    import pymupdf

    report: dict = {
        "found": len(figures),
        "drawn": [],
        "failed": [],
        "skipped_outputs": [],
        "warnings": [],
        "untranslated": [],
        "blocks": [],
    }
    if not figures or not outputs:
        return report
    with pymupdf.open(str(pdf)) as src:
        docs = []
        try:
            for path in outputs:
                doc = pymupdf.open(str(path))
                if all(_targets(doc, src, f.page) is not None for f in figures):
                    docs.append((path, doc, Fonts()))
                else:
                    doc.close()
                    report["skipped_outputs"].append(path.name)
                    log(f"   {path.name}: số trang khác PDF gốc, bỏ qua bước chữ trong hình")
            if not docs:
                return report
            for fig in figures:
                if cancel_requested.is_set():
                    raise KeyboardInterrupt
                scan = figure_scan(pdf, fig, languages)
                if not has_labels(scan):
                    continue
                layout = analyze(scan)
                for b in layout.blocks:
                    if sum(c.isalpha() for c in b.text) < MIN_BLOCK_LETTERS:
                        b.translate = False
                if not any(b.translate for b in layout.blocks):
                    continue
                try:
                    result = translator.translate_page(
                        fig.page, total_pages, layout.blocks, hint=HINT.format(page=fig.page + 1, total=total_pages)
                    )
                except RuntimeError as e:  # một hình lỗi không làm mất các hình đã dịch (đã trả tiền)
                    report["failed"].append({"page": fig.page + 1, "error": str(e)})
                    log(f"   bỏ qua một hình ở trang {fig.page + 1}: {e}")
                    continue
                result.outputs = {k: ascii_punctuation(v) for k, v in result.outputs.items()}
                for n, (_path, doc, fonts) in enumerate(docs):
                    # the result PDFs of this very run, in a layout `_targets` knows (None still fails on unpacking, as before)
                    page_no, dx = cast(tuple[int, float], _targets(doc, src, fig.page))
                    ox, oy = scan.origin
                    drawn = render_page(dataclasses.replace(scan, origin=(ox + dx, oy)), layout, result.outputs, doc[page_no], fonts)
                    if n == 0:  # cùng một bố cục ở mọi file: cảnh báo ghi một lần
                        report["warnings"] += drawn.warnings
                report["drawn"].append({"page": fig.page + 1, "box": [round(v, 1) for v in fig.box]})
                blocks = {b.id: b for b in layout.blocks}
                report["untranslated"] += [{"page": fig.page + 1, "text": blocks[k].text} for k in result.missing]
                report["blocks"] += [
                    {
                        "page": fig.page,
                        "box": list(b.bbox_pt),
                        "page_w": scan.page_w,
                        "page_h": scan.page_h,
                        "src": b.text,
                        "dst": result.outputs[b.id],
                        "source_key": source_key(b.marked),
                        "src_raw": b.marked,
                        "dst_raw": result.outputs[b.id],
                    }
                    for b in layout.blocks
                    if b.translate and b.id in result.outputs and b.id not in result.missing
                ]
            if report["drawn"]:
                for path, doc, _fonts in docs:
                    _save(doc, path)
        finally:
            for _path, doc, _fonts in docs:
                if not doc.is_closed:
                    doc.close()
    return report
