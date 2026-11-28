"""Định nghĩa duy nhất của "chữ CJK" (Hán, kana, dấu câu toàn chiều rộng) và hai việc nối chữ Nhật.

Mọi chỗ cần biết một ký tự có phải chữ Nhật hay không (nhận ngôn ngữ, lọc kết quả OCR, nhận trang mục lục, chuẩn hóa dấu cách trong
proxy, nối chữ của bản đồ đoạn) dùng định nghĩa này, không tự viết dải mã riêng.

Dùng thư viện `regex` (đã là phụ thuộc) để lấy lớp ký tự theo thuộc tính Unicode thay vì dải mã tự viết: `\\p{Script=Han}` phủ cả
kanji mở rộng A và các chữ tương thích (﨑).
"""

import regex

HAN = r"\p{Script=Han}"
KANA = r"\p{Script=Hiragana}\p{Script=Katakana}ー"  # ー (U+30FC) thuộc Script=Common nên liệt kê riêng
HANGUL = r"\p{Script=Hangul}"
# 々 và 〆 là chữ (Script=Han); dấu câu toàn chiều rộng và khối dạng toàn/bán chiều rộng (chữ số, chữ Latin toàn chiều rộng)
PUNCT = "々〆。．，、！？「」『』（）・：；［］〈〉《》【】〔〕〜～" + "　-〿" + "＀-￯"
CLASS = HAN + KANA + PUNCT

CJK_RE = regex.compile(rf"[{CLASS}]")
HAN_KANA_RE = regex.compile(rf"[{HAN}{KANA}]")
HAN_RE = regex.compile(HAN)
KANA_RE = regex.compile(rf"[{KANA}]")
HANGUL_RE = regex.compile(HANGUL)
# chữ Hán, kana, Hangul: dòng OCR có chữ này bị bỏ ở đường nguồn tiếng Anh (model đa ngôn ngữ hay đọc biểu tượng thành chữ Hán)
FOREIGN_SCRIPT_RE = regex.compile(rf"[{HAN}{KANA}{HANGUL}]")
_SPACE = r"[ \t 　]+"
_BETWEEN_RE = regex.compile(rf"(?<=[{CLASS}]){_SPACE}(?=[{CLASS}])")


def is_cjk(ch: str) -> bool:
    return bool(ch) and CJK_RE.fullmatch(ch[0]) is not None


def has_cjk(text: str) -> bool:
    return CJK_RE.search(text) is not None


def strip_cjk_spaces(text: str) -> str:
    """Xóa khoảng trắng nằm giữa hai ký tự CJK ("API の 設計" thành "API の設計", "我 々" thành "我々"); chỗ giáp chữ Latin hay số giữ
    nguyên.

    PDF Nhật ngắt dòng không có dấu cách, nhưng BabelDOC chèn một dấu cách ở mỗi chỗ xuống dòng, kể cả giữa hai chữ Nhật."""
    return _BETWEEN_RE.sub("", text)


def join_cjk(parts: list[str]) -> str:
    """Nối các mảnh chữ (ví dụ các dòng của một đoạn): không dấu cách khi chỗ nối có ký tự CJK ở một bên, một dấu cách giữa hai mảnh Latin
    hay số."""
    out = ""
    for part in parts:
        part = part.strip()
        if not part:
            continue
        if out and not (is_cjk(out[-1]) or is_cjk(part[0])):
            out += " "
        out += part
    return out
