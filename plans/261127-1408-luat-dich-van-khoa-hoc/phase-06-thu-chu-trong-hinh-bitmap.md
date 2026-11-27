---
phase: 6
title: "Thử chữ trong hình bitmap"
status: done
priority: P2
effort: "4h"
dependencies: [1]
---
<!-- Updated: Validation Session 2 - người dùng chọn vẽ lại chữ dịch lên hình, bật sẵn, thêm 0,1 USD -->

# Phase 6: Thử chữ trong hình bitmap

## Goal

Biết chắc hình nào cần dịch, luật nhận ra hình đó, và mã vẽ của `imagepage/` có vẽ đúng lên một vùng hình cắt ra hay không, trước khi viết mã thật. Phase này không gọi LLM.

## Sự thật đã kiểm khi lập plan

- Hình vẽ bằng nét vector có lớp chữ thật thì BabelDOC đã dịch: Hình 1 của BERT trong `samples/cost-runs/final-bert/bert.vi.mono.pdf` trang 3 có "Câu hỏi", "Tinh chỉnh", "Cặp câu A và B không nhãn" (có chỗ vỡ chữ "Tiền huấn l ệ", ngoài phạm vi plan này).
- Hình bitmap không có lớp chữ thì giữ nguyên tiếng Anh: Attention trang 3 (Hình 1) và trang 4 (Hình 2) là ảnh, không có chữ nào trong lớp chữ của cả bản gốc lẫn `samples/cost-runs/base-att/attention-is-all-you-need.vi.mono.pdf`.
- `render_page` (`imagepage/render.py:355`) đặt mọi thứ qua `scan.origin` và `scan.pt_per_px` (`vision.py:42-57`) và chèn ảnh với `overlay=True`, nên về lý thuyết một `PageScan` chỉ chứa vùng hình sẽ vẽ đúng chỗ trên trang. [UNVERIFIED: chưa chạy]

## Files to Create / Modify

- Create: `spike/figure-labels-spike.py` (chỉ để thử, không vào lõi)
- Create: `plans/261127-1408-luat-dich-van-khoa-hoc/reports/spike-chu-trong-hinh.md`

## Tasks & Steps

1. Liệt kê mọi ảnh trong trang thường của Attention, BERT, bài mẫu khoa học mới (phase 1) và `samples/slides`, bằng `page.get_image_info(xrefs=True)`: khung, kích thước điểm ảnh, tỉ lệ phủ trang. Bỏ trang chỉ có ảnh (`image_only_pages`), vì đường trang ảnh đã lo.
2. Chạy OCR (`imagepage.vision.recognize`, engine mặc định của máy) trên từng ảnh, ảnh lấy ở độ phân giải gốc qua `Pixmap(doc, xref)`, hoặc render vùng 300 dpi nếu ảnh có mặt nạ hay bị xoay. Ghi số dòng, chữ và thời gian.
3. Đề xuất luật chọn hình: ảnh đủ lớn (thử cạnh ngắn ≥ 80 pt), không phải trang chỉ có ảnh, OCR ra ít nhất 2 dòng có chữ cái, không chồng lên lớp chữ đã có của BabelDOC. Đếm nhận đúng và nhận nhầm trên các mẫu, ví dụ ảnh chụp có vài chữ lẻ hay biểu đồ chỉ có số.
4. Dựng `PageScan` cho vùng hình (`origin` là góc trên trái của khung, `pt_per_px` theo kích thước ảnh), cho qua `layout.analyze`, rồi cho `render_page` vẽ với bản dịch giả (thêm "VI-" vào đầu chữ gốc) lên bản sao của PDF mono. Render trang ra PNG, so bằng mắt với bản gốc: chữ có đúng chỗ, xóa sạch chữ cũ, không tràn khỏi hình không.
5. Kiểm khối nào `layout.analyze` đánh dấu `translate=False` (số, ký hiệu, chữ lẻ) và khối nào nên giữ tiếng Anh vì là tên riêng (Softmax, Linear, tên tập dữ liệu). Ghi những khối cần luật thêm.
6. Kết luận đi tiếp hay không, kèm các ngưỡng đã chọn. Không đi tiếp thì dừng phần hình (phase 7, 8) và hỏi người dùng.

## Verification

- Report spike có bảng các hình (nhận hay không, lý do), ảnh PNG trước và sau của ít nhất Hình 1 và Hình 2 của Attention, và các ngưỡng đề xuất.

## Risks

- Hình bitmap thường có chữ nhỏ, độ phân giải thấp; OCR có thể đọc sai. Spike phải ghi tỉ lệ dòng đọc đúng trên Hình 1 và 2 của Attention (đếm tay).
- Chữ dịch tiếng Việt dài hơn nhãn gốc nên có thể không vừa ô; `_Placer` đã có bước thu nhỏ chữ, nhưng cần xem cỡ chữ nhỏ nhất còn đọc được.
