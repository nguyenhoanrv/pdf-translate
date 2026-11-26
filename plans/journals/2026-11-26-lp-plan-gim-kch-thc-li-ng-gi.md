---
title: Lập plan giảm kích thước lõi đóng gói
date: 2026-11-26
summary: "Lõi Python đóng gói 1.344 MB; plan 6 phase đưa về ≤700 MB thô, ≤320 MB nén"
---

# Lập plan giảm kích thước lõi đóng gói

## What happened
App Tauri chỉ 6 MB; lõi Python đóng gói (`app/src-tauri/resources/core`) nặng 1.344 MB (gzip 573 MB, xz 435 MB), dù plan đóng gói trước đặt đích ≤700 MB. Đo từng khối và cắt thử trên bản sao (`cp -c` trong scratchpad): còn 671 MB thô, 291 MB nén. Phân tích ở `plans/reports/brainstorm-261126-2056-giam-kich-thuoc-build.md`.

Phát hiện đáng nhớ:
- `strip -x` bớt 69 MB nhưng làm hỏng chữ ký; không ký ad-hoc lại thì macOS giết tiến trình ngay khi import `cv2`.
- BabelDOC nối font của mọi ngôn ngữ vào fallback của nhau lúc import và `warmup()` đòi đủ cả bộ font mỗi lần dịch, nên không thể chỉ xoá file font CJK (220 MB).
- skimage + scipy + networkx (99 MB) chỉ phục vụ một hàm `structural_similarity`.
- Model RapidOCR có hai bản giống hệt (30 MB).
- Bỏ `.pyc` chỉ làm lần đầu chậm thêm khoảng 3 giây (2,1 s lên 5,2 s).

## Decision
Plan `plans/261126-1409-giam-kich-thuoc-loi-dong-goi/` (6 phase): bài kiểm lõi đóng gói sạch có ghi `sys.modules`; cắt trong `build-core.sh`; `litellm-core`; chỉ font họ EN (vá bảng font bằng hook trên `sys.meta_path`, phải tới được tiến trình con spawn của pdf2zh_next); hàm SSIM thay skimage; cắt gói không được nạp. Người dùng chốt: bỏ `.pyc`, bỏ font CJK, áp vá cho cả repo, giữ đích 700/320, chưa bỏ litellm.

## Next steps
Thực hiện bằng `/ak-cook` theo plan; phase 4 bắt đầu bằng việc kiểm tiến trình con có nhận bản vá font không.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
