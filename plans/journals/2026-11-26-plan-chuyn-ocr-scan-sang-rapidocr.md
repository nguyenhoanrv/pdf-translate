---
title: Plan chuyển OCR scan sang RapidOCR
date: 2026-11-26
summary: Lập plan 4 phase thay Tesseract bằng plugin RapidOCR trong OCRmyPDF ở đường PDF scan
---

# Plan chuyển OCR scan sang RapidOCR

## What happened
Spike ngày 25/11 (spike/ocr-scan/, plans/reports/eval-261125-2133-duong-scan-rapidocr.md) cho thấy plugin RapidOCR trong OCRmyPDF, có deskew và XY-cut, đưa 97,0% chữ vào bản dịch, so với 94,7% của Tesseract + deskew. Spike cũng tìm ra lỗi Tesseract làm mất trang scan nghiêng; lỗi đó đã sửa bằng `--deskew`, chưa commit. Hôm nay lập plan plans/261126-0221-chuyen-ocr-scan-sang-rapidocr/ gồm 4 phase: đưa plugin vào lõi, kiểm thử tự động, đo chất lượng theo nhóm trang trước khi bỏ Tesseract, tài liệu và dọn dẹp.

## Decision
- Model RapidOCR lưu trong ~/.cache/pdf-translate/rapidocr, tự tải ở lần dùng đầu.
- Bỏ hẳn Tesseract, không giữ đường dự phòng.
- `--ocr-lang` vẫn giữ, chỉ nhận eng.
- Duyệt trước chi phí dịch thử bằng LLM thật, tối đa 0,20 USD.
- Chặn ocrmypdf <18, vì plugin phải tắt check_options của plugin Tesseract có sẵn.

## Next steps
Làm plan bằng /ak-cook khi anh chọn. Bảng Phases trong plan.md đã sửa tay, vì `ak plan add-phase` và `reindex` không cập nhật bảng.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
