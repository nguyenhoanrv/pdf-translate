"""Test the image-page route with a Japanese source: hidden text layer with a Japanese font, joining lines and words without spaces, short
labels, glossary terms matched as substrings.

  uv run pytest -q packages/core/tests/test_imagepage_japanese.py

No Apple Vision or OCR model needed (the text is already provided in the test cases).
"""

import numpy as np
import pymupdf
import pypdfium2 as pdfium

from pdf_translate import source_lang
from pdf_translate.imagepage import layout
from pdf_translate.imagepage.translate import build_request, relevant_terms
from pdf_translate.imagepage.vision import Line, Word, layer_font, reading_order, write_text_layer_pdf


def line(text: str, x0: float = 50, y0: float = 100, width: float | None = None) -> Line:
    width = width or 14.0 * len(text)
    box = (x0, y0, x0 + width, y0 + 16)
    return Line(text, 0.99, box, box, [Word(text, box)])


def test_text_layer(check, tmp_path):
    ja = "APIの設計と機械学習"
    src = tmp_path / "scan.pdf"
    doc = pymupdf.open()
    doc.new_page(width=400, height=300)
    doc.save(src)
    for lang, want in (("ja", ja), ("en", "API")):
        dst = tmp_path / f"layer-{lang}.pdf"
        write_text_layer_pdf(src, {0: [line(ja, width=260)]}, dst, lang)
        got = pdfium.PdfDocument(str(dst))[0].get_textpage().get_text_range().strip()
        if lang == "ja":
            check(got == want, f"ja: lớp chữ ẩn của '{ja}' đọc lại đúng chuỗi ({got!r})")
        else:
            check(
                want in got and "機" not in got,
                f"en: font NotoSans không có chữ Nhật nên chữ Nhật mất, đường tiếng Anh không đổi ({got!r})",
            )
    check(
        layer_font("en").name == "NotoSans-Regular.ttf" and layer_font("ja").name.startswith("GoNotoKurrent"),
        "font lớp chữ: en NotoSans, ja GoNotoKurrent (có kana và kanji)",
    )
    font = pymupdf.Font(fontfile=str(layer_font("ja")))
    check(all(font.has_glyph(ord(c)) for c in "設計機械学習のカタカナ"), "font ja có kana và kanji")


def test_joins(check):
    check(layout._join([line("テキスト生成"), line("AIの利活用")]) == "テキスト生成AIの利活用", "_join: dòng Nhật nối không dấu cách")
    check(
        layout._join([line("Hello wor-"), line("ld again"), line("next")]) == "Hello wor-ld again next",
        "_join: chữ Anh giữ một dấu cách; từ ngắt bằng gạch nối nối liền và giữ gạch",
    )
    words = [Word(t, (0, 0, 1, 1)) for t in ("テキスト生成", "AI", "の利活用", "Web", "API")]
    check(
        layout._mark_bold(words, [False, True, True, False, False]) == "テキスト生成<b>AIの利活用</b>Web API",
        "_mark_bold: thẻ đậm quanh từ Latin trong câu Nhật, không dấu cách thừa",
    )
    en = [Word(t, (0, 0, 1, 1)) for t in ("a", "b", "c", "d")]
    check(layout._mark_bold(en, [False, True, True, False]) == "a <b>b c</b> d", "_mark_bold: tiếng Anh như trước")
    check(
        layout._mark_bold(en, [True, True, False, False]) == "<b>a b</b> c d"
        and layout._mark_bold(en, [False, False, False, True]) == "a b c <b>d</b>",
        "_mark_bold: đậm ở đầu và cuối",
    )
    check(
        layout._short_label("目的とスコープ")
        and not layout._short_label("テキスト生成AIの利活用について社会的期待が高まる一方で")
        and layout._short_label("Run tests")
        and not layout._short_label("one two three four five"),
        "nhãn ngắn: chữ Nhật đếm theo ký tự, chữ Anh theo từ",
    )
    sub = layout._sub_line(
        type("S", (), {"to_pt": staticmethod(lambda b: b)})(), line("x"), [Word("API", (0, 0, 30, 16)), Word("の設計", (30, 0, 80, 16))]
    )
    check(sub.text == "APIの設計" and sub.bbox_px[0] == 0 and sub.bbox_px[2] == 80, "_sub_line: ghép từ không dấu cách")


def test_request_and_terms(check):
    check(
        relevant_terms([("機械学習", "học máy")], "機械学習の手法") == [("機械学習", "học máy")],
        "relevant_terms khớp 機械学習 trong 機械学習の手法",
    )
    blocks = [type("B", (), {"id": 0, "marked": "テキスト生成AI", "label": "title"})()]
    ja = build_request(blocks, [("テキスト生成AI", "AI tạo sinh")], [], "ja")
    en = build_request(blocks, [], [], "en")
    check(
        "Nhật" in ja and "Hepburn" in ja and "| テキスト生成AI | AI tạo sinh |" in ja,
        "build_request ja dùng prompt hệ thống tiếng Nhật và bảng thuật ngữ",
    )
    check("Hepburn" not in en and en == build_request(blocks, [], []), "build_request en không đổi")
    check(source_lang.vision_languages("ja") == ("ja-JP", "en-US"), "Vision nhận ja-JP và en-US")


def boxed(text: str, box: tuple[float, float, float, float]) -> Line:
    return Line(text, 0.99, box, box, [Word(text, box)])


def test_order_and_overlap(check):
    upper, lower = boxed("上の行", (1779, 1004, 2392, 1058)), boxed("下の行", (1779, 1047, 2299, 1105))
    check(
        [ln.text for ln in reading_order([lower, upper])] == ["上の行", "下の行"],
        "hai dòng sát nhau có khung chồng 11 px vẫn xếp trên rồi dưới",
    )
    left, right = boxed("左", (100, 500, 300, 540)), boxed("右", (400, 506, 600, 548))
    check([ln.text for ln in reading_order([right, left])] == ["左", "右"], "hai dòng cùng hàng xếp theo x")
    check(
        layout._overlap_clip(lower, [upper, lower]) == (1058, None) and layout._overlap_clip(upper, [upper, lower]) == (None, 1047),
        "dòng kề chồng khung: biết đáy dòng trên và đỉnh dòng dưới",
    )
    alpha = np.zeros((40, 30), np.float32)
    alpha[0:5, 5:25] = 1.0  # the tail of the glyphs of the line above reaches in
    alpha[12:36, 3:27] = 1.0  # the real glyphs
    cleaned = layout._drop_intruders(alpha, 8, 0)
    check(cleaned[:5].sum() == 0 and cleaned[12:36].sum() == alpha[12:36].sum(), "mực lấn vào ở mép khung bị bỏ, chữ thật giữ nguyên")
    only = np.zeros((40, 30), np.float32)
    only[0:20, 5:25] = 1.0
    check(layout._drop_intruders(only, 8, 0).sum() == only.sum(), "dải mực duy nhất không bao giờ bị bỏ")


def test_paragraph_grouping(check):
    def info(text: str, x0: float, x1: float, y: float) -> layout._Info:
        box = (x0, y, x1, y + 40)
        return layout._Info(
            boxed(text, box),
            (int(x0), int(y), int(x1), int(y + 40)),
            1,
            (0, 0, 0),
            (255, 255, 255),
            {("sans", False): (1.0, 40.0, 1.0, y + 32.0)},
            [None],
            False,
        )

    first, mid, last = (
        info("日本語の段落の最初の行です", 268, 1409, 367),
        info("二行目は左端から始まる", 238, 1426, 418),
        info("最後の短い行。", 238, 900, 469),
    )
    check(layout._compatible([first], None, mid)[0] is True, "dòng đầu thụt lề, dòng sau thụt ra: cùng đoạn")
    group = [first, mid]
    check(layout._compatible(group, "right", last)[0] is True, "dòng cuối ngắn sát lề thân: vẫn cùng đoạn")
    new_para = info("次の段落の最初の行です", 268, 1409, 520)
    check(layout._compatible([first, mid, last], "right", new_para)[0] is False, "sau dòng cuối ngắn là đoạn mới")
    check(
        layout._compatible(group, "right", info("次の段落の最初の行です", 268, 1409, 469))[0] is False, "dòng thụt lề giữa đoạn là đoạn mới"
    )
    en_first, en_second = info("First line of an indented paragraph", 268, 1409, 367), info("short second", 238, 700, 418)
    ja_first, ja_second = info("日本語の段落の最初の行です", 268, 1409, 367), info("短い二行目", 238, 700, 418)
    check(
        layout._compatible([en_first], None, en_second)[0] is False and layout._compatible([ja_first], None, ja_second)[0] is True,
        "cùng bố cục: chữ Latin vẫn tách đoạn như trước, chữ Nhật thì gộp",
    )
