"""Lượt 0 của lớp tiếng Việt: rút và soát glossary cho một PDF trước khi dịch.

Các bước:
  1. Trích text theo trang (pypdfium2), chia khối cỡ 600 token như BabelDOC.
  2. Tóm tắt tài liệu và đoán ngành từ phần đầu (1 lần gọi LLM).
  3. Rút thuật ngữ từng khối (song song), có bảng ngành làm tham chiếu.
  4. Gộp: không phân biệt hoa thường, gộp số nhiều về số ít, bỏ mục không xuất hiện trong văn bản,
     bầu bản dịch theo phiếu, bảng ngành thắng khi xung đột.
  5. Soát bằng LLM theo luật (giữ tên riêng, dùng thuật ngữ chuẩn, bỏ mục không phải thuật ngữ).
  6. Ghi CSV source,target,tgt_lng cho pdf2zh_next (--glossaries) và JSON báo cáo cạnh đó.

Dùng (qua spike/with-env.sh để có key):
  spike/with-env.sh uv run --python 3.12 --with openai --with pypdfium2 python -I \
      vilayer/extract-glossary.py <file.pdf> --core eval/glossary/ai-vi.csv --out <glossary.csv>
Biến môi trường: OPENROUTER_API_KEY, LLM_BASE_URL, LLM_MODEL.
"""
import argparse
import csv
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

CHUNK_TOKENS = 600  # như BabelDOC
CHARS_PER_TOKEN = 4
REVIEW_BATCH = 60

EXTRACT_PROMPT = """You are an expert terminologist for the field: {domain}. Extract key terms from the text below and translate them into Vietnamese.

Extraction rules:
1. Include only named entities (people, organizations, datasets, conferences, model and system names, theorem/algorithm names) and domain-specific nouns or noun phrases essential to meaning.
2. No full sentences, no function words, no generic academic nouns (model, case, property, result) unless part of a standard term. Minimal noun phrases, at most 5 words unless a named entity.
3. No mathematical items: variables, symbols, formula fragments.
4. No table headers, column labels, section titles, or single everyday English words (System, Test, Dev, Human, Average, Tasks, parameters). They are not terminology.
5. Each term once, in order of first appearance. Use the singular form. At most 30 terms per text.

Translation rules:
1. Keep unchanged in Vietnamese (tgt = src): proper names, model and system names, acronyms, dataset and conference names, paper titles, library names.
2. If the term is in the reference glossary, use its translation exactly.
3. Otherwise use the established Vietnamese technical term of this field; stay consistent.

Document summary (for context): {summary}

{reference}
Output ONLY a valid JSON array of objects {{"src": "...", "tgt": "..."}}. No comments, no backticks. If no terms: [].

Text:
```
{text}
```
"""

SUMMARY_PROMPT = """Đọc phần đầu của một tài liệu dưới đây. Trả về JSON với hai trường:
- "domain": ngành của tài liệu, ngắn gọn bằng tiếng Việt (ví dụ "trí tuệ nhân tạo / xử lý ngôn ngữ tự nhiên").
- "summary": tóm tắt tài liệu trong 3 câu tiếng Việt, nêu rõ chủ đề và loại tài liệu (bài báo, sách, giáo trình...).
Chỉ trả JSON.

Phần đầu tài liệu:
```
{text}
```
"""

REVIEW_PROMPT = """Bạn là chuyên gia thuật ngữ ngành {domain}, đang soát bảng thuật ngữ Anh→Việt rút tự động từ tài liệu sau: {summary}

Với MỖI mục trong bảng, quyết định một trong ba hành động:
- "keep": bản dịch đúng, giữ nguyên.
- "fix": bản dịch sai hoặc không chuẩn, cho bản dịch đúng trong trường "tgt".
- "drop": mục không phải thuật ngữ (một câu, một mảnh câu, biến toán học, từ phổ thông) hoặc không nên ghim.

Luật:
1. CHỈ giữ nguyên tiếng Anh (tgt = src) với: tên riêng, tên mô hình và hệ thống cụ thể (BERT, ELMo, OpenAI GPT), từ viết tắt đứng một mình (NSP, NLI, GLUE), tên tập dữ liệu, tên hội nghị, tên bài báo, tên thư viện. Không dịch tên hội nghị hay địa danh trong phần ghi chú xuất bản.
2. Cụm danh từ thường của ngành (input embedding, downstream task, NLP task, position embedding, masking procedure, left-to-right, hyperparameter, computational linguistics) PHẢI dịch sang tiếng Việt, giữ từ viết tắt bên trong nếu có (ví dụ "tác vụ NLP", "embedding vị trí"). Không được "sửa" bằng cách đổi bản dịch tiếng Việt thành tiếng Anh.
3. Dùng bản dịch đã thông dụng trong sách và giáo trình tiếng Việt của ngành. Nếu tiếng Việt chưa có từ ổn định thì giữ tiếng Anh kèm nghĩa trong ngoặc.
4. Nhất quán: cùng một gốc phải dịch cùng một kiểu (recurrent luôn là "hồi tiếp"; task luôn là "tác vụ"; layer luôn là "lớp").
5. Bỏ ("drop") các mục là tiêu đề cột bảng, tiêu đề mục, từ phổ thông đứng một mình (System, Test, Dev, Human, Average, Tasks, parameters), mảnh câu, hoặc biến toán học. Không sửa chính tả của src.
6. Bảng ngành dưới đây là chuẩn, không được sửa khác đi:
{reference}

Bảng cần soát (JSON):
{entries}

Trả về ONLY một JSON array, mỗi phần tử {{"src": "...", "tgt": "...", "action": "keep|fix|drop", "note": "lý do ngắn nếu fix hoặc drop"}}. Giữ đúng src như đầu vào, không thêm mục mới, không bỏ sót mục nào.
"""


def page_texts(pdf: Path) -> list[str]:
    import pypdfium2 as pdfium

    doc = pdfium.PdfDocument(str(pdf))
    pages = []
    for i in range(len(doc)):
        raw = doc[i].get_textpage().get_text_range().replace("\r\n", "\n")
        raw = re.sub(r"-\n(?=[a-z])", "", raw)
        raw = raw.replace("￾", "").replace("­", "")
        raw = raw.replace("\n", " ")
        pages.append(re.sub(r"\s+", " ", raw).strip())
    return pages


def chunks_of(pages: list[str]) -> list[str]:
    limit = CHUNK_TOKENS * CHARS_PER_TOKEN
    out = []
    for text in pages:
        sentences = re.split(r"(?<=[.!?])\s+", text)
        buf = ""
        for s in sentences:
            if len(buf) + len(s) + 1 > limit and buf:
                out.append(buf)
                buf = ""
            buf = f"{buf} {s}".strip()
        if buf:
            out.append(buf)
    return [c for c in out if len(c) > 80]


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.strip().lower())


def singular(key: str) -> str:
    if key.endswith("ies") and len(key) > 4:
        return key[:-3] + "y"
    if key.endswith(("ses", "xes", "ches", "shes")) and len(key) > 4:
        return key[:-2]
    if key.endswith("s") and not key.endswith("ss") and len(key) > 3:
        return key[:-1]
    return key


def load_core(path: Path | None) -> dict[str, tuple[str, str]]:
    """norm(source) -> (source, target)"""
    if not path:
        return {}
    core = {}
    with open(path, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            if row.get("source") and row.get("target"):
                core[norm(row["source"])] = (row["source"].strip(), row["target"].strip())
    return core


def parse_json_array(text: str):
    cleaned = text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.S)
    try:
        value = json.loads(cleaned)
    except json.JSONDecodeError:
        m = re.search(r"\[.*\]", cleaned, re.S)
        if not m:
            return None
        try:
            value = json.loads(m.group(0))
        except json.JSONDecodeError:
            return None
    return value if isinstance(value, list) else [value]


class LLM:
    def __init__(self, model: str | None, qps: float):
        from openai import OpenAI

        key = os.environ.get("OPENROUTER_API_KEY")
        if not key:
            sys.exit("thiếu OPENROUTER_API_KEY; chạy qua spike/with-env.sh")
        self.client = OpenAI(api_key=key, base_url=os.environ.get("LLM_BASE_URL", "https://openrouter.ai/api/v1"))
        self.model = model or os.environ.get("LLM_MODEL", "deepseek/deepseek-chat")
        self.min_interval = 1.0 / qps
        self.last = 0.0
        self.usage = {"prompt_tokens": 0, "completion_tokens": 0, "calls": 0}

    def ask(self, prompt: str) -> str:
        wait = self.min_interval - (time.monotonic() - self.last)
        if wait > 0:
            time.sleep(wait)
        self.last = time.monotonic()
        for attempt in range(3):
            try:
                resp = self.client.chat.completions.create(
                    model=self.model, messages=[{"role": "user", "content": prompt}], temperature=0.0
                )
                self.usage["calls"] += 1
                if resp.usage:
                    self.usage["prompt_tokens"] += resp.usage.prompt_tokens or 0
                    self.usage["completion_tokens"] += resp.usage.completion_tokens or 0
                return resp.choices[0].message.content or ""
            except Exception as e:  # noqa: BLE001 - thử lại rồi mới bỏ
                if attempt == 2:
                    print(f"  lỗi LLM, bỏ khối: {e}", file=sys.stderr)
                    return ""
                time.sleep(2 * (attempt + 1))
        return ""


VIET_CHARS = set("ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ")


def looks_vietnamese(s: str) -> bool:
    return any(c in VIET_CHARS for c in s.lower())


def is_proper_like(src: str) -> bool:
    """Tên riêng, viết tắt hoặc cụm viết hoa: được phép giữ nguyên tiếng Anh."""
    words = src.split()
    return src.isupper() or all(w[:1].isupper() or not w[:1].isalpha() for w in words)


def suspicious_fix(src: str, before: str, after: str) -> bool:
    """'Sửa' biến bản dịch tiếng Việt của một cụm danh từ thường thành tiếng Anh: bỏ qua."""
    return looks_vietnamese(before) and not looks_vietnamese(after) and not is_proper_like(src)


def reference_block(core: dict, text: str) -> str:
    low = text.lower()
    hits = [(s, t) for k, (s, t) in core.items() if k in low]
    if not hits:
        return ""
    return "Reference glossary (use these translations exactly):\n" + "\n".join(f"- {s} → {t}" for s, t in hits) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pdf", type=Path)
    ap.add_argument("--core", type=Path, help="CSV bảng thuật ngữ ngành (source,target,tgt_lng)")
    ap.add_argument("--out", type=Path, required=True, help="CSV glossary đầu ra cho pdf2zh_next")
    ap.add_argument("--model")
    ap.add_argument("--qps", type=float, default=4.0)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--no-review", action="store_true", help="bỏ lượt soát (chỉ rút và gộp)")
    args = ap.parse_args()

    pages = page_texts(args.pdf)
    full_text = " ".join(pages)
    chunks = chunks_of(pages)
    core = load_core(args.core)
    llm = LLM(args.model, args.qps)
    print(f"{args.pdf.name}: {len(pages)} trang, {len(full_text)} ký tự, {len(chunks)} khối, bảng ngành {len(core)} mục")

    # 1. Tóm tắt và ngành
    head = full_text[:6000]
    summary_raw = parse_json_array(llm.ask(SUMMARY_PROMPT.format(text=head)))
    summary_obj = summary_raw[0] if summary_raw and isinstance(summary_raw[0], dict) else {}
    domain = summary_obj.get("domain") or "không rõ"
    summary = summary_obj.get("summary") or ""
    print(f"ngành: {domain}\ntóm tắt: {summary}")

    # 2. Rút thuật ngữ theo khối, song song
    def extract(chunk: str):
        prompt = EXTRACT_PROMPT.format(domain=domain, summary=summary, reference=reference_block(core, chunk), text=chunk)
        items = parse_json_array(llm.ask(prompt)) or []
        pairs = []
        for it in items:
            if isinstance(it, dict) and it.get("src") and it.get("tgt"):
                src, tgt = str(it["src"]).strip(), str(it["tgt"]).strip()
                if 0 < len(src) < 100 and tgt:
                    pairs.append((src, tgt))
        return pairs

    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        raw_lists = list(pool.map(extract, chunks))
    raw = [p for lst in raw_lists for p in lst]
    print(f"rút được {len(raw)} cặp thô từ {len(chunks)} khối")

    # 3. Gộp
    low_text = full_text.lower()
    groups: dict[str, dict] = {}
    for src, tgt in raw:
        key = singular(norm(src))
        g = groups.setdefault(key, {"sources": {}, "targets": {}, "first": src})
        g["sources"][src] = g["sources"].get(src, 0) + 1
        tkey = norm(tgt)
        g["targets"].setdefault(tkey, {"text": tgt, "votes": 0})
        g["targets"][tkey]["votes"] += 1

    merged, dropped_absent, core_overrides = [], 0, 0
    for key, g in groups.items():
        count = low_text.count(key) or low_text.count(norm(g["first"]))
        if count == 0:
            dropped_absent += 1
            continue
        display_src = max(g["sources"], key=g["sources"].get)
        if key in core or norm(display_src) in core:
            core_src, core_tgt = core.get(key) or core[norm(display_src)]
            merged.append({"src": core_src, "tgt": core_tgt, "count": count, "origin": "core"})
            core_overrides += 1
            continue
        best = max(g["targets"].values(), key=lambda t: (t["votes"], -len(t["text"])))
        merged.append({"src": display_src, "tgt": best["text"], "count": count, "origin": "doc", "votes": best["votes"], "alternatives": len(g["targets"])})
    merged.sort(key=lambda m: -m["count"])
    print(f"sau gộp: {len(merged)} mục ({core_overrides} trùng bảng ngành, bỏ {dropped_absent} mục không có trong văn bản)")

    # 4. Soát
    changes = []
    doc_entries = [m for m in merged if m["origin"] == "doc"]
    if not args.no_review and doc_entries:
        ref_lines = "\n".join(f"- {s} → {t}" for s, t in core.values()) or "(không có)"
        for i in range(0, len(doc_entries), REVIEW_BATCH):
            batch = doc_entries[i : i + REVIEW_BATCH]
            entries_json = json.dumps([{"src": m["src"], "tgt": m["tgt"]} for m in batch], ensure_ascii=False)
            result = parse_json_array(llm.ask(REVIEW_PROMPT.format(domain=domain, summary=summary, reference=ref_lines, entries=entries_json))) or []
            by_src = {norm(str(r.get("src", ""))): r for r in result if isinstance(r, dict)}
            for m in batch:
                r = by_src.get(norm(m["src"]))
                if not r:
                    continue
                action = r.get("action", "keep")
                if action == "drop":
                    m["dropped"] = True
                    changes.append({"src": m["src"], "from": m["tgt"], "action": "drop", "note": r.get("note", "")})
                elif action == "fix" and r.get("tgt") and norm(str(r["tgt"])) != norm(m["tgt"]):
                    new_tgt = str(r["tgt"]).strip()
                    if suspicious_fix(m["src"], m["tgt"], new_tgt):
                        changes.append({"src": m["src"], "from": m["tgt"], "to": new_tgt, "action": "rejected-fix", "note": r.get("note", "")})
                        continue
                    changes.append({"src": m["src"], "from": m["tgt"], "to": new_tgt, "action": "fix", "note": r.get("note", "")})
                    m["tgt"] = new_tgt
        print(f"soát: {sum(1 for c in changes if c['action']=='fix')} sửa, {sum(1 for c in changes if c['action']=='drop')} bỏ, {sum(1 for c in changes if c['action']=='rejected-fix')} sửa bị từ chối (đổi tiếng Việt thành tiếng Anh)")

    final = [m for m in merged if not m.get("dropped")]

    # 5. Ghi CSV: bảng ngành trước, rồi thuật ngữ của tài liệu
    args.out.parent.mkdir(parents=True, exist_ok=True)
    seen = set()
    with open(args.out, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["source", "target", "tgt_lng"])
        for s, t in core.values():
            if norm(s) not in seen:
                w.writerow([s, t, "vi"])
                seen.add(norm(s))
        for m in final:
            if norm(m["src"]) not in seen:
                w.writerow([m["src"], m["tgt"], "vi"])
                seen.add(norm(m["src"]))
    report = {
        "pdf": str(args.pdf),
        "model": llm.model,
        "domain": domain,
        "summary": summary,
        "chunks": len(chunks),
        "raw_pairs": len(raw),
        "merged": len(merged),
        "dropped_absent": dropped_absent,
        "core_overrides": core_overrides,
        "review_changes": changes,
        "entries": final,
        "usage": llm.usage,
    }
    report_path = args.out.with_suffix(".report.json")
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"ghi {args.out} ({len(seen)} dòng) và {report_path} | tokens vào={llm.usage['prompt_tokens']} ra={llm.usage['completion_tokens']} gọi={llm.usage['calls']}")


if __name__ == "__main__":
    main()
