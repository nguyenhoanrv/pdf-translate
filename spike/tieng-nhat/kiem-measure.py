"""Số đo của phase 7 trên thư mục kết quả của `pdf-translate translate` (không cần request thô).

Dùng: uv run python spike/tieng-nhat/kiem-measure.py <thư mục kết quả>...
Chữ Nhật còn sót: bỏ phần trong ngoặc và trong 「」 “” (câu trích), bỏ mục tham khảo (sau tiêu đề 文献/参考文献).
"""
import csv
import json
import random
import sys
from pathlib import Path

import regex

CJK = regex.compile(r"[\p{Han}\p{Hiragana}\p{Katakana}ー]")
STRIP = regex.compile(r"[（(][^）)]*[）)]|「[^」]*」|『[^』]*』|“[^”]*”")
STRAY = regex.compile(r"(?<=[\p{Han}\p{Hiragana}\p{Katakana}]) +(?=[\p{Han}\p{Hiragana}\p{Katakana}])")
HEADING = regex.compile(r"^(?:参\s*考\s*文\s*献|文\s*献)$")

for arg in sys.argv[1:]:
    d = Path(arg)
    res = json.loads((d / "result.json").read_text(encoding="utf-8"))
    paras = json.loads((d / "paragraphs.json").read_text(encoding="utf-8"))["paragraphs"]
    start = next((i for i, p in enumerate(paras) if HEADING.match(regex.sub(r"\s+", " ", p["src_text"]).strip())), None)
    body = paras if start is None else paras[:start]
    refs = [] if start is None else paras[start + 1:]
    left = [p for p in body if CJK.search(STRIP.sub("", p["dst_text"]))]
    refs_translated = [p for p in refs if len(p["src_text"]) > 40 and p["dst_text"].strip() != p["src_text"].strip() and not regex.search(r"[a-zA-Z]{4,}", p["src_text"])]
    review = [json.loads(l) for l in (d / "review.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()] if (d / "review.jsonl").is_file() else []
    items = sum(len(r.get("items", [])) for r in review if r.get("status") == "items")
    rejected = [r for r in review if r.get("status") == "rejected"]
    keys = {p["source_key"] for p in paras}
    gl = list(csv.DictReader(open(res["glossary"], encoding="utf-8")))
    cjk_terms = [r for r in gl if CJK.search(r["source"])]
    stray_terms = [r["source"] for r in gl if STRAY.search(r["source"])]
    random.seed(7)
    sample = random.sample(cjk_terms, min(20, len(cjk_terms)))
    print(json.dumps({
        "dir": d.name, "source_lang": res.get("source_lang"), "pages": res.get("total_pages"), "elapsed_s": res.get("elapsed_s"), "cost_usd": res.get("cost_usd"),
        "paragraphs": len(paras), "body": len(body), "refs": len(refs), "body_with_japanese_left": len(left), "left_examples": [p["dst_text"][:80] for p in left[:3]],
        "refs_translated_suspect": len(refs_translated), "title_samples": [(p["src_text"], p["dst_text"]) for p in paras if len(p["src_text"]) <= 6 and CJK.search(p["src_text"])][:6],
        "review_items": items, "rejected": len(rejected), "rejected_reasons": [r.get("reason") for r in rejected][:5],
        "review_keys_in_map": all(r.get("source_key") in keys for r in review if r.get("status") in ("changed", "rejected") and r.get("source_key")),
        "glossary_rows": len(gl), "glossary_cjk_terms": len(cjk_terms), "glossary_stray_terms": stray_terms,
        "glossary_sample20": [(r["source"], r["target"]) for r in sample],
        "proxy_stats": res.get("proxy_stats"),
    }, ensure_ascii=False, indent=1))
