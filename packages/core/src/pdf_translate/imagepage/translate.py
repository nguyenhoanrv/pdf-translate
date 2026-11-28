"""Dịch các khối chữ của trang ảnh bằng đúng lớp tiếng Việt hiện có: bảng thuật ngữ, prompt hệ thống, nháp, soát, chốt chặn.

Không viết lại logic dịch nào: mỗi trang dựng một request giống hệt request batch mà BabelDOC gửi (prompt, luật, bảng thuật
ngữ, rồi `BATCH_MARKER` và mảng JSON `{id, input, layout_label}`), đưa thẳng vào `ProxyState.handle` trong tiến trình, không
qua HTTP. Nhờ vậy lượt soát và các chốt chặn số, placeholder, độ dài chạy y như đường cũ.

Bộ nhớ đệm `imagepage-cache.json` (trong thư mục đầu ra) khóa theo model, bản prompt, bảng thuật ngữ và chữ nguồn của trang:
dịch lại sau khi chỉnh cách vẽ không gọi LLM.
"""

import csv
import hashlib
import json
import re
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

from .. import resource_path
from ..cjk import has_cjk, strip_cjk_spaces
from ..events import cancel_requested
from ..review import BATCH_MARKER, ProxyState, parse_json_array
from ..source_lang import system_prompt
from .layout import Block

PROMPT_VERSION = "1"
MAX_BLOCKS_PER_REQUEST = 40  # trang dài hơn thì chia, như BabelDOC chia theo ngưỡng token
MAX_CHARS_PER_REQUEST = 6000

STRUCTURE_RULES = """Follow all rules strictly.

## Structure Rules
1. Keep **the same number of paragraphs as the input**.
2. Treat each input paragraph **as an independent, fixed unit**.
   → Do NOT merge paragraphs, split paragraphs, or move content between paragraphs.
3. Inside each paragraph, you may adjust word order for fluency, but:
   - Do NOT change the meaning.
   - Do NOT move placeholders, tags, or code outside their paragraph.
4. Translate ALL human-readable content into vi.

## Do NOT Modify
- Tags (e.g., <style>, <b>, <code>): keep them exactly the same.
  *Translate tag-internal text except code blocks (<code>…</code>)*.
- Placeholders: `{v1}`, `{name}`, `%s`, `%d`, `[[...]]`, `%%...%%` — keep exactly unchanged.
- JSON keys or structure.

## Glossary
If a glossary is provided:
- Always use the exact target term.
- Apply glossary items even inside tags or when broken by hyphens/line breaks.
- If glossary does NOT include a term, translate it naturally.

## Output Format
Return a JSON array of the same length.
For each item:
- Keep the same "id" and remove other fields like "input" and "layout_label".
- Add "output" with the translated text only.
- No extra text, no ```json blocks.

## Style
- Produce fluent, professional vi.
- Preserve punctuation unless needed for target language fluency.

### Example
Input:
[
    {
    "id": 0,
    "input": "Run tests <b>now</b>",
    "layout_label": "button"
    }
]
Output:
[
    {
    "id": 0,
    "output": "Chạy test <b>ngay</b>"
    }
]
"""

LABELS = {"text": "plain text"}


@dataclass
class PageResult:
    outputs: dict[int, str]  # id khối -> bản dịch (có thể chứa thẻ <b>)
    unchanged: list[int] = field(default_factory=list)  # khối còn nguyên văn nguồn: người duyệt xem có phải tên riêng không
    missing: list[int] = field(default_factory=list)  # khối mô hình không trả về, giữ nguyên văn
    cached: bool = False


def load_glossary(path: Path | None) -> list[tuple[str, str]]:
    if path is None or not Path(path).is_file():
        return []
    with open(path, encoding="utf-8", newline="") as f:
        return [(row["source"].strip(), row["target"].strip()) for row in csv.DictReader(f) if row.get("source") and row.get("target")]


def glossary_hash(entries: list[tuple[str, str]]) -> str:
    return hashlib.sha256(json.dumps(sorted(entries), ensure_ascii=False).encode()).hexdigest()[:16]


def relevant_terms(entries: list[tuple[str, str]], text: str) -> list[tuple[str, str]]:
    """Các mục thuật ngữ có xuất hiện trong chữ của trang (như BabelDOC chỉ đưa mục liên quan vào prompt).

    Thuật ngữ có chữ CJK khớp chuỗi con (chữ Nhật không có ranh giới từ: 機械学習 nằm trong 機械学習の手法); thuật ngữ Latin giữ ranh giới
    từ."""
    text = strip_cjk_spaces(text)
    found = []
    for src, tgt in entries:
        if has_cjk(src):
            hit = strip_cjk_spaces(src).lower() in text.lower()
        else:
            hit = re.search(rf"(?<!\w){re.escape(src)}(?!\w)", text, re.I) is not None
        if hit:
            found.append((src, tgt))
    return found


def build_request(blocks: list[Block], terms: list[tuple[str, str]], hints: list[str], source_lang: str = "en") -> str:
    """Request batch cùng cấu trúc với request của BabelDOC để `ProxyState.handle` nhận ra và soát."""
    system = system_prompt(source_lang).strip()
    extra = resource_path("prompts", "image-page-vi.txt").read_text(encoding="utf-8").strip()
    parts = [system, extra, STRUCTURE_RULES]
    if hints:
        parts.append("## Contextual Hints for Better Translation\n" + "\n".join(f"{n}. {h}" for n, h in enumerate(hints, 1)))
    if terms:
        rows = "\n".join(f"| {s} | {t} |" for s, t in terms)
        parts.append(f"## Glossary Tables\n\n### Glossary: ai-vi\n\n| Source Term | Target Term |\n|-------------|-------------|\n{rows}")
    items = [{"id": b.id, "input": b.marked, "layout_label": LABELS.get(b.label, b.label)} for b in blocks]
    parts.append(f"{BATCH_MARKER}\n\n{json.dumps(items, ensure_ascii=False, indent=2)}")
    return "\n\n".join(parts)


def chunk_blocks(blocks: list[Block]) -> list[list[Block]]:
    chunks, current, chars = [], [], 0
    for b in blocks:
        if current and (len(current) >= MAX_BLOCKS_PER_REQUEST or chars + len(b.marked) > MAX_CHARS_PER_REQUEST):
            chunks.append(current)
            current, chars = [], 0
        current.append(b)
        chars += len(b.marked)
    if current:
        chunks.append(current)
    return chunks


def _strip_tags(text: str) -> str:
    return re.sub(r"</?b>", "", text)


class PageTranslator:
    """Dịch khối của từng trang ảnh qua `ProxyState` (nháp, soát, chốt chặn) với bộ nhớ đệm trên đĩa."""

    def __init__(  # noqa: PLR0913 - keyword interface that the pipeline and the tests call
        self,
        state: ProxyState,
        glossary: Path | None,
        cache_path: Path | None = None,
        ignore_cache: bool = False,
        parallel: int = 4,
        log: Callable = print,
        source_lang: str = "en",
    ):
        self.state = state
        self.source_lang = source_lang
        self.entries = load_glossary(glossary)
        self.glossary_key = glossary_hash(self.entries)
        self.cache_path = cache_path
        self.ignore_cache = ignore_cache
        self.parallel = max(1, parallel)
        self.log = log
        self._lock = threading.Lock()
        self._cache: dict = {}
        if cache_path and cache_path.is_file() and not ignore_cache:
            try:
                data = json.loads(cache_path.read_text(encoding="utf-8"))
                self._cache = data.get("entries", {}) if data.get("version") == PROMPT_VERSION else {}
            except (OSError, ValueError):
                self._cache = {}

    def _key(self, blocks: list[Block], hint: str | None = None) -> str:
        payload = [
            PROMPT_VERSION,
            self.state.llm.model,
            self.state.review_llm.model if self.state.review else None,
            self.glossary_key,
            [(b.id, b.label, b.marked) for b in blocks],
        ]
        if self.source_lang != "en":
            payload.append(self.source_lang)  # khóa tiếng Anh không đổi: cache cũ vẫn trúng
        if hint:
            payload.append(hint)  # nhãn trong hình: đổi câu ngữ cảnh thì dịch lại; trang ảnh (không hint) giữ khóa cũ
        return hashlib.sha256(json.dumps(payload, ensure_ascii=False).encode()).hexdigest()

    def _save(self) -> None:
        if not self.cache_path:
            return
        tmp = self.cache_path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"version": PROMPT_VERSION, "entries": self._cache}, ensure_ascii=False), encoding="utf-8")
        tmp.replace(self.cache_path)

    def _ask(self, blocks: list[Block], hints: list[str]) -> dict[int, str]:
        page_text = " ".join(b.text for b in blocks)
        request = build_request(blocks, relevant_terms(self.entries, page_text), hints, self.source_lang)
        code, payload = self.state.handle({"messages": [{"role": "user", "content": request}], "temperature": 0.0})
        if code != 200:
            raise RuntimeError(payload.get("error", {}).get("message", f"nhà cung cấp trả mã {code}"))
        items = parse_json_array(payload["choices"][0]["message"]["content"]) or []
        return {
            int(it["id"]): str(it.get("output", "")).strip()
            for it in items
            if isinstance(it, dict) and "id" in it and str(it["id"]).lstrip("-").isdigit()
        }

    def translate_page(self, index: int, total: int, blocks: list[Block], hint: str | None = None) -> PageResult:
        """Dịch mọi khối `translate` của một trang. Lỗi nhà cung cấp ném RuntimeError nêu số trang (không để trang trắng).

        `hint` thay câu mô tả ngữ cảnh mặc định (trang ảnh hay slide), ví dụ cho nhãn trong hình của trang có lớp chữ."""
        if cancel_requested.is_set():
            raise KeyboardInterrupt
        todo = [b for b in blocks if b.translate]
        if not todo:
            return PageResult({})
        key = self._key(todo, hint)
        with self._lock:
            hit = self._cache.get(key)
        if hit is not None:
            outputs = {int(k): v for k, v in hit["outputs"].items()}
            return self._finish(todo, outputs, cached=True)
        title = next((b.text for b in todo if b.label == "title"), None)
        hints = [
            hint
            or f"This is page {index + 1} of {total} of a document made of images (a slide or a scanned page); each item is one text block "
            f"of that page, in reading order."
        ]
        if title:
            hints.append(f"Title of this page: {title}")
        outputs: dict[int, str] = {}
        try:
            for chunk in chunk_blocks(todo):
                if cancel_requested.is_set():
                    raise KeyboardInterrupt
                outputs.update(self._ask(chunk, hints))
                missing = [b for b in chunk if not outputs.get(b.id)]
                if missing and cancel_requested.is_set():
                    raise KeyboardInterrupt
                if missing:  # một lần thử lại riêng các khối còn thiếu
                    outputs.update({k: v for k, v in self._ask(missing, hints).items() if v})
        except KeyboardInterrupt:
            raise
        except Exception as e:  # noqa: BLE001
            raise RuntimeError(f"không dịch được trang {index + 1}: {e}") from e
        result = self._finish(todo, outputs, cached=False)
        if not result.missing:
            with self._lock:
                self._cache[key] = {"outputs": {str(k): v for k, v in result.outputs.items()}}
                self._save()
        return result

    def _finish(self, todo: list[Block], outputs: dict[int, str], cached: bool) -> PageResult:
        final: dict[int, str] = {}
        missing, unchanged = [], []
        for b in todo:
            out = outputs.get(b.id, "")
            if not _strip_tags(out).strip():  # rỗng hoặc chỉ còn thẻ: coi như mô hình không trả về, giữ nguyên văn thay vì xóa chữ gốc
                missing.append(b.id)
                final[b.id] = b.marked  # không bao giờ để khối rỗng: giữ nguyên văn
                continue
            final[b.id] = out
            if _strip_tags(out).strip().casefold() == b.text.strip().casefold():
                unchanged.append(b.id)
        return PageResult(final, unchanged, missing, cached)

    def translate_pages(
        self, pages: dict[int, list[Block]], total: int, progress: Callable[[int, int], None] | None = None
    ) -> dict[int, PageResult]:
        """Dịch song song các trang (`parallel` trang một lúc). Trả về {chỉ số trang: kết quả}."""
        results: dict[int, PageResult] = {}
        done = 0
        pool = ThreadPoolExecutor(max_workers=min(self.parallel, max(1, len(pages))))
        futures = {i: pool.submit(self.translate_page, i, total, blocks) for i, blocks in pages.items()}
        try:
            for i, fut in futures.items():
                results[i] = fut.result()
                done += 1
                if progress:
                    progress(done, len(pages))
        finally:
            pool.shutdown(wait=False, cancel_futures=True)
        return results
