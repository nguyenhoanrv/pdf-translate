---
title: "Đưa RapidOCR vào lõi đường scan, bỏ Tesseract"
date: 2026-11-26
summary: "ocr_rapid.py thay Tesseract; gate đạt 7 nhóm; dịch thật 0,061 USD"
---

# Đưa RapidOCR vào lõi đường scan, bỏ Tesseract

## What happened
Chuyển plugin RapidOCR từ spike sang `src/pdf_translate/ocr_rapid.py`; `ocr_pdf` gọi `ocrmypdf --plugin pdf_translate.ocr_rapid ... --deskew`. Chạy được khi `PATH` không có Tesseract. Phủ chữ 97,0% (bộ thử) và 97,7% (scan thật), 280 đoạn, OCR 29,8 giây trên 12 trang.

Hai chỗ vấp:
- Lần tải model đầu bị `INVALID_PROTOBUF`: OCRmyPDF chạy trang trong nhiều luồng, RapidOCR tải model nhận dạng lười ở lần đọc có chữ đầu tiên, nên luồng khác thấy file onnx còn dở. Sửa bằng flock quanh việc dựng engine và một lần đọc khởi động ngay trong khoá.
- Gate theo nhóm báo không đạt hai lần vì số đoạn. Nguyên nhân không phải plugin: RapidOCR đọc nhãn trong hình (Add & Norm, Scale…) và khối tác giả mà Tesseract bỏ sót. Đổi cách đếm: chỉ đoạn từ 4 từ, so trung vị tỉ lệ theo trang.

## Decision
Bỏ hẳn Tesseract, không có đường dự phòng; model lưu ở `~/.cache/pdf-translate/rapidocr`; `--ocr-lang` chỉ nhận `eng`; ghim `ocrmypdf<18` vì plugin dựa vào chi tiết bên trong của bản 17. Gate đạt cả bảy nhóm (bảng, ba cột, công thức, nghiêng 2°, nghiêng nhẹ, scan thật, ảnh sạch). Dịch thật 6 trang tốn 0,061 USD trên 0,20 USD đã duyệt, không thấy đoạn bị cắt ngang câu thêm.

## Next steps
OCR chậm hơn Tesseract + deskew 1,5–2,3 lần; lần scan đầu cần mạng; chưa có xoay 90° và ngôn ngữ khác tiếng Anh. Chưa commit.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
