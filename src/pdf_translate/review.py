"""Proxy OpenAI-compatible đứng giữa BabelDOC và nhà cung cấp LLM: dịch nháp rồi soát trước khi trả về.

BabelDOC chỉ nói chuyện với endpoint OpenAI-compatible, nên proxy này vừa là bộ chuyển đổi sang mọi nhà cung cấp
LiteLLM hỗ trợ, vừa là chỗ đặt lượt soát của lớp tiếng Việt. Với mỗi request dịch, proxy lấy bản nháp từ model
dịch, rồi cho một "biên tập viên" soát lỗi nghĩa, số, thuật ngữ và câu thiếu/thừa. Chốt chặn so bản soát với ĐOẠN
NGUỒN (placeholder, số, tỷ lệ độ dài); hỏng thì trả lại nháp. Mục tham khảo được trả nguyên văn, không gọi LLM.
"""
import json
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from .llm import LLM, LLMError
from .memory import TranslationMemory, source_key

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

BATCH_MARKER = "## Here is the input:"
SINGLE_MARKER = "Now translate the following text:"

STRICT_RE = re.compile(r"\{v?\d+\}|\[\[.*?\]\]|%%.*?%%|<[^>]+>")
NUMBER_RE = re.compile(r"\d+(?:[.,]\d+)?")
SEPARATOR_RE = re.compile(r"(?<=\d)[.,](?=\d)")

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


def acceptable(source_text: str, draft_text: str, edited_text: str) -> str | None:
    """None nếu bản soát chấp nhận được, ngược lại là lý do từ chối. So với ĐOẠN NGUỒN, vì nháp có thể chứa chính lỗi cần sửa."""
    if sorted(STRICT_RE.findall(edited_text)) != sorted(STRICT_RE.findall(draft_text)):
        return "placeholder"
    src_numbers = sorted(NUMBER_RE.findall(source_text)) if source_text else None
    if src_numbers is not None and sorted(NUMBER_RE.findall(edited_text)) != src_numbers:
        if sorted(NUMBER_RE.findall(draft_text)) == src_numbers:  # nháp vốn đúng số, bản soát làm lệch
            return "numbers"
    base = source_text or draft_text
    ratio = len(edited_text) / max(1, len(base))
    if ratio < 0.5 or ratio > 1.7:
        return f"length ratio {ratio:.2f} vs source"
    return None


def override_problem(source: str | None, text: str) -> str | None:
    """Chốt chặn cho bản sửa tay: None nếu dùng được, ngược lại là lý do.

    Placeholder và thẻ (`{v1}`, `<style id='2'>`) phải giữ đúng như chữ nguồn, vì BabelDOC dùng chúng để dựng công thức và kiểu chữ.
    Số phải giữ nguyên chữ số (dấu phân cách thập phân hay hàng nghìn được đổi tự do: 3.5 hay 3,5)."""
    if not text.strip():
        return "bản dịch rỗng"
    if source is None:
        return None
    if sorted(STRICT_RE.findall(text)) != sorted(STRICT_RE.findall(source)):
        return "placeholder hoặc thẻ khác chữ nguồn"
    digits = lambda s: sorted(SEPARATOR_RE.sub("", n) for n in NUMBER_RE.findall(STRICT_RE.sub(" ", s)))  # noqa: E731
    if digits(text) != digits(source):
        return "số khác chữ nguồn"
    return None


def source_of_single(request_text: str) -> str:
    return request_text.split(SINGLE_MARKER, 1)[1].strip() if SINGLE_MARKER in request_text else ""


def sources_of_batch(request_text: str) -> dict[str, str]:
    if BATCH_MARKER not in request_text:
        return {}
    items = parse_json_array(request_text.split(BATCH_MARKER, 1)[1]) or []
    return {str(it.get("id")): str(it.get("input", "")) for it in items if isinstance(it, dict)}


def request_kind(request_text: str) -> str | None:
    """'single' cho mẫu một đoạn, 'batch' cho mẫu mảng JSON nhiều đoạn, None nếu không phải request dịch."""
    if BATCH_MARKER in request_text:
        return "batch"
    if SINGLE_MARKER in request_text:
        return "single"
    return None


def is_connectivity_probe(request_text: str) -> bool:
    """Lời gọi thử kết nối của pdf2zh_next: dịch đúng chữ "Hello" bằng khuôn "machine translation engine"."""
    return "machine translation engine" in request_text and request_text.rstrip().endswith("Hello")


def split_batch(request_text: str) -> tuple[str, list[dict], str] | None:
    """Tách chữ của request theo lô thành (phần trước mảng, các mục, phần sau mảng); None nếu không đọc được mảng."""
    if BATCH_MARKER not in request_text:
        return None
    head, rest = request_text.split(BATCH_MARKER, 1)
    body = rest.lstrip()
    try:
        items, end = json.JSONDecoder().raw_decode(body)
    except json.JSONDecodeError:
        return None
    if not isinstance(items, list) or not all(isinstance(it, dict) and "id" in it for it in items):
        return None
    return head + BATCH_MARKER + rest[: len(rest) - len(body)], items, body[end:]


def _with_batch_items(messages: list[dict], items: list[dict]) -> list[dict]:
    """Bản sao `messages` trong đó mảng đầu vào của lô (ở message có BATCH_MARKER) chỉ còn `items`."""
    out = []
    for m in messages:
        content = str(m.get("content", ""))
        parts = split_batch(content)
        if parts is not None:
            head, _, tail = parts
            m = {**m, "content": head + json.dumps(items, ensure_ascii=False, indent=1) + tail}
        out.append(m)
    return out


class ProxyState:
    """Trạng thái của proxy: model, bộ nhớ dịch, chỗ người dùng sửa và các bộ đếm.

    `lookup(key)` là chỗ tra duy nhất cho mọi đường (BabelDOC, trang ảnh, trang mục lục): chỗ người dùng sửa
    (`overrides`) luôn thắng; bộ nhớ dịch chỉ được dùng khi `replay` bật (dựng lại và lượt lấy bản đồ đoạn); còn
    lại mới gọi LLM. `token` khác None thì mọi request phải mang `Authorization: Bearer <token>`.

    `resume` (ResumeStore) là phần dở dang của lần chạy trước bị lỗi hay hủy cùng dấu vân tay: được tra sau chỗ sửa và bộ nhớ dịch, kể cả
    khi không `replay`, và mọi bản dịch mới được ghi thêm vào đó cùng các dòng changed/rejected của đoạn. Đoạn lấy từ phần dở dang thì các
dòng soát đã lưu được ghi lại vào `review.jsonl` dưới `run_id` của lần này (mỗi đoạn một lần), nên Báo cáo không mất phần soát của
lần bị ngắt; các bộ đếm (reviewed_items, changed_items, dòng `items`) chỉ tính phần lần này thật sự soát. `run_id` được ghi vào mọi dòng
của `review.jsonl`."""

    def __init__(self, llm: LLM, review_llm: LLM | None = None, review: bool = True, log_path=None, dump_path=None,
                 memory: TranslationMemory | None = None, overrides: dict[str, str] | None = None, replay: bool = False, token: str | None = None,
                 resume=None, run_id: str | None = None):
        self.llm = llm
        self.review_llm = review_llm or llm
        self.review = review
        self.log_path = log_path
        self.dump = open(dump_path, "a", encoding="utf-8") if dump_path else None
        self.lock = threading.Lock()
        self.memory = memory if memory is not None else TranslationMemory()
        self.overrides = overrides or {}
        self.replay = replay
        self.token = token
        self.resume = resume
        self.run_id = run_id
        self.rejected: dict[str, str] = {}  # source_key -> lý do chỗ sửa bị chốt chặn từ chối
        self._pending_reviews: dict[str, list[dict]] = {}  # source_key -> dòng soát chưa gắn vào phần dở dang (chờ remember)
        self._replayed: set[str] = set()  # source_key đã ghi lại dòng soát từ phần dở dang trong lần này
        # reviewed, rejected: đếm theo request (lô); changed, reviewed_items, changed_items: đếm theo đoạn
        self.stats = {"requests": 0, "reviewed": 0, "changed": 0, "rejected": 0, "passthrough": 0, "errors": 0, "override": 0, "memory": 0, "resume": 0, "llm_items": 0,
                      "reviewed_items": 0, "changed_items": 0}

    def lookup(self, key: str, source_text: str | None = None) -> tuple[str, str] | None:
        """(bản dịch, nguồn) nếu đã có chỗ sửa, (khi `replay`) bộ nhớ dịch, hoặc phần dở dang; nguồn là "override", "memory" hoặc "resume".

        Chỗ sửa qua được chốt chặn (placeholder, số) so với `source_text` thì mới dùng; không thì bị ghi vào `rejected` và coi như không có."""
        if key in self.overrides:
            reason = override_problem(source_text, self.overrides[key])
            if not reason:
                return self.overrides[key], "override"
            self.rejected.setdefault(key, reason)
        if self.replay:
            hit = self.memory.get(key)
            if hit is not None:
                return hit, "memory"
        if self.resume is not None:
            hit = self.resume.get(key)
            if hit is not None:
                self._replay_reviews(key)
                return hit, "resume"
        return None

    def remember(self, source: str, final: str) -> None:
        key = source_key(source)
        self.memory.put(key, source.strip(), final)
        if self.resume is not None:
            with self.lock:
                reviews = self._pending_reviews.pop(key, None)
            self.resume.put(key, source.strip(), final, reviews=reviews)

    def log(self, record: dict):
        """Ghi một dòng vào review.jsonl. Dòng của một đoạn (có source_key) được giữ lại để gắn vào phần dở dang khi đoạn đó xong."""
        key = record.get("source_key")
        if self.resume is not None and isinstance(key, str):
            with self.lock:
                self._pending_reviews.setdefault(key, []).append(dict(record))
        self._write_log(record)

    def _write_log(self, record: dict) -> None:
        if not self.log_path:
            return
        line = json.dumps({**record, "run_id": self.run_id}, ensure_ascii=False)
        with self.lock:
            with open(self.log_path, "a", encoding="utf-8") as f:
                f.write(line + "\n")

    def _replay_reviews(self, key: str) -> None:
        """Ghi lại các dòng soát đã lưu của đoạn lấy từ phần dở dang, dưới run_id của lần này; mỗi đoạn chỉ một lần dù được tra nhiều lần."""
        assert self.resume is not None
        with self.lock:
            if key in self._replayed:
                return
            self._replayed.add(key)
        for record in self.resume.reviews(key):
            self._write_log(record)

    def bump(self, key: str, n: int = 1):
        with self.lock:
            self.stats[key] += n

    def review_batch(self, request_text: str, draft: str) -> tuple[str, str]:
        """Soát mảng JSON nhiều đoạn. Trả về (JSON cuối, trạng thái): kept | changed:N | rejected."""
        draft_items = parse_json_array(draft)
        if not draft_items or not all(isinstance(it, dict) and "id" in it and "output" in it for it in draft_items):
            return draft, "rejected"
        prompt = BATCH_REVIEW_PROMPT.format(request=request_text, draft=json.dumps(draft_items, ensure_ascii=False, indent=1))
        edited_items = parse_json_array(self.review_llm.complete([{"role": "user", "content": prompt}])[0])
        if not edited_items:
            return draft, "rejected"
        edited_by_id = {str(it.get("id")): str(it.get("output", "")) for it in edited_items if isinstance(it, dict)}
        sources = sources_of_batch(request_text)
        self.bump("reviewed_items", len(draft_items))
        final_items, changed, outcomes = [], 0, []
        for it in draft_items:
            d = str(it["output"])
            src = sources.get(str(it["id"]), "")
            if src and is_reference_entry(src):
                if d.strip() != src.strip():
                    self.log({"ts": time.time(), "status": "changed", "reason": "reference kept verbatim", "source_key": source_key(src), "draft": d, "final": src})
                    changed += 1
                final_items.append({"id": it["id"], "output": src})
                continue
            e = edited_by_id.get(str(it["id"]), "").strip()
            outcome = {"src_chars": len(src), "has_digit": bool(NUMBER_RE.search(STRICT_RE.sub(" ", src))), "changed": False}
            outcomes.append(outcome)
            if e and e != d.strip():
                reason = acceptable(src, d, e)
                if reason is None:
                    final_items.append({"id": it["id"], "output": e})
                    changed += 1
                    outcome["changed"] = True
                    self.log({"ts": time.time(), "status": "changed", "source_key": source_key(src), "draft": d, "final": e, "src_chars": len(src)})
                    continue
                self.log({"ts": time.time(), "status": "rejected", "reason": reason, "source_key": source_key(src), "draft": d, "edited": e})
            final_items.append({"id": it["id"], "output": d})
        self.log({"ts": time.time(), "status": "items", "items": outcomes})  # mọi đoạn đã soát, kể cả đoạn không đổi: dữ liệu để chọn luật soát chọn lọc
        self.bump("changed_items", changed)
        if changed == 0:
            return draft, "kept"
        return json.dumps(final_items, ensure_ascii=False), f"changed:{changed}"

    def review_single(self, request_text: str, draft: str) -> tuple[str, str]:
        """Trả về (bản cuối, trạng thái): kept | changed | rejected."""
        src = source_of_single(request_text)
        if src and is_reference_entry(src):
            self.bump("reviewed_items")
            if draft.strip() == src.strip():
                return draft, "kept"
            self.bump("changed_items")
            self.log({"ts": time.time(), "status": "changed", "reason": "reference kept verbatim", "source_key": source_key(src), "draft": draft, "final": src})
            return src, "changed"
        edited = self.review_llm.complete([{"role": "user", "content": REVIEW_PROMPT.format(request=request_text, draft=draft)}])[0].strip()
        self.bump("reviewed_items")
        if not edited or edited == draft.strip():
            return draft, "kept"
        reason = acceptable(src, draft, edited)
        if reason:
            self.log({"ts": time.time(), "status": "rejected", "reason": reason, "source_key": source_key(src), "draft": draft, "edited": edited})
            return draft, "rejected"
        self.bump("changed_items")
        self.log({"ts": time.time(), "status": "changed", "source_key": source_key(src), "draft": draft, "final": edited, "src_chars": len(src)})
        return edited, "changed"

    def _draft_and_review(self, messages: list[dict], req: dict, request_text: str, kind: str | None) -> tuple[str, str, dict]:
        """Gọi LLM lấy bản nháp rồi soát. Trả về (bản cuối, trạng thái, usage). Ném LLMError nếu nhà cung cấp lỗi."""
        draft, usage = self.llm.complete(messages, temperature=req.get("temperature") or 0.0, max_tokens=req.get("max_tokens"), top_p=req.get("top_p"))
        final, status = draft, "passthrough"
        if self.review and draft.strip() and kind:
            try:
                final, status = self.review_batch(request_text, draft) if kind == "batch" else self.review_single(request_text, draft)
            except Exception as e:  # noqa: BLE001 - lỗi lượt soát không được làm hỏng bản dịch
                final, status = draft, f"review_error: {e}"
            self.bump("reviewed")
            if status.startswith("changed"):
                self.bump("changed", int(status.split(":")[1]) if ":" in status else 1)
            elif status == "rejected":
                self.bump("rejected")
        else:
            self.bump("passthrough")
        if self.dump is not None:
            sources = sources_of_batch(request_text) if kind == "batch" else source_of_single(request_text)
            with self.lock:
                self.dump.write(json.dumps({"ts": time.time(), "kind": kind, "status": status, "sources": sources, "draft": draft, "final": final}, ensure_ascii=False) + "\n")
                self.dump.flush()
        return final, status, usage

    def _answer(self, final: str, status: str, usage: dict) -> tuple[int, dict]:
        return 200, {
            "id": f"chatcmpl-proxy-{self.stats['requests']}",
            "object": "chat.completion",
            "created": int(time.time()),
            "model": self.llm.model,
            "choices": [{"index": 0, "message": {"role": "assistant", "content": final}, "finish_reason": "stop"}],
            "usage": {**usage, "total_tokens": usage["prompt_tokens"] + usage["completion_tokens"]},
            "vilayer": {"review": status},
        }

    def _handle_single(self, messages: list[dict], req: dict, request_text: str) -> tuple[int, dict]:
        source = source_of_single(request_text)
        hit = self.lookup(source_key(source), source.strip())
        zero = {"prompt_tokens": 0, "completion_tokens": 0}
        if hit:
            self.bump(hit[1])
            return self._answer(hit[0], hit[1], zero)
        self.bump("llm_items")
        final, status, usage = self._draft_and_review(messages, req, request_text, "single")
        self.remember(source, final)
        return self._answer(final, status, usage)

    def _handle_batch(self, messages: list[dict], req: dict, request_text: str) -> tuple[int, dict]:
        """Request theo lô: đoạn đã có chỗ sửa hoặc bộ nhớ được trả thẳng, chỉ các đoạn còn thiếu mới gửi cho LLM."""
        zero = {"prompt_tokens": 0, "completion_tokens": 0}
        parts = split_batch(request_text)
        if parts is None:  # không đọc được mảng: đi đường cũ, không có bộ nhớ
            self.bump("llm_items")
            final, status, usage = self._draft_and_review(messages, req, request_text, "batch")
            return self._answer(final, status, usage)
        _, items, _ = parts
        resolved: dict[str, str] = {}
        for it in items:
            hit = self.lookup(source_key(str(it.get("input", ""))), str(it.get("input", "")).strip())
            if hit:
                resolved[str(it["id"])] = hit[0]
                self.bump(hit[1])
        missing = [it for it in items if str(it["id"]) not in resolved]
        if not missing:
            return self._answer(json.dumps([{"id": it["id"], "output": resolved[str(it["id"])]} for it in items], ensure_ascii=False), "memory", zero)
        self.bump("llm_items", len(missing))
        sub_text, sub_messages = request_text, messages
        if resolved:  # thay mảng đầu vào bằng các mục còn thiếu, giữ nguyên id để ghép lại
            sub_messages = _with_batch_items(messages, missing)
            sub_text = "\n\n".join(str(m.get("content", "")) for m in sub_messages)
        final, status, usage = self._draft_and_review(sub_messages, req, sub_text, "batch")
        final_items = parse_json_array(final)
        valid = bool(final_items) and all(isinstance(it, dict) and "id" in it and "output" in it for it in final_items)
        if valid:
            by_id = {str(it["id"]): str(it["output"]) for it in final_items}
            for it in missing:
                out = by_id.get(str(it["id"]))
                if out is not None:
                    self.remember(str(it.get("input", "")), out)
            if resolved and all(str(it["id"]) in by_id for it in missing):
                merged = [{"id": it["id"], "output": resolved.get(str(it["id"]), by_id.get(str(it["id"]), ""))} for it in items]
                final = json.dumps(merged, ensure_ascii=False)
            # LLM bỏ sót id: không ghép (sẽ có đoạn rỗng). Trả nguyên câu trả lời thiếu để BabelDOC thử lại từng đoạn, đường đó cũng tra bộ nhớ
        return self._answer(final, status, usage)

    def handle(self, req: dict) -> tuple[int, dict]:
        """Xử lý một request chat/completions. Trả về (mã HTTP, payload JSON)."""
        self.bump("requests")
        messages = req.get("messages", [])
        request_text = "\n\n".join(str(m.get("content", "")) for m in messages)
        kind = request_kind(request_text)
        try:
            if kind == "single":
                code, payload = self._handle_single(messages, req, request_text)
            elif kind == "batch":
                code, payload = self._handle_batch(messages, req, request_text)
            elif self.replay and is_connectivity_probe(request_text):  # dựng lại không được tốn tiền, kể cả lời gọi thử "Hello" mà pdf2zh_next gửi mỗi lần khởi động
                code, payload = self._answer("Xin chào", "probe", {"prompt_tokens": 0, "completion_tokens": 0})
            else:
                final, status, usage = self._draft_and_review(messages, req, request_text, None)
                code, payload = self._answer(final, status, usage)
        except LLMError as e:
            self.bump("errors")
            return 502, {"error": {"message": str(e), "type": "upstream_error"}}
        self.memory.save()
        if self.resume is not None:
            self.resume.save()
        return code, payload

    def close(self):
        if self.dump is not None:
            self.dump.close()
            self.dump = None


def make_handler(state: ProxyState):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"  # keep-alive; với HTTP/1.0 client OpenAI trong BabelDOC gặp "server disconnected" rồi retry

        def log_message(self, fmt, *args):
            pass

        def _json(self, code: int, payload: dict):
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _authorized(self) -> bool:
            if state.token is None or self.headers.get("Authorization", "") == f"Bearer {state.token}":
                return True
            self._json(401, {"error": {"message": "invalid proxy token", "type": "auth_error"}})
            return False

        def do_GET(self):
            if not self._authorized():
                return
            if self.path.rstrip("/").endswith("/models"):
                self._json(200, {"object": "list", "data": [{"id": state.llm.model, "object": "model"}]})
            else:
                self._json(200, {"status": "ok", "stats": state.stats})

        def do_POST(self):
            if not self._authorized():
                return
            if not self.path.rstrip("/").endswith("/chat/completions"):
                self._json(404, {"error": "unsupported path"})
                return
            length = int(self.headers.get("Content-Length", "0"))
            try:
                req = json.loads(self.rfile.read(length).decode("utf-8"))
            except json.JSONDecodeError:
                self._json(400, {"error": "bad json"})
                return
            code, payload = state.handle(req)
            self._json(code, payload)

    return Handler


class Proxy:
    """Proxy chạy trong một luồng nền của tiến trình hiện tại. Dùng với `with Proxy(state, port) as p: p.base_url`."""

    def __init__(self, state: ProxyState, port: int = 8765, host: str = "127.0.0.1"):
        self.state = state
        try:
            self.server = ThreadingHTTPServer((host, port), make_handler(state))
        except OSError:
            self.server = ThreadingHTTPServer((host, 0), make_handler(state))  # cổng bận: lấy cổng trống bất kỳ
        self.port = self.server.server_address[1]
        self.base_url = f"http://{host}:{self.port}/v1"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.server.shutdown()
        self.server.server_close()
        self.state.close()
