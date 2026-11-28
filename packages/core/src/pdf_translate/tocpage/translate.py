"""Dịch tên mục của một trang mục lục: một request gộp qua lớp tiếng Việt hiện có (luật, bảng thuật ngữ, lượt soát).

Request dùng đúng khuôn mảng JSON của BabelDOC (BATCH_MARKER) để `ProxyState.review_batch` soát được như mọi đoạn khác.
"""

import json
import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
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
"""  # noqa: E501 - LLM prompt text, its line breaks are part of the prompt
MAX_GLOSSARY = 80
PREFIX_RE = re.compile(
    r"^([\d０-９]{1,3}(?:[.．][\d０-９]{1,3})*[.．]?|[A-Z](?:\.\d{1,3})+\.?|第[\d０-９]{1,3}[章節編部])\s+(?=\S)"
)  # "10 ", "2.1 ", "A.1 ", "１.１ ", "第3章 "; "A History" không phải số mục


def split_prefix(text: str) -> tuple[str, str]:
    """(số mục kèm khoảng trắng, phần tên mục). Phần tên mục là chữ nguồn mà proxy và bộ nhớ dịch khóa theo."""
    m = PREFIX_RE.match(text)
    return (m.group(1) + " ", text[m.end() :]) if m else ("", text)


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


def _prepare(toc: TocPage) -> tuple[list[tuple[str, str]], dict[str, str]]:
    """(các cặp (khóa, tên mục không có số mục), khóa -> số mục kèm khoảng trắng) của trang."""
    keyed = toc.keyed()
    # số mục dính trong ô tên: tách ra, dịch xong gắn lại; NFKC vì font Noto không có chữ số toàn chiều rộng (１.１ của mục lục Nhật) nên cả
    # mục sẽ không vẽ lại được
    prefixes = {key: unicodedata.normalize("NFKC", split_prefix(text)[0]) for key, text in keyed}
    return [(key, split_prefix(text)[1]) for key, text in keyed], prefixes


def _lookup(state: ProxyState, name: str) -> str | None:
    """Bản dịch đã có của một tên mục (chỗ người dùng sửa, bộ nhớ dịch, phần dở dang), như mọi đoạn khác; None nếu phải gọi LLM."""
    hit = state.lookup(source_key(name), name.strip())
    if not hit:
        return None
    state.bump(hit[1])
    return " ".join(unicodedata.normalize("NFC", hit[0]).split())


def _translate_items(state: ProxyState, glossary: Path | None, system_prompt: str, names: list[str]) -> list[str] | None:
    """Một request gộp (nháp rồi soát) cho `names`; ghi bản dịch vào bộ nhớ dịch. None nếu LLM lỗi hoặc trả về sai khuôn."""
    request = build_request(system_prompt, glossary, [("", n) for n in names])
    state.bump("llm_items", len(names))
    try:
        draft = state.llm.complete([{"role": "user", "content": request}])[0]
        final = draft
        if state.review and outputs_by_id(draft, len(names)):
            try:
                final, _ = state.review_batch(request, draft)
            except Exception:  # noqa: BLE001 - lỗi lượt soát không được làm mất bản nháp
                final = draft
    except LLMError:
        return None
    got = outputs_by_id(final, len(names)) or outputs_by_id(draft, len(names))
    if got is None:
        return None
    for j, name in enumerate(names):
        state.remember(name, got[j])
    state.memory.save()
    return [got[j] for j in range(len(names))]


def translate_page(toc: TocPage, state: ProxyState, glossary: Path | None, system_prompt: str) -> bool:
    """Điền `toc.texts` (khóa -> bản dịch). False nếu LLM lỗi hoặc trả về sai khuôn: giữ nguyên bản dịch của BabelDOC.

    Mỗi tên mục đi qua `state.lookup` như mọi đoạn khác (chỗ người dùng sửa, bộ nhớ dịch); chỉ các tên còn thiếu mới gửi cho LLM."""
    return translate_pages([toc], state, glossary, system_prompt)[0]


def translate_pages(tocs: list[TocPage], state: ProxyState, glossary: Path | None, system_prompt: str, workers: int = 1) -> list[bool]:
    """`translate_page` cho nhiều trang, request của các trang chạy song song (tối đa `workers`). Trả về kết quả từng trang theo thứ tự.

    Kết quả như khi dịch lần lượt từng trang: khi bản dịch của trang trước được tra lại được ở trang sau (phần dở dang hoặc bộ nhớ dịch khi
    phát lại), tên mục đã có ở một trang trước không được gửi lại trong request của trang sau mà chờ trang đó xong rồi tra lại (nên tên mục
    lặp ở nhiều trang như "Exercises" vẫn dịch một kiểu và không tốn tiền hai lần). Trang trước lỗi thì các tên đó được gửi trong một
    request riêng của trang sau."""
    shared = state.resume is not None or state.replay  # khi tuần tự, trang sau tra thấy bản dịch trang trước vừa ghi
    plans = []
    owner: dict[str, int] = {}  # source_key của tên đang chờ LLM -> trang đầu tiên gửi nó
    for p, toc in enumerate(tocs):
        items, prefixes = _prepare(toc)
        outputs: dict[int, str] = {}
        pending: list[int] = []
        waiting: list[int] = []
        for i, (_, name) in enumerate(items):
            key = source_key(name)
            if shared and owner.get(key, p) != p:
                waiting.append(i)
                continue
            text = _lookup(state, name)
            if text is not None:
                outputs[i] = text
            else:
                pending.append(i)
                owner.setdefault(key, p)
        plans.append({"items": items, "prefixes": prefixes, "outputs": outputs, "pending": pending, "waiting": waiting, "ok": bool(items)})

    def run(plan: dict) -> None:
        got = _translate_items(state, glossary, system_prompt, [plan["items"][i][1] for i in plan["pending"]])
        if got is None:
            plan["ok"] = False
            return
        plan["outputs"].update(zip(plan["pending"], got))

    jobs = [plan for plan in plans if plan["ok"] and plan["pending"]]
    if len(jobs) > 1 and workers > 1:
        with ThreadPoolExecutor(max_workers=min(workers, len(jobs))) as pool:
            list(pool.map(run, jobs))
    else:
        for plan in jobs:
            run(plan)

    results = []
    for toc, plan in zip(tocs, plans):
        if plan["ok"] and plan["waiting"]:  # tên mục của trang trước: tra lại bản dịch vừa ghi, thiếu (trang đó lỗi) thì gửi riêng
            missing = []
            for i in plan["waiting"]:
                text = _lookup(state, plan["items"][i][1])
                if text is not None:
                    plan["outputs"][i] = text
                else:
                    missing.append(i)
            if missing:
                got = _translate_items(state, glossary, system_prompt, [plan["items"][i][1] for i in missing])
                if got is None:
                    plan["ok"] = False
                else:
                    plan["outputs"].update(zip(missing, got))
        if plan["ok"]:
            toc.texts = {key: plan["prefixes"][key] + plan["outputs"][i] for i, (key, _) in enumerate(plan["items"])}
        results.append(plan["ok"])
    return results
