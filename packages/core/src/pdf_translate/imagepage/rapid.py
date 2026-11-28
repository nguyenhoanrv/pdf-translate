"""Đọc chữ của trang ảnh bằng RapidOCR, thay Apple Vision ở nơi không có (Linux) hoặc khi ép bằng PDF_TRANSLATE_IMAGE_OCR=rapid.

`recognize` trả đúng kiểu của `vision.recognize`, nên phần dựng bố cục và vẽ lại phía sau không biết khác nhau. Cấu hình theo
plans/reports/eval-261125-1239-ocr-linux-thay-apple-vision.md (qua chốt chặn theo nhóm ảnh, so với Vision):
  - tắt bộ phân loại góc (nó lật nhầm các dòng dài mảnh), bỏ dòng chữ Hán, kana, Hangul (trong `rapid_engine`);
  - `Det.unclip_ratio` 1,8: khung dò rộng giúp đọc đúng hơn ở slide và ảnh chụp;
  - khung dò rộng hơn chữ nên thu khung dòng chiều dọc về phần mực thật (đo bằng `layout._ink`, chịu được nền ảnh và gradient;
    không thu chiều ngang vì chữ mờ gần màu nền không thành mực và thu ngang cắt mất từ);
  - khung từ của PP-OCR hụt ở mép trái nên nới 0,16 chiều cao dòng về hai phía, không lấn từ kế bên hay ra ngoài khung dòng.
"""

from __future__ import annotations

import numpy as np

from .. import rapid_engine
from .vision import Word

UNCLIP_RATIO = 1.8
INK_MARGIN = 0.06  # chừa quanh mực, theo chiều cao mực
WORD_PAD = 0.16  # nới khung từ, theo chiều cao dòng

Box = tuple[float, float, float, float]


def recognize(image: np.ndarray, languages: tuple[str, ...] = ("en-US",)) -> list[tuple[str, float, Box, list[Word]]]:
    """Như `vision.recognize`: (chữ, độ tin, khung dòng px, các từ). Model đa ngôn ngữ nên `languages` chỉ chọn chế độ lọc: có `ja-*` thì
    giữ chữ Nhật và gom khung ký tự thành từ, không thì bỏ dòng chữ CJK."""
    from .layout import _ink, _ring

    engine = rapid_engine.get_engine(unclip_ratio=UNCLIP_RATIO, threads=None)
    out = []
    lang = "ja" if any(code.lower().startswith("ja") for code in languages) else "en"
    for text, conf, box, words, native in rapid_engine.raw_lines(image, engine, lang):
        ring = _ring(image, box, 4)
        bg = tuple(int(v) for v in np.median(ring, axis=0)[::-1]) if len(ring) else (255, 255, 255)
        ink = _ink(image, box, bg, [Word(t, b) for t, b in words] or None)
        if ink is not None:
            _, (_, iy0, _, iy1), _ = ink
            margin = INK_MARGIN * (iy1 - iy0)
            top, bottom = max(iy0 - margin, box[1]), min(iy1 + margin, box[3])
            box = (box[0], top, box[2], bottom)
            words = [(t, (b[0], max(b[1], top), b[2], min(b[3], bottom))) for t, b in words]
        if native:
            words = _pad_words(box, words)
        out.append((text, conf, box, [Word(t, b) for t, b in words]))
    return out


def _pad_words(line: Box, words: list[tuple[str, Box]]) -> list[tuple[str, Box]]:
    height = line[3] - line[1]
    padded = []
    for i, (text, b) in enumerate(words):
        left = words[i - 1][1][2] if i else line[0]
        right = words[i + 1][1][0] if i + 1 < len(words) else line[2]
        padded.append(
            (
                text,
                (
                    min(b[0], max(b[0] - WORD_PAD * height, left)),
                    min(b[1], line[1]),
                    max(b[2], min(b[2] + WORD_PAD * height, right)),
                    max(b[3], line[3]),
                ),
            )
        )
    return padded
