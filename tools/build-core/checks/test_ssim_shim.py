"""Compare the bundled core's trimmed `structural_similarity` (tools/build-core/core-shims/skimage) with the real scikit-image, no network
needed.

  uv run pytest -q tools/build-core/checks/test_ssim_shim.py

The trimmed version is loaded from its file path so it does not clash with the real `skimage` name. Checks: random uint8 images of many
sizes (odd sides, sides exactly equal to the window); identical pairs give 1.0; completely different pairs; the grayscale image of a real
PDF page compared with itself after drawing extra text, as BabelDOC compares a page before and after replacing its content stream;
absolute error ≤ 1e-9. Images smaller than the window make both report an error; unknown parameters make the trimmed version raise
NotImplementedError. The real PDF page part needs samples/bert (marker `samples`).
"""
import importlib.util

import cv2
import numpy as np
import pymupdf
import pytest
from skimage.metrics import structural_similarity as real

from support.paths import REPO

SHIM = REPO / "tools" / "build-core" / "core-shims" / "skimage" / "metrics" / "__init__.py"
spec = importlib.util.spec_from_file_location("core_shim_skimage_metrics", SHIM)
shim_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shim_module)
shim = shim_module.structural_similarity
TOL = 1e-9


def same(check, a, b, what: str) -> None:
    r, s = real(a, b), shim(a, b)
    check(abs(r - s) <= TOL, f"{what}: skimage {r:.12f}, bản rút gọn {s:.12f}")


def page_gray(page: pymupdf.Page) -> np.ndarray:
    pix = page.get_pixmap(dpi=72)
    rgb = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)[:, :, :3]
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)


def test_random_images(check):
    rng = np.random.default_rng(7)
    print("== ảnh ngẫu nhiên")
    for h, w in [(7, 7), (7, 30), (31, 17), (64, 64), (101, 203), (480, 640)]:
        a = rng.integers(0, 256, (h, w), dtype=np.uint8)
        b = np.clip(a.astype(int) + rng.integers(-40, 41, (h, w)), 0, 255).astype(np.uint8)
        same(check, a, b, f"{h}x{w} có nhiễu")
    a = rng.integers(0, 256, (120, 90), dtype=np.uint8)
    check(shim(a, a) == 1.0 and real(a, a) == 1.0, "cặp giống hệt ra 1.0")
    same(check, a, 255 - a, "ảnh và ảnh đảo màu")
    same(check, np.zeros((50, 50), np.uint8), np.full((50, 50), 255, np.uint8), "đen hẳn và trắng hẳn")


@pytest.mark.samples
def test_real_pdf_page(check, sample):
    print("== trang PDF thật")
    doc = pymupdf.open(sample("bert/bert.pdf"))
    before = page_gray(doc[0])
    doc[0].insert_text((72, 200), "Bản dịch thử chen vào trang", fontsize=14)
    after = page_gray(doc[0])
    same(check, before, after, f"trang 1 BERT {before.shape} trước và sau khi vẽ thêm chữ")
    same(check, before, before.copy(), "trang 1 BERT với chính nó")


def test_errors(check):
    print("== lỗi")
    a = np.random.default_rng(7).integers(0, 256, (120, 90), dtype=np.uint8)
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
