---
phase: 1
title: "Đọc chữ bằng Apple Vision"
status: completed
priority: P1
effort: "1d"
dependencies: []
---

# Phase 1: Đọc chữ bằng Apple Vision

## Goal

Từ một PDF, biết trang nào chỉ có ảnh và lấy được các dòng chữ của trang đó bằng Apple Vision (chữ, khung theo điểm PDF, độ tin), kèm một PDF có lớp chữ ẩn để lượt 0 và tìm kiếm dùng lại.

## Files to Create / Modify

- Create: `src/pdf_translate/imagepage/__init__.py`, `src/pdf_translate/imagepage/vision.py`
- Modify: `pyproject.toml` (thêm `pyobjc-framework-Vision; sys_platform == 'darwin'`, khai báo trực tiếp `numpy`, `opencv-python-headless`, `pymupdf` vì đường mới dùng thẳng chúng)
- Create: `tests/imagepage-vision-check.py`, `tests/fixtures/slides-opus-effort.txt` (bản chép tay 3 slide)
- Mẫu thử: chép `Opus-5.5-Effort-Levels.pdf` vào `samples/slides/opus-effort-levels.pdf` (thư mục `samples/` đã nằm trong `.gitignore`)

## Tasks & Steps

1. `image_only_pages(pdf) -> list[int]`: trang có dưới 50 ký tự lớp chữ và ảnh phủ ít nhất 60% diện tích trang. Theo từng trang, khác `is_scanned` vốn theo cả tài liệu.
2. Lấy ảnh trang: nếu trang là một ảnh phủ kín thì lấy đúng ảnh gốc (độ phân giải thật, như spike); nếu không thì render trang bằng pypdfium2 ở 300 dpi. Giữ phép biến đổi pixel → điểm PDF.
3. Gọi Vision qua pyobjc (`VNRecognizeTextRequest`, mức `accurate`, sửa lỗi ngôn ngữ bật, ngôn ngữ `en-US`), trả về `Line(text, conf, bbox_pt, bbox_px)`. Lấy thêm khung từng từ (`boundingBoxForRange`) để phase 2 nhận dạng kiểu chữ và tô xóa chính xác hơn.
4. `vision_available()` trả false ngoài macOS hoặc khi thiếu pyobjc, để phase 5 rơi về đường cũ.
5. `write_text_layer_pdf(src, lines, dst)`: PDF gốc cộng lớp chữ ẩn (render mode 3) đặt đúng khung từng dòng. Đây là đầu vào của `extract_glossary` và cũng là bằng chứng gỡ lỗi.
6. Kiểm: so chữ Vision của 3 slide với bản chép tay theo từ.

## Verification

- `uv run python tests/imagepage-vision-check.py samples/slides/opus-effort-levels.pdf` in tỉ lệ từ đúng ≥ 98% và liệt kê từ sai.
- Trên `samples/bert/bert.pdf`, `image_only_pages` trả danh sách rỗng; trên `samples/scan/attention-scanned.pdf` trả mọi trang.
- `extract_glossary` chạy được trên PDF lớp chữ ẩn và rút được thuật ngữ như "effort level", "Terminal-Bench".

## Risks

- Vision gộp hai cột gần nhau thành một dòng: phát hiện bằng khoảng trống lớn giữa các từ trong dòng và tách ra ở phase 2.
- pyobjc chậm khi khởi tạo lần đầu (khoảng 1 giây): chấp nhận được.
