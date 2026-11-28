"""Ghép trang của một lần dịch con vào PDF của cả cuốn sách (mono hoặc song ngữ).

Một lần dịch với `--pages` cho ra PDF đủ số trang của bản gốc; trang không chọn giữ tiếng Anh. Ghép lấy các trang đã dịch của
file mới đặt vào file của cuốn sách, giữ nguyên các đối tượng trang của cuốn sách: chỉ thay `/Contents`, `/Resources` và kích thước
trang. Nhờ vậy mục lục PDF và các điểm đích (destination) của link, vốn trỏ vào đối tượng trang, không bị đụng tới. Cách "xóa trang
rồi chèn trang" (như `tocpage/render.py`) làm PyMuPDF xóa mục lục và link trỏ tới trang bị xóa; xem
plans/reports/spike-261123-ghep-trang.md.

Song ngữ của BabelDOC có hai kiểu: một trang rộng gấp đôi (mỗi trang gốc ứng với một trang), hoặc hai trang xen kẽ (trang gốc rồi
trang dịch, nên trang thứ i ứng với hai trang 2i và 2i+1). Kiểu nào cũng nhận ra từ tỉ lệ số trang của file với `total`.
"""

from pathlib import Path

import pikepdf


def _page_slots(n_pages: int, total: int, index: int) -> list[int]:
    """Các vị trí trang trong file ứng với trang gốc `index`."""
    factor = n_pages // total
    return [index] if factor <= 1 else [index * factor + k for k in range(factor)]


def splice_pages(base: Path, new: Path, pages: list[int], total: int, out: Path) -> None:
    """Ghi `out` = `base` với các trang gốc `pages` (chỉ số từ 0) lấy từ `new`. `base` và `new` cùng là mono hoặc cùng là song ngữ.

    Lỗi (số trang hai file không khớp, file hỏng) thì không ghi gì vào `out`."""
    with pikepdf.open(str(base)) as book, pikepdf.open(str(new)) as fresh:
        if len(book.pages) != len(fresh.pages) or len(book.pages) % total or not 1 <= len(book.pages) // total <= 2:
            raise ValueError(f"số trang không khớp: cuốn sách {len(book.pages)}, bản mới {len(fresh.pages)}, bản gốc {total}")

        def indirect(obj: pikepdf.Object) -> pikepdf.Object:
            return obj if obj.is_indirect else fresh.make_indirect(obj)  # copy_foreign chỉ nhận đối tượng gián tiếp

        for index in pages:
            if not 0 <= index < total:
                raise ValueError(f"trang {index + 1} ngoài tài liệu ({total} trang)")
            for slot in _page_slots(len(book.pages), total, index):
                dst, src = book.pages[slot], fresh.pages[slot]
                dst.obj["/Contents"] = book.copy_foreign(indirect(src.obj["/Contents"]))
                dst.obj["/Resources"] = book.copy_foreign(indirect(src.obj["/Resources"] if "/Resources" in src.obj else src.resources))
                for key in ("/MediaBox", "/CropBox"):
                    if key in src.obj:
                        dst.obj[key] = pikepdf.Array([float(v) for v in src.obj[key]])
                    elif key in dst.obj:
                        del dst.obj[key]
                if "/Rotate" in src.obj:
                    dst.obj["/Rotate"] = int(src.obj["/Rotate"])
                elif "/Rotate" in dst.obj:
                    del dst.obj["/Rotate"]
                # Link của trang cũ trỏ vào chữ cũ: bỏ; trang mới mang annotation của chính nó (BabelDOC giữ rất ít)
                if "/Annots" in dst.obj:
                    del dst.obj["/Annots"]
                if "/Annots" in src.obj:
                    dst.obj["/Annots"] = book.copy_foreign(indirect(src.obj["/Annots"]))
        book.remove_unreferenced_resources()
        tmp = out.with_name(out.name + ".tmp")
        packed = out.with_name(out.name + ".packed")
        try:
            book.save(str(tmp), compress_streams=True, object_stream_mode=pikepdf.ObjectStreamMode.generate)
            _compact(tmp, packed)
            packed.replace(out)
        finally:
            tmp.unlink(missing_ok=True)
            packed.unlink(missing_ok=True)


def _compact(src: Path, dst: Path) -> None:
    """Gộp các tập con font mà mỗi lần dịch nhúng riêng và bỏ đối tượng mồ côi. Không có bước này file lớn thêm khoảng 0,45 MB mỗi chương;
    có nó file nhỏ hơn cả bản gốc (đo trên optimization.pdf, chữ và hình vẽ giống hệt). Lỗi font lạ thì giữ bản chưa gộp."""
    import pymupdf

    with pymupdf.open(str(src)) as doc:
        try:
            doc.subset_fonts()
        except Exception:  # noqa: BLE001 - không có fonttools hoặc font lạ: chấp nhận file lớn hơn
            pass
        doc.save(str(dst), garbage=4, deflate=True)
