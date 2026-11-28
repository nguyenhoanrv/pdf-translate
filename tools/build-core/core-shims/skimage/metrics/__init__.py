"""`structural_similarity` tương đương scikit-image 0.26 cho trường hợp BabelDOC gọi (babeldoc/rust_scan_service.py).

Lời gọi là `structural_similarity(before, after)`: hai ảnh xám uint8 hai chiều cùng kích thước, mọi tham số mặc định. Mặc định của
scikit-image khi đó: cửa sổ 7x7 lọc trung bình (scipy.ndimage.uniform_filter, viền "reflect"), K1=0.01, K2=0.03, hiệp phương sai
mẫu (nhân NP/(NP-1)), data_range theo kiểu dữ liệu, tính bằng float64, kết quả là trung bình bản đồ SSIM sau khi bỏ viền (win-1)//2.
`cv2.boxFilter` với BORDER_REFLECT cho đúng phép lọc đó. tools/build-core/checks/test_ssim_shim.py so với scikit-image thật (sai lệch ≤ 1e-9).

Tham số khác hay ảnh nhiều kênh: ném NotImplementedError, để một bản BabelDOC mới gọi khác đi lộ ra ngay thay vì cho số sai.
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
