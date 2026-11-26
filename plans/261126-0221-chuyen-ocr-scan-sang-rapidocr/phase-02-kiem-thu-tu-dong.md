---
title: "Phase 2: Kiểm thử tự động"
status: completed
priority: P1
effort: "3h"
dependencies: [1]
---

# Phase 2: Kiểm thử tự động

## Goal

Có bài kiểm tự chứa, không cần Tesseract, khoá được ba lỗi mà spike đã tìm ra: chữ nghiêng, thứ tự đọc của trang hai cột, và việc OCRmyPDF đòi chương trình `tesseract`. Các bài kiểm có sẵn chạy trên đường mới.

## Files to Create / Modify

- Create: `tests/ocr-rapid-check.py`
- Modify: `tests/toc-page-check.py`, phần scan nghiêng (`check_scan_measure_and_tilt`)
- Modify: `tests/progress-json-smoke.py`, docstring của `--scan` (không còn cần Tesseract)

## Tasks & Steps

1. `tests/ocr-rapid-check.py`, phần đơn vị (không cần model):
   - `reading_order`: khung giả gồm một cột; hai cột thẳng hàng theo dòng; tiêu đề phủ ngang trên hai cột; chú thích hình ở giữa. Phải đọc hết cột trái rồi mới sang cột phải.
   - Lọc dòng CJK.
   - Chiều của `get_deskew`: ảnh xoay +1° và -1° phải cho góc ngược dấu, đúng chiều mà Pillow `rotate` dùng để dựng thẳng.
2. `tests/ocr-rapid-check.py`, phần tích hợp (cần model, tự bỏ qua kèm lý do khi không tải được):
   - Dựng một PDF scan từ trang 2 của `samples/bert/bert.pdf` (hai cột), render 150 dpi, xoay 0,8°, lưu JPEG.
   - Chạy `ocr_pdf` với Tesseract giấu khỏi PATH.
   - Kiểm: lớp chữ nằm ngang (|góc| < 0,35°); dòng cuối cột trái đứng trước dòng đầu cột phải trong `get_text(sort=False)`; phủ chữ so với lớp chữ gốc của `bert.pdf` ≥ 95%; `text_on_top` đã đảo lớp chữ ở 1 trang.
3. `tests/toc-page-check.py`: bỏ điều kiện `shutil.which("tesseract")`. Kiểm lại ngưỡng góc còn lại sau khi xoay thẳng bằng RapidOCR, và chỉ siết ngưỡng khi số đo cho phép. Giữ nguyên các kiểm còn lại.
4. Chạy các bài kiểm có đụng đường scan:
   - `tests/ocr-rapid-check.py`
   - `tests/toc-page-check.py`
   - `tests/progress-json-smoke.py --scan` và bản không có `--scan`

## Verification

```bash
uv run python tests/ocr-rapid-check.py
```

```bash
uv run python tests/toc-page-check.py
```

```bash
uv run python tests/progress-json-smoke.py --scan
```

```bash
uv run python tests/progress-json-smoke.py
```

Tất cả đạt. Chạy `ocr-rapid-check.py` thêm một lần với `PATH` không có Tesseract (`env PATH=…`) để chắc không còn phụ thuộc ngầm.

## Todo

- [x] Kiểm đơn vị: thứ tự đọc, lọc CJK, chiều của deskew
- [x] Kiểm tích hợp: trang BERT hai cột nghiêng, không có Tesseract
- [x] Sửa phần scan nghiêng trong `toc-page-check.py`
- [x] Sửa docstring `progress-json-smoke.py`
- [x] Chạy đủ bốn lệnh trên, đều đạt

## Kết quả

- Kiểm chiều của `get_deskew` cần model dò khung nên nằm ở phần tích hợp, không ở phần đơn vị. Ảnh xoay −1° và +1° cho +0,99° và −0,97°; sau Pillow `rotate(get_deskew)` còn lệch 0,00°.
- `toc-page-check.py`: góc còn lại sau xoay thẳng đo được 0,00° nên ngưỡng siết từ 0,35° xuống 0,15°; bỏ luôn nhánh bỏ qua khi OCR lỗi, để lỗi OCR hiện ra thay vì bị nuốt.
- Trang BERT hai cột nghiêng 0,8°: phủ chữ 98,1%, không từ nào của cột phải đứng trước từ cuối cột trái (0/346), lớp chữ lệch tối đa 0,00°.
