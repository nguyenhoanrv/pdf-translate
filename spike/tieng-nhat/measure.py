"""Đo các số của Gate phase 1 trên thư mục kết quả của run-spike.py.

Dùng: uv run python spike/tieng-nhat/measure.py <thư mục kết quả>... (in JSON, một đối tượng mỗi thư mục)

"Đoạn" là một bản ghi của paragraphs.json. Khi đếm chữ Nhật còn sót: bỏ phần trong ngoặc (chữ gốc kèm theo luật)
và các mục tham khảo (mọi đoạn đứng sau tiêu đề 文献 / 参考文献 theo thứ tự id).
"""
import json
import re
import statistics
import sys
from pathlib import Path

import pymupdf
import regex

CJK_CHAR = regex.compile(r"[\p{Han}\p{Hiragana}\p{Katakana}ー]")
CJK_CLASS = r"\p{Han}\p{Hiragana}\p{Katakana}ー　-〿＀-￯"
STRAY = regex.compile(rf"(?<=[{CJK_CLASS}])[ \t]+(?=[{CJK_CLASS}])")
PAREN = regex.compile(r"[（(][^）)]*[）)]")
HEADING = regex.compile(r"^(?:参\s*考\s*文\s*献|文\s*献)$")
TABLE_ROW = re.compile(r"^\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*$", re.M)


def pct(values: list[float], q: float) -> float | None:
    if not values:
        return None
    values = sorted(values)
    k = (len(values) - 1) * q
    lo, hi = int(k), min(int(k) + 1, len(values) - 1)
    return round(values[lo] + (values[hi] - values[lo]) * (k - lo), 3)


def jsonl(path: Path) -> list[dict]:
    if not path.is_file():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def has_cjk_outside_parens(text: str) -> bool:
    return bool(CJK_CHAR.search(PAREN.sub("", text)))


def request_items(text: str) -> list[str]:
    """Đoạn nguồn trong một request (mảng JSON của lô hoặc phần sau SINGLE_MARKER)."""
    if "## Here is the input:" in text:
        body = text.split("## Here is the input:", 1)[1].lstrip()
        try:
            items, _ = json.JSONDecoder().raw_decode(body)
            return [str(i.get("input", "")) for i in items if isinstance(i, dict)]
        except json.JSONDecodeError:
            return []
    if "Now translate the following text:" in text:
        return [text.split("Now translate the following text:", 1)[1].strip()]
    return []


def request_glossary(text: str) -> set[str]:
    """Thuật ngữ nguồn trong mục "Glossary Tables" của request."""
    if "## Glossary Tables" not in text:
        return set()
    section = text.split("## Glossary Tables", 1)[1].split("## Here is the input:", 1)[0]
    rows = TABLE_ROW.findall(section)
    return {a for a, b in rows if a not in ("Source Term",) and not set(a) <= {"-"}}


def font_size(pdf: Path) -> dict:
    sizes: dict[int, list[tuple[float, int]]] = {}
    out_of_page = 0
    with pymupdf.open(pdf) as doc:
        for i, page in enumerate(doc):
            for block in page.get_text("dict")["blocks"]:
                for line in block.get("lines", []):
                    for span in line["spans"]:
                        n = len(span["text"].strip())
                        if n:
                            sizes.setdefault(i + 1, []).append((span["size"], n))
                        x0, y0, x1, y1 = span["bbox"]
                        if span["text"].strip() and (x1 > page.rect.width + 1 or y1 > page.rect.height + 1 or x0 < -1 or y0 < -1):
                            out_of_page += 1
    per_page = {p: round(sum(s * n for s, n in v) / sum(n for _, n in v), 2) for p, v in sizes.items()}
    return {"avg_by_page": per_page, "spans_outside_page": out_of_page}


def measure(out_dir: Path) -> dict:
    paragraphs = json.loads((out_dir / "paragraphs.json").read_text(encoding="utf-8"))["paragraphs"]
    result = json.loads((out_dir / "result.json").read_text(encoding="utf-8"))
    requests = jsonl(out_dir / "requests.jsonl")
    dump = jsonl(out_dir / "dump.jsonl")
    review = jsonl(out_dir / "review.jsonl")
    src_pdf = Path(result["input"])
    mono = next((Path(p) for p in result["outputs"] if p.endswith(".mono.pdf")), None)

    ref_start = next((i for i, p in enumerate(paragraphs) if HEADING.match(regex.sub(r"\s+", " ", p["src_text"]).strip())), None)
    refs = paragraphs[ref_start + 1:] if ref_start is not None else []
    ref_ids = {p["id"] for p in refs}
    body = [p for p in paragraphs if p["id"] not in ref_ids]
    src_chars = sum(len(p["src_text"].replace(" ", "")) for p in paragraphs)

    leftover = [p for p in body if has_cjk_outside_parens(p["dst_text"])]
    leftover_all = [p for p in paragraphs if has_cjk_outside_parens(p["dst_text"])]
    unchanged = [p for p in body if p["dst_text"].strip() == p["src_text"].strip()]

    stray_src = [p for p in paragraphs if STRAY.search(p["src_raw"])]
    stray_req = 0
    stray_req_items = 0
    for r in requests:
        for item in request_items(r["text"]):
            stray_req_items += 1
    # request "thô" là bản BabelDOC gửi; request sau chuẩn hóa (nếu có) nằm trong dump["sources"]
    raw_items = [item for r in requests for item in request_items(r["text"])]
    sent_items: list[str] = []
    for d in dump:
        s = d.get("sources")
        sent_items += list(s.values()) if isinstance(s, dict) else ([s] if s else [])
    stray_req = sum(1 for t in raw_items if STRAY.search(t))
    stray_sent = sum(1 for t in sent_items if STRAY.search(t))

    glossary_rows = Path(result["glossary"]).read_text(encoding="utf-8").splitlines()[1:]
    terms = sorted({row.rsplit(",", 2)[0].strip().strip('"') for row in glossary_rows if row})
    cjk_terms = [t for t in terms if CJK_CHAR.search(t)]
    raw_corpus = "\n".join(raw_items)
    clean_corpus = STRAY.sub("", raw_corpus)
    in_raw = [t for t in cjk_terms if t in raw_corpus]
    in_clean = [t for t in cjk_terms if t in clean_corpus]
    injected = set().union(*(request_glossary(r["text"]) for r in requests)) if requests else set()
    injected_cjk = [t for t in cjk_terms if t in injected]

    ratios = [len(p["dst_text"]) / max(1, len(p["src_text"])) for p in body if p["src_text"].strip()]
    outside = sum(1 for x in ratios if x < 0.5 or x > 1.7)
    rejected = [r for r in review if r.get("status") == "rejected"]
    changed = [r for r in review if r.get("status") == "changed"]
    length_rejected = [r for r in rejected if str(r.get("reason", "")).startswith("length ratio")]

    fonts_src, fonts_mono = font_size(src_pdf), (font_size(mono) if mono else {})
    pages = result["total_pages"]
    cost = result.get("cost_usd")
    return {
        "dir": out_dir.name,
        "pages": pages,
        "paragraphs": len(paragraphs),
        "reference_paragraphs": len(refs),
        "body_paragraphs": len(body),
        "body_with_japanese_left": len(leftover),
        "body_with_japanese_left_pct": round(100 * len(leftover) / max(1, len(body)), 1),
        "all_with_japanese_left": len(leftover_all),
        "body_unchanged": len(unchanged),
        "left_examples": [(p["page"], p["src_text"][:50], p["dst_text"][:70]) for p in leftover[:6]],
        "stray_space_paragraphs_in_paragraphs_json": f"{len(stray_src)}/{len(paragraphs)}",
        "stray_space_items_in_raw_requests": f"{stray_req}/{len(raw_items)}",
        "stray_space_items_sent_to_llm": f"{stray_sent}/{len(sent_items)}",
        "glossary_terms_total": len(terms),
        "glossary_terms_cjk": len(cjk_terms),
        "cjk_terms_in_source_raw": len(in_raw),
        "cjk_terms_in_source_after_strip": len(in_clean),
        "cjk_terms_injected_by_babeldoc": len(injected_cjk),
        "injected_terms_all_cjk": sorted(t for t in injected if CJK_CHAR.search(t))[:15],
        "ratio_dst_src": {"p5": pct(ratios, 0.05), "p50": pct(ratios, 0.5), "p95": pct(ratios, 0.95), "outside_0.5_1.7": f"{outside}/{len(ratios)}"},
        "review": {"changed": len(changed), "rejected": len(rejected), "rejected_by_length": len(length_rejected)},
        "font_size_src": fonts_src["avg_by_page"], "font_size_mono": fonts_mono.get("avg_by_page"),
        "spans_outside_page_mono": fonts_mono.get("spans_outside_page"),
        "elapsed_s": result.get("elapsed_s"), "timing": result.get("timing"),
        "cost_usd": cost, "cost_per_page_usd": round(cost / pages, 4) if cost else None,
        "cost_per_1k_src_chars_usd": round(1000 * cost / src_chars, 4) if cost else None,
        "src_chars": src_chars,
        "llm_items": result.get("proxy_stats", {}).get("llm_items"),
    }


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        print(json.dumps(measure(Path(arg)), ensure_ascii=False, indent=1))
