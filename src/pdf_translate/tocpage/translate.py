"""Dịch tên mục của một trang mục lục: một request gộp qua lớp tiếng Việt hiện có (luật, bảng thuật ngữ, lượt soát).

Request dùng đúng khuôn mảng JSON của BabelDOC (BATCH_MARKER) để `ProxyState.review_batch` soát được như mọi đoạn khác.
"""
import json
import re
import unicodedata
from pathlib import Path

from ..glossary import load_core
from ..llm import LLMError
from ..review import ProxyState, parse_json_array
from .detect import TocPage

INSTRUCTION = """Dưới đây là tên các mục trên MỘT trang mục lục của sách (layout_label: toc entry). Dịch từng tên mục sang tiếng Việt ngắn gọn, đúng thuật ngữ, theo luật ở trên và glossary.
- Mỗi tên mục là một đơn vị độc lập: không gộp, không tách, không đổi thứ tự.
- Giữ nguyên số, ký hiệu và tên riêng; không thêm số mục hay số trang.
- Bản dịch không dài hơn bản gốc quá nhiều, vì mục lục có chỗ hẹp.
Trả về MỘT mảng JSON cùng độ dài và cùng "id", mỗi phần tử {"id": ..., "output": "tên mục tiếng Việt"}. Không giải thích, không ```json.
"""
MAX_GLOSSARY = 80
PREFIX_RE = re.compile(r"^(\d{1,3}(?:\.\d{1,3})*\.?|[A-Z](?:\.\d{1,3})+\.?)\s+(?=\S)")  # "10 ", "2.1 ", "A.1 "; "A History" không phải số mục


def glossary_lines(glossary: Path | None, texts: list[str]) -> str:
    if not glossary or not glossary.is_file():
        return ""
    blob = " ".join(texts).lower()
    hits = sorted({(s, t) for s, t in load_core(glossary).values() if s.lower() in blob})[:MAX_GLOSSARY]
    return "Glossary (dùng đúng các bản dịch này):\n" + "\n".join(f"- {s} → {t}" for s, t in hits) + "\n\n" if hits else ""


def build_request(system_prompt: str, glossary: Path | None, items: list[tuple[str, str]]) -> str:
    payload = [{"id": i, "input": text, "layout_label": "toc entry"} for i, (_, text) in enumerate(items)]
    return (
        f"{system_prompt.strip()}\n\n{glossary_lines(glossary, [t for _, t in items])}{INSTRUCTION}\n"
        f"## Here is the input:\n\n{json.dumps(payload, ensure_ascii=False, indent=2)}"
    )


def outputs_by_id(raw: str, count: int) -> dict[int, str] | None:
    items = parse_json_array(raw)
    if not items:
        return None
    out: dict[int, str] = {}
    for it in items:
        if isinstance(it, dict) and str(it.get("id", "")).isdigit() and isinstance(it.get("output"), str):
            text = " ".join(unicodedata.normalize("NFC", it["output"]).split())
            if text:
                out[int(it["id"])] = text
    return out if len(out) == count else None


def translate_page(toc: TocPage, state: ProxyState, glossary: Path | None, system_prompt: str) -> bool:
    """Điền `toc.texts` (khóa -> bản dịch). False nếu LLM lỗi hoặc trả về sai khuôn: giữ nguyên bản dịch của BabelDOC."""
    keyed = toc.keyed()
    if not keyed:
        return False
    prefixes = {key: m.group(1) + " " if (m := PREFIX_RE.match(text)) else "" for key, text in keyed}  # số mục dính trong ô tên: tách ra, dịch xong gắn lại
    items = [(key, text[len(prefixes[key]):]) for key, text in keyed]
    request = build_request(system_prompt, glossary, items)
    try:
        draft = state.llm.complete([{"role": "user", "content": request}])[0]
        final = draft
        if state.review and outputs_by_id(draft, len(items)):
            try:
                final, _ = state.review_batch(request, draft)
            except Exception:  # noqa: BLE001 - lỗi lượt soát không được làm mất bản nháp
                final = draft
    except LLMError:
        return False
    outputs = outputs_by_id(final, len(items)) or outputs_by_id(draft, len(items))
    if outputs is None:
        return False
    toc.texts = {key: prefixes[key] + outputs[i] for i, (key, _) in enumerate(items)}
    return True
