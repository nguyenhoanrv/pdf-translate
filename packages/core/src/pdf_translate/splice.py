"""Splice the pages of a partial translation run into the PDF of the whole book (mono or bilingual).

A run with `--pages` produces a PDF with every page of the original; pages that were not selected stay in English. Splicing takes
the translated pages of the new file and puts them into the book's file while keeping the book's page objects: only `/Contents`,
`/Resources` and the page size are replaced. That way the PDF outline and link destinations, which point at page objects, are left
untouched. "Delete the page, then insert a page" (as in `tocpage/render.py`) makes PyMuPDF drop outline entries and links that
point at the deleted page; see plans/reports/spike-261123-ghep-trang.md.

BabelDOC writes bilingual output in two layouts: one double-width page (each original page maps to one page), or two interleaved
pages (original page then translated page, so page i maps to pages 2i and 2i+1). Either layout is recognised from the ratio of
the file's page count to `total`.
"""

from pathlib import Path

import pikepdf


def _page_slots(n_pages: int, total: int, index: int) -> list[int]:
    """The page positions in the file that correspond to original page `index`."""
    factor = n_pages // total
    return [index] if factor <= 1 else [index * factor + k for k in range(factor)]


def splice_pages(base: Path, new: Path, pages: list[int], total: int, out: Path) -> None:
    """Write `out` = `base` with the original pages `pages` (0-based) taken from `new`. `base` and `new` are both mono or both bilingual.

    On error (the two files' page counts do not match, a corrupt file) nothing is written to `out`."""
    with pikepdf.open(str(base)) as book, pikepdf.open(str(new)) as fresh:
        if len(book.pages) != len(fresh.pages) or len(book.pages) % total or not 1 <= len(book.pages) // total <= 2:
            raise ValueError(f"số trang không khớp: cuốn sách {len(book.pages)}, bản mới {len(fresh.pages)}, bản gốc {total}")

        def indirect(obj: pikepdf.Object) -> pikepdf.Object:
            return obj if obj.is_indirect else fresh.make_indirect(obj)  # copy_foreign only accepts indirect objects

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
                # The old page's links point at the old text: drop them; the new page brings its own annotations (BabelDOC keeps very few)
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
    """Merge the font subsets that each run embeds separately and drop orphaned objects. Without this step the file grows by about
    0.45 MB per chapter; with it the file is smaller than the original (measured on optimization.pdf, text and drawings identical).
    On an unusual-font error the unmerged file is kept."""
    import pymupdf

    with pymupdf.open(str(src)) as doc:
        try:
            doc.subset_fonts()
        except Exception:  # noqa: BLE001 - no fonttools or an unusual font: accept a larger file
            pass
        doc.save(str(dst), garbage=4, deflate=True)
