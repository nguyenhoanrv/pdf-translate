"""Model và font của BabelDOC đi kèm lõi đóng gói trong app, để lần dịch đầu tiên không cần mạng.

BabelDOC tìm font và model bố cục trong `~/.cache/babeldoc` (cố định theo thư mục nhà, không đổi được bằng biến môi trường) và
tải về nếu thiếu; trước mỗi lần dịch nó kiểm đủ cả bộ font, nên thiếu một font cũng đủ làm lần dịch lỗi khi không có mạng.
Lõi đóng gói mang sẵn bộ đó (`models/babeldoc` cạnh `bin/pdf-translate`, đường dẫn đặt trong PDF_TRANSLATE_BABELDOC_ASSETS) và ở đây
nối nó vào cache bằng liên kết mềm: không chép (bộ này khoảng 340 MB), và không đụng thư mục thật nào người dùng đã có.
"""
from __future__ import annotations

import os
from pathlib import Path

ASSETS_ENV = "PDF_TRANSLATE_BABELDOC_ASSETS"
SUBFOLDERS = ("fonts", "models", "cmap", "tiktoken")


def link_babeldoc_assets(cache: Path | None = None) -> list[str]:
    """Nối từng thư mục con của bộ đóng gói vào cache của BabelDOC; trả về tên các thư mục vừa nối.

    Thư mục con thật đã có trong cache (từ lần BabelDOC tự tải) được giữ nguyên. Liên kết cũ trỏ vào nơi không còn tồn tại (app đã
    dời hay xoá) được nối lại; liên kết trỏ tới nơi còn tồn tại thì giữ. Không đặt biến môi trường thì không làm gì."""
    root = os.environ.get(ASSETS_ENV)
    if not root:
        return []
    cache = cache or Path.home() / ".cache" / "babeldoc"
    cache.mkdir(parents=True, exist_ok=True)
    linked = []
    for name in SUBFOLDERS:
        source, target = Path(root) / name, cache / name
        if not source.is_dir():
            continue
        if target.is_symlink():
            if target.exists():
                continue
            target.unlink()
        elif target.exists():
            if name == "tiktoken" and not any(target.iterdir()):
                target.rmdir()  # BabelDOC tạo thư mục rỗng này lúc nạp; rỗng thì thay bằng bộ có sẵn
            else:
                continue
        target.symlink_to(source, target_is_directory=True)
        linked.append(name)
    return linked
