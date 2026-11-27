"""Đếm số lần thuật ngữ của bảng viết tay được áp: với mỗi đoạn có thuật ngữ (nguồn đã bỏ dấu cách lạc), bản dịch có chứa bản dịch đích không.

Dùng: uv run python spike/tieng-nhat/term-check.py <thư mục kết quả>... (cần glossary-<tên pdf>.csv cạnh script)
"""
import json
import sys
from pathlib import Path

import regex

CJK = r"\p{Han}\p{Hiragana}\p{Katakana}ー　-〿＀-￯"
STRAY = regex.compile(rf"(?<=[{CJK}])[ \t]+(?=[{CJK}])")

for arg in sys.argv[1:]:
    out = Path(arg)
    stem = "-".join(out.name.split("-")[:2])
    rows = [line.split(",") for line in (Path(__file__).with_name(f"glossary-{stem}.csv")).read_text(encoding="utf-8").splitlines()[1:]]
    terms = {r[0]: r[1] for r in rows}
    paragraphs = json.loads((out / "paragraphs.json").read_text(encoding="utf-8"))["paragraphs"]
    total = applied = 0
    misses = []
    for p in paragraphs:
        src = STRAY.sub("", p["src_text"])
        for s, t in terms.items():
            if s in src and s != t:
                total += 1
                if t.lower() in p["dst_text"].lower():
                    applied += 1
                else:
                    misses.append((s, t, p["dst_text"][:60]))
    print(f"{out.name}: thuật ngữ áp {applied}/{total}", misses[:3])
