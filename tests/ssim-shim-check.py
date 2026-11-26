"""So `structural_similarity` rút gọn của lõi đóng gói (app/scripts/core-shims/skimage) với scikit-image thật, không cần mạng.

  uv run python tests/ssim-shim-check.py

Bản rút gọn được nạp từ đường dẫn file để không đụng tên `skimage` thật. Kiểm: ảnh uint8 ngẫu nhiên nhiều kích thước (cạnh lẻ,
cạnh đúng bằng cửa sổ); cặp giống hệt ra 1.0; cặp khác hẳn; ảnh xám một trang PDF thật so với chính nó sau khi vẽ thêm chữ, như
BabelDOC so trang trước và sau khi thay luồng nội dung; sai lệch tuyệt đối ≤ 1e-9. Ảnh nhỏ hơn cửa sổ thì cả hai cùng báo lỗi;
tham số lạ thì bản rút gọn ném NotImplementedError.
"""
import importlib.util
import sys
from pathlib import Path

import cv2
import numpy as np
import pymupdf
from skimage.metrics import structural_similarity as real

ROOT = Path(__file__).resolve().parent.parent
SHIM = ROOT / "app" / "scripts" / "core-shims" / "skimage" / "metrics" / "__init__.py"
spec = importlib.util.spec_from_file_location("core_shim_skimage_metrics", SHIM)
shim_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shim_module)
shim = shim_module.structural_similarity
FAILURES: list[str] = []
TOL = 1e-9


def check(ok: bool, what: str) -> None:
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        FAILURES.append(what)


def same(a, b, what: str) -> None:
    r, s = real(a, b), shim(a, b)
    check(abs(r - s) <= TOL, f"{what}: skimage {r:.12f}, bản rút gọn {s:.12f}")


def page_gray(page: pymupdf.Page) -> np.ndarray:
    pix = page.get_pixmap(dpi=72)
    rgb = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)[:, :, :3]
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)


def main() -> None:
    rng = np.random.default_rng(7)
    print("== ảnh ngẫu nhiên")
    for h, w in [(7, 7), (7, 30), (31, 17), (64, 64), (101, 203), (480, 640)]:
        a = rng.integers(0, 256, (h, w), dtype=np.uint8)
        b = np.clip(a.astype(int) + rng.integers(-40, 41, (h, w)), 0, 255).astype(np.uint8)
        same(a, b, f"{h}x{w} có nhiễu")
    a = rng.integers(0, 256, (120, 90), dtype=np.uint8)
    check(shim(a, a) == 1.0 and real(a, a) == 1.0, "cặp giống hệt ra 1.0")
    same(a, 255 - a, "ảnh và ảnh đảo màu")
    same(np.zeros((50, 50), np.uint8), np.full((50, 50), 255, np.uint8), "đen hẳn và trắng hẳn")

    print("== trang PDF thật")
    doc = pymupdf.open(ROOT / "samples" / "bert" / "bert.pdf")
    before = page_gray(doc[0])
    doc[0].insert_text((72, 200), "Bản dịch thử chen vào trang", fontsize=14)
    after = page_gray(doc[0])
    same(before, after, f"trang 1 BERT {before.shape} trước và sau khi vẽ thêm chữ")
    same(before, before.copy(), "trang 1 BERT với chính nó")

    print("== lỗi")
    tiny = np.zeros((5, 5), np.uint8)
    for fn, name in [(real, "skimage"), (shim, "bản rút gọn")]:
        try:
            fn(tiny, tiny)
            check(False, f"{name}: ảnh 5x5 nhỏ hơn cửa sổ phải báo lỗi")
        except ValueError:
            check(True, f"{name}: ảnh 5x5 nhỏ hơn cửa sổ báo ValueError")
    try:
        shim(a, a, gaussian_weights=True)
        check(False, "tham số lạ phải ném NotImplementedError")
    except NotImplementedError:
        check(True, "tham số lạ ném NotImplementedError")

    if FAILURES:
        print(f"\n{len(FAILURES)} kiểm thất bại")
        sys.exit(1)
    print("\nmọi kiểm đạt")


if __name__ == "__main__":
    main()
