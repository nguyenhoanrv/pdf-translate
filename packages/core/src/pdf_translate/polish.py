"""Sửa các lỗi lặp lại của bản dịch từ nguồn tiếng Nhật mà model và lượt soát hay bỏ qua (chỉ áp cho nguồn `ja`).

Mỗi luật chỉ chạm vào chỗ đã biết là sai và có chứng cứ trong nguồn:
  - số thập phân bị đổi (2.1 thành 2.0): nguồn có đúng một số thập phân mà bản dịch thiếu, bản dịch có đúng một số thập phân lạ cùng phần
    nguyên;
  - "năm", "Chú thích", "mục"... dính liền với số vì BabelDOC tách chữ và số thành hai đoạn style (`năm</style>2022`);
  - mục liệt kê "(1) ... (2) ..." dính vào chữ trước vì PDF Nhật xuống dòng không có dấu cách và BabelDOC không chèn lại.
"""

import unicodedata
from collections import Counter

import regex as re

from .cjk import CLASS

_TAG = r"(?:</?style[^>]*>)"
_DECIMAL = re.compile(r"(?<![\d.])\d+\.\d+(?![\d.]*\d)")
_PLACEHOLDER = re.compile(r"<[^>]+>|\{v\d+\}")
_LABEL_WORDS = "năm|tháng|ngày|thích|mục|hình|bảng|trang|chương|phần|bước|lần|số"
_LABEL_NUMBER = re.compile(rf"(?<![A-Za-zÀ-ỹ])({_LABEL_WORDS})((?:{_TAG})*)(?=\d)")
_ITEM_AFTER_CJK = re.compile(rf"[{CLASS}]\s*(?:{_TAG}\s*)?\(\s*\d{{1,2}}\s*\)\s")
_ITEM_TAGGED = re.compile(rf"(?<=[^\s>])({_TAG})(?=\(\d{{1,2}}\)\s)")
_ITEM_PLAIN = re.compile(r"(?<=[^\s(>])(\(\d{1,2}\) )(?=[A-ZÀ-Ỵ])")


def _decimals(text: str) -> list[str]:
    return _DECIMAL.findall(unicodedata.normalize("NFKC", _PLACEHOLDER.sub(" ", text)))


def repair_decimals(source: str, output: str) -> tuple[str, str | None]:
    """Sửa số thập phân bị đổi. Trả về (bản dịch, lý do) với lý do None khi không sửa.

    So khớp có đếm: nguồn thiếu đúng một số trong bản dịch, bản dịch thừa đúng một số cùng phần nguyên. Số thừa có thể cũng là một số đúng ở
    chỗ khác (2.0 trong "Apache-2.0"), nên chỉ sửa chỗ có ba ký tự đứng trước không xuất hiện trước số đó trong nguồn, và chỉ khi có đúng
    một chỗ như vậy."""
    src, out = Counter(_decimals(source)), Counter(_decimals(output))
    missing = [d for d in (src - out) if d.replace(".", ",") not in output]  # "2,1" là cách viết khác của 2.1, không phải lỗi
    extra = list(out - src)
    if len(missing) != 1 or len(extra) != 1 or (src - out)[missing[0]] != 1 or (out - src)[extra[0]] != 1:
        return output, None
    want, got = missing[0], extra[0]
    if want.split(".")[0] != got.split(".")[0]:
        return output, None
    pattern = re.compile(rf"(?<![\d.]){re.escape(got)}(?![\d.]*\d)")
    source_before = {m.string[max(0, m.start() - 3) : m.start()] for m in pattern.finditer(unicodedata.normalize("NFKC", source))}
    spots = [m for m in pattern.finditer(output) if output[max(0, m.start() - 3) : m.start()] not in source_before]
    if len(spots) != 1:
        return output, None
    m = spots[0]
    return output[: m.start()] + want + output[m.end() :], f"số {got} sửa thành {want} theo nguồn"


def repair_ja_output(source: str, output: str) -> tuple[str, list[str]]:
    """Áp mọi luật lên một bản dịch. Trả về (bản dịch đã sửa, danh sách lý do đã sửa)."""
    reasons: list[str] = []
    text, why = repair_decimals(source, output)
    if why:
        reasons.append(why)
    spaced = _LABEL_NUMBER.sub(r"\1 \2", text)
    if spaced != text:
        reasons.append("thêm dấu cách giữa chữ và số bị tách style")
        text = spaced
    if _ITEM_AFTER_CJK.search(source):
        listed = _ITEM_PLAIN.sub(r" \1", _ITEM_TAGGED.sub(r" \1", text))
        if listed != text:
            reasons.append("thêm dấu cách trước mục liệt kê")
            text = listed
    return text, reasons
