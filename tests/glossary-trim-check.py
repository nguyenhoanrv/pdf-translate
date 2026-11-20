"""Kiểm offline (không gọi LLM) phần chọn trang và cắt phần tham khảo của lượt 0.

Dùng:  uv run python tests/glossary-trim-check.py
Các ca dùng chuỗi dựng sẵn; hai bài mẫu BERT và Attention (thư mục samples/, không có trong git) được kiểm thêm nếu có.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
from pdf_translate.glossary import PAGE_SEP, REFERENCES_HEADING, chunks_of, flatten, page_texts, raw_page_texts, trim_references  # noqa: E402
from pdf_translate.pages import parse_pages  # noqa: E402

failures = 0


def check(name: str, ok: bool, detail: str = "") -> None:
    global failures
    failures += not ok
    print(f"  {'ok  ' if ok else 'LOI '}{name}{(' - ' + detail) if detail else ''}")


print("parse_pages")
check("1-2", parse_pages("1-2", 10) == [0, 1])
check("1,3,5-", parse_pages("1,3,5-", 7) == [0, 2, 4, 5, 6])
check("-3", parse_pages("-3", 10) == [0, 1, 2])
check("một số", parse_pages("4", 10) == [3])
check("ngoài tài liệu bị bỏ", parse_pages("8-12", 10) == [7, 8, 9])
check("không giới hạn", parse_pages(None, 10) is None and parse_pages("", 10) is None)

print("trim_references (chuỗi dựng sẵn)")
body = ["Intro text. " * 30 + "\nMore body.\n", "Method text. " * 30 + "\nResults here.\n"]
refs = ["References\n[1] A. Author. A paper. 2017.\n[2] B. Author. Another paper. 2018.\n"]
trimmed, removed = trim_references(body + refs)
check("bỏ trang tham khảo", len(trimmed) == 3 and "Author" not in " ".join(trimmed) and removed > 0)
check("giữ thân bài", "Results here" in trimmed[1])
mixed = [body[0] + "References\n[1] A. Author. 2017.\n", body[1]]
trimmed, removed = trim_references(mixed)
check("cắt từ giữa trang tới hết (không phụ lục), nhưng quá 30% thì không cắt", removed == 0 or "Method text" not in " ".join(trimmed))
appendix = body + ["References\n[1] A. Author. 2017.\n[2] B. Author. 2018.\n", "A Additional Details\nMore appendix words here.\n"]
trimmed, removed = trim_references(appendix)
check("giữ phụ lục sau tham khảo", "More appendix words" in " ".join(trimmed) and "A. Author" not in " ".join(trimmed))
inline = ["We discuss the References section later. " * 3 + "\nbody\n"]
check("chữ References giữa câu không bị coi là tiêu đề", trim_references(inline) == (inline, 0))
tiny = ["References\nonly refs\n"]
check("nếu phần bỏ quá 30% văn bản thì không cắt", trim_references(tiny) == (tiny, 0))

print("trên bài mẫu")
for name, pdf in (("BERT", "samples/bert/bert.pdf"), ("Attention", "samples/attention/attention-is-all-you-need.pdf")):
    path = ROOT / pdf
    if not path.is_file():
        print(f"  bỏ qua {name}: không có {pdf}")
        continue
    raw = raw_page_texts(path)
    before = len(" ".join(flatten(r) for r in raw))
    trimmed, removed = trim_references(raw)
    after = len(" ".join(flatten(r) for r in trimmed))
    print(f"  {name}: {len(raw)} trang, {before} ký tự trước, {after} sau, bỏ {removed}")
    check(f"{name} có cắt tham khảo", 0 < removed <= 0.3 * (before + len(raw)))
    joined = PAGE_SEP.join(raw)
    start = list(REFERENCES_HEADING.finditer(joined))[-1].start()
    sample = flatten(joined[start + removed - 80 : start + removed])  # đoạn cuối của phần đã bỏ (mục tham khảo cuối cùng)
    check(f"{name}: mục tham khảo cuối không còn trong văn bản rút", sample and sample not in " ".join(flatten(r) for r in trimmed))
    check(f"{name}: --pages 1-2 chỉ còn chữ của hai trang", len(chunks_of([flatten(trimmed[i]) for i in parse_pages("1-2", len(trimmed))])) <= 2 * 4)
    check(f"{name}: page_texts khớp với flatten(raw)", page_texts(path) == [flatten(r) for r in raw])

sys.exit(1 if failures else 0)
