"""Offline test (no LLM calls) of the page selection and reference-section trimming of pass 0.

Usage:  uv run pytest -q packages/core/tests/test_glossary_trim.py
The cases use prebuilt strings; the BERT and Attention sample papers (directory samples/, not in git) are also checked when present
(marker `samples`).
"""

import pytest

from pdf_translate.glossary import PAGE_SEP, REFERENCES_HEADING, chunks_of, flatten, page_texts, raw_page_texts, trim_references
from pdf_translate.pages import parse_pages


def test_parse_pages(check):
    print("parse_pages")
    check(parse_pages("1-2", 10) == [0, 1], "1-2")
    check(parse_pages("1,3,5-", 7) == [0, 2, 4, 5, 6], "1,3,5-")
    check(parse_pages("-3", 10) == [0, 1, 2], "-3")
    check(parse_pages("4", 10) == [3], "một số")
    check(parse_pages("8-12", 10) == [7, 8, 9], "ngoài tài liệu bị bỏ")
    check(parse_pages(None, 10) is None and parse_pages("", 10) is None, "không giới hạn")


def test_trim_references_strings(check):
    print("trim_references (chuỗi dựng sẵn)")
    body = ["Intro text. " * 30 + "\nMore body.\n", "Method text. " * 30 + "\nResults here.\n"]
    refs = ["References\n[1] A. Author. A paper. 2017.\n[2] B. Author. Another paper. 2018.\n"]
    trimmed, removed = trim_references(body + refs)
    check(len(trimmed) == 3 and "Author" not in " ".join(trimmed) and removed > 0, "bỏ trang tham khảo")
    check("Results here" in trimmed[1], "giữ thân bài")
    mixed = [body[0] + "References\n[1] A. Author. 2017.\n", body[1]]
    trimmed, removed = trim_references(mixed)
    check(removed == 0 or "Method text" not in " ".join(trimmed), "cắt từ giữa trang tới hết (không phụ lục), nhưng quá 30% thì không cắt")
    appendix = body + ["References\n[1] A. Author. 2017.\n[2] B. Author. 2018.\n", "A Additional Details\nMore appendix words here.\n"]
    trimmed, removed = trim_references(appendix)
    check("More appendix words" in " ".join(trimmed) and "A. Author" not in " ".join(trimmed), "giữ phụ lục sau tham khảo")
    inline = ["We discuss the References section later. " * 3 + "\nbody\n"]
    check(trim_references(inline) == (inline, 0), "chữ References giữa câu không bị coi là tiêu đề")
    tiny = ["References\nonly refs\n"]
    check(trim_references(tiny) == (tiny, 0), "nếu phần bỏ quá 30% văn bản thì không cắt")


@pytest.mark.samples
@pytest.mark.parametrize(("name", "pdf"), [("BERT", "bert/bert.pdf"), ("Attention", "attention/attention-is-all-you-need.pdf")])
def test_trim_on_sample(check, sample, name, pdf):
    print("trên bài mẫu")
    path = sample(pdf)
    raw = raw_page_texts(path)
    before = len(" ".join(flatten(r) for r in raw))
    trimmed, removed = trim_references(raw)
    after = len(" ".join(flatten(r) for r in trimmed))
    print(f"  {name}: {len(raw)} trang, {before} ký tự trước, {after} sau, bỏ {removed}")
    check(0 < removed <= 0.3 * (before + len(raw)), f"{name} có cắt tham khảo")
    joined = PAGE_SEP.join(raw)
    start = list(REFERENCES_HEADING.finditer(joined))[-1].start()
    last = flatten(joined[start + removed - 80 : start + removed])  # the last part of what was removed (the final reference entry)
    check(last and last not in " ".join(flatten(r) for r in trimmed), f"{name}: mục tham khảo cuối không còn trong văn bản rút")
    check(
        len(chunks_of([flatten(trimmed[i]) for i in parse_pages("1-2", len(trimmed))])) <= 2 * 4,
        f"{name}: --pages 1-2 chỉ còn chữ của hai trang",
    )
    check(page_texts(path) == [flatten(r) for r in raw], f"{name}: page_texts khớp với flatten(raw)")
