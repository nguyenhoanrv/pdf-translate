"""Contents-page PDFs shared by the TOC test and the golden fixtures (`build_source(kind)`).

Kinds: "ragged" (page number right after the title, as in the sample book), "aligned" (right-aligned page numbers),
"wrapped" (an entry title wraps to a second line), "merged" (chapter number inside the title cell), "bottom" (last entry
near the bottom margin), and the dot-leader kinds of `LEADER_KINDS`. `CHAPTERS` are the entries and `VI` the fake
Vietnamese translations of every title. tools/golden/fixtures/toc.pdf is `build_source("ragged")`
(tools/golden/make-fixtures.py), use it when the "ragged" page is enough.
"""

from __future__ import annotations

import pymupdf

LEADER_KINDS = ("leaders", "leadersame", "vdots", "vdash")
CHAPTERS = [
    ("1", "Introduction", "1"),
    ("1.1", "A History", "2"),
    ("1.2", "Optimization Process", "4"),
    ("1.3", "Mathematical Formulation", "5"),
    ("1.4", "Applications", "7"),
    ("1.5", "Minima", "10"),
    ("1.6", "Optimality Conditions", "10"),
    ("1.7", "Overview", "14"),
    ("2", "Derivatives and Gradients", "23"),
    ("2.1", "Derivatives", "23"),
    ("2.2", "Derivatives in Multiple Dimensions", "25"),
]
VI = {
    "Introduction": "Giới thiệu",
    "A History": "Lịch sử hình thành và phát triển",
    "Optimization Process": "Quy trình tối ưu hóa",
    "Mathematical Formulation": "Biểu diễn toán học của bài toán",
    "Applications": "Các ứng dụng thực tế",
    "Minima": "Các điểm cực tiểu",
    "Optimality Conditions": "Các điều kiện tối ưu",
    "Overview": "Tổng quan chung",
    "Derivatives and Gradients": "Đạo hàm và Gradient",
    "Derivatives": "Đạo hàm",
    "Derivatives in Multiple Dimensions": "Đạo hàm trong không gian nhiều chiều",
    "Contents": "Mục lục",
    "Wrapped: a very long entry title that does not fit on a single line of the contents page": (
        "Mục có tên rất dài, không thể nằm gọn trên một dòng của trang mục lục, nên phải xuống dòng"
    ),
    "Short": "Ngắn",
    "contents": "nội dung",
}


def build_source(kind: str) -> pymupdf.Document:
    doc = pymupdf.open()
    page = doc.new_page(width=576, height=648)
    page.insert_text((60, 100), "Contents", fontname="tiit", fontsize=20)
    page.insert_text((60, 40), "x", fontname="tiro", fontsize=8)  # page header: page number x + "contents"
    page.insert_text((75, 40), "contents", fontname="tiro", fontsize=8)
    y = 435 if kind == "bottom" else 160  # bottom: last entry sits at the bottom margin, must not count as footer text
    entries = list(CHAPTERS)
    if kind == "wrapped":
        entries.insert(3, ("1.9", "Wrapped: a very long entry title that does not fit on a single line of the contents page", "6"))
    for num, title, pg in entries:
        sub = "." in num
        size = 9 if sub else 10
        x_num, x_title = (80 if sub else 60), (115 if sub else 78)
        if kind == "merged" and not sub:  # chapter number next to the chapter title: one text span "1 Introduction"
            x_title = x_num + pymupdf.get_text_length(num, fontname="tiro", fontsize=size) + 3
        font = "tiro" if sub else "tiit"
        if not (kind == "merged" and not sub):
            page.insert_text((x_num, y), num, fontname="tiro", fontsize=size)
        width = pymupdf.get_text_length(title, fontname=font, fontsize=size)
        if not (kind == "wrapped" and title.startswith("Wrapped")) and kind != "leadersame":
            page.insert_text((x_title, y), f"{num} {title}" if kind == "merged" and not sub else title, fontname=font, fontsize=size)
        if kind == "wrapped" and title.startswith("Wrapped"):
            first, second = "Wrapped: a very long entry title that does not", "fit on a single line of the contents page"
            page.insert_text((x_title, y), first, fontname=font, fontsize=size)
            y += 11
            page.insert_text((x_title, y), second, fontname=font, fontsize=size)
            width = pymupdf.get_text_length(second, fontname=font, fontsize=size)
        if kind in LEADER_KINDS:
            pw = pymupdf.get_text_length(pg, fontname="tiro", fontsize=size)
            start, stop = x_title + width + 6, 500 - pw - 6
            pitch = pymupdf.get_text_length(". ", fontname="tiro", fontsize=size)
            dots = ". " * int((stop - start) / pitch)
            if kind == "leadersame":  # dots in the same text span as the entry title
                page.insert_text((x_title, y), title + " " + dots, fontname=font, fontsize=size)
            elif kind == "vdots":  # the leader is many round dots drawn as shapes
                shape = page.new_shape()
                x = start + 1
                while x < stop:
                    shape.draw_circle((x, y - 1.2), 0.7)
                    x += 3.2
                shape.finish(fill=(0, 0, 0), color=None)
                shape.commit()
            elif kind == "vdash":  # the leader is one dashed line
                shape = page.new_shape()
                shape.draw_line((start, y - 1.2), (stop, y - 1.2))
                shape.finish(color=(0, 0, 0), width=1.4, dashes="[0.1 3.3] 0", lineCap=1)
                shape.commit()
            else:
                page.insert_text((start, y), dots, fontname="tiro", fontsize=size)
            page.insert_text((500 - pw, y), pg, fontname="tiro", fontsize=size)
        elif kind == "aligned":
            pw = pymupdf.get_text_length(pg, fontname="tiro", fontsize=size)
            page.insert_text((500 - pw, y), pg, fontname="tiro", fontsize=size)
        else:
            page.insert_text((x_title + width + 18, y), pg, fontname="tiro", fontsize=size)
        y += 15
    return doc
