---
title: "Phase 4: Tài liệu và dọn dẹp"
status: completed
priority: P2
effort: "1h"
dependencies: [3]
---

# Phase 4: Tài liệu và dọn dẹp

## Goal

Tài liệu và lời nhắc trong mã không còn nói phải cài Tesseract. Không còn hai bản plugin.

## Files to Create / Modify

- Modify: `README.md`:
  - dòng yêu cầu cài đặt: bỏ `brew install tesseract`, thêm "lần dịch scan đầu tiên tải model OCR khoảng 31 MB";
  - bảng tuỳ chọn: `--image-mode babeldoc`, `--ocr force|skip`, `--ocr-lang`;
  - mục kiến trúc của đường OCR.
- Modify: `src/pdf_translate/cli.py`, help của `--ocr-lang` và `--image-mode`.
- Modify: `src/pdf_translate/imagepage/__init__.py`, docstring đang nói "Tesseract + BabelDOC".
- Modify: `app/src-tauri/src/translate.rs` và `app/src-tauri/src/core_locator.rs`, chỉ sửa chú thích có nhắc `tesseract`.
- Delete: `spike/ocr-scan/ocrmypdf_rapid.py`, vì phase 3 đã chuyển `scan-ab.py` sang dùng bản trong `src/`.

## Tasks & Steps

1. Sửa các tài liệu và chú thích trên.
2. Tìm lại toàn repo (trừ `plans/` và `spike/out/`): không còn chỗ nào bảo người dùng cài Tesseract.
3. Cập nhật memory của dự án: đường scan đã dùng RapidOCR, kèm các mẹo cần giữ khi nâng OCRmyPDF.

## Verification

- Lệnh tìm dưới đây chỉ còn ra lịch sử (báo cáo, plan) hoặc chú thích giải thích vì sao tắt kiểm tra Tesseract của OCRmyPDF.

```bash
grep -rn -i tesseract README.md src app/src app/src-tauri/src tests
```

- Chạy lại `tests/ocr-rapid-check.py` sau khi xoá bản plugin trong spike.

## Todo

- [x] README
- [x] Help của CLI và docstring
- [x] Chú thích trong Rust
- [x] Xoá bản plugin trong spike
- [x] Cập nhật memory
