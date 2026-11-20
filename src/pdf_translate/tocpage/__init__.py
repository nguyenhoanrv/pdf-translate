"""Đường riêng cho trang mục lục: BabelDOC gộp các dòng của một khối thành một đoạn rồi dàn lại như văn xuôi, làm mất cột
số mục, tên mục và số trang. Sau khi BabelDOC dịch xong, ta tìm các trang mục lục trong PDF gốc (detect.py), dịch riêng
từng tên mục qua lớp tiếng Việt hiện có (translate.py) và vẽ lại đúng cột của trang gốc rồi thay vào PDF mono và song
ngữ (render.py). Chỉ áp dụng cho PDF có lớp chữ; PDF scan đi đường OCR và không qua bước này.
"""
import logging
from pathlib import Path

import pymupdf

from ..review import ProxyState
from .detect import NEIGHBOR_ENTRIES, TocPage, parse_page
from .render import apply_to_dual, apply_to_mono, build_pages
from .translate import translate_page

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


def retouch_contents(source: Path, outputs: list[Path], pages: list[int] | None, state: ProxyState, glossary: Path | None, system_prompt: str, progress_log=print, ocr: Path | None = None) -> dict:
    """Thay các trang mục lục trong `outputs` (PDF mono hoặc song ngữ của BabelDOC) bằng bản vẽ lại. Trả về báo cáo cho result.json.
    `ocr`: PDF scan đã OCR; vị trí chữ lấy từ lớp chữ OCR, còn chữ gốc trên ảnh `source` được tô nền rồi vẽ lại."""
    report: dict = {"pages": [], "skipped": [], "scanned": ocr is not None}
    tocs = find_toc_pages(ocr or source, pages, deskew=ocr is not None)
    translated = []
    for toc in tocs:
        if translate_page(toc, state, glossary, system_prompt):
            translated.append(toc)
        else:
            report["skipped"].append(toc.index + 1)
            progress_log(f"   trang {toc.index + 1}: không dịch được tên mục, giữ bản BabelDOC")
    if not translated:
        return report
    with pymupdf.open(str(source)) as src, pymupdf.open(str(ocr or source)) as text_doc:
        work = build_pages(src, translated, raster=ocr is not None)
        for path in outputs:
            with pymupdf.open(str(path)) as probe:
                if len(probe) != len(src) and not (".dual." in path.name and len(probe) == 2 * len(src)):  # BabelDOC chỉ giữ một phần trang: chưa biết ánh xạ trang, không đụng tới
                    progress_log(f"   {path.name}: số trang khác PDF gốc, bỏ qua bước mục lục")
                    continue
            if ".dual." in path.name:
                apply_to_dual(path, src, work, translated, text_doc)
            else:
                apply_to_mono(path, work, translated)
    report["pages"] = [t.index + 1 for t in translated]
    return report
