"""`structural_similarity` equivalent to scikit-image 0.26 for the case BabelDOC calls (babeldoc/rust_scan_service.py).

The call is `structural_similarity(before, after)`: two 2-D uint8 grayscale images of the same size, every argument at its
default. scikit-image's defaults in that case: a 7x7 mean-filter window (scipy.ndimage.uniform_filter, "reflect" border), K1=0.01,
K2=0.03, sample covariance (multiplied by NP/(NP-1)), data_range from the data type, computed in float64, the result is the mean
of the SSIM map after cropping a (win-1)//2 border. `cv2.boxFilter` with BORDER_REFLECT gives exactly that filter.
tools/build-core/checks/test_ssim_shim.py compares it with the real scikit-image (deviation ≤ 1e-9).

Other arguments or multi-channel images: raise NotImplementedError, so a new BabelDOC version calling it differently shows up
right away instead of giving wrong numbers.
"""
from __future__ import annotations

import cv2
import numpy as np

__all__ = ["structural_similarity"]

K1, K2 = 0.01, 0.03


def structural_similarity(im1, im2, *, win_size=None, data_range=None, **kwargs):
    if kwargs:
        raise NotImplementedError(f"bản skimage rút gọn của lõi đóng gói không hỗ trợ tham số {sorted(kwargs)}")
    im1, im2 = np.asarray(im1), np.asarray(im2)
    if im1.shape != im2.shape:
        raise ValueError("Input images must have the same dimensions.")
    if im1.ndim != 2:
        raise NotImplementedError("bản skimage rút gọn của lõi đóng gói chỉ nhận ảnh xám hai chiều")
    win = 7 if win_size is None else int(win_size)
    if win % 2 == 0:
        raise ValueError("Window size must be odd.")
    if min(im1.shape) < win:
        raise ValueError("win_size exceeds image extent.")
    if data_range is None:
        if not np.issubdtype(im1.dtype, np.integer):
            raise ValueError("Since image dtype is floating point, you must specify the data_range parameter.")
        info = np.iinfo(im1.dtype)
        data_range = info.max - info.min

    x, y = im1.astype(np.float64), im2.astype(np.float64)

    def mean(a):
        return cv2.boxFilter(a, cv2.CV_64F, (win, win), normalize=True, borderType=cv2.BORDER_REFLECT)

    ux, uy = mean(x), mean(y)
    cov_norm = win * win / (win * win - 1.0)
    vx = cov_norm * (mean(x * x) - ux * ux)
    vy = cov_norm * (mean(y * y) - uy * uy)
    vxy = cov_norm * (mean(x * y) - ux * uy)
    c1, c2 = (K1 * data_range) ** 2, (K2 * data_range) ** 2
    s = ((2 * ux * uy + c1) * (2 * vxy + c2)) / ((ux * ux + uy * uy + c1) * (vx + vy + c2))
    pad = (win - 1) // 2
    return s[pad:s.shape[0] - pad, pad:s.shape[1] - pad].mean(dtype=np.float64)
