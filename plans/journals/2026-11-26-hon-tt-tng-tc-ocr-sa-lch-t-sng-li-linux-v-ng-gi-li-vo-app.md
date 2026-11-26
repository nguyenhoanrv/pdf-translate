---
title: "Hoàn tất tăng tốc OCR, sửa lệch tô sáng, lõi Linux và đóng gói lõi vào app"
date: 2026-11-26
summary: "rec_batch_num 1 giảm 33-40% OCR; src_box xoay ngược về PDF gốc; RapidOCR cho trang ảnh trên Linux; lõi Python 1,3 GB trong .app"
---

# Hoàn tất tăng tốc OCR, sửa lệch tô sáng, lõi Linux và đóng gói lõi vào app

## What happened
- OCR: đọc chữ chiếm khoảng 90% thời gian engine; `Rec.rec_batch_num` mặc định 6 đệm các dòng tới dòng rộng nhất. Đặt 1: cùng model, cùng chữ, giảm 33-40% ở 12 trang; gate đạt 7 nhóm. Giây tuyệt đối không so được với lần đo đầu vì máy bận (OrbStack).
- Tô sáng: khung trái app là PDF gốc nghiêng, `src_box` ở khung ảnh đã xoay thẳng. Góc ghi từ plugin (số trang từ tên file ảnh của OCRmyPDF), xoay ngược trong parmap: lệch trung vị 4,1 pt xuống 0,6 pt. Cách đo ban đầu (góc trên trái của ô so với từ đầu đoạn) sai vì hộp bao của ô xoay rộng ra; đổi sang IoU với hộp bao chữ thật.
- Linux: engine dùng chung `rapid_engine.py`, backend `imagepage/rapid.py`, ngưỡng trang dày chữ riêng (40 dòng) vì slide nhiều chữ có tới 34 dòng. Gate với Vision vẫn không đạt ở slide nền ảnh chụp (điểm yếu đã biết). Chạy được trong container Debian arm64 không Tesseract.
- Đóng gói: `build-core.sh`; xoá `*.pyi` làm hỏng skimage, chỉ lộ ra khi chạy bản gói trong môi trường sạch; BabelDOC đòi đủ cả bộ font (254 MB) mới chạy offline, nối bằng liên kết mềm vào ~/.cache/babeldoc.

## Decision
Giữ model RapidOCR small (không đổi sang tiny dù nhanh hơn 2,5 lần: cần chạy lại gate). Đóng đủ font, chấp nhận 1,25 GiB thay vì vá BabelDOC.

## Next steps
Chưa mở bản .app bằng giao diện và chưa chạy install-local.sh. Chưa commit. Chưa push 566ea57.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
