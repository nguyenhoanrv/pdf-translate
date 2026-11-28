"""Ngôn ngữ nguồn của tài liệu: `en` hoặc `ja` (bản dịch luôn ra tiếng Việt).

Lõi nhận ngôn ngữ MỘT lần ở đầu lần dịch (`resolve`, kể cả bản scan) rồi truyền đi: `--lang-in` của BabelDOC, mã OCR, prompt, bảng
thuật ngữ, khóa cache. Nhận diện bằng tỉ lệ kana và kanji trên chữ của PDF, không thêm thư viện; app (TypeScript) tính cùng luật từ
chữ pdf.js, ca kiểm dùng chung ở `apps/desktop/src/translate/fixtures/source-lang-cases.json`.
"""

from __future__ import annotations

import dataclasses
from pathlib import Path

import regex

SOURCE_LANGS = ("en", "ja")
CHOICES = ("auto", *SOURCE_LANGS)
DEFAULT = "en"
NAMES = {"en": "tiếng Anh", "ja": "tiếng Nhật"}

# Mã OCR (OCRmyPDF/RapidOCR) và danh sách ngôn ngữ nhận diện của Apple Vision theo ngôn ngữ nguồn: một bảng duy nhất
OCR_CODES = {"en": ("eng", ("en-US",)), "ja": ("jpn", ("ja-JP", "en-US"))}

MIN_LETTERS = 200  # dưới ngần này chữ thì không đủ căn cứ
SAMPLE_PAGES = 10
KANA_SHARE = 0.05  # kana / chữ
CJK_SHARE = 0.20  # (kana + kanji) / chữ
LETTER_RE = regex.compile(r"\p{L}")
LATIN_RE = regex.compile(r"\p{Script=Latin}")


class SourceLangError(RuntimeError):
    """Không xác định được ngôn ngữ nguồn; thông báo dành cho người dùng."""


@dataclasses.dataclass(frozen=True)
class Detection:
    lang: str | None  # "en", "ja"; None: chưa đủ chữ hoặc chữ CJK không phải tiếng Nhật
    letters: int
    ambiguous_cjk: bool = False  # nhiều chữ Hán nhưng gần như không có kana (tiếng Trung hay ngôn ngữ khác): không dịch được bằng đường này


SYSTEM_PROMPTS = {"en": "system-vi.txt", "ja": "system-vi.ja.txt"}


def system_prompt(lang: str) -> str:
    """Prompt hệ thống cho BabelDOC, trang mục lục và trang ảnh theo ngôn ngữ nguồn; giá trị lạ là lỗi, không âm thầm dùng prompt tiếng
    Anh."""
    from . import resource_path

    try:
        name = SYSTEM_PROMPTS[lang]
    except KeyError:
        raise ValueError(f"không có prompt cho ngôn ngữ nguồn {lang!r} (có: {', '.join(SYSTEM_PROMPTS)})") from None
    return resource_path("prompts", name).read_text(encoding="utf-8")


def ocr_code(lang: str) -> str:
    return OCR_CODES[lang][0]


def vision_languages(lang: str) -> tuple[str, ...]:
    return OCR_CODES[lang][1]


def from_ocr_code(code: str) -> str:
    for lang, (c, _) in OCR_CODES.items():
        if c == code:
            return lang
    raise ValueError(f"mã OCR không hỗ trợ: {code!r} (chỉ {', '.join(c for c, _ in OCR_CODES.values())})")


def detection(text: str) -> Detection:
    """Đếm kana, kanji và chữ Latin của `text`. `ja` khi kana ≥ 5% và kana + kanji ≥ 20% số chữ; `en` khi còn lại mà chữ Hán ít."""
    from .cjk import HAN_RE, KANA_RE

    kana = len(KANA_RE.findall(text))
    kanji = len(HAN_RE.findall(text))
    latin = len(LATIN_RE.findall(text))
    letters = kana + kanji + latin
    if letters < MIN_LETTERS:
        return Detection(None, letters)
    if kana >= KANA_SHARE * letters and kana + kanji >= CJK_SHARE * letters:
        return Detection("ja", letters)
    if kana + kanji >= CJK_SHARE * letters:
        return Detection(None, letters, ambiguous_cjk=True)
    return Detection("en", letters)


def detect(text: str) -> str | None:
    """`"ja"`, `"en"` hoặc None (dưới 200 chữ, hoặc nhiều chữ Hán mà không có kana)."""
    return detection(text).lang


def sample_indexes(total: int, pages: list[int] | None) -> list[int]:
    return list(range(total)) if pages is None else list(pages)


def detect_pdf(pdf: Path, pages: list[int] | None = None, min_chars: int = 50) -> Detection:
    """Nhận ngôn ngữ từ lớp chữ của các trang có chữ trong dải `pages` (chỉ số từ 0; None là cả tài liệu), tới khi đủ 200 chữ hoặc hết 10
    trang."""
    import pypdfium2 as pdfium

    doc = pdfium.PdfDocument(str(pdf))
    chunks: list[str] = []
    used = 0
    for i in sample_indexes(len(doc), pages):
        text = doc[i].get_textpage().get_text_range()
        if len(text.strip()) < min_chars:
            continue
        chunks.append(text)
        used += 1
        if detection("\n".join(chunks)).letters >= MIN_LETTERS or used >= SAMPLE_PAGES:
            break
    return detection("\n".join(chunks))


def detect_scan(pdf: Path, pages: list[int] | None = None) -> Detection:
    """Nhận ngôn ngữ của bản scan: OCR nhanh các trang đầu (giữ chữ CJK) tới khi đủ 200 chữ hoặc hết 10 trang."""
    import numpy as np
    import pypdfium2 as pdfium

    from . import rapid_engine

    doc = pdfium.PdfDocument(str(pdf))
    engine = rapid_engine.get_engine(threads=None)
    chunks: list[str] = []
    for n, i in enumerate(sample_indexes(len(doc), pages)):
        if n >= SAMPLE_PAGES:
            break
        image = np.asarray(doc[i].render(scale=150 / 72).to_pil().convert("RGB"))[:, :, ::-1].copy()  # pyright: ignore[reportArgumentType] - pypdfium2 annotates scale as int; it takes any number; BGR cho RapidOCR
        chunks.append("\n".join(t for t, *_ in rapid_engine.raw_lines(image, engine, lang="ja")))
        found = detection("\n".join(chunks))
        if found.letters >= MIN_LETTERS:
            return found
    return detection("\n".join(chunks))


def resolve(requested: str, pdf: Path, pages_spec: str | None = None, ocr: str = "auto", log=print) -> tuple[str, str]:
    """Ngôn ngữ nguồn đã giải: (`en` hay `ja`, nguồn gốc "chọn tay" hay "tự nhận"). `requested` là một trong `CHOICES`.

    Có lớp chữ: đọc chữ của PDF. Trang chỉ có ảnh mà chưa đủ chữ: OCR nhanh các trang đó. Không đủ căn cứ ở PDF có lớp chữ (quá ít chữ):
    `en`, có ghi log; ở bản scan: dừng và yêu cầu chọn tay, không âm thầm đoán."""
    if requested in SOURCE_LANGS:
        return requested, "chọn tay"
    if requested != "auto":
        raise SourceLangError(f"ngôn ngữ nguồn không hỗ trợ: {requested!r} (chọn một trong {', '.join(CHOICES)})")
    from .ocr import MIN_CHARS_PER_PAGE, chars_per_page
    from .pages import parse_pages

    counts = chars_per_page(pdf)
    pages = parse_pages(pages_spec, len(counts))
    indexes = sample_indexes(len(counts), pages)
    found = detect_pdf(pdf, pages) if any(counts[i] >= MIN_CHARS_PER_PAGE for i in indexes) else Detection(None, 0)
    scanned = False
    if found.lang is None and not found.ambiguous_cjk and ocr != "skip":
        image_only = [i for i in indexes if counts[i] < MIN_CHARS_PER_PAGE]
        if image_only:
            log("== Nhận ngôn ngữ nguồn: OCR nhanh các trang đầu của bản scan")
            scanned = True
            found = detect_scan(pdf, image_only)
    if found.lang:
        return found.lang, "tự nhận"
    if found.ambiguous_cjk:
        raise SourceLangError(
            "PDF có nhiều chữ Hán nhưng gần như không có kana: có thể là tiếng Trung "
            "hay ngôn ngữ khác, chưa hỗ trợ. Nếu đúng là tiếng Nhật, chọn --source-lang ja"
        )
    if scanned or not any(counts[i] >= MIN_CHARS_PER_PAGE for i in indexes):
        raise SourceLangError("không nhận ra ngôn ngữ nguồn của bản scan (quá ít chữ đọc được): hãy chọn --source-lang en hoặc ja")
    log(f"== Quá ít chữ để nhận ngôn ngữ nguồn ({found.letters} chữ): dùng {NAMES[DEFAULT]}")
    return DEFAULT, "mặc định"
