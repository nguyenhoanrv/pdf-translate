"""Dịch tên mục của một trang mục lục: một request gộp qua lớp tiếng Việt hiện có (luật, bảng thuật ngữ, lượt soát).

Request dùng đúng khuôn mảng JSON của BabelDOC (BATCH_MARKER) để `ProxyState.review_batch` soát được như mọi đoạn khác.
"""
import json
import re
import unicodedata
from pathlib import Path

from ..glossary import load_core
from ..llm import LLMError
from ..memory import source_key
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


def split_prefix(text: str) -> tuple[str, str]:
    """(số mục kèm khoảng trắng, phần tên mục). Phần tên mục là chữ nguồn mà proxy và bộ nhớ dịch khóa theo."""
    m = PREFIX_RE.match(text)
    return (m.group(1) + " ", text[m.end():]) if m else ("", text)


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
    """Điền `toc.texts` (khóa -> bản dịch). False nếu LLM lỗi hoặc trả về sai khuôn: giữ nguyên bản dịch của BabelDOC.

    Mỗi tên mục đi qua `state.lookup` như mọi đoạn khác (chỗ người dùng sửa, bộ nhớ dịch); chỉ các tên còn thiếu mới gửi cho LLM."""
    keyed = toc.keyed()
    if not keyed:
        return False
    prefixes = {key: split_prefix(text)[0] for key, text in keyed}  # số mục dính trong ô tên: tách ra, dịch xong gắn lại
    items = [(key, split_prefix(text)[1]) for key, text in keyed]
    outputs: dict[int, str] = {}
    for i, (_, name) in enumerate(items):
        hit = state.lookup(source_key(name), name.strip())
        if hit:
            outputs[i] = " ".join(unicodedata.normalize("NFC", hit[0]).split())
            state.bump(hit[1])
    pending = [i for i in range(len(items)) if i not in outputs]
    if pending:
        sub = [items[i] for i in pending]
        request = build_request(system_prompt, glossary, sub)
        state.bump("llm_items", len(sub))
        try:
            draft = state.llm.complete([{"role": "user", "content": request}])[0]
            final = draft
            if state.review and outputs_by_id(draft, len(sub)):
                try:
                    final, _ = state.review_batch(request, draft)
                except Exception:  # noqa: BLE001 - lỗi lượt soát không được làm mất bản nháp
                    final = draft
        except LLMError:
            return False
        got = outputs_by_id(final, len(sub)) or outputs_by_id(draft, len(sub))
        if got is None:
            return False
        for j, i in enumerate(pending):
            outputs[i] = got[j]
            state.remember(items[i][1], got[j])
        state.memory.save()
    toc.texts = {key: prefixes[key] + outputs[i] for i, (key, _) in enumerate(items)}
    return True
