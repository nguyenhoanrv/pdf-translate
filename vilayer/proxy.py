"""Proxy OpenAI-compatible cho lớp tiếng Việt: dịch nháp rồi soát trước khi trả về BabelDOC.

BabelDOC gọi POST /v1/chat/completions tới proxy này như gọi OpenAI. Proxy chuyển tiếp nguyên request lên
provider thật (OpenRouter) để lấy bản nháp, rồi cho một lượt "biên tập viên" soát lỗi nghĩa, chính tả, thuật ngữ
theo glossary có trong prompt, giữ nguyên placeholder và số liệu. Nếu bản soát làm mất placeholder hoặc lệch độ dài
quá 40% so với nháp thì trả lại nháp. Mọi lần soát có thay đổi được ghi vào file JSONL để kiểm tra.

Chạy (qua spike/with-env.sh để có key):
  spike/with-env.sh uv run --python 3.12 --with openai python -I vilayer/proxy.py --port 8765 --log spike/out/review.jsonl
Rồi dịch với: --openai-compatible-base-url http://127.0.0.1:8765/v1
Biến môi trường: OPENROUTER_API_KEY, LLM_BASE_URL, LLM_MODEL; REVIEW_MODEL (mặc định = LLM_MODEL); REVIEW=0 để tắt soát.
"""
import argparse
import json
import os
import re
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

REVIEW_PROMPT = """Bạn là biên tập viên bản dịch kỹ thuật Anh→Việt. Dưới đây là yêu cầu dịch gốc (gồm luật, glossary và đoạn nguồn) và bản dịch nháp.

Soát bản nháp theo thứ tự ưu tiên:
1. Lỗi nghĩa và lỗi chính tả làm đổi nghĩa (ví dụ "dịch máy" thành "dịch máu", số liệu sai, phủ định bị mất, câu bị bỏ sót hoặc thêm vào). Đối chiếu từng câu với đoạn nguồn; nếu bản nháp thiếu câu nào so với nguồn thì dịch bổ sung câu đó vào đúng vị trí, nếu thừa câu thì bỏ.
2. Thuật ngữ phải đúng glossary trong yêu cầu và nhất quán. Mục tham khảo (bắt đầu bằng [số] hoặc tác giả và năm) mà bị dịch sang tiếng Việt cũng là lỗi loại này: trả nó về nguyên văn tiếng Anh của nguồn.
3. KHÔNG sửa văn phong, không đổi cách diễn đạt, không thay từ đồng nghĩa. Chỉ sửa khi có lỗi loại 1 hoặc 2. Nếu không có lỗi loại 1 hoặc 2, chép lại nguyên văn bản nháp.

Luật về tiếng Anh và tiếng Việt:
- CHỈ giữ tiếng Anh với tên riêng, tên mô hình và hệ thống, từ viết tắt, tên tập dữ liệu, tên hội nghị, tên thư viện. Mọi cụm từ thường, kể cả tiêu đề mục ("Model Variations" phải là "Biến thể mô hình"), chú thích hình và bảng, đều ở tiếng Việt. Không đổi một tiêu đề hay cụm từ đã dịch đúng về tiếng Anh.
- Mục trong danh sách tham khảo (tác giả, năm, tên bài, tên tạp chí hoặc hội nghị, số trang, arXiv) giữ nguyên tiếng Anh toàn bộ; không dịch tên bài báo.
Tuyệt đối giữ nguyên mọi placeholder, tag, công thức, trích dẫn, số và dấu chú thích đúng như bản nháp.

Nếu bản nháp đã đúng, chép lại nguyên văn bản nháp. Chỉ in bản dịch cuối cùng: không giải thích, không ghi chú, không thêm câu như "bản nháp đã đúng".

=== YÊU CẦU DỊCH GỐC ===
{request}

=== BẢN NHÁP ===
{draft}
"""

BATCH_REVIEW_PROMPT = """Bạn là biên tập viên bản dịch kỹ thuật Anh→Việt. Dưới đây là yêu cầu dịch gốc (luật, glossary, và mảng JSON các đoạn nguồn) và bản dịch nháp dạng mảng JSON cùng id.

Soát từng đoạn theo thứ tự ưu tiên:
1. Lỗi nghĩa và lỗi chính tả làm đổi nghĩa (ví dụ "dịch máy" thành "dịch máu", số liệu sai, phủ định bị mất, câu bị bỏ sót hoặc thêm vào). Đối chiếu từng câu với đoạn nguồn; nếu bản nháp thiếu câu nào so với nguồn thì dịch bổ sung câu đó vào đúng vị trí, nếu thừa câu thì bỏ cùng id.
2. Thuật ngữ phải đúng glossary trong yêu cầu và nhất quán. Mục tham khảo (bắt đầu bằng [số] hoặc tác giả và năm) mà bị dịch sang tiếng Việt cũng là lỗi loại này: trả nó về nguyên văn tiếng Anh của nguồn giữa các đoạn.
3. KHÔNG sửa văn phong, không đổi cách diễn đạt, không thay từ đồng nghĩa. Chỉ sửa khi có lỗi loại 1 hoặc 2. Nếu không có lỗi loại 1 hoặc 2, chép lại nguyên văn bản nháp.

Luật về tiếng Anh và tiếng Việt:
- CHỈ giữ tiếng Anh với tên riêng, tên mô hình và hệ thống, từ viết tắt, tên tập dữ liệu, tên hội nghị, tên thư viện. Mọi cụm từ thường, kể cả tiêu đề mục (layout_label là title hoặc section header; "Model Variations" phải là "Biến thể mô hình"), chú thích hình và bảng, đều ở tiếng Việt. Không đổi một tiêu đề hay cụm từ đã dịch đúng về tiếng Anh.
- Mục trong danh sách tham khảo (tác giả, năm, tên bài, tên tạp chí hoặc hội nghị, số trang, arXiv) giữ nguyên tiếng Anh toàn bộ; không dịch tên bài báo.
Tuyệt đối giữ nguyên mọi placeholder, tag, công thức, trích dẫn, số và dấu chú thích đúng như bản nháp. Không gộp, không tách, không đổi thứ tự đoạn.

Trả về MỘT mảng JSON cùng độ dài và cùng "id", mỗi phần tử {{"id": ..., "output": "bản dịch cuối"}}. Đoạn nào đã đúng thì chép nguyên văn nháp. Không giải thích, không ghi chú, không ```json.

=== YÊU CẦU DỊCH GỐC ===
{request}

=== BẢN NHÁP (JSON) ===
{draft}
"""

PLACEHOLDER_RE = re.compile(r"\{v?\d+\}|\[\[.*?\]\]|%%.*?%%|<[^>]+>|\d+(?:[.,]\d+)?")


def placeholders(text: str) -> list[str]:
    return sorted(PLACEHOLDER_RE.findall(text))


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
    return value if isinstance(value, list) else None


STRICT_RE = re.compile(r"\{v?\d+\}|\[\[.*?\]\]|%%.*?%%|<[^>]+>")
NUMBER_RE = re.compile(r"\d+(?:[.,]\d+)?")


def acceptable(source_text: str, draft_text: str, edited_text: str) -> str | None:
    """None nếu bản soát chấp nhận được, ngược lại là lý do từ chối. So với ĐOẠN NGUỒN, vì nháp có thể chứa chính lỗi cần sửa."""
    if sorted(STRICT_RE.findall(edited_text)) != sorted(STRICT_RE.findall(draft_text)):
        return "placeholder"
    src_numbers = sorted(NUMBER_RE.findall(source_text)) if source_text else None
    if src_numbers is not None and sorted(NUMBER_RE.findall(edited_text)) != src_numbers:
        # chỉ từ chối khi bản soát làm số lệch nguồn mà nháp vốn đúng số
        if sorted(NUMBER_RE.findall(draft_text)) == src_numbers:
            return "numbers"
    base = source_text or draft_text
    ratio = len(edited_text) / max(1, len(base))
    if ratio < 0.5 or ratio > 1.7:
        return f"length ratio {ratio:.2f} vs source"
    return None


def source_of_single(request_text: str) -> str:
    marker = "Now translate the following text:"
    return request_text.split(marker, 1)[1].strip() if marker in request_text else ""


def sources_of_batch(request_text: str) -> dict[str, str]:
    marker = "## Here is the input:"
    if marker not in request_text:
        return {}
    items = parse_json_array(request_text.split(marker, 1)[1]) or []
    return {str(it.get("id")): str(it.get("input", "")) for it in items if isinstance(it, dict)}


def review_batch(request_text: str, draft: str) -> tuple[str, str]:
    """Soát mảng JSON nhiều đoạn. Trả về (JSON cuối, trạng thái) với trạng thái: kept | changed:N | rejected."""
    draft_items = parse_json_array(draft)
    if not draft_items or not all(isinstance(it, dict) and "id" in it and "output" in it for it in draft_items):
        return draft, "rejected"
    prompt = BATCH_REVIEW_PROMPT.format(request=request_text, draft=json.dumps(draft_items, ensure_ascii=False, indent=1))
    resp = STATE.client.chat.completions.create(
        model=STATE.review_model, messages=[{"role": "user", "content": prompt}], temperature=0.0
    )
    edited_items = parse_json_array(resp.choices[0].message.content or "")
    if not edited_items:
        return draft, "rejected"
    edited_by_id = {str(it.get("id")): str(it.get("output", "")) for it in edited_items if isinstance(it, dict)}
    sources = sources_of_batch(request_text)
    final_items, changed = [], 0
    for it in draft_items:
        d = str(it["output"])
        src = sources.get(str(it["id"]), "")
        if src and is_reference_entry(src):
            if d.strip() != src.strip():
                STATE.log({"ts": time.time(), "status": "changed", "reason": "reference kept verbatim", "draft": d, "final": src})
                changed += 1
            final_items.append({"id": it["id"], "output": src})
            continue
        e = edited_by_id.get(str(it["id"]), "").strip()
        if e and e != d.strip():
            reason = acceptable(sources.get(str(it["id"]), ""), d, e)
            if reason is None:
                final_items.append({"id": it["id"], "output": e})
                changed += 1
                STATE.log({"ts": time.time(), "status": "changed", "draft": d, "final": e})
                continue
            STATE.log({"ts": time.time(), "status": "rejected", "reason": reason, "draft": d, "edited": e})
        final_items.append({"id": it["id"], "output": d})
    if changed == 0:
        return draft, "kept"
    return json.dumps(final_items, ensure_ascii=False), f"changed:{changed}"


class State:
    def __init__(self, args):
        from openai import OpenAI

        key = os.environ.get("OPENROUTER_API_KEY")
        if not key:
            sys.exit("thiếu OPENROUTER_API_KEY; chạy qua spike/with-env.sh")
        self.client = OpenAI(api_key=key, base_url=os.environ.get("LLM_BASE_URL", "https://openrouter.ai/api/v1"))
        self.model = os.environ.get("LLM_MODEL", "deepseek/deepseek-chat")
        self.review_model = os.environ.get("REVIEW_MODEL", self.model)
        self.review = os.environ.get("REVIEW", "1") != "0"
        self.log_path = args.log
        self.lock = threading.Lock()
        self.stats = {"requests": 0, "reviewed": 0, "changed": 0, "rejected": 0, "passthrough": 0}

    def log(self, record: dict):
        if not self.log_path:
            return
        with self.lock:
            with open(self.log_path, "a", encoding="utf-8") as f:
                f.write(json.dumps(record, ensure_ascii=False) + "\n")


STATE: State | None = None

# Mục tham khảo. BabelDOC gửi số thứ tự "[1]" thành placeholder {v1}, gộp nhiều mục vào một đoạn, chèn thẻ <style>,
# và một mục có thể bị cắt ngang cột thành mảnh không có tên tác giả. Nhận dạng theo nội dung sau khi bỏ thẻ/placeholder:
#   (a) mở đầu bằng danh sách tác giả "Tên Họ, Tên Họ, and Tên Họ." / "Tên Họ. 2018."  hoặc
#   (b) có dấu hiệu nơi xuất bản (arXiv, CoRR, In Proceedings..., pages 12–34, 9(8):1735) và không phải văn thân bài.
TAG_RE = re.compile(r"</?style[^>]*>|\{v\d+\}|^\s*\[\d+\]\s*")
NAME = r"[A-ZÀ-Ý][\w\-'’.]*(?:\s+[A-ZÀ-Ý][\w\-'’.]*){0,4}"
AUTHORS_RE = re.compile(rf"^\s*{NAME}(?:,\s*{NAME})*(?:,?\s+and\s+{NAME})?\.\s+(?:(?:19|20)\d\d[a-z]?\.\s+)?[A-Z]")
VENUE_RE = re.compile(r"arXiv|CoRR|\bIn\s+(?:Proceedings|Proc\.|Advances|International|Conference|Workshop|Association|ICLR|ICML|NIPS|NeurIPS|ACL|EMNLP|NAACL|CVPR)|\bpages?\s+\d+\s*[–-]\s*\d+|\b\d+\(\d+\):\d+")
YEAR_RE = re.compile(r"\b(?:19|20)\d\d\b")
BODY_RE = re.compile(r"\b(?:we|our|this paper|this work|these|which|that|can|is|are)\b", re.I)


def is_reference_entry(text: str) -> bool:
    plain = TAG_RE.sub("", text).strip()
    if not YEAR_RE.search(plain):
        return False
    if AUTHORS_RE.match(plain):
        return True
    return VENUE_RE.search(plain) is not None and len(BODY_RE.findall(plain)) <= 1


def request_kind(messages: list[dict]) -> str | None:
    """'single' cho mẫu một đoạn, 'batch' cho mẫu mảng JSON nhiều đoạn, None nếu không phải request dịch."""
    text = "\n".join(str(m.get("content", "")) for m in messages)
    if "## Here is the input:" in text:
        return "batch"
    if "Now translate the following text:" in text:
        return "single"
    return None


def review_draft(request_text: str, draft: str) -> tuple[str, str]:
    """Trả về (bản cuối, trạng thái) với trạng thái: kept | changed | rejected."""
    src = source_of_single(request_text)
    if src and is_reference_entry(src):
        return (src, "changed") if draft.strip() != src.strip() else (draft, "kept")
    prompt = REVIEW_PROMPT.format(request=request_text, draft=draft)
    resp = STATE.client.chat.completions.create(
        model=STATE.review_model, messages=[{"role": "user", "content": prompt}], temperature=0.0
    )
    edited = (resp.choices[0].message.content or "").strip()
    if not edited or edited == draft.strip():
        return draft, "kept"
    reason = acceptable(source_of_single(request_text), draft, edited)
    if reason:
        STATE.log({"ts": time.time(), "status": "rejected", "reason": reason, "draft": draft, "edited": edited})
        return draft, "rejected"
    return edited, "changed"


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # keep-alive, client OpenAI giữ kết nối; HTTP/1.0 làm nó gặp "server disconnected" rồi retry

    def log_message(self, fmt, *args):  # im lặng, chỉ in lỗi
        pass

    def _json(self, code: int, payload: dict):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.rstrip("/").endswith("/models"):
            self._json(200, {"object": "list", "data": [{"id": STATE.model, "object": "model"}]})
        else:
            self._json(200, {"status": "ok", "stats": STATE.stats})

    def do_POST(self):
        if not self.path.rstrip("/").endswith("/chat/completions"):
            self._json(404, {"error": "unsupported path"})
            return
        length = int(self.headers.get("Content-Length", "0"))
        try:
            req = json.loads(self.rfile.read(length).decode("utf-8"))
        except json.JSONDecodeError:
            self._json(400, {"error": "bad json"})
            return
        STATE.stats["requests"] += 1
        messages = req.get("messages", [])
        kwargs = {k: v for k, v in req.items() if k in ("temperature", "max_tokens", "top_p") and v is not None}
        kwargs.pop("stream", None)
        try:
            draft_resp = STATE.client.chat.completions.create(model=STATE.model, messages=messages, **kwargs)
        except Exception as e:  # noqa: BLE001
            self._json(502, {"error": {"message": str(e), "type": "upstream_error"}})
            return
        draft = draft_resp.choices[0].message.content or ""
        final, status = draft, "passthrough"
        kind = request_kind(messages)
        request_text = "\n\n".join(str(m.get("content", "")) for m in messages)
        if STATE.review and draft.strip() and kind:
            try:
                final, status = review_batch(request_text, draft) if kind == "batch" else review_draft(request_text, draft)
            except Exception as e:  # noqa: BLE001
                final, status = draft, f"review_error: {e}"
            STATE.stats["reviewed"] += 1
            if status.startswith("changed"):
                STATE.stats["changed"] += int(status.split(":")[1]) if ":" in status else 1
                if kind == "single":
                    STATE.log({"ts": time.time(), "status": "changed", "draft": draft, "final": final})
            elif status == "rejected":
                STATE.stats["rejected"] += 1
        else:
            STATE.stats["passthrough"] += 1
        if STATE.dump is not None:
            STATE.dump.write(json.dumps({"ts": time.time(), "kind": kind, "status": status, "sources": sources_of_batch(request_text) if kind == "batch" else source_of_single("\n\n".join(str(m.get("content", "")) for m in messages)), "draft": draft, "final": final}, ensure_ascii=False) + "\n")
            STATE.dump.flush()
        payload = draft_resp.model_dump()
        payload["choices"][0]["message"]["content"] = final
        payload.setdefault("vilayer", {})["review"] = status
        self._json(200, payload)


def main():
    global STATE
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--log", help="file JSONL ghi các lần soát có thay đổi hoặc bị từ chối")
    ap.add_argument("--dump", help="file JSONL ghi MỌI request dịch (nguồn, nháp, kết quả) để gỡ lỗi")
    args = ap.parse_args()
    STATE = State(args)
    STATE.dump = open(args.dump, "a", encoding="utf-8") if args.dump else None
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"proxy lớp tiếng Việt chạy tại http://127.0.0.1:{args.port}/v1 | model={STATE.model} | review={STATE.review} ({STATE.review_model})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        print("stats:", json.dumps(STATE.stats), flush=True)


if __name__ == "__main__":
    main()
