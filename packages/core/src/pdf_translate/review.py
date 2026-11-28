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
import unicodedata
from collections import Counter
from dataclasses import dataclass, fields
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import regex

from .cjk import strip_cjk_spaces
from .llm import LLM, LLMError
from .memory import TranslationMemory, source_key
from .polish import repair_ja_output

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
"""  # noqa: E501 - LLM prompt text, its line breaks are part of the prompt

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
"""  # noqa: E501 - LLM prompt text, its line breaks are part of the prompt

REVIEW_PROMPT_JA = """Bạn là biên tập viên bản dịch kỹ thuật Nhật→Việt. Dưới đây là yêu cầu dịch gốc (gồm luật, glossary và đoạn nguồn) và bản dịch nháp.

Soát bản nháp theo thứ tự ưu tiên:
1. Lỗi nghĩa và lỗi chính tả làm đổi nghĩa (số liệu sai, phủ định bị mất, chủ ngữ bị hiểu sai do tiếng Nhật hay lược chủ ngữ, câu bị bỏ sót hoặc thêm vào). Đối chiếu từng câu với đoạn nguồn; nếu bản nháp thiếu câu nào so với nguồn thì dịch bổ sung câu đó vào đúng vị trí, nếu thừa câu thì bỏ.
2. Thuật ngữ phải đúng glossary trong yêu cầu và nhất quán. Mục tham khảo (bắt đầu bằng [số] hoặc tác giả và năm) mà bị dịch sang tiếng Việt cũng là lỗi loại này: trả nó về nguyên văn của nguồn.
3. KHÔNG sửa văn phong, không đổi cách diễn đạt, không thay từ đồng nghĩa. Chỉ sửa khi có lỗi loại 1 hoặc 2. Nếu không có lỗi loại 1 hoặc 2, chép lại nguyên văn bản nháp.

Luật về tiếng Nhật và tiếng Việt:
- Tên người, địa danh viết theo romaji (lần đầu có thể kèm chữ gốc trong ngoặc); tên tổ chức, sản phẩm, mô hình giữ dạng Latin chính thức; từ viết tắt, tên tập dữ liệu, tên thư viện giữ nguyên. Mọi cụm từ thường, kể cả tiêu đề mục (như 概要 hay はじめに), chú thích hình và bảng, đều ở tiếng Việt: không đổi một tiêu đề hay cụm từ đã dịch đúng về chữ Nhật. Ví dụ tiếng Nhật được trích để bàn luận trong nguồn thì giữ nguyên chữ Nhật.
- Mục trong danh sách tham khảo (tác giả, năm, tên bài, tên tạp chí hoặc hội nghị, số trang, arXiv) giữ nguyên toàn bộ như nguồn; không dịch tên bài báo.
Tuyệt đối giữ nguyên mọi placeholder, tag, công thức, trích dẫn, số và dấu chú thích đúng như bản nháp.

Nếu bản nháp đã đúng, chép lại nguyên văn bản nháp. Chỉ in bản dịch cuối cùng: không giải thích, không ghi chú, không thêm câu như "bản nháp đã đúng".

=== YÊU CẦU DỊCH GỐC ===
{request}

=== BẢN NHÁP ===
{draft}
"""  # noqa: E501 - LLM prompt text, its line breaks are part of the prompt

BATCH_REVIEW_PROMPT_JA = """Bạn là biên tập viên bản dịch kỹ thuật Nhật→Việt. Dưới đây là yêu cầu dịch gốc (luật, glossary, và mảng JSON các đoạn nguồn) và bản dịch nháp dạng mảng JSON cùng id.

Soát từng đoạn theo thứ tự ưu tiên:
1. Lỗi nghĩa và lỗi chính tả làm đổi nghĩa (số liệu sai, phủ định bị mất, chủ ngữ bị hiểu sai do tiếng Nhật hay lược chủ ngữ, câu bị bỏ sót hoặc thêm vào). Đối chiếu từng câu với đoạn nguồn; nếu bản nháp thiếu câu nào so với nguồn thì dịch bổ sung câu đó vào đúng vị trí, nếu thừa câu thì bỏ cùng id.
2. Thuật ngữ phải đúng glossary trong yêu cầu và nhất quán. Mục tham khảo (bắt đầu bằng [số] hoặc tác giả và năm) mà bị dịch sang tiếng Việt cũng là lỗi loại này: trả nó về nguyên văn của nguồn giữa các đoạn.
3. KHÔNG sửa văn phong, không đổi cách diễn đạt, không thay từ đồng nghĩa. Chỉ sửa khi có lỗi loại 1 hoặc 2. Nếu không có lỗi loại 1 hoặc 2, chép lại nguyên văn bản nháp.

Luật về tiếng Nhật và tiếng Việt:
- Tên người, địa danh viết theo romaji (lần đầu có thể kèm chữ gốc trong ngoặc); tên tổ chức, sản phẩm, mô hình giữ dạng Latin chính thức; từ viết tắt, tên tập dữ liệu, tên thư viện giữ nguyên. Mọi cụm từ thường, kể cả tiêu đề mục (layout_label là title hoặc section header; như 概要 hay はじめに), chú thích hình và bảng, đều ở tiếng Việt: không đổi một tiêu đề hay cụm từ đã dịch đúng về chữ Nhật. Ví dụ tiếng Nhật được trích để bàn luận trong nguồn thì giữ nguyên chữ Nhật.
- Mục trong danh sách tham khảo (tác giả, năm, tên bài, tên tạp chí hoặc hội nghị, số trang, arXiv) giữ nguyên toàn bộ như nguồn; không dịch tên bài báo.
Tuyệt đối giữ nguyên mọi placeholder, tag, công thức, trích dẫn, số và dấu chú thích đúng như bản nháp. Không gộp, không tách, không đổi thứ tự đoạn.

Trả về MỘT mảng JSON cùng độ dài và cùng "id", mỗi phần tử {{"id": ..., "output": "bản dịch cuối"}}. Đoạn nào đã đúng thì chép nguyên văn nháp. Không giải thích, không ghi chú, không ```json.

=== YÊU CẦU DỊCH GỐC ===
{request}

=== BẢN NHÁP (JSON) ===
{draft}
"""  # noqa: E501 - LLM prompt text, its line breaks are part of the prompt

REVIEW_PROMPTS = {"en": (REVIEW_PROMPT, BATCH_REVIEW_PROMPT), "ja": (REVIEW_PROMPT_JA, BATCH_REVIEW_PROMPT_JA)}  # (một đoạn, theo lô)

BATCH_MARKER = "## Here is the input:"
SINGLE_MARKER = "Now translate the following text:"

STRICT_RE = re.compile(r"\{v?\d+\}|\[\[.*?\]\]|%%.*?%%|<[^>]+>")
NUMBER_RE = re.compile(r"\d+(?:[.,]\d+)?")
PLACEHOLDER_RE = re.compile(r"\{v\d+\}")
SEPARATOR_RE = re.compile(r"(?<=\d)[.,](?=\d)")

# Mục tham khảo. BabelDOC gửi số thứ tự "[1]" thành placeholder {v1}, gộp nhiều mục vào một đoạn, chèn thẻ <style>,
# và một mục có thể bị cắt ngang cột thành mảnh không có tên tác giả. Nhận dạng theo nội dung sau khi bỏ thẻ/placeholder:
#   (a) mở đầu bằng danh sách tác giả "Tên Họ, Tên Họ, and Tên Họ." / "Tên Họ. 2018."  hoặc
#   (b) có dấu hiệu nơi xuất bản (arXiv, CoRR, In Proceedings..., pages 12–34, 9(8):1735) và không phải văn thân bài.
TAG_RE = re.compile(r"</?style[^>]*>|\{v\d+\}|^\s*\[\d+\]\s*")
NAME = r"[A-ZÀ-Ý][\w\-'’.]*(?:\s+[A-ZÀ-Ý][\w\-'’.]*){0,4}"
AUTHORS_RE = re.compile(rf"^\s*{NAME}(?:,\s*{NAME})*(?:,?\s+and\s+{NAME})?\.\s+(?:(?:19|20)\d\d[a-z]?\.\s+)?[A-Z]")
VENUE_RE = re.compile(
    r"arXiv|CoRR|\bIn\s+(?:Proceedings|Proc\.|Advances|International|Conference|Workshop|Association|ICLR|ICML|NIPS|NeurIPS|ACL|EMNLP|NAACL|CVPR)|\bpages?\s+\d+\s*[–-]\s*\d+|\b\d+\(\d+\):\d+"
)
YEAR_RE = re.compile(r"\b(?:19|20)\d\d\b")
BODY_RE = re.compile(r"\b(?:we|our|this paper|this work|these|which|that|can|is|are)\b", re.I)

# Tiếng Nhật: năm viết "2023年" liền chữ, nên không dùng `\b`; chữ Hán và kana không có ranh giới từ
JA_YEAR_RE = re.compile(r"(?<!\d)(?:19|20)\d\d(?!\d)")
JA_VOLPAGE_RE = re.compile(r"[\d０-９]+\s*[巻号頁]|第\s*[\d０-９]+\s*[巻号]|(?<![A-Za-z])(?:pp?|vol|no)\.\s*\d", re.I)
JA_LATIN_VOLPAGE_RE = re.compile(r"(?<![A-Za-z])(pp?|vol|no)\.\s*\d", re.I)
JA_AUTHORS_RE = regex.compile(
    r"^\s*(?:[\p{Han}\p{Hiragana}\p{Katakana}・ー]{2,10}\s*[、,，・]\s*){0,6}[\p{Han}\p{Hiragana}\p{Katakana}・ー]{2,10}\s*[（(]\s*(?:19|20)\d\d"
)
LATIN_AUTHOR_YEAR_RE = re.compile(
    r"^\s*[A-Z][\w'’\-]+,\s+[A-Z][\w'’.\-]*(?:\s+[A-Z][\w'’.\-]*){0,2}(?:,|\s+and\b|\s+et al\.?)[^()]{0,250}\((?:19|20)\d\d[a-z]?\)"
)  # "Abadi, Martin, ... and Li Zhang (2016)"
JA_BODY_RE = re.compile(r"本研究|本稿|本論文|我々|私たち|である|であり|します|している|された|ことが|示した|提案")
JA_ENTRY_NUMBER_RE = re.compile(
    r"^\s*(?:\{v\d+\}|[\[［]\s*[\d０-９]+\s*[\]］])"
)  # "[12]" ở đầu mục (BabelDOC gửi số này thành placeholder {vN})
REGION_MIN_CHARS = 20  # đoạn ngắn hơn không đủ chắc để coi là nằm trong phần tham khảo


def _nospace(text: str) -> str:
    return re.sub(r"\s+", "", text)


def is_ja_reference_entry(text: str, plain: str, region: str | None) -> bool:
    """Đoạn tiếng Nhật là mục tham khảo khi (1) nằm trong phần sau tiêu đề 参考文献/引用文献/文献 của chính tài liệu (`region`: chữ phần đó
    đã bỏ khoảng trắng; đoạn thân bài không bao giờ trùng), hoặc (2) có năm và ít nhất hai tín hiệu mạnh: danh sách tác giả kèm năm,
    巻/号/pp./Vol., tên hội nghị hay nơi xuất bản Latin. Dấu 「」 không phải tín hiệu (thân bài cũng trích câu ví dụ)."""
    squeezed = _nospace(plain)
    if region and len(squeezed) >= REGION_MIN_CHARS and squeezed in region and (JA_YEAR_RE.search(plain) or JA_ENTRY_NUMBER_RE.match(text)):
        return True  # chú thích cuối trang đứng sau tiêu đề trong chuỗi chữ không có năm hay số thứ tự nên không bị coi là mục tham khảo
    if not JA_YEAR_RE.search(plain) or len(JA_BODY_RE.findall(plain)) >= 2:
        return False
    signals = sum(
        bool(x)
        for x in (
            JA_AUTHORS_RE.match(plain) or LATIN_AUTHOR_YEAR_RE.match(plain) or AUTHORS_RE.match(plain),
            JA_VOLPAGE_RE.search(plain),
            VENUE_RE.search(plain),
        )
    )
    # kiểu IEICE "著者, “tên bài,” tên tạp chí, vol.30, no.2, pp.273–274, 2023.": hai trong ba dấu vol./no./pp. là tín hiệu thứ hai
    signals += len({m.group(1).lower() for m in JA_LATIN_VOLPAGE_RE.finditer(plain)}) >= 2
    return signals >= 2


def is_reference_entry(text: str, source_lang: str = "en", region: str | None = None) -> bool:
    plain = TAG_RE.sub("", text).strip()
    if source_lang == "ja":
        return is_ja_reference_entry(text, plain, region)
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


def acceptable(source_text: str, draft_text: str, edited_text: str, source_lang: str = "en") -> str | None:
    """None nếu bản soát chấp nhận được, ngược lại là lý do từ chối. So với ĐOẠN NGUỒN, vì nháp có thể chứa chính lỗi cần sửa.

    Tiếng Nhật: chữ số toàn chiều rộng (４) và thường (4) coi như một (NFKC); độ dài so với BẢN NHÁP chứ không với nguồn, vì bản Việt dài
    gấp 1,8 đến 2,4 lần chữ Nhật (đo ở spike) nên ngưỡng 0,5–1,7 so với nguồn chặn gần hết bản sửa đúng; nguồn chỉ còn cận dưới 0,5 để chặn
    bản sửa rỗng."""
    ja = source_lang == "ja"
    fold = (lambda s: unicodedata.normalize("NFKC", s)) if ja else (lambda s: s)
    if sorted(STRICT_RE.findall(edited_text)) != sorted(STRICT_RE.findall(draft_text)):
        return "placeholder"
    src_numbers = sorted(NUMBER_RE.findall(fold(source_text))) if source_text else None
    if src_numbers is not None and sorted(NUMBER_RE.findall(fold(edited_text))) != src_numbers:
        if sorted(NUMBER_RE.findall(fold(draft_text))) == src_numbers:  # nháp vốn đúng số, bản soát làm lệch
            return "numbers"
    if ja and draft_text:
        ratio = len(edited_text) / max(1, len(draft_text))
        if ratio < 0.5 or ratio > 1.7:
            return f"length ratio {ratio:.2f} vs draft"
        if source_text and len(edited_text) < 0.5 * len(source_text):
            return f"length ratio {len(edited_text) / len(source_text):.2f} vs source"
        return None
    base = source_text or draft_text
    ratio = len(edited_text) / max(1, len(base))
    if ratio < 0.5 or ratio > 1.7:
        return f"length ratio {ratio:.2f} vs source"
    return None


def override_problem(source: str | None, text: str) -> str | None:
    """Chốt chặn cho bản sửa tay: None nếu dùng được, ngược lại là lý do.

    Placeholder và thẻ (`{v1}`, `<style id='2'>`) phải giữ đúng như chữ nguồn, vì BabelDOC dùng chúng để dựng công thức và kiểu chữ.
    Số phải giữ nguyên chữ số (dấu phân cách thập phân hay hàng nghìn được đổi tự do: 3.5 hay 3,5; chữ số toàn chiều rộng như ４ tính bằng
    4)."""
    if not text.strip():
        return "bản dịch rỗng"
    if source is None:
        return None
    if sorted(STRICT_RE.findall(text)) != sorted(STRICT_RE.findall(source)):
        return "placeholder hoặc thẻ khác chữ nguồn"
    digits = lambda s: sorted(SEPARATOR_RE.sub("", n) for n in NUMBER_RE.findall(unicodedata.normalize("NFKC", STRICT_RE.sub(" ", s))))  # noqa: E731  NFKC: ４章 và "Chương 4" cùng một số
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


GLOSSARY_HEADER = "| Source Term | Target Term |\n|-------------|-------------|\n"
GLOSSARY_ROW_RE = re.compile(r"^\|\s*(.+?)\s*\|\s*.+?\s*\|\s*$", re.M)
GLOSSARY_RULE = (
    "## Glossary\n\nAlways use the glossary's **Target Term** for any occurrence of its **Source Term** (including variants, inside tags, "
    "or broken across lines).\n\nUnlisted terms are translated naturally.\n\n"
)


def _inject_terms(content: str, terms: dict[str, str], source_text: str) -> str:
    """Thêm vào mục glossary của request những thuật ngữ khớp với nguồn (đã bỏ dấu cách lạc) mà BabelDOC bỏ sót vì thuật ngữ vắt qua chỗ
    xuống dòng.

    BabelDOC dựng mục này là bảng Markdown (`| Source Term | Target Term |`): lô ở `## Glossary Tables`, request đơn ở `## Glossary`; khi
    không khớp thuật ngữ nào thì không có mục. Chỉ chèn thuật ngữ có chữ CJK (thuật ngữ Latin BabelDOC khớp được)."""
    present = {m.group(1) for m in GLOSSARY_ROW_RE.finditer(content)}
    missing = {s: t for s, t in terms.items() if s in source_text and s not in present}
    if not missing:
        return content
    rows = "".join(f"| {s} | {t} |\n" for s, t in missing.items())
    if GLOSSARY_HEADER in content:
        return content.replace(GLOSSARY_HEADER, GLOSSARY_HEADER + rows, 1)
    if BATCH_MARKER in content:
        return content.replace(BATCH_MARKER, f"## Glossary Tables\n\n### Glossary: run\n\n{GLOSSARY_HEADER}{rows}\n\n{BATCH_MARKER}", 1)
    block = f"{GLOSSARY_RULE}### Glossary: run\n\n{GLOSSARY_HEADER}{rows}\n\n"
    for anchor in ("## Context / Hints", "## Output"):
        if anchor in content:
            return content.replace(anchor, block + anchor, 1)
    return content


def cjk_message(content: str, terms: dict[str, str] | None = None) -> str:
    """Chữ gửi LLM của một message theo nguồn tiếng Nhật: xóa dấu cách lạc giữa hai chữ CJK trong phần đoạn nguồn (giá trị `input` của mảng
    JSON của lô, hoặc phần sau SINGLE_MARKER của request đơn) và bổ sung glossary. Chỉ phần gửi đi bị sửa: khóa bộ nhớ, `review.jsonl` và
    bản đồ đoạn vẫn theo chữ BabelDOC gửi."""
    parts = split_batch(content)
    if parts is not None:
        head, items, tail = parts
        items = [{**it, "input": strip_cjk_spaces(str(it["input"]))} if "input" in it else it for it in items]
        source_text = "\n".join(str(it.get("input", "")) for it in items)
        return (_inject_terms(head, terms, source_text) if terms else head) + json.dumps(items, ensure_ascii=False, indent=2) + tail
    if SINGLE_MARKER in content:
        head, source = content.split(SINGLE_MARKER, 1)
        source = strip_cjk_spaces(source)
        return (_inject_terms(head, terms, source) if terms else head) + SINGLE_MARKER + source
    return content


@dataclass
class ProxyConfig:
    """Tham số dựng `ProxyState` (xem `ProxyState.from_config`); nghĩa của từng trường như tham số cùng tên của `ProxyState`."""

    llm: LLM
    review_llm: LLM | None = None
    review: bool = True
    log_path: str | Path | None = None
    dump_path: str | Path | None = None
    memory: TranslationMemory | None = None
    overrides: dict[str, str] | None = None
    replay: bool = False
    token: str | None = None
    resume: object | None = None  # ResumeStore
    run_id: str | None = None
    source_lang: str = "en"
    glossary_terms: dict[str, str] | None = None
    reference_region: str | None = None


class ProxyState:
    """Trạng thái của proxy: model, bộ nhớ dịch, chỗ người dùng sửa và các bộ đếm.

        `lookup(key)` là chỗ tra duy nhất cho mọi đường (BabelDOC, trang ảnh, trang mục lục): chỗ người dùng sửa
        (`overrides`) luôn thắng; bộ nhớ dịch chỉ được dùng khi `replay` bật (dựng lại và lượt lấy bản đồ đoạn); còn
        lại mới gọi LLM. `token` khác None thì mọi request phải mang `Authorization: Bearer <token>`.

        `resume` (ResumeStore) là phần dở dang của lần chạy trước bị lỗi hay hủy cùng dấu vân tay: được tra sau chỗ sửa và bộ nhớ dịch, kể
        cả khi không `replay`, và mọi bản dịch mới được ghi thêm vào đó cùng các dòng changed/rejected của đoạn. Đoạn lấy từ phần dở dang
        thì các
    dòng soát đã lưu được ghi lại vào `review.jsonl` dưới `run_id` của lần này (mỗi đoạn một lần), nên Báo cáo không mất phần soát của
    lần bị ngắt; các bộ đếm (reviewed_items, changed_items, dòng `items`) chỉ tính phần lần này thật sự soát. `run_id` được ghi vào mọi dòng
    của `review.jsonl`."""

    def __init__(  # noqa: PLR0913 - keeps the keyword interface that the tests and the pipeline call; new code uses from_config
        self,
        llm: LLM,
        review_llm: LLM | None = None,
        review: bool = True,
        log_path=None,
        dump_path=None,
        memory: TranslationMemory | None = None,
        overrides: dict[str, str] | None = None,
        replay: bool = False,
        token: str | None = None,
        resume=None,
        run_id: str | None = None,
        source_lang: str = "en",
        glossary_terms: dict[str, str] | None = None,
        reference_region: str | None = None,
    ):
        self.llm = llm
        self.source_lang = source_lang
        self.glossary_terms = glossary_terms or {}  # nguồn Nhật: thuật ngữ CJK của bảng thuật ngữ để chèn vào request khi BabelDOC bỏ sót
        self.reference_region = reference_region  # nguồn Nhật: chữ (bỏ khoảng trắng) của phần sau tiêu đề 参考文献, để nhận mục tham khảo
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
        self.stats = {
            "requests": 0,
            "reviewed": 0,
            "changed": 0,
            "rejected": 0,
            "passthrough": 0,
            "errors": 0,
            "override": 0,
            "memory": 0,
            "resume": 0,
            "llm_items": 0,
            "reviewed_items": 0,
            "changed_items": 0,
        }

    @classmethod
    def from_config(cls, config: "ProxyConfig") -> "ProxyState":
        """Dựng từ một `ProxyConfig` (cùng các tham số của `__init__`, dưới dạng trường)."""
        return cls(**{f.name: getattr(config, f.name) for f in fields(config)})

    def lookup(self, key: str, source_text: str | None = None) -> tuple[str, str] | None:
        """(bản dịch, nguồn) nếu đã có chỗ sửa, (khi `replay`) bộ nhớ dịch, hoặc phần dở dang; nguồn là "override", "memory" hoặc "resume".

        Chỗ sửa qua được chốt chặn (placeholder, số) so với `source_text` thì mới dùng; không thì bị ghi vào `rejected` và coi như không
        có."""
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
        """Hình dạng một dòng: packages/contracts/schema/review.schema.json. Dựng tay, không qua `contracts_io.dump`: lệnh `proxy` chạy
        không có `run_id` (ghi null, schema đòi chuỗi ở dòng changed/rejected), và dòng lấy lại từ phần dở dang được ghi nguyên văn."""
        if not self.log_path:
            return
        line = json.dumps({**record, "run_id": self.run_id}, ensure_ascii=False)
        with self.lock:
            with open(self.log_path, "a", encoding="utf-8") as f:
                f.write(line + "\n")

    def _replay_reviews(self, key: str) -> None:
        """Ghi lại các dòng soát đã lưu của đoạn lấy từ phần dở dang, dưới run_id của lần này; mỗi đoạn chỉ một lần dù được tra nhiều
        lần."""
        assert self.resume is not None
        with self.lock:
            if key in self._replayed:
                return
            self._replayed.add(key)
        for record in self.resume.reviews(key):
            self._write_log(record)

    def bump(self, key: str, n: int = 1):
        with self.lock:
            self.stats[key] = (
                self.stats.get(key, 0) + n
            )  # khóa mới (placeholder_retries) chỉ xuất hiện khi dùng, nên số liệu của nguồn en không đổi

    def review_batch(self, request_text: str, draft: str, llm_request: str | None = None) -> tuple[str, str]:
        """Soát mảng JSON nhiều đoạn. Trả về (JSON cuối, trạng thái): kept | changed:N | rejected.

        `request_text` là chữ BabelDOC gửi (khóa, nguồn của chốt chặn); `llm_request` là chữ đã chuẩn hóa gửi cho người soát (mặc định như
        `request_text`)."""
        draft_items = parse_json_array(draft)
        if not draft_items or not all(isinstance(it, dict) and "id" in it and "output" in it for it in draft_items):
            return draft, "rejected"
        prompt = REVIEW_PROMPTS[self.source_lang][1].format(
            request=llm_request or request_text, draft=json.dumps(draft_items, ensure_ascii=False, indent=1)
        )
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
            if src and is_reference_entry(src, self.source_lang, self.reference_region):
                if d.strip() != src.strip():
                    self.log(
                        {
                            "ts": time.time(),
                            "status": "changed",
                            "reason": "reference kept verbatim",
                            "source_key": source_key(src),
                            "draft": d,
                            "final": src,
                        }
                    )
                    changed += 1
                final_items.append({"id": it["id"], "output": src})
                continue
            e = edited_by_id.get(str(it["id"]), "").strip()
            outcome = {"src_chars": len(src), "has_digit": bool(NUMBER_RE.search(STRICT_RE.sub(" ", src))), "changed": False}
            outcomes.append(outcome)
            if e and e != d.strip():
                reason = acceptable(src, d, e, self.source_lang)
                if reason is None:
                    final_items.append({"id": it["id"], "output": e})
                    changed += 1
                    outcome["changed"] = True
                    self.log(
                        {
                            "ts": time.time(),
                            "status": "changed",
                            "source_key": source_key(src),
                            "draft": d,
                            "final": e,
                            "src_chars": len(src),
                        }
                    )
                    continue
                self.log(
                    {"ts": time.time(), "status": "rejected", "reason": reason, "source_key": source_key(src), "draft": d, "edited": e}
                )
            final_items.append({"id": it["id"], "output": d})
        self.log(
            {"ts": time.time(), "status": "items", "items": outcomes}
        )  # mọi đoạn đã soát, kể cả đoạn không đổi: dữ liệu để chọn luật soát chọn lọc
        self.bump("changed_items", changed)
        if changed == 0:
            return draft, "kept"
        return json.dumps(final_items, ensure_ascii=False), f"changed:{changed}"

    def review_single(self, request_text: str, draft: str, llm_request: str | None = None) -> tuple[str, str]:
        """Trả về (bản cuối, trạng thái): kept | changed | rejected. `llm_request`: như ở `review_batch`."""
        src = source_of_single(request_text)
        if src and is_reference_entry(src, self.source_lang, self.reference_region):
            self.bump("reviewed_items")
            if draft.strip() == src.strip():
                return draft, "kept"
            self.bump("changed_items")
            self.log(
                {
                    "ts": time.time(),
                    "status": "changed",
                    "reason": "reference kept verbatim",
                    "source_key": source_key(src),
                    "draft": draft,
                    "final": src,
                }
            )
            return src, "changed"
        edited = self.review_llm.complete(
            [{"role": "user", "content": REVIEW_PROMPTS[self.source_lang][0].format(request=llm_request or request_text, draft=draft)}]
        )[0].strip()
        self.bump("reviewed_items")
        if not edited or edited == draft.strip():
            return draft, "kept"
        reason = acceptable(src, draft, edited, self.source_lang)
        if reason:
            self.log(
                {"ts": time.time(), "status": "rejected", "reason": reason, "source_key": source_key(src), "draft": draft, "edited": edited}
            )
            return draft, "rejected"
        self.bump("changed_items")
        self.log(
            {"ts": time.time(), "status": "changed", "source_key": source_key(src), "draft": draft, "final": edited, "src_chars": len(src)}
        )
        return edited, "changed"

    def _draft_and_review(self, messages: list[dict], req: dict, request_text: str, kind: str | None) -> tuple[str, str, dict]:
        """Gọi LLM lấy bản nháp rồi soát. Trả về (bản cuối, trạng thái, usage). Ném LLMError nếu nhà cung cấp lỗi."""
        llm_messages, llm_request = messages, None
        if self.source_lang == "ja" and kind:  # chỉ chữ gửi LLM được chuẩn hóa; mọi khóa và chốt chặn dưới đây vẫn theo `request_text`
            llm_messages = [{**m, "content": cjk_message(str(m.get("content", "")), self.glossary_terms)} for m in messages]
            llm_request = "\n\n".join(str(m.get("content", "")) for m in llm_messages)
        draft, usage = self.llm.complete(
            llm_messages, temperature=req.get("temperature") or 0.0, max_tokens=req.get("max_tokens"), top_p=req.get("top_p")
        )
        if self.source_lang == "ja" and kind and draft.strip():
            draft, usage = self._restore_placeholders(llm_messages, req, kind, llm_request or request_text, draft, usage)
        final, status = draft, "passthrough"
        if self.review and draft.strip() and kind:
            try:
                final, status = (
                    self.review_batch(request_text, draft, llm_request)
                    if kind == "batch"
                    else self.review_single(request_text, draft, llm_request)
                )
            except Exception as e:  # noqa: BLE001 - lỗi lượt soát không được làm hỏng bản dịch
                final, status = draft, f"review_error: {e}"
            self.bump("reviewed")
            if status.startswith("changed"):
                self.bump("changed", int(status.split(":")[1]) if ":" in status else 1)
            elif status == "rejected":
                self.bump("rejected")
        else:
            self.bump("passthrough")
        if self.source_lang == "ja" and kind and final.strip():
            final = self._polish(request_text, final, kind)
        if self.dump is not None:
            sources = sources_of_batch(request_text) if kind == "batch" else source_of_single(request_text)
            with self.lock:
                self.dump.write(
                    json.dumps(
                        {"ts": time.time(), "kind": kind, "status": status, "sources": sources, "draft": draft, "final": final},
                        ensure_ascii=False,
                    )
                    + "\n"
                )
                self.dump.flush()
        return final, status, usage

    def _restore_placeholders(self, messages: list[dict], req: dict, kind: str, llm_text: str, draft: str, usage: dict) -> tuple[str, dict]:
        """Model đôi khi bỏ mất placeholder {vN} (số mũ, công thức, dấu chú thích, cả chữ số của "2.1"), và chữ sau đó mất hẳn khỏi bản
        dịch. Gặp vậy thì dịch lại riêng các đoạn đó một lần, nhắc giữ placeholder; chỉ nhận bản mới khi nó đủ placeholder."""

        def lost_of(src: str, out: str) -> list[str]:
            return sorted((Counter(PLACEHOLDER_RE.findall(src)) - Counter(PLACEHOLDER_RE.findall(out))).elements())

        def ask(msgs: list[dict], lost: list[str]) -> tuple[str, dict]:
            note = (
                "\n\nLƯU Ý: lần dịch trước làm mất placeholder "
                + ", ".join(sorted(set(lost)))
                + ". Giữ nguyên MỌI placeholder dạng {vN} và thẻ <style> của nguồn, đúng chỗ tương ứng trong câu dịch."
            )
            msgs = [*msgs[:-1], {**msgs[-1], "content": str(msgs[-1].get("content", "")) + note}]
            return self.llm.complete(
                msgs, temperature=req.get("temperature") or 0.0, max_tokens=req.get("max_tokens"), top_p=req.get("top_p")
            )

        def total(a: dict, b: dict) -> dict:
            return {
                **a,
                "prompt_tokens": a["prompt_tokens"] + b["prompt_tokens"],
                "completion_tokens": a["completion_tokens"] + b["completion_tokens"],
            }

        try:
            if kind == "single":
                src = source_of_single(llm_text)
                lost = lost_of(src, draft)
                if not lost:
                    return draft, usage
                self.bump("placeholder_retries")
                retry, u2 = ask(messages, lost)
                return (retry if not lost_of(src, retry) else draft), total(usage, u2)
            items, parts = parse_json_array(draft), split_batch(llm_text)
            if not parts or not items or not all(isinstance(it, dict) and "id" in it and "output" in it for it in items):
                return draft, usage
            sources = sources_of_batch(llm_text)
            lost_by_id = {str(it["id"]): lost_of(sources.get(str(it["id"]), ""), str(it["output"])) for it in items}
            lost_by_id = {k: v for k, v in lost_by_id.items() if v}
            if not lost_by_id:
                return draft, usage
            self.bump("placeholder_retries", len(lost_by_id))
            retry_items = [it for it in parts[1] if str(it["id"]) in lost_by_id]
            retry, u2 = ask(_with_batch_items(messages, retry_items), [p for v in lost_by_id.values() for p in v])
            fixed = {
                str(it["id"]): str(it["output"])
                for it in (parse_json_array(retry) or [])
                if isinstance(it, dict) and "id" in it and "output" in it
            }
            merged = [
                {**it, "output": fixed[str(it["id"])]}
                if str(it["id"]) in fixed and not lost_of(sources.get(str(it["id"]), ""), fixed[str(it["id"])])
                else it
                for it in items
            ]
            return json.dumps(merged, ensure_ascii=False), total(usage, u2)
        except LLMError:
            return draft, usage  # lượt nhắc lỗi thì giữ bản nháp đầu

    def _polish(self, request_text: str, final: str, kind: str) -> str:
        """Sửa lỗi lặp lại của bản dịch từ nguồn Nhật (số thập phân bị đổi, thiếu dấu cách quanh số), ghi mỗi chỗ sửa vào sổ soát."""

        def fix(src: str, out: str) -> str:
            if not src or out.strip() == src.strip():  # mục tham khảo giữ nguyên văn
                return out
            fixed, reasons = repair_ja_output(src, out)
            if reasons:
                self.log(
                    {
                        "ts": time.time(),
                        "status": "changed",
                        "reason": "; ".join(reasons),
                        "source_key": source_key(src),
                        "draft": out,
                        "final": fixed,
                        "src_chars": len(src),
                    }
                )
            return fixed

        if kind != "batch":
            return fix(source_of_single(request_text), final)
        items = parse_json_array(final)
        if not items or not all(isinstance(it, dict) and "id" in it and "output" in it for it in items):
            return final
        sources = sources_of_batch(request_text)
        fixed_items = [{**it, "output": fix(sources.get(str(it["id"]), ""), str(it["output"]))} for it in items]
        return json.dumps(fixed_items, ensure_ascii=False) if fixed_items != items else final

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
            return self._answer(
                json.dumps([{"id": it["id"], "output": resolved[str(it["id"])]} for it in items], ensure_ascii=False), "memory", zero
            )
        self.bump("llm_items", len(missing))
        sub_text, sub_messages = request_text, messages
        if resolved:  # thay mảng đầu vào bằng các mục còn thiếu, giữ nguyên id để ghép lại
            sub_messages = _with_batch_items(messages, missing)
            sub_text = "\n\n".join(str(m.get("content", "")) for m in sub_messages)
        final, status, usage = self._draft_and_review(sub_messages, req, sub_text, "batch")
        final_items = parse_json_array(final)
        valid = bool(final_items) and all(isinstance(it, dict) and "id" in it and "output" in it for it in final_items)
        if valid and final_items:
            by_id = {str(it["id"]): str(it["output"]) for it in final_items}
            for it in missing:
                out = by_id.get(str(it["id"]))
                if out is not None:
                    self.remember(str(it.get("input", "")), out)
            if resolved and all(str(it["id"]) in by_id for it in missing):
                merged = [{"id": it["id"], "output": resolved.get(str(it["id"]), by_id.get(str(it["id"]), ""))} for it in items]
                final = json.dumps(merged, ensure_ascii=False)
            # LLM bỏ sót id: không ghép (sẽ có đoạn rỗng). Trả nguyên câu trả lời thiếu để BabelDOC thử lại từng đoạn, đường đó cũng tra bộ
            # nhớ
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
            elif self.replay and is_connectivity_probe(
                request_text
            ):  # dựng lại không được tốn tiền, kể cả lời gọi thử "Hello" mà pdf2zh_next gửi mỗi lần khởi động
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
