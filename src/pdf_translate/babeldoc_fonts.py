"""Thu bảng font của BabelDOC về họ font tiếng Anh cộng một font ký hiệu, để lõi không phải mang (và không đòi tải) 210 MB font
Trung, Nhật, Hàn.

Bản dịch là tiếng Việt, và `get_font_family("vi")` của BabelDOC vốn chọn họ EN (Noto Sans, Noto Serif, GoNotoKurrent làm dự phòng).
Nhưng lúc import, `embedding_assets_metadata` nối font của mọi ngôn ngữ vào danh sách của nhau; `FontMapper` mở mọi font trong danh
sách và `warmup()` kiểm đủ mọi font trong `EMBEDDING_FONT_METADATA` trước mỗi lần dịch, thiếu một file là tải lại cả bộ (không có
mạng thì thoát). Ở đây xoá các font còn lại khỏi chính các bảng đó, tại chỗ, vì `assets.py` giữ tham chiếu tới chúng.

Họ EN gần như không có ký hiệu: 0 mũi tên, 3 toán tử, 0 dingbat, 0 kẻ khung. Trước khi cắt, ký hiệu mà LLM thêm vào bản dịch (→ ≤ ∈ ✓ ●)
được vẽ bằng font Source Han trong danh sách "normal" đã gộp; mất chúng thì BabelDOC bỏ ký hiệu khỏi PDF mà không báo. Nên giữ
`SourceHanSansCN-Regular` (khoảng 10 MB, có cùng tập ký hiệu với các font Source Han khác, kèm chữ Hán giản thể) và đưa nó vào danh
sách "fallback" của mọi họ: `FontMapper` chỉ dùng font "normal" khi khớp đậm/nhạt và có chân/không chân, còn font "fallback" thì dùng
bất kể kiểu. Ký hiệu có sẵn trong font của PDF gốc thì vẫn vẽ bằng font gốc như trước.

Đánh đổi còn lại: ký hiệu và chữ Hán trong đoạn dựng lại luôn vẽ bằng Source Han Sans thường (trước là bản khớp đậm/nhạt, có chân);
chữ nghiêng mất font LXGW WenKai. Khi mở ngôn ngữ nguồn khác tiếng Anh (ví dụ Nhật→Việt), thêm font của họ đó (`JP_FONT_FAMILY`) vào
`KEEP_FONTS`; `app/scripts/build-core.py` chép theo danh sách này. tests/babeldoc-fonts-check.py kiểm ký hiệu thật sự vào PDF.

pdf2zh_next chạy BabelDOC trong tiến trình con `multiprocessing` (spawn), tiến trình con import lại `pdf_translate`, nên `install()`
được gọi từ `pdf_translate/__init__.py`: nó chỉ cài một finder nhỏ, không nạp BabelDOC, nên lệnh không dùng BabelDOC không chậm đi.
Điều này dựa vào việc module chính import `pdf_translate` (đúng với `python -m pdf_translate.cli` và lệnh `pdf-translate`); gọi
pipeline từ `python -c` hay REPL thì tiến trình con spawn không chạy lại module chính và nhận bảng font chưa cắt.
"""
from __future__ import annotations

import importlib.abc
import sys

METADATA_MODULE = "babeldoc.assets.embedding_assets_metadata"
KEEP_FONTS = (
    "NotoSans-Regular.ttf", "NotoSans-Bold.ttf", "NotoSans-Italic.ttf", "NotoSans-BoldItalic.ttf",
    "NotoSerif-Regular.ttf", "NotoSerif-Bold.ttf", "NotoSerif-Italic.ttf", "NotoSerif-BoldItalic.ttf",
    "GoNotoKurrent-Regular.ttf", "GoNotoKurrent-Bold.ttf",
    "SourceHanSansCN-Regular.ttf",
)
SYMBOL_FONT = "SourceHanSansCN-Regular.ttf"


def trim_font_tables(module) -> None:
    """Chỉ giữ `KEEP_FONTS` trong bảng metadata và mọi danh sách của mọi họ font, thêm `SYMBOL_FONT` vào cuối danh sách "fallback".

    Gọi lại nhiều lần không sao. Báo lỗi nếu BabelDOC đổi tên font hay nếu một loại của một họ thành rỗng (FontMapper sẽ hỏng ở đó)."""
    metadata = module.EMBEDDING_FONT_METADATA
    missing = [name for name in KEEP_FONTS if name not in metadata]
    if missing:
        raise RuntimeError(f"BabelDOC không còn font {', '.join(missing)}: phiên bản mới đổi tên font, cập nhật KEEP_FONTS trong {__name__}")
    for name in [n for n in metadata if n not in KEEP_FONTS]:
        del metadata[name]
    for lang, family in module.ALL_FONT_FAMILY.items():
        for kind, names in family.items():
            names[:] = [n for n in names if n in KEEP_FONTS]
            if kind == "fallback" and SYMBOL_FONT not in names:
                names.append(SYMBOL_FONT)
            if not names:
                raise RuntimeError(f"họ font {lang} của BabelDOC không còn font loại {kind} sau khi cắt: cập nhật KEEP_FONTS trong {__name__}")


class _TrimmingLoader(importlib.abc.Loader):
    def __init__(self, inner):
        self.inner = inner

    def create_module(self, spec):
        return self.inner.create_module(spec)

    def exec_module(self, module):
        self.inner.exec_module(module)
        trim_font_tables(module)


class _TrimAfterImport(importlib.abc.MetaPathFinder):
    """Tìm module metadata qua các finder còn lại rồi bọc loader của nó, để bảng được cắt ngay khi module chạy xong."""

    def find_spec(self, fullname, path, target=None):
        if fullname != METADATA_MODULE:
            return None
        for finder in sys.meta_path:
            if finder is self or not hasattr(finder, "find_spec"):
                continue
            spec = finder.find_spec(fullname, path, target)
            if spec is not None and spec.loader is not None:
                spec.loader = _TrimmingLoader(spec.loader)
                return spec
        return None


def install() -> None:
    """Cắt ngay nếu BabelDOC đã nạp bảng font, không thì cài finder để cắt lúc nó nạp."""
    if METADATA_MODULE in sys.modules:
        trim_font_tables(sys.modules[METADATA_MODULE])
    elif not any(isinstance(f, _TrimAfterImport) for f in sys.meta_path):
        sys.meta_path.insert(0, _TrimAfterImport())
