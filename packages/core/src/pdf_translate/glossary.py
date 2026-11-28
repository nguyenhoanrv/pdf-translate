"""Lượt 0 của lớp tiếng Việt: rút và soát bảng thuật ngữ cho một PDF trước khi dịch.

Các bước:
  1. Trích text theo trang (pypdfium2), chia khối cỡ 600 token như BabelDOC.
  2. Tóm tắt tài liệu và đoán ngành từ phần đầu (1 lần gọi LLM).
  3. Rút thuật ngữ từng khối (song song), có bảng ngành làm tham chiếu.
  4. Gộp: không phân biệt hoa thường, gộp số nhiều về số ít, bỏ mục không xuất hiện trong văn bản,
     bầu bản dịch theo phiếu, bảng ngành thắng khi xung đột.
  5. Soát bằng LLM theo luật (giữ tên riêng, dùng thuật ngữ chuẩn, bỏ mục không phải thuật ngữ).
  6. Ghi CSV source,target,tgt_lng cho pdf2zh_next (--glossaries) và JSON báo cáo cạnh đó.
"""

import csv
import hashlib
import json
import re
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING

from . import __version__, resource_path
from .cjk import strip_cjk_spaces
from .llm import LLM

if TYPE_CHECKING:
    from .resume import ResumeStore

CHUNK_TOKENS = 600  # như BabelDOC; thử 1200 làm bảng mất thuật ngữ và dịch "task" lẫn "nhiệm vụ", "tác vụ"
BASE_CHUNK_TOKENS = 600  # cỡ khối mà giới hạn 30 thuật ngữ mỗi khối được định cho
CHARS_PER_TOKEN = 4
REVIEW_BATCH = 60
MAX_TRIMMED_SHARE = 0.3  # cắt phần tham khảo mà bỏ quá 30% văn bản thì coi là nhận nhầm tiêu đề, không cắt
# Bài báo tiếng Nhật ngắn (JXIV, 4–7 trang) có danh sách tham khảo chiếm 33–56% chữ (đo ở spike): ngưỡng rộng hơn; tiêu đề 文献/参考文献
# đứng riêng một dòng đã đủ chắc
MAX_TRIMMED_SHARE_BY_LANG = {"en": MAX_TRIMMED_SHARE, "ja": 0.7}

EXTRACT_PROMPT = """You are an expert terminologist for the field: {domain}. Extract key terms from the text below and translate them into Vietnamese.

Extraction rules:
1. Include only named entities (people, organizations, datasets, conferences, model and system names, theorem/algorithm names) and domain-specific nouns or noun phrases essential to meaning.
2. No full sentences, no function words, no generic academic nouns (model, case, property, result) unless part of a standard term. Minimal noun phrases, at most 5 words unless a named entity.
3. No mathematical items: variables, symbols, formula fragments.
4. No table headers, column labels, section titles, or single everyday English words (System, Test, Dev, Human, Average, Tasks, parameters). They are not terminology.
5. Each term once, in order of first appearance. Use the singular form. At most {max_terms} terms per text.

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
"""  # noqa: E501 - LLM prompt text, its line breaks are part of the prompt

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
"""  # noqa: E501 - LLM prompt text, its line breaks are part of the prompt

EXTRACT_PROMPT_JA = """You are an expert terminologist for the field: {domain}. Extract key terms from the Japanese text below and translate them into Vietnamese.

Extraction rules:
1. Include only named entities (people, organizations, datasets, conferences, model and system names, theorem/algorithm names) and domain-specific nouns or noun phrases essential to meaning.
2. No full sentences, no particles or function words, no generic academic nouns (本研究, 提案手法, 結果, 手法, 問題, 場合) unless part of a standard term. Minimal noun phrases; a named entity may be longer.
3. No mathematical items: variables, symbols, formula fragments.
4. No table headers, column labels, section titles, or single everyday words (表, 図, 比較, 評価, 全体). They are not terminology.
5. Write each term (src) exactly as it appears in the text, in Japanese script without spaces, in its base noun form (no particles, no verb endings). Terms written in Latin letters (GPT-4, BERT) stay as they are. Each term once, in order of first appearance. At most {max_terms} terms per text.

Translation rules:
1. Keep unchanged in Vietnamese (tgt = src): model and system names, acronyms, dataset and library names written in Latin letters.
2. Names of people and places: use the romaji given in the document if any, otherwise Hepburn romaji in the order Family name, Given name. Names of companies, organizations and products: use the official Latin form (富士通 → Fujitsu); if none, romaji.
3. If the term is in the reference glossary, use its translation exactly.
4. Otherwise use the established Vietnamese technical term of this field (katakana loanwords and kanji compounds are translated, not transliterated); stay consistent. If Vietnamese has no stable term, keep the English technical term in tgt.

Document summary (for context): {summary}

{reference}
Output ONLY a valid JSON array of objects {{"src": "...", "tgt": "..."}}. No comments, no backticks. If no terms: [].

Text:
```
{text}
```
"""  # noqa: E501 - LLM prompt text, its line breaks are part of the prompt

REVIEW_PROMPT_JA = """Bạn là chuyên gia thuật ngữ ngành {domain}, đang soát bảng thuật ngữ Nhật→Việt rút tự động từ tài liệu sau: {summary}

Với MỖI mục trong bảng, quyết định một trong ba hành động:
- "keep": bản dịch đúng, giữ nguyên.
- "fix": bản dịch sai hoặc không chuẩn, cho bản dịch đúng trong trường "tgt".
- "drop": mục không phải thuật ngữ (một câu, một mảnh câu, biến toán học, từ phổ thông, trợ từ) hoặc không nên ghim.

Luật:
1. CHỈ giữ nguyên (tgt = src) với mục viết bằng chữ Latin: tên mô hình và hệ thống cụ thể (BERT, GPT-4), từ viết tắt đứng một mình (LLM, NLI), tên tập dữ liệu, tên thư viện. Mục viết bằng chữ Nhật (kanji, kana) KHÔNG được để nguyên: phải dịch sang tiếng Việt, hoặc phiên âm romaji nếu là tên người, địa danh.
2. Tên người, địa danh: romaji có trong tài liệu, không có thì Hepburn, thứ tự Họ Tên. Tên công ty, tổ chức, sản phẩm: dạng Latin chính thức (富士通 là Fujitsu), không có thì romaji.
3. Cụm danh từ thường của ngành, kể cả từ katakana mượn tiếng Anh (データセット, ファインチューニング) và từ ghép kanji (機械翻訳, 拡散モデル), PHẢI dịch sang tiếng Việt thông dụng trong sách và giáo trình tiếng Việt của ngành, giữ từ viết tắt bên trong nếu có. Không được "sửa" bằng cách đổi bản dịch tiếng Việt thành tiếng Anh hay chữ Nhật. Nếu tiếng Việt chưa có từ ổn định thì giữ thuật ngữ tiếng Anh kèm nghĩa trong ngoặc.
4. Nhất quán: cùng một gốc phải dịch cùng một kiểu (翻訳 luôn là "dịch"; 学習 luôn là "huấn luyện" hay "học" theo ngành, không đổi giữa các mục).
5. Bỏ ("drop") các mục là tiêu đề cột bảng, tiêu đề mục, từ phổ thông đứng một mình (本研究, 提案手法, 結果, 表, 図), mảnh câu có trợ từ (に対する, を用いた), hoặc biến toán học. Không sửa chính tả của src.
6. Bảng ngành dưới đây là chuẩn, không được sửa khác đi:
{reference}

Bảng cần soát (JSON):
{entries}

Trả về ONLY một JSON array, mỗi phần tử {{"src": "...", "tgt": "...", "action": "keep|fix|drop", "note": "lý do ngắn nếu fix hoặc drop"}}. Giữ đúng src như đầu vào, không thêm mục mới, không bỏ sót mục nào.
"""  # noqa: E501 - LLM prompt text, its line breaks are part of the prompt

EXTRACT_PROMPTS = {"en": EXTRACT_PROMPT, "ja": EXTRACT_PROMPT_JA}
REVIEW_PROMPTS = {"en": REVIEW_PROMPT, "ja": REVIEW_PROMPT_JA}
CHARS_PER_TOKEN_BY_LANG = {"en": CHARS_PER_TOKEN, "ja": 1}  # tiếng Nhật: khoảng một ký tự mỗi token, nên khối 600 token là 600 ký tự

VIET_CHARS = set("ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ")


def raw_page_texts(pdf: Path) -> list[str]:
    """Chữ từng trang, còn giữ xuống dòng (để nhận ra tiêu đề đứng riêng một dòng)."""
    import pypdfium2 as pdfium

    doc = pdfium.PdfDocument(str(pdf))
    pages = []
    for i in range(len(doc)):
        raw = doc[i].get_textpage().get_text_range().replace("\r\n", "\n")
        raw = re.sub(r"-\n(?=[a-z])", "", raw)
        pages.append(
            strip_cjk_spaces(raw.replace("￾", "").replace("­", ""))
        )  # PDF Nhật: dấu cách chèn ở chỗ xuống dòng làm tiêu đề "文 献" không khớp
    return pages


def flatten(raw: str) -> str:
    """Một dòng liền: khoảng trắng gộp thành một dấu cách, riêng giữa hai ký tự CJK không còn dấu cách (xuống dòng giữa chữ Nhật không phải
    ranh giới từ)."""
    return strip_cjk_spaces(re.sub(r"\s+", " ", raw.replace("\n", " ")).strip())


def page_texts(pdf: Path) -> list[str]:
    return [flatten(raw) for raw in raw_page_texts(pdf)]


PAGE_SEP = "\n\f\n"
REFERENCES_HEADING = re.compile(
    r"^[ \t]*(?:[\d０-９]+[.．]?[ \t\u3000]+)?(?:references|bibliography|参考文献|引用文献|文献)[ \t]*$", re.I | re.M
)
APPENDIX_HEADING = re.compile(
    r"^[ \t]*(?:[Aa]ppendix\b[^\n]*|APPENDIX\b[^\n]*|付録[^\n]*|[A-Z][ \t]+[A-Z][a-z]+(?:[ \t]+[A-Za-z]+){1,8})[ \t]*$", re.M
)


def split_references(raw_pages: list[str], source_lang: str = "en") -> tuple[list[str], str]:
    """Bỏ phần danh sách tham khảo: từ tiêu đề References/Bibliography (hay 参考文献, 引用文献, 文献) đứng riêng một dòng (lần xuất hiện
    cuối cùng) tới hết tài liệu, trừ phần phụ lục (tiêu đề Appendix, 付録 hoặc "A Tên mục") nếu có sau đó. Trả về (các trang đã cắt, chữ
    phần đã bỏ; rỗng nếu không cắt). Không cắt khi phần bỏ quá `MAX_TRIMMED_SHARE_BY_LANG` văn bản (tiêu đề nằm giữa thân bài)."""
    joined = PAGE_SEP.join(raw_pages)  # dấu ngắt trang nằm giữa hai xuống dòng để tiêu đề đầu trang vẫn nằm ở đầu dòng
    found = list(REFERENCES_HEADING.finditer(joined))
    if not found:
        return raw_pages, ""
    start = found[-1].start()
    appendix = APPENDIX_HEADING.search(joined, found[-1].end())
    end = appendix.start() if appendix else len(joined)
    if end - start > MAX_TRIMMED_SHARE_BY_LANG[source_lang] * len(joined):
        return raw_pages, ""
    return (joined[:start] + joined[end:]).split(PAGE_SEP), joined[start:end]


def trim_references(raw_pages: list[str], source_lang: str = "en") -> tuple[list[str], int]:
    """Như `split_references`; trả về (các trang đã cắt, số ký tự bỏ)."""
    pages, removed = split_references(raw_pages, source_lang)
    return pages, len(removed)


def reference_region(pdf: Path) -> str:
    """Chữ phần danh sách tham khảo của `pdf` đã bỏ mọi khoảng trắng ("" nếu không có): proxy dùng để nhận mục tham khảo tiếng Nhật."""
    return re.sub(r"\s+", "", split_references(raw_page_texts(pdf), "ja")[1])


TERM_MAX_CHARS = 60


def glossary_terms(path: Path | None) -> dict[str, str]:
    """Thuật ngữ có chữ CJK của bảng thuật ngữ `path` ở dạng an toàn để chèn vào bảng Markdown trong request: bỏ mục có `|`, `#` hay xuống
    dòng ở chữ nguồn, bản dịch cũng bỏ các ký tự đó và cắt ở 60 ký tự."""
    from .cjk import has_cjk

    out: dict[str, str] = {}
    for src, tgt in _read_rows(path):
        src = strip_cjk_spaces(src)
        if not src or not tgt or not has_cjk(src) or len(src) > TERM_MAX_CHARS or re.search(r"[|#\r\n]", src):
            continue
        tgt = re.sub(r"[|#\r\n]+", " ", tgt).strip()[:TERM_MAX_CHARS]
        if tgt:
            out.setdefault(src, tgt)
    return out


SENTENCE_END = re.compile(r"(?<=[。．！？])|(?<=[.!?])\s+")  # câu Nhật hết ở 。．！？ và không có dấu cách sau đó


def chunks_of(pages: list[str], chunk_tokens: int = CHUNK_TOKENS, chars_per_token: int = CHARS_PER_TOKEN) -> list[str]:
    limit = chunk_tokens * chars_per_token
    out = []
    for text in pages:
        buf = ""
        for s in SENTENCE_END.split(text):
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


CORE_TABLES = {"en": "ai-vi.csv", "ja": "ai-vi.ja.csv"}


def core_table(source_lang: str = "en") -> Path:
    """Bảng ngành đi kèm của ngôn ngữ nguồn (`--core` ghi đè)."""
    return resource_path("data", CORE_TABLES[source_lang])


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
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip(), flags=re.S)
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


def looks_vietnamese(s: str) -> bool:
    return any(c in VIET_CHARS for c in s.lower())


def is_proper_like(src: str) -> bool:
    """Tên riêng, viết tắt hoặc cụm viết hoa: được phép giữ nguyên tiếng Anh."""
    return src.isupper() or all(w[:1].isupper() or not w[:1].isalpha() for w in src.split())


def suspicious_fix(src: str, before: str, after: str) -> bool:
    """'Sửa' biến bản dịch tiếng Việt của một cụm danh từ thường thành tiếng Anh: bỏ qua."""
    return looks_vietnamese(before) and not looks_vietnamese(after) and not is_proper_like(src)


def reference_block(core: dict, text: str) -> str:
    low = text.lower()
    hits = [(s, t) for k, (s, t) in core.items() if k in low]
    if not hits:
        return ""
    return "Reference glossary (use these translations exactly):\n" + "\n".join(f"- {s} → {t}" for s, t in hits) + "\n"


def write_glossary_csv(path: Path, core: dict, entries: list[dict]) -> int:
    """Ghi CSV cho pdf2zh_next: bảng ngành trước, rồi thuật ngữ của tài liệu. Trả về số dòng."""
    path.parent.mkdir(parents=True, exist_ok=True)
    seen = set()
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["source", "target", "tgt_lng"])
        for s, t in list(core.values()) + [(m["src"], m["tgt"]) for m in entries]:
            if norm(s) not in seen:
                w.writerow([s, t, "vi"])
                seen.add(norm(s))
    return len(seen)


def _read_rows(path: Path | None) -> list[tuple[str, str]]:
    if not path or not path.is_file():
        return []
    with open(path, encoding="utf-8-sig", newline="") as f:
        return [((r.get("source") or "").strip(), (r.get("target") or "").strip()) for r in csv.DictReader(f)]


def merge_book_glossary(book_csv: Path | None, new_csv: Path, out_csv: Path) -> int:
    """Gộp bảng thuật ngữ của các trang mới vào bảng của cuốn sách: hàng đã có trong `book_csv` giữ nguyên bản dịch, hàng mới (theo `norm`)
    được thêm. Ghi `out_csv` (được phép trùng `new_csv`). Trả về số dòng."""
    rows: dict[str, tuple[str, str]] = {}
    for src, tgt in [*_read_rows(book_csv), *_read_rows(new_csv)]:
        if src and tgt:
            rows.setdefault(norm(src), (src, tgt))
    out_csv.parent.mkdir(parents=True, exist_ok=True)
    with open(out_csv, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["source", "target", "tgt_lng"])
        for src, tgt in rows.values():
            w.writerow([src, tgt, "vi"])
    return len(rows)


def merge_book_reports(old: dict, new: dict, pages_spec: str) -> dict:
    """Báo cáo lượt 0 của cuốn sách sau khi dịch thêm: giữ tóm tắt, ngành và dấu vân tay của phần đầu (dấu vân tay không còn khóa `pages`
    vì bảng giờ là của cả cuốn), thêm mục thuật ngữ và thay đổi của các trang mới, ghi lại lượt rút của phần mới trong `appended`."""
    if not old:
        return new
    seen = {norm(str(e.get("src", ""))) for e in old.get("entries", [])}
    entries = [*old.get("entries", []), *(e for e in new.get("entries", []) if norm(str(e.get("src", ""))) not in seen)]
    return {
        **old,
        "entries": entries,
        "merged": len(entries),
        "review_changes": [*old.get("review_changes", []), *new.get("review_changes", [])],
        "fingerprint": {**old.get("fingerprint", {}), "pages": None},
        "appended": [
            *old.get("appended", []),
            {
                "pages": pages_spec,
                "model": new.get("model"),
                "domain": new.get("domain"),
                "usage": new.get("usage"),
                "failed_calls": new.get("failed_calls", 0),
            },
        ],
    }


def cost_text(llm) -> str:
    cost = llm.usage_report()["cost_usd"]
    return "" if cost is None else f" | ≈ {cost:.4f} USD"


def sha256_of(path: Path | None) -> str | None:
    if not path or not Path(path).is_file():
        return None
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def fingerprint(
    pdf: Path,
    pages_spec: str | None,
    core_csv: Path | None,
    model: str,
    review: bool,
    chunk_tokens: int = CHUNK_TOKENS,
    source_lang: str = "en",
) -> dict:  # noqa: PLR0913 - positional interface used by the pipeline and tests
    """Mọi thứ làm đổi kết quả lượt 0: hai lần chạy có cùng dấu vân tay thì dùng lại được bảng thuật ngữ.

    `source_lang` chỉ vào dấu vân tay khi khác `en`: báo cáo cũ (không có khóa) vẫn là của tiếng Anh."""
    return {
        "pdf_sha256": sha256_of(pdf),
        "pages": pages_spec or None,
        "core_sha256": sha256_of(core_csv),
        "model": model,
        "review": review,
        "chunk_tokens": chunk_tokens,
        "version": __version__,
        **({"source_lang": source_lang} if source_lang != "en" else {}),
    }


def reusable_glossary(out_csv: Path, expected: dict) -> bool:
    """Bảng thuật ngữ đã có ở `out_csv`, và báo cáo cạnh đó ghi cùng dấu vân tay."""
    report = out_csv.with_suffix(".report.json")
    if not out_csv.is_file() or not report.is_file():
        return False
    try:
        saved = json.loads(report.read_text(encoding="utf-8"))
        return saved.get("fingerprint") == expected and saved.get("failed_calls", 1) == 0  # bảng có lời gọi lỗi thì không dùng lại
    except (OSError, ValueError):
        return False


@dataclass
class GlossaryJob:
    """Đầu vào của lượt 0. `run()` làm đúng việc của `extract_glossary`, nhận cùng các tham số dưới dạng trường."""

    pdf: Path
    out_csv: Path
    llm: LLM
    core_csv: Path | None = None
    workers: int = 4
    review: bool = True
    log: Callable = print
    progress: Callable[[int, int], None] | None = None
    pages: list[int] | None = None
    pages_spec: str | None = None
    chunk_tokens: int = CHUNK_TOKENS
    identity: Path | None = None
    resume: "ResumeStore | None" = None
    source_lang: str = "en"

    def run(self) -> dict:
        """`progress(current, total)` được gọi sau mỗi khối rút xong (từ nhiều luồng, đã khóa).

        `pages` là chỉ số trang (từ 0) sẽ được dịch; chỉ các trang đó, và không kể phần tham khảo, được dùng để rút thuật ngữ.
        Tóm tắt và đoán ngành vẫn đọc phần đầu tài liệu để có ngữ cảnh.
        `identity` là PDF gốc dùng để tính dấu vân tay khi `pdf` là bản đã qua OCR (bản OCR có thể khác byte giữa các lần chạy).
        `resume` (ResumeStore): tóm tắt và các khối đã rút xong ở lần chạy trước bị lỗi hay hủy được dùng lại, không gọi LLM; khối mới rút
        xong được ghi vào đó."""
        log = self.log
        raw_pages = raw_page_texts(self.pdf)
        all_pages = [flatten(r) for r in raw_pages]
        summary_text = " ".join(all_pages)[:6000]
        trimmed, removed_chars = trim_references(raw_pages, self.source_lang)
        if removed_chars:
            log(f"bỏ phần tham khảo: {removed_chars} ký tự")
        kept = [flatten(trimmed[i]) for i in (range(len(trimmed)) if self.pages is None else self.pages) if i < len(trimmed)]
        full_text = " ".join(kept)
        chunks = chunks_of(kept, self.chunk_tokens, CHARS_PER_TOKEN_BY_LANG[self.source_lang])
        core = load_core(self.core_csv)
        log(
            f"{self.pdf.name}: {len(all_pages)} trang ({len(kept)} trang dùng để rút), "
            f"{len(full_text)} ký tự, {len(chunks)} khối, bảng ngành {len(core)} mục"
        )

        domain, summary = self._summarize(summary_text)
        log(f"ngành: {domain}\ntóm tắt: {summary}")

        raw = self._extract_all(chunks, core, domain, summary)
        log(f"rút được {len(raw)} cặp thô từ {len(chunks)} khối")

        merged, dropped_absent, core_overrides = _merge_pairs(raw, full_text, core)
        log(f"sau gộp: {len(merged)} mục ({core_overrides} trùng bảng ngành, bỏ {dropped_absent} mục không có trong văn bản)")

        changes: list[dict] = []
        doc_entries = [m for m in merged if m["origin"] == "doc"]
        if self.review and doc_entries:
            changes = self._review(doc_entries, core, domain, summary)
            counts = {a: sum(1 for c in changes if c["action"] == a) for a in ("fix", "drop", "rejected-fix")}
            log(f"soát: {counts['fix']} sửa, {counts['drop']} bỏ, {counts['rejected-fix']} sửa bị từ chối (đổi tiếng Việt thành tiếng Anh)")

        final = [m for m in merged if not m.get("dropped")]
        rows = write_glossary_csv(self.out_csv, core, final)
        llm = self.llm
        report = {
            "pdf": str(self.pdf),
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
            "usage": llm.usage_report(),
            "references_removed_chars": removed_chars,
            "chunk_tokens": self.chunk_tokens,
            "failed_calls": llm.failed_calls,
            "fingerprint": fingerprint(
                self.identity or self.pdf, self.pages_spec, self.core_csv, llm.model, self.review, self.chunk_tokens, self.source_lang
            ),
        }
        report_path = self.out_csv.with_suffix(".report.json")
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        log(
            f"ghi {self.out_csv} ({rows} dòng) và {report_path} | tokens vào={llm.usage['prompt_tokens']} "
            f"ra={llm.usage['completion_tokens']} gọi={llm.usage['calls']}{cost_text(llm)}"
        )
        return report

    def _summarize(self, summary_text: str) -> tuple[str, str]:
        """Ngành và tóm tắt của tài liệu: 1 lần gọi LLM, hoặc lấy lại từ `resume`."""
        resume = self.resume
        summary_answer = resume.summary() if resume is not None else None
        if summary_answer is None:
            summary_answer = self.llm.ask(SUMMARY_PROMPT.format(text=summary_text))
            if resume is not None and summary_answer:  # chuỗi rỗng là lời gọi lỗi: lần sau hỏi lại
                resume.put_summary(summary_answer)
        summary_raw = parse_json_array(summary_answer)
        summary_obj = summary_raw[0] if summary_raw and isinstance(summary_raw[0], dict) else {}
        return summary_obj.get("domain") or "không rõ", summary_obj.get("summary") or ""

    def _extract_all(self, chunks: list[str], core: dict, domain: str, summary: str) -> list[tuple[str, str]]:
        """Cặp thuật ngữ thô của mọi khối, rút song song, giữ thứ tự khối."""
        max_terms = 30 * self.chunk_tokens // BASE_CHUNK_TOKENS
        resume, progress = self.resume, self.progress
        done_chunks = 0
        done_lock = threading.Lock()

        def extract(chunk: str):
            nonlocal done_chunks
            pairs = resume.chunk(chunk) if resume is not None else None
            if pairs is None:
                prompt = EXTRACT_PROMPTS[self.source_lang].format(
                    domain=domain, summary=summary, reference=reference_block(core, chunk), text=chunk, max_terms=max_terms
                )
                answer = self.llm.ask(prompt)
                pairs = []
                for it in parse_json_array(answer) or []:
                    if isinstance(it, dict) and it.get("src") and it.get("tgt"):
                        src, tgt = str(it["src"]).strip(), str(it["tgt"]).strip()
                        if 0 < len(src) < 100 and tgt:
                            pairs.append((src, tgt))
                if resume is not None and answer:  # chuỗi rỗng là lời gọi lỗi: lần sau rút lại khối này
                    resume.put_chunk(chunk, pairs)
                    resume.save()
            if progress:
                with done_lock:
                    done_chunks += 1
                    progress(done_chunks, len(chunks))
            return pairs

        pool = ThreadPoolExecutor(max_workers=self.workers)
        try:
            raw = [p for lst in pool.map(extract, chunks) for p in lst]
        except BaseException:  # hủy (KeyboardInterrupt) hoặc lỗi: bỏ các khối chưa chạy thay vì chờ hết rồi mới thoát
            pool.shutdown(wait=False, cancel_futures=True)
            raise
        pool.shutdown()
        return raw

    def _review(self, doc_entries: list[dict], core: dict, domain: str, summary: str) -> list[dict]:
        """Soát các mục của tài liệu bằng LLM theo đợt. Sửa `doc_entries` tại chỗ (`tgt`, `dropped`), trả về danh sách thay đổi."""
        ref_lines = "\n".join(f"- {s} → {t}" for s, t in core.values()) or "(không có)"
        batches = [doc_entries[i : i + REVIEW_BATCH] for i in range(0, len(doc_entries), REVIEW_BATCH)]

        def review_batch(batch: list[dict]) -> list:
            entries_json = json.dumps([{"src": m["src"], "tgt": m["tgt"]} for m in batch], ensure_ascii=False)
            return (
                parse_json_array(
                    self.llm.ask(
                        REVIEW_PROMPTS[self.source_lang].format(domain=domain, summary=summary, reference=ref_lines, entries=entries_json)
                    )
                )
                or []
            )

        with ThreadPoolExecutor(max_workers=self.workers) as review_pool:  # các đợt độc lập nhau; áp kết quả theo thứ tự để ổn định
            reviews = list(review_pool.map(review_batch, batches))
        changes: list[dict] = []
        for batch, result in zip(batches, reviews):
            _apply_review(batch, result, changes)
        return changes


def _merge_pairs(raw: list[tuple[str, str]], full_text: str, core: dict) -> tuple[list[dict], int, int]:
    """Gộp cặp thô: không phân biệt hoa thường, số nhiều về số ít, bỏ mục không có trong văn bản, bầu bản dịch theo phiếu,
    bảng ngành thắng khi xung đột. Trả về (mục đã gộp xếp theo số lần xuất hiện, số mục bị bỏ, số mục trùng bảng ngành)."""
    low_text = full_text.lower()
    groups: dict[str, dict] = {}
    for src, tgt in raw:
        g = groups.setdefault(singular(norm(src)), {"sources": {}, "targets": {}, "first": src})
        g["sources"][src] = g["sources"].get(src, 0) + 1
        t = g["targets"].setdefault(norm(tgt), {"text": tgt, "votes": 0})
        t["votes"] += 1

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
        merged.append(
            {
                "src": display_src,
                "tgt": best["text"],
                "count": count,
                "origin": "doc",
                "votes": best["votes"],
                "alternatives": len(g["targets"]),
            }
        )
    merged.sort(key=lambda m: -m["count"])
    return merged, dropped_absent, core_overrides


def _apply_review(batch: list[dict], result: list, changes: list[dict]) -> None:
    """Áp kết quả soát của một đợt lên các mục của đợt đó, nối thay đổi vào `changes`."""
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


def extract_glossary(  # noqa: PLR0913 - keeps the keyword interface the pipeline, CLI and tests call; new code builds a GlossaryJob
    pdf: Path,
    out_csv: Path,
    llm: LLM,
    core_csv: Path | None = None,
    workers: int = 4,
    review: bool = True,
    log=print,
    progress=None,
    pages: list[int] | None = None,
    pages_spec: str | None = None,
    chunk_tokens: int = CHUNK_TOKENS,
    identity: Path | None = None,
    resume=None,
    source_lang: str = "en",
) -> dict:
    """Chạy lượt 0 (xem `GlossaryJob.run`)."""
    return GlossaryJob(
        pdf, out_csv, llm, core_csv, workers, review, log, progress, pages, pages_spec, chunk_tokens, identity, resume, source_lang
    ).run()
