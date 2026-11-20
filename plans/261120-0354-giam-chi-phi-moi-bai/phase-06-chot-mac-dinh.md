---
phase: 6
title: "Chốt mặc định, tài liệu và report"
status: completed
priority: P1
effort: "3h"
dependencies: [5]
---

# Phase 6: Chốt mặc định, tài liệu và report

## Goal

Đưa cấu hình và thay đổi đã qua cổng thành mặc định, chạy kiểm cuối trên cả hai bài với mặc định mới, và hoàn tất report cùng README.

## Files to Create / Modify

- Modify: `src/pdf_translate/config.py` (mặc định QPS, workers, có thể model lượt 0; cập nhật docstring biến môi trường)
- Modify: `.env.example` (giá trị và chú thích mới, gồm `PDF_TRANSLATE_WORKERS`)
- Modify: `README.md` (bảng tham số nếu có cờ mới; câu về thời gian và chi phí tiêu biểu một bài; mục Trạng thái)
- Modify: `plans/reports/cost-261120-giam-chi-phi-moi-bai.md` (bảng cuối, kết luận, câu hỏi còn mở)

## Tasks & Steps

- [ ] Đặt mặc định mới chỉ từ những thay đổi đã qua cổng chất lượng ở phase 3-5.
- [ ] Chạy cuối không truyền cờ tối ưu nào (chỉ dùng mặc định), `--ignore-cache`, cho BERT và Attention trọn bài.
- [ ] `eval/cost-table.py` cho hàng gốc và hàng cuối; tính phần trăm giảm thời gian và tiền; so với mục tiêu phase 2.
- [ ] Chấm mù `pdf-cost-final` so với `pdf-cost-baseline`; test gieo lỗi nếu model hoặc logic soát đã đổi; kiểm Attention trang 10-12.
- [ ] Cập nhật README và `.env.example`; giữ giọng văn và cấu trúc hiện có.
- [ ] Viết kết luận report: những gì giữ, những gì bỏ và vì sao, tổng tiền thử nghiệm đã tiêu, câu hỏi còn mở.
- [ ] Chạy `uv run python tests/progress-json-smoke.py`, `cd app && npm test`, và `cd app/src-tauri && cargo test`.

## Verification

- Report có hàng gốc và hàng cuối cho cả hai bài, đạt mục tiêu cho cả phút lẫn USD.
- Ba cổng chất lượng qua trên bản cuối.
- Mọi test ở bước cuối qua.
- `grep -n "PDF_TRANSLATE_WORKERS" .env.example src/pdf_translate/config.py README.md` có kết quả ở cả ba file nếu cờ đã thêm.

## Risk Assessment

- Mặc định mới chạy chậm hơn trên máy hoặc tài khoản khác (giới hạn QPS khác): README ghi rõ cách hạ `PDF_TRANSLATE_QPS` khi gặp 429.
- Không đạt mục tiêu dù đã qua mọi phase: không nới cổng chất lượng; ghi số đạt được và hỏi người dùng (điều kiện dừng).

## Ghi chú

- Đã làm: mặc định QPS 8 và workers 8 (`config.py`, `.env.example`, `--workers`), README, lần chạy cuối BERT trọn bài (5,1 phút, 0,2734 USD; gốc 15,9 phút, 0,3016 USD), Attention trang 10-12, report, test cuối (`progress-json-smoke.py`, `npm test` 28 test, `cargo test` 9 test, `tsc --noEmit`).
- **Chưa đạt, cần quyết định**: mục tiêu tiền (0,273 so với 0,15 USD); cổng chấm mù (bản cuối 0 thắng, gốc 3 thắng, 2 hòa trên 5 đoạn BERT, không có đoạn Attention); không chạy Attention trọn bài vì trần 1 USD (đã tiêu ≈ 0,97). Xem mục "Câu hỏi còn mở" trong report.
- Quyết định của người dùng 2026-11-20: giữ phần cắt tham khảo của lượt 0, coi kết quả chấm mù 0-3 là nhiễu (cổng không được tính là đạt; ghi trong report). Mục tiêu tiền và Attention trọn bài vẫn mở.
