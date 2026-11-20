---
title: Plan dịch trang ảnh bằng Apple Vision và tự vẽ chữ
date: 2026-11-20
summary: Slide xuất ảnh bị vỡ style do đường OCR của BabelDOC; lập plan 6 phase cho đường dịch riêng của trang ảnh
---

# Plan dịch trang ảnh bằng Apple Vision và tự vẽ chữ

## What happened
Dịch thử `Opus-5.5-Effort-Levels.pdf` (3 slide, mỗi trang là một ảnh 2667×1500, không có lớp chữ) cho kết quả xấu: ô trắng chữ đen, mất màu và font, Tesseract đọc sai ("~7x" thành "met x"), biểu đồ (nhãn `figure`) và bảng (nhãn `table`) không được dịch. Nguyên nhân là pipeline coi file là scan và bật OCR workaround của BabelDOC. Chẩn đoán: `plans/reports/debug-261120-1431-slide-anh-layout-xau.md`.

Spike: Apple Vision đọc gần đúng hết 3 slide; xóa chữ bằng màu nền hoặc inpaint OpenCV rồi vẽ lại bằng Noto Sans giữ được thẻ màu và màu chữ, chữ tiếng Việt vừa khung. Lỗi còn lại của spike nằm ở cách gộp dòng thành khối.

## Decision
Người dùng muốn chất lượng tốt nhất. Plan `plans/261120-0743-trang-anh-ve-lai-chu/` (6 phase, khoảng 8 ngày): Vision OCR, gộp khối theo vật chứa và nhận dạng font bằng vẽ thử, dịch qua `ProxyState.handle` sẵn có, vẽ lại và xuất mono/dual, định tuyến theo trang, chấm mù. Kiểm duyệt: em tự dựng thêm mẫu slide, sách scan chỉ chuyển sang đường mới nếu thắng chấm mù, đóng gói font Noto, trần 0,5 USD.

## Next steps
Chờ người dùng duyệt plan rồi chạy `/ak-cook` từ phase 1.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
