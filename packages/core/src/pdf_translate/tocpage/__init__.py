"""Đường riêng cho trang mục lục: BabelDOC gộp các dòng của một khối thành một đoạn rồi dàn lại như văn xuôi, làm mất cột
số mục, tên mục và số trang. Sau khi BabelDOC dịch xong, ta tìm các trang mục lục trong PDF gốc (detect.py), dịch riêng
từng tên mục qua lớp tiếng Việt hiện có (translate.py) và vẽ lại đúng cột của trang gốc rồi thay vào PDF mono và song
ngữ (render.py). Chỉ áp dụng cho PDF có lớp chữ; PDF scan đi đường OCR và không qua bước này.
"""

import logging
from pathlib import Path

import pymupdf

from ..memory import source_key
from ..review import ProxyState
from .detect import NEIGHBOR_ENTRIES, TocPage, parse_page
from .render import apply_to_dual, apply_to_mono, build_pages
from .translate import split_prefix, translate_pages

log = logging.getLogger(__name__)


def find_toc_pages(pdf: Path, pages: list[int] | None = None, deskew: bool = False) -> list[TocPage]:
    """Các trang mục lục của `pdf` (chỉ số trang từ 0; `pages` giới hạn phạm vi quét, None là cả tài liệu)."""
    with pymupdf.open(str(pdf)) as doc:
        indexes = [i for i in (pages if pages is not None else range(len(doc))) if 0 <= i < len(doc)]
        found = {i: t for i in indexes if (t := parse_page(doc[i], i, deskew=deskew))}
        for order in (indexes, indexes[::-1]):  # trang sát một trang mục lục (thường là trang cuối, ngắn) chỉ cần ít mục hơn
            for i in order:
                neighbor = (i - 1 if order is indexes else i + 1) in found
                if i not in found and neighbor and (t := parse_page(doc[i], i, NEIGHBOR_ENTRIES, deskew)):
                    found[i] = t
        return [found[i] for i in sorted(found)]


def _union(cells, toc: TocPage) -> list[float]:
    """Khung bao các ô (tọa độ đã chỉnh thẳng của trang scan nghiêng được quay về tọa độ trang)."""
    xs, ys = [], []
    for c in cells:
        for x, y in ((c.x0, c.y0), (c.x1, c.y0), (c.x0, c.y1), (c.x1, c.y1)):
            px, py = toc.frame.to_page(x, y)
            xs.append(px)
            ys.append(py)
    return [min(xs), min(ys), max(xs), max(ys)]


def paragraph_rows(toc: TocPage) -> list[dict]:
    """Các hàng của trang mục lục đã dịch cho bản đồ đoạn: chữ nguồn là tên mục (không có số mục), như proxy khóa."""
    rows = []
    for key, text in toc.keyed():
        dst = toc.texts.get(key)
        if not dst:
            continue
        if key[0] == "h":
            cells = [toc.headings[int(key[1:])].line]
        else:
            entry = toc.entries[int(key[1:])]
            cells = [c for c in (entry.number, *entry.lines, entry.page) if c is not None]
        prefix, name = split_prefix(text)
        rows.append(
            {
                "page": toc.index,
                "box": _union(cells, toc),
                "page_w": toc.width,
                "page_h": toc.height,
                "src": text,
                "dst": dst,
                "source_key": source_key(name),
                "src_raw": name,
                "dst_raw": dst[len(prefix) :] if dst.startswith(prefix) else dst,
            }
        )
    return rows


def retouch_contents(  # noqa: PLR0913 - positional interface that the pipeline and the tests call
    source: Path,
    outputs: list[Path],
    pages: list[int] | None,
    state: ProxyState,
    glossary: Path | None,
    system_prompt: str,
    progress_log=print,
    ocr: Path | None = None,
    workers: int = 1,
) -> dict:
    """Thay các trang mục lục trong `outputs` (PDF mono hoặc song ngữ của BabelDOC) bằng bản vẽ lại. Trả về báo cáo cho result.json.
    `ocr`: PDF scan đã OCR; vị trí chữ lấy từ lớp chữ OCR, còn chữ gốc trên ảnh `source` được tô nền rồi vẽ lại.
    `workers`: số trang mục lục được dịch cùng lúc (mỗi trang một request nháp và soát)."""
    report: dict = {"pages": [], "skipped": [], "scanned": ocr is not None, "rows": []}
    tocs = find_toc_pages(ocr or source, pages, deskew=ocr is not None)
    translated = []
    for toc, ok in zip(tocs, translate_pages(tocs, state, glossary, system_prompt, workers)):
        if ok:
            translated.append(toc)
        else:
            report["skipped"].append(toc.index + 1)
            progress_log(f"   trang {toc.index + 1}: không dịch được tên mục, giữ bản BabelDOC")
    if not translated:
        return report
    _replace_pages(source, outputs, translated, progress_log, ocr)
    report["pages"] = [t.index + 1 for t in translated]
    report["rows"] = [row for t in translated for row in paragraph_rows(t)]
    return report


def _replace_pages(source: Path, outputs: list[Path], translated: list[TocPage], progress_log, ocr: Path | None) -> None:
    """Vẽ lại các trang mục lục đã dịch rồi thay vào từng PDF trong `outputs`."""
    with pymupdf.open(str(source)) as src, pymupdf.open(str(ocr or source)) as text_doc:
        work = build_pages(src, translated, raster=ocr is not None)
        for path in outputs:
            with pymupdf.open(str(path)) as probe:
                if len(probe) != len(src) and not (
                    ".dual." in path.name and len(probe) == 2 * len(src)
                ):  # BabelDOC chỉ giữ một phần trang: chưa biết ánh xạ trang, không đụng tới
                    progress_log(f"   {path.name}: số trang khác PDF gốc, bỏ qua bước mục lục")
                    continue
            if ".dual." in path.name:
                apply_to_dual(path, src, work, translated, text_doc)
            else:
                apply_to_mono(path, work, translated)
