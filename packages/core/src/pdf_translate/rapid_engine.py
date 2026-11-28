"""Engine RapidOCR (PP-OCRv6 small, ONNX) dùng chung cho đường PDF scan (`ocr_rapid.py`, plugin OCRmyPDF) và đường trang ảnh
(`imagepage/rapid.py`, thay Apple Vision ở nơi không có): thư mục model, khoá tải lần đầu, đọc khởi động, đọc dòng chữ.

Model (khoảng 31 MB) tự tải ở lần dùng đầu tiên vào ~/.cache/pdf-translate/rapidocr. Lõi đóng gói trong app mang sẵn model và
trỏ tới đó bằng biến PDF_TRANSLATE_RAPIDOCR_MODELS: thư mục đó chỉ được đọc, không cần mạng.
"""

from __future__ import annotations

import contextlib
import os
import sys
import threading
from pathlib import Path

from filelock import FileLock  # khoá giữa các tiến trình trên cả macOS và Windows

CACHE_DIR = Path("~/.cache/pdf-translate/rapidocr").expanduser()
BUNDLED_ENV = "PDF_TRANSLATE_RAPIDOCR_MODELS"
MIN_MODEL_FILES = 2  # model dò khung và model nhận dạng

_LOCAL = threading.local()
_BUILD_LOCK = threading.Lock()


def bundled_dir() -> Path | None:
    """Thư mục model đóng gói sẵn nếu biến môi trường trỏ tới nơi có đủ file onnx; không thì None (dùng cache, tải khi cần)."""
    value = os.environ.get(BUNDLED_ENV)
    if value and len(list(Path(value).glob("*.onnx"))) >= MIN_MODEL_FILES:
        return Path(value)
    return None


def model_dir() -> Path:
    return bundled_dir() or CACHE_DIR


@contextlib.contextmanager
def _download_lock():
    """Khoá giữa các luồng và các tiến trình làm việc của OCRmyPDF: hai bên cùng tải model lần đầu sẽ ghi đè lên nhau và
    để lại file onnx hỏng. Model đóng gói sẵn (chỉ đọc) không cần khoá."""
    if bundled_dir():
        with _BUILD_LOCK:
            yield
        return
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    with _BUILD_LOCK, FileLock(CACHE_DIR / ".lock"):
        yield


def get_engine(det_only: bool = False, unclip_ratio: float | None = None, threads: int | None = 1):
    """Engine theo từng luồng gọi, riêng cho đọc chữ và cho chỉ dò khung (get_deskew).

    RapidOCR nhớ cờ use_det/use_rec của lời gọi trước, nên không dùng chung một engine giữa các luồng hay giữa hai việc.
    `threads`: số luồng ONNX; 1 cho đường scan vì OCRmyPDF đã chạy song song theo trang, None để ONNX tự chọn (đường trang ảnh
    đọc từng trang một). `unclip_ratio`: độ nới khung dò; None giữ mặc định của model (trang tài liệu dày chữ), đường trang ảnh
    dùng 1,8 vì khung rộng giúp đọc đúng hơn ở slide.
    """
    key = (det_only, unclip_ratio, threads)
    cache = getattr(_LOCAL, "engines", None)
    if cache is None:
        cache = _LOCAL.engines = {}
    if key not in cache:
        from rapidocr import RapidOCR

        root = model_dir()
        params = {
            "Global.log_level": "error",
            "Global.use_cls": False,
            "Global.use_rec": not det_only,
            "Global.model_root_dir": str(root),
            "Rec.rec_batch_num": 1,
        }  # mặc định 6 dòng mỗi lượt đệm các dòng tới dòng rộng nhất: chậm gấp 2-3 lần, cùng chữ
        if threads is not None:
            params["EngineConfig.onnxruntime.intra_op_num_threads"] = threads
        if unclip_ratio is not None:
            params["Det.unclip_ratio"] = unclip_ratio
        with _download_lock():
            if not any(root.glob("*.onnx")):
                print(f"Lần đầu OCR: đang tải model RapidOCR (khoảng 31 MB) vào {root}", file=sys.stderr, flush=True)
            try:
                engine = RapidOCR(params=params)
            except Exception as exc:
                if any(root.glob("*.onnx")):
                    raise
                raise RuntimeError(f"không tải được model OCR RapidOCR vào {root} (lần OCR đầu tiên cần mạng): {exc}") from exc
            if not det_only:
                _warm_up(engine)
        cache[key] = engine
    return cache[key]


def _warm_up(engine) -> None:
    """RapidOCR chỉ tải và nạp model nhận dạng ở lần đọc đầu tiên có chữ; chạy lần đó ngay trong khoá tải để các luồng khác
    không thấy file model còn dở."""
    import cv2
    import numpy as np

    image = np.full((64, 256, 3), 255, dtype=np.uint8)
    cv2.putText(image, "OCR 2024", (8, 44), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0, 0, 0), 2)
    engine(image)


Box = tuple[float, float, float, float]


def raw_lines(image, engine, lang: str = "en") -> list[tuple[str, float, Box, list[tuple[str, Box]], bool]]:
    """(chữ, độ tin, khung dòng, [(từ, khung từ)], khung từ có từ model) theo pixel của ảnh BGR, theo thứ tự engine trả.

    `lang` "en" (mặc định) bỏ dòng có chữ Hán, kana, Hangul (`cjk.FOREIGN_SCRIPT_RE`): model đa ngôn ngữ có lúc đọc biểu tượng thành chữ
    Hán, mà nguồn tiếng Anh không có chữ đó. `lang` "ja" giữ chúng và gom các khung một ký tự mà model trả cho dòng có kanji thành "từ" theo
    hệ chữ (`group_words`), để lớp chữ không ra "A P I". Không có khung từ của model thì chia khung dòng theo số ký tự (cờ cuối là
    False)."""
    import numpy as np

    from .cjk import FOREIGN_SCRIPT_RE as cjk

    r = engine(image, return_word_box=True)
    if r.boxes is None:
        return []

    def box(poly):
        p = np.asarray(poly, dtype=float).reshape(-1, 2)
        return float(p[:, 0].min()), float(p[:, 1].min()), float(p[:, 0].max()), float(p[:, 1].max())

    out = []
    for i, (poly, text, score) in enumerate(zip(r.boxes, r.txts, r.scores)):
        if not text.strip() or (lang != "ja" and cjk.search(text)):
            continue
        words, native = [], False
        if r.word_results and i < len(r.word_results) and r.word_results[i]:
            words = [(t, box(b)) for t, _, b in r.word_results[i] if t.strip()]
            native = bool(words)
        if not words:
            x0, y0, x1, y1 = box(poly)
            span = (x1 - x0) / max(1, len(text))
            pos = 0
            for w in script_runs(text) if lang == "ja" else text.split():
                start = text.index(w, pos)
                words.append((w, (x0 + start * span, y0, x0 + (start + len(w)) * span, y1)))
                pos = start + len(w)
        elif lang == "ja":
            words = group_words(text, words)
        out.append((text, float(score), box(poly), words, native))
    return out


def script_runs(text: str) -> list[str]:
    """Chuỗi CJK liền nhau là một từ, chuỗi không-CJK (Latin, số) giữa hai dấu cách là một từ."""
    import regex

    from .cjk import CLASS

    return regex.findall(rf"[{CLASS}]+|[^\s{CLASS}]+", text)


def group_words(text: str, words: list[tuple[str, Box]]) -> list[tuple[str, Box]]:
    """Gom các "từ" RapidOCR trả cho dòng có chữ Nhật (mỗi ký tự một khung) thành từ theo hệ chữ: chuỗi CJK liền nhau là một từ, chuỗi Latin
    hay số liền nhau (không có dấu cách giữa chúng trong chữ của dòng) là một từ; khung từ là hợp các khung ký tự. Hai từ Latin cách nhau
    dấu cách thật vẫn là hai từ. "APIの設計" ra "API" và "の設計"."""
    from .cjk import has_cjk

    out: list[tuple[str, Box, bool]] = []
    pos = 0
    for t, b in words:
        start = text.find(t, pos)
        spaced = start > pos and any(c.isspace() for c in text[pos:start])
        if start >= 0:
            pos = start + len(t)
        cjk = has_cjk(t)
        if out and not spaced and out[-1][2] == cjk:
            prev_t, pb, _ = out[-1]
            out[-1] = (prev_t + t, (min(pb[0], b[0]), min(pb[1], b[1]), max(pb[2], b[2]), max(pb[3], b[3])), cjk)
        else:
            out.append((t, b, cjk))
    return [(t, b) for t, b, _ in out]
