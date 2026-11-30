"""The single definition of "CJK text" (Han, kana, full-width punctuation) and two helpers for joining Japanese text.

Every place that needs to know whether a character is Japanese (language detection, OCR result filtering, contents-page detection,
space normalization in the proxy, text joining in the paragraph map) uses this definition instead of writing its own code ranges.

Uses the `regex` library (already a dependency) to get character classes by Unicode property instead of hand-written code ranges:
`\\p{Script=Han}` also covers CJK Extension A kanji and the compatibility ideographs (﨑).
"""

import regex

HAN = r"\p{Script=Han}"
KANA = r"\p{Script=Hiragana}\p{Script=Katakana}ー"  # ー (U+30FC) is Script=Common, so it is listed separately
HANGUL = r"\p{Script=Hangul}"
# 々 and 〆 are letters (Script=Han); full-width punctuation and the halfwidth/fullwidth forms block (full-width digits and Latin letters)
PUNCT = "々〆。．，、！？「」『』（）・：；［］〈〉《》【】〔〕〜～" + "　-〿" + "＀-￯"
CLASS = HAN + KANA + PUNCT

CJK_RE = regex.compile(rf"[{CLASS}]")
HAN_KANA_RE = regex.compile(rf"[{HAN}{KANA}]")
HAN_RE = regex.compile(HAN)
KANA_RE = regex.compile(rf"[{KANA}]")
HANGUL_RE = regex.compile(HANGUL)
# Han, kana, Hangul: OCR lines containing these are dropped on the English-source path (multilingual models often read icons as Han)
FOREIGN_SCRIPT_RE = regex.compile(rf"[{HAN}{KANA}{HANGUL}]")
_SPACE = r"[ \t 　]+"
_BETWEEN_RE = regex.compile(rf"(?<=[{CLASS}]){_SPACE}(?=[{CLASS}])")


def is_cjk(ch: str) -> bool:
    return bool(ch) and CJK_RE.fullmatch(ch[0]) is not None


def has_cjk(text: str) -> bool:
    return CJK_RE.search(text) is not None


def strip_cjk_spaces(text: str) -> str:
    """Remove whitespace between two CJK characters ("API の 設計" becomes "API の設計", "我 々" becomes "我々"); boundaries with Latin
    letters or digits are kept.

    Japanese PDFs break lines without a space, but BabelDOC inserts a space at every line break, even between two Japanese characters."""
    return _BETWEEN_RE.sub("", text)


def join_cjk(parts: list[str]) -> str:
    """Join text pieces (for example the lines of a paragraph): no space when either side of the join is a CJK character, one space
    between two Latin or numeric pieces."""
    out = ""
    for part in parts:
        part = part.strip()
        if not part:
            continue
        if out and not (is_cjk(out[-1]) or is_cjk(part[0])):
            out += " "
        out += part
    return out
