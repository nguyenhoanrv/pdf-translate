"""Kiểm đường riêng cho trang mục lục (src/pdf_translate/tocpage) bằng PDF tự dựng, không gọi LLM thật.

  uv run python tests/toc-page-check.py [pdf-that] [--pages 7]

Kịch bản trên PDF tự dựng: mục lục số trang liền sau tên (như sách mẫu), mục lục số trang canh lề phải, mục lục có tên
xuống dòng. Mỗi kịch bản phải: nhận ra là mục lục, dựng lại với tên tiếng Việt dài hơn mà số mục không đổi, số trang không
đè lên tên, mọi chữ nằm trong trang; sau đó thay vào PDF mono và song ngữ giả. Trang văn xuôi và trang bảng số liệu không
được nhận nhầm. Nếu có `pdf-that`, in thêm các trang được nhận ra (và kiểm các trang chỉ định bằng --pages).
"""
import argparse
import json
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
from pdf_translate.tocpage import find_toc_pages  # noqa: E402
from pdf_translate.tocpage.detect import parse_page  # noqa: E402
from pdf_translate.tocpage.render import apply_to_dual, apply_to_mono, build_pages  # noqa: E402
from pdf_translate.tocpage.translate import translate_page  # noqa: E402

FAILURES: list[str] = []


def check(ok: bool, what: str) -> None:
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        FAILURES.append(what)


LEADER_KINDS = ('leaders', 'leadersame', 'vdots', 'vdash')
CHAPTERS = [("1", "Introduction", "1"), ("1.1", "A History", "2"), ("1.2", "Optimization Process", "4"), ("1.3", "Mathematical Formulation", "5"),
            ("1.4", "Applications", "7"), ("1.5", "Minima", "10"), ("1.6", "Optimality Conditions", "10"), ("1.7", "Overview", "14"),
            ("2", "Derivatives and Gradients", "23"), ("2.1", "Derivatives", "23"), ("2.2", "Derivatives in Multiple Dimensions", "25")]
VI = {"Introduction": "Giới thiệu", "A History": "Lịch sử hình thành và phát triển", "Optimization Process": "Quy trình tối ưu hóa",
      "Mathematical Formulation": "Biểu diễn toán học của bài toán", "Applications": "Các ứng dụng thực tế", "Minima": "Các điểm cực tiểu",
      "Optimality Conditions": "Các điều kiện tối ưu", "Overview": "Tổng quan chung", "Derivatives and Gradients": "Đạo hàm và Gradient",
      "Derivatives": "Đạo hàm", "Derivatives in Multiple Dimensions": "Đạo hàm trong không gian nhiều chiều", "Contents": "Mục lục",
      "Wrapped: a very long entry title that does not fit on a single line of the contents page": "Mục có tên rất dài, không thể nằm gọn trên một dòng của trang mục lục, nên phải xuống dòng",
      "Short": "Ngắn", "contents": "nội dung"}


def build_source(kind: str) -> pymupdf.Document:
    doc = pymupdf.open()
    page = doc.new_page(width=576, height=648)
    page.insert_text((60, 100), "Contents", fontname="tiit", fontsize=20)
    page.insert_text((60, 40), "x", fontname="tiro", fontsize=8)  # chữ đầu trang: số trang x + "contents"
    page.insert_text((75, 40), "contents", fontname="tiro", fontsize=8)
    y = 435 if kind == "bottom" else 160  # bottom: mục cuối trang nằm sát lề dưới, không được tính là chữ cuối trang
    entries = list(CHAPTERS)
    if kind == "wrapped":
        entries.insert(3, ("1.9", "Wrapped: a very long entry title that does not fit on a single line of the contents page", "6"))
    for num, title, pg in entries:
        sub = "." in num
        size = 9 if sub else 10
        x_num, x_title = (80 if sub else 60), (115 if sub else 78)
        if kind == "merged" and not sub:  # số chương sát tên chương: một ô chữ "1 Introduction"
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
            if kind == "leadersame":  # chấm dính cùng đoạn chữ với tên mục
                page.insert_text((x_title, y), title + " " + dots, fontname=font, fontsize=size)
            elif kind == "vdots":  # chấm dẫn là nhiều chấm tròn vẽ bằng hình
                shape = page.new_shape()
                x = start + 1
                while x < stop:
                    shape.draw_circle((x, y - 1.2), 0.7)
                    x += 3.2
                shape.finish(fill=(0, 0, 0), color=None)
                shape.commit()
            elif kind == "vdash":  # chấm dẫn là một nét đứt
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


def build_prose() -> pymupdf.Document:
    doc = pymupdf.open()
    page = doc.new_page(width=576, height=648)
    text = "Gradient descent updates the parameters step by step. " * 90
    page.insert_textbox(pymupdf.Rect(60, 80, 516, 600), text, fontname="tiro", fontsize=10)
    return doc


def build_table() -> pymupdf.Document:
    doc = pymupdf.open()
    page = doc.new_page(width=576, height=648)
    y = 100
    for name, a in [("Alpha method", "93"), ("Beta method", "12"), ("Gamma method", "57"), ("Delta method", "8"), ("Epsilon method", "71"), ("Zeta method", "40"), ("Eta method", "3")]:
        page.insert_text((60, y), name, fontname="tiro", fontsize=10)
        page.insert_text((200, y), a, fontname="tiro", fontsize=10)
        y += 15
    return doc


def fake_state():
    def complete(messages, **_):
        request = messages[0]["content"]
        items = json.loads(request.split("## Here is the input:", 1)[1])
        return json.dumps([{"id": it["id"], "output": VI.get(it["input"], it["input"])} for it in items], ensure_ascii=False), {}
    return SimpleNamespace(llm=SimpleNamespace(complete=complete), review=False)


def words(page) -> list[tuple]:
    return page.get_text("words")


def check_scenario(kind: str) -> None:
    print(f"kịch bản: {kind}")
    src = build_source(kind)
    toc = parse_page(src[0], 0)
    check(toc is not None, "nhận ra là trang mục lục")
    if toc is None:
        return
    check(len(toc.entries) == len(CHAPTERS) + (1 if kind == "wrapped" else 0), f"đủ {len(toc.entries)} mục")
    check({h.title for h in toc.headings} == {"Contents", "contents"}, "tiêu đề Contents và chữ đầu trang tách riêng")
    check(toc.aligned == (kind == "aligned" or kind in LEADER_KINDS), f"kiểu số trang aligned={toc.aligned}")
    if kind in LEADER_KINDS:
        check(all(e.leader for e in toc.entries) and not any("." * 3 in e.title or ". ." in e.title for e in toc.entries), "mọi mục có chấm dẫn tách khỏi tên mục")
    if kind == "wrapped":
        check(any(len(e.lines) == 2 for e in toc.entries), "mục xuống dòng được ghép thành một mục hai dòng")
    check(translate_page(toc, fake_state(), None, "SYSTEM"), "dịch tên mục qua request JSON")
    check(toc.texts.get("h0") == "Mục lục", "tiêu đề dịch đúng")
    if kind == "merged":
        check(toc.texts.get("e0") == "1 Giới thiệu", "số chương dính trong ô tên được giữ lại sau khi dịch")
    work = build_pages(src, [toc])
    page = work[0]
    ws = words(page)
    check(all(0 <= w[0] and w[2] <= page.rect.width and 0 <= w[1] and w[3] <= page.rect.height for w in ws), "mọi chữ nằm trong trang")
    check(not any(a is not b and abs(a[1] - b[1]) < 3 and a[0] < b[2] - 0.5 and b[0] < a[2] - 0.5 for a in ws for b in ws), "không có hai từ đè lên nhau")
    text = page.get_text()
    check("Giới thiệu" in text and "Introduction" not in text, "tên mục đã là tiếng Việt, không còn tiếng Anh")
    for e in toc.entries:  # số mục giữ nguyên chỗ, số trang đứng sau tên và không đè lên tên
        if e.number is not None:
            hit = [w for w in ws if abs(w[0] - e.number.x0) < 0.6 and abs(w[3] - e.number.y1) < 3 and w[4] == e.number.text.strip()]
            if not hit:
                check(False, f"số mục {e.number.text} giữ nguyên chỗ")
                return
    check(True, "số mục giữ nguyên chỗ")
    pages_ok = True
    for e in toc.entries:
        near = [w for w in ws if w[4] == e.page.text.strip() and w[1] - 3 < e.lines[-1].y1 + 14 and w[3] > e.lines[0].y0 - 4]
        pages_ok &= bool(near)
    check(pages_ok, "mỗi số trang vẫn nằm cạnh mục của nó")
    if kind in LEADER_KINDS:
        text_now = page.get_text()
        dots = [d["rect"] for d in page.get_drawings() if d.get("fill") is not None and d.get("items")]
        check(len(dots) == len(toc.entries) and ". ." not in text_now, "mỗi mục có một hàng chấm tròn vẽ lại, không còn chữ chấm")
        check(not any(d.get("dashes") not in (None, "", "[] 0") for d in page.get_drawings()), "không còn nét đứt gốc")
        ok = True
        for e in toc.entries:
            title_end = max((w[2] for w in ws if abs(w[3] - e.lines[0].y1) < 3 and w[0] > e.lines[0].x0 - 1 and w[2] < 495 and w[4] != e.page.text.strip()), default=0)
            row_dots = [r for r in dots if e.page.y0 - 1 < r.y1 < e.page.y1 + 1]
            page_x0 = min((w[0] for w in ws if w[4] == e.page.text.strip() and w[0] > 300 and abs(w[3] - e.page.y1) < 3), default=1e9)
            ok &= bool(row_dots) and min(r.x0 for r in row_dots) > title_end - 0.5 and max(r.x1 for r in row_dots) < page_x0 + 0.5
        check(ok, "chấm dẫn nằm giữa tên mục và số trang trên mọi dòng")
    if kind in ("aligned",) + LEADER_KINDS:
        rights = {round(w[2]) for e in toc.entries for w in ws if w[4] == e.page.text.strip() and abs(w[3] - e.page.y1) < 40}
        check(any(abs(r - 500) <= 1 for r in rights), "số trang vẫn canh lề phải")
    with tempfile.TemporaryDirectory() as tmp:
        mono, dual = Path(tmp, "x.vi.mono.pdf"), Path(tmp, "x.vi.dual.pdf")
        for i in range(3):  # PDF kết quả giả: 3 trang, trang 1 là trang mục lục (với song ngữ rộng gấp đôi)
            pass
        base = pymupdf.open()
        for _ in range(3):
            base.new_page(width=576, height=648).insert_text((60, 100), "English body", fontname="tiro", fontsize=10)
        base.save(str(mono))
        wide = pymupdf.open()
        for _ in range(3):
            wide.new_page(width=1152, height=648).insert_text((60, 100), "English body", fontname="tiro", fontsize=10)
        wide.save(str(dual))
        three = pymupdf.open()
        three.insert_pdf(src)
        three.new_page(width=576, height=648)
        three.new_page(width=576, height=648)
        apply_to_mono(mono, work, [toc])
        apply_to_dual(dual, three, work, [toc])
        m, d = pymupdf.open(str(mono)), pymupdf.open(str(dual))
        check(len(m) == 3 and "Giới thiệu" in m[0].get_text() and "English body" in m[1].get_text(), "mono: thay đúng trang mục lục, giữ các trang khác")
        left, right = d[0].get_text(clip=pymupdf.Rect(0, 0, 576, 648)), d[0].get_text(clip=pymupdf.Rect(576, 0, 1152, 648))
        check(len(d) == 3 and d[0].rect.width == 1152 and "Introduction" in left and "Giới thiệu" in right and "English body" in d[1].get_text(), "song ngữ: trái gốc, phải tiếng Việt")
    out = ROOT / "tests" / ".toc-out"
    if "--keep" in sys.argv:
        out.mkdir(exist_ok=True)
        page.get_pixmap(dpi=100).save(str(out / f"{kind}.png"))


def check_overflow() -> None:
    print("tên mục dài quá chỗ trống")
    src = build_source("aligned")
    toc = parse_page(src[0], 0)
    translate_page(toc, fake_state(), None, "SYSTEM")
    key = next(k for k, t in toc.keyed() if t == "Applications")
    toc.texts[key] = "Các ứng dụng " + "rất dài " * 40  # không thể vừa dù thu nhỏ 68%
    page = build_pages(src, [toc])[0]
    text = page.get_text()
    ws = page.get_text("words")
    check("Applications" in text and "Giới thiệu" in text, "mục quá dài giữ nguyên tiếng Anh, các mục khác vẫn được dịch")
    check(not any(a is not b and abs(a[1] - b[1]) < 3 and a[0] < b[2] - 0.5 and b[0] < a[2] - 0.5 for a in ws for b in ws), "không có hai từ đè lên nhau")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf", nargs="?", type=Path, help="PDF thật để in danh sách trang mục lục được nhận ra")
    ap.add_argument("--pages", help="các trang (từ 1, cách nhau bằng dấu phẩy) phải được nhận ra trong pdf thật")
    ap.add_argument("--keep", action="store_true", help="lưu ảnh các trang đã vẽ lại vào tests/.toc-out")
    args = ap.parse_args()
    for kind in ("ragged", "aligned", "wrapped", "merged", "bottom", "leaders", "leadersame", "vdots", "vdash"):
        check_scenario(kind)
    check_overflow()
    print("trang không phải mục lục")
    check(parse_page(build_prose()[0], 0) is None, "trang văn xuôi không bị nhận nhầm")
    check(parse_page(build_table()[0], 0) is None, "trang bảng số liệu không bị nhận nhầm")
    if args.pdf:
        hits = [t.index + 1 for t in find_toc_pages(args.pdf)]
        print(f"{args.pdf.name}: trang mục lục nhận ra = {hits}")
        if args.pages:
            want = [int(p) for p in args.pages.split(",")]
            check(all(p in hits for p in want), f"các trang {want} có trong danh sách nhận ra")
    print("ĐẠT" if not FAILURES else f"{len(FAILURES)} lỗi")
    return 1 if FAILURES else 0


if __name__ == "__main__":
    sys.exit(main())
