"""Đường dịch riêng cho trang chỉ có ảnh: Apple Vision (hoặc RapidOCR) đọc chữ, dịch từng khối, rồi vẽ lại chữ dịch lên ảnh đã xóa chữ.

  vision.py     chọn engine đọc chữ (Apple Vision chỉ macOS, hoặc rapid.py) và dựng PDF có lớp chữ ẩn cho lượt 0
  layout.py     gộp dòng thành khối, nhận dạng vật chứa và kiểu chữ (font, độ đậm, màu, cỡ, căn lề)
  translate.py  dịch khối qua lớp tiếng Việt hiện có (bảng thuật ngữ, nháp, soát, chốt chặn), có bộ nhớ đệm
  render.py     xóa chữ gốc, vẽ chữ dịch, kiểm sau khi vẽ, xuất PDF mono và song ngữ

Ngoài macOS, hoặc khi người dùng chọn `--image-mode babeldoc`, pipeline dùng đường cũ (OCRmyPDF với RapidOCR + BabelDOC).
Hàm ở đây là phần điều phối mà `pipeline.py` gọi; mỗi bước tự dùng được riêng (xem packages/core/tests/test_imagepage_*.py).
"""

import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from ..events import cancel_requested
from ..memory import source_key
from .layout import analyze, debug_dir_for
from .render import OverlayWriter
from .translate import PageTranslator
from .vision import BACKEND_NAMES, Line, image_backend, image_only_pages, is_document_page, ocr_available, page_image, read_page

IMAGE_MODES = ("auto", "overlay", "babeldoc")

__all__ = ["IMAGE_MODES", "detect_pages", "pages_spec", "read_lines", "translate_and_render", "ocr_available", "backend_name"]


def detect_pages(pdf: Path, selected: list[int], counts: list[int], mode: str) -> list[int]:
    """Các trang được chọn sẽ đi đường vẽ lại (rỗng khi chọn `babeldoc` hoặc máy không có engine đọc chữ nào ở chế độ `auto`)."""
    if mode == "babeldoc":
        return []
    if not ocr_available():
        if mode == "overlay":
            raise RuntimeError(
                "--image-mode overlay cần Apple Vision (macOS, pyobjc-framework-Vision) "
                "hoặc RapidOCR; dùng --image-mode babeldoc trên máy này"
            )
        return []
    chosen = set(selected)
    return [p for p in image_only_pages(pdf, counts) if p in chosen]


def backend_name() -> str:
    """Tên engine đọc chữ trang ảnh đang dùng, cho thông báo và nhật ký."""
    return BACKEND_NAMES.get(image_backend() or "", "không có engine")


def pages_spec(pages: list[int]) -> str:
    """Chỉ số trang (từ 0) → chuỗi `--pages` kiểu "1,3,5-8" của pdf2zh_next."""
    parts, start = [], 0
    while start < len(pages):
        end = start
        while end + 1 < len(pages) and pages[end + 1] == pages[end] + 1:
            end += 1
        parts.append(str(pages[start] + 1) if end == start else f"{pages[start] + 1}-{pages[end] + 1}")
        start = end + 1
    return ",".join(parts)


def read_lines(
    pdf: Path, pages: list[int], progress: Callable[[int, int], None] | None = None, languages: tuple[str, ...] = ("en-US",)
) -> tuple[dict[int, list[Line]], list[int]]:
    """Dòng chữ đọc được ở từng trang, và các trang là trang tài liệu dày chữ nhỏ (scan sách, bài báo).

    `languages`: ngôn ngữ nhận diện theo ngôn ngữ nguồn (`source_lang.vision_languages`). Chỉ giữ chữ và khung, không giữ ảnh, để bộ nhớ
    không phình theo số trang."""
    out: dict[int, list[Line]] = {}
    dense: list[int] = []
    for n, index in enumerate(pages, 1):
        if cancel_requested.is_set():
            raise KeyboardInterrupt
        scan = read_page(pdf, index, languages)
        out[index] = scan.lines
        if is_document_page(scan):
            dense.append(index)
        if progress:
            progress(n, len(pages))
    return out, dense


def translate_and_render(  # noqa: PLR0913 - interface that the pipeline calls (positional and keyword)
    pdf: Path,
    pages: list[int],
    lines: dict[int, list[Line]],
    translator: PageTranslator,
    writer: OverlayWriter,
    total_pages: int,
    parallel: int = 4,
    out_dir: Path | None = None,
    progress: Callable[[int, int], None] | None = None,
) -> dict:
    """Với từng trang ảnh: dựng khối, dịch, rồi vẽ lên `writer`. Các trang trong một lượt dịch song song; chỉ vẽ ở luồng chính.

    Mỗi lượt giữ tối đa `parallel` trang (ảnh và vật chứa) trong bộ nhớ. Trả về {"warnings", "untranslated", "unchanged", "render_s",
    "pages"}."""
    debug = debug_dir_for(out_dir) if out_dir else None
    report: dict = {"warnings": [], "untranslated": [], "unchanged": [], "render_s": 0.0, "pages": {}, "blocks": []}

    def prepare(scan, index: int):
        """Dựng khối và dịch trong luồng phụ. Không đụng PyMuPDF hay pdfium (không an toàn đa luồng): ảnh trang nạp ở luồng chính."""
        layout = analyze(scan, debug)
        return scan, layout, translator.translate_page(index, total_pages, layout.blocks)

    done = 0
    step = max(1, parallel)
    pool = ThreadPoolExecutor(max_workers=step)
    try:
        for start in range(0, len(pages), step):
            chunk = pages[start : start + step]
            futures = []
            for i in chunk:
                scan = page_image(pdf, i)
                scan.lines = lines[i]
                futures.append(pool.submit(prepare, scan, i))
            for index, fut in zip(chunk, futures):
                scan, layout, result = fut.result()
                if cancel_requested.is_set():
                    raise KeyboardInterrupt
                t = time.monotonic()
                page_report = writer.render(scan, layout, result.outputs)
                report["render_s"] += time.monotonic() - t
                _add_page(report, index, scan, layout, result, page_report)
                done += 1
                if progress:
                    progress(done, len(pages))
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    report["render_s"] = round(report["render_s"], 1)
    return report


def _add_page(report: dict, index: int, scan, layout, result, page_report) -> None:
    """Cộng phần của một trang đã vẽ (cảnh báo, khối sót hay không đổi, khối cho bản đồ đoạn, số liệu trang) vào `report`."""
    report["warnings"] += page_report.warnings
    blocks = {b.id: b for b in layout.blocks}
    report["untranslated"] += [{"page": index + 1, "text": blocks[k].text} for k in result.missing]
    report["unchanged"] += [{"page": index + 1, "text": blocks[k].text} for k in result.unchanged]
    report["blocks"] += [  # cho bản đồ đoạn: khối đã dịch, chữ nguồn đúng như proxy nhận (`marked`)
        {
            "page": index,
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
    report["pages"][index + 1] = {
        "blocks": len(layout.blocks),
        "drawn": len(page_report.drawn),
        "min_scale": round(min((d.scale for d in page_report.drawn), default=1.0), 2),
        "cached": result.cached,
    }
