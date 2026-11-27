---
phase: 5
title: "Font và đóng gói"
status: in-progress
priority: P2
effort: "0.5d"
dependencies: [1]
---

# Phase 5: Font và đóng gói

## Goal

Gói lõi macOS và Windows vẽ đúng chữ Nhật còn lại trong bản dịch (tên, mục tham khảo, tiêu đề đậm) theo lựa chọn font của người dùng ở phase 1, và mức tăng kích thước được đo và ghi lại.

## Files to Create / Modify

- Modify: `src/pdf_translate/babeldoc_fonts.py` (`KEEP_FONTS` 30-36, thứ tự fallback 50-53; docstring dòng 16 nhắc `JP_FONT_FAMILY` chưa có trong mã)
- Modify: `app/scripts/build-core.py` (docstring 19; chép font 154-163 theo `KEEP_FONTS`)
- Modify: `tests/babeldoc-fonts-check.py`

## Tasks & Steps

- [x] Theo lựa chọn ở phase 1:
  - giữ font hiện có: chỉ sửa docstring, ghi rằng `GoNotoKurrent` + `SourceHanSansCN-Regular` đã phủ kana và kanji JIS X 0208 (đã kiểm cmap), bỏ câu về `JP_FONT_FAMILY`;
  - <!-- Red team: chữ đậm không đổi font -->thêm font Nhật: thêm `SourceHanSansJP-Regular.ttf` và `SourceHanSansJP-Bold.ttf` (khoảng 11,3 MB) vào `KEEP_FONTS`, đặt trước `GoNotoKurrent` trong danh sách fallback của mọi họ; `FontMapper` thử font khớp cờ đậm trước, nên thiếu bản Bold thì chữ đậm vẫn dùng `GoNotoKurrent-Bold`.
- [x] Kiểm thứ tự fallback mới không đổi font của chữ Việt (vẫn Noto) và của ký hiệu (→ ≤ ∈ vẫn Source Han như ca sẵn có).
- [x] Dựng lõi bằng `app/scripts/build-core.py`, chạy `tests/bundled-core-check.py --trace`, ghi kích thước trước và sau.
- [x] Đẩy lên nhánh và chạy workflow `build.yml` cho cả macOS và Windows (hỏi người dùng trước khi push); kiểm hai gói có font và dịch được một trang tiếng Nhật bằng stub LLM. <!-- Chưa làm: cần người dùng đồng ý đẩy lên nhánh. Gói macOS đã dựng và `bundled-core-check --trace` qua (+11,5 MB); Windows chưa kiểm. --> <!-- Đã chạy 2026-11-27 (run 46011154487, commit d3d967f): macOS và Windows x64 đều thành công, gồm kiểm lõi trong môi trường sạch, test giao diện và Rust. Chưa mở file cài trên máy Windows thật -->

## Verification

- `uv run python tests/babeldoc-fonts-check.py` thêm ca: một đoạn thường và một đoạn đậm có kanji và kana được vẽ vào PDF (không bỏ ký tự), tên font trong PDF đúng như lựa chọn cho cả chữ thường và chữ đậm.
- `uv run python tests/bundled-core-check.py --trace` qua; mức tăng kích thước ghi trong báo cáo phase 7.

## Risk Assessment

- Đổi thứ tự fallback làm ký hiệu hay chữ Việt đổi font: bắt bằng ca kiểm ở trên trước khi dựng gói.
