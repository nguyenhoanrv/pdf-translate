---
title: Luật dịch văn khoa học và chữ trong hình
date: 2026-11-27
summary: "Thêm luật rào đón, we, Hình/Bảng vào prompt EN và JA; bước OCR và vẽ lại nhãn trong hình bitmap; tổng 0,278 USD"
---

# Luật dịch văn khoa học và chữ trong hình

## Đã xảy ra
Làm plan 261127-1408 ở chế độ tự chạy.

Prompt tiếng Anh có thêm 3 luật và 3 ví dụ. Chấm mù thắng 11, thua 3, hòa 7 trên 21 đoạn; prompt dài thêm 330 token mỗi request; tỉ lệ bắt lỗi bỏ rào đón ở bài test gieo lỗi tăng từ 4/11 lên 8/12.

Prompt tiếng Nhật thua 1-4 ở vòng đầu, thắng 3-2 sau một lần sửa. Mẫu chỉ có 8 đoạn nên chưa chứng minh được lợi ích.

Thêm bước dịch chữ trong hình bitmap (`imagepage/figures.py`), dùng lại OCR và mã vẽ của đường trang ảnh, chạy được trên PDF mono và cả hai kiểu song ngữ.

## Bài học
- Kiểm bằng từ khóa bắt nhầm khá nhiều ("chưa đủ kết luận", "không thể chứng minh", "Our findings" dịch thành "của chúng tôi", わかっている). Phải đọc tay mọi ca trượt trước khi tin con số.
- Lượt chạy thật trên jxiv lộ ra một đoạn mã chụp thành ảnh bị dịch, và dấu câu toàn khổ vẽ ra ô vuông. Spike trên Attention và PLOS không thấy hai lỗi này. Đã sửa: bỏ qua hình trông như mã, đổi dấu câu toàn khổ về ASCII.
- Review độc lập bắt được lỗi giữ mọi ảnh 300 dpi trong RAM và lỗi một hình hỏng làm mất cả bước. Đã sửa: vẽ xong hình này mới tới hình sau, bắt lỗi riêng từng hình.
- `pkill` theo mẫu đường dẫn đã giết nhầm lượt chạy của test khác. Lần sau phải dừng theo PID.

## Còn mở
- 7 ca trượt có từ trước trong `rebuild-check` (dựng lại sách hai phần); chạy trên HEAD cũng trượt y hệt.
- Chưa kiểm trong app.
- Chưa commit.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
