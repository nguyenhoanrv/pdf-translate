"""Fix recurring errors in translations from Japanese sources that the model and the review pass tend to miss (applied to `ja` source only).

Each rule touches only a spot known to be wrong, with evidence in the source:
  - a changed decimal number (2.1 becomes 2.0): the source has exactly one decimal the translation lacks, and the translation has exactly
    one unknown decimal with the same integer part;
  - "năm", "Chú thích", "mục"... glued to a number because BabelDOC splits the word and the number into two style runs (`năm</style>2022`);
  - list items "(1) ... (2) ..." glued to the preceding word because Japanese PDFs break lines without a space and BabelDOC does not add
    one back.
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
    """Fix a changed decimal number. Returns (translation, reason), with reason None when nothing was fixed.

    Counted matching: the translation lacks exactly one number from the source, and has exactly one extra number with the same integer
    part. The extra number may also be correct elsewhere (2.0 in "Apache-2.0"), so only a spot whose three preceding characters never
    precede that number in the source is fixed, and only when there is exactly one such spot."""
    src, out = Counter(_decimals(source)), Counter(_decimals(output))
    missing = [d for d in (src - out) if d.replace(".", ",") not in output]  # "2,1" is another way to write 2.1, not an error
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
    """Apply every rule to one translation. Returns (fixed translation, list of fix reasons)."""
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
