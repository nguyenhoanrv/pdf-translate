---
phase: 5
title: "Thay skimage bằng hàm SSIM nhỏ"
status: pending
priority: P2
effort: "3h"
dependencies: [4]
---

# Phase 5: Thay skimage bằng hàm SSIM nhỏ

## Goal

Lõi đóng gói không mang scikit-image, scipy, networkx, imageio, tifffile (khoảng 105 MB); một module `skimage.metrics` nhỏ chỉ có `structural_similarity`, viết bằng numpy và OpenCV, cho kết quả khớp skimage.

## Bối cảnh

- Chỗ duy nhất BabelDOC, pdf2zh_next, RapidOCR, OCRmyPDF và `pdf_translate` dùng các gói này (đã soát mọi dòng import, kể cả import trong hàm): `babeldoc/rust_scan_service.py` có `from skimage.metrics import structural_similarity` ở cấp cao nhất, và `babeldoc/format/pdf/high_level.py` import module này ở cấp cao nhất, nên thiếu skimage là lỗi ngay khi nạp BabelDOC.
- Lời gọi: `structural_similarity(before, after)` với hai ảnh xám `uint8` 2 chiều cùng kích thước (dựng bằng `cv2.cvtColor(..., COLOR_RGB2GRAY)`), không tham số thêm.
- Mặc định của skimage 0.26 (`skimage/metrics/_structural_similarity.py`) với lời gọi đó: cửa sổ 7, lọc trung bình `scipy.ndimage.uniform_filter` (viền `reflect`), `K1=0.01`, `K2=0.03`, `use_sample_covariance=True` (nhân hiệp phương sai với `NP/(NP-1)`, `NP=49`), `data_range` lấy theo kiểu dữ liệu (255 cho `uint8`), tính bằng `float64`, kết quả là trung bình của bản đồ SSIM sau khi cắt viền `(7-1)//2 = 3` điểm ảnh.
- scipy còn được khai là phụ thuộc trực tiếp của BabelDOC trong `uv.lock`, nhưng mã BabelDOC không import scipy; trong lõi, scipy chỉ được nạp qua skimage (bản ghi module của báo cáo brainstorm). sklearn đã bị cắt từ trước.

## Files to Create / Modify

- Create: `app/scripts/core-shims/skimage/__init__.py` và `app/scripts/core-shims/skimage/metrics/__init__.py` — `structural_similarity(im1, im2, **kwargs)`: nhận đúng trường hợp trên (2 chiều, cùng kích thước, kiểu số nguyên hay `data_range` truyền vào); tham số khác hoặc ảnh nhiều kênh thì ném `NotImplementedError` nói rõ đây là bản rút gọn của lõi đóng gói. Lọc trung bình bằng `cv2.boxFilter` (`ddepth=cv2.CV_64F`, `normalize=True`, `borderType=cv2.BORDER_REFLECT`, tương đương viền `reflect` của scipy).
- Modify: `app/scripts/build-core.sh` — thêm `skimage scipy scipy.libs networkx imageio tifffile` vào danh sách cắt (kiểm từng tên có thật trong `site-packages`; `lazy_loader` chỉ cắt nếu bản ghi module cho thấy không gói nào còn lại cần nó), rồi chép `app/scripts/core-shims/*` vào `site-packages`. Ghi chú trong script vì sao có thư mục này.
- Create: `tests/ssim-shim-check.py`.

## Tasks & Steps

1. Viết module thay thế. Không thêm vào `src/pdf_translate`: khi chạy từ repo, skimage thật vẫn có (BabelDOC kéo vào), bản thay thế chỉ có trong lõi đóng gói.
2. `tests/ssim-shim-check.py` (chạy bằng môi trường repo, có skimage thật): nạp bản thay thế từ đường dẫn file (`importlib.util.spec_from_file_location`) để không đụng tên `skimage` thật; so với `skimage.metrics.structural_similarity` trên: cặp ảnh `uint8` ngẫu nhiên nhiều kích thước (kể cả cạnh lẻ, đúng 7 điểm ảnh, ảnh dài một chiều); cặp giống hệt (phải ra 1.0); cặp khác hẳn; ảnh xám của một trang `samples/bert/bert.pdf` dựng bằng pymupdf so với chính nó sau khi vẽ thêm một khối chữ. Sai lệch tuyệt đối ≤ 1e-9. Ảnh nhỏ hơn cửa sổ thì cả hai cùng báo lỗi. Tham số lạ thì bản thay thế ném `NotImplementedError`.
3. Dựng lại lõi, chạy bài kiểm phase 1 (cả `TRACE=1`): không đường nào nạp `scipy`, `networkx`; mọi đường `ok`. Nếu một đường nạp scipy ngoài skimage, dừng và ghi vào báo cáo thay vì cắt.
4. Tìm trong mã BabelDOC chỗ gọi `ScanFileService.apply_and_compare` và chạy đúng đường đó trên lõi đóng gói một lần (nếu nó chỉ chạy với một cờ nào đó, ghi cờ đó và chạy với cờ), để hàm thay thế được gọi thật chứ không chỉ được import. Nếu không có đường nào của lõi đi tới đó, ghi vào báo cáo.

## Verification

```bash
uv run python tests/ssim-shim-check.py
app/scripts/build-core.sh && TRACE=1 zsh tests/bundled-core-check.sh
```

Đều đạt; `site-packages` của lõi không còn `scipy`, `skimage` thật, `networkx`; lõi nhẹ hơn cuối phase 4 khoảng 100 MB.

## Risks

- **BabelDOC nâng bản và gọi SSIM với tham số khác** (ví dụ `gaussian_weights=True`): bản thay thế ném `NotImplementedError` ngay, bài kiểm phase 1 lộ ra; cập nhật bản thay thế và bài so sánh.
- **Một gói khác đọc metadata của scikit-image** (`importlib.metadata.version("scikit-image")`): giữ thư mục `dist-info` của scikit-image nếu bài kiểm phase 1 lộ ra lỗi này; mặc định để nguyên `dist-info` như cách cắt hiện tại của script.

## Todo

- [x] `app/scripts/core-shims/skimage` với `structural_similarity` rút gọn
- [x] `tests/ssim-shim-check.py` khớp skimage ≤ 1e-9
- [x] `build-core.sh` cắt skimage, scipy, networkx, imageio, tifffile và chép bản thay thế
- [x] Bài kiểm phase 1 đạt, bản ghi module không có scipy; đường gọi SSIM thật được chạy hoặc ghi là không có
