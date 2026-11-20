---
title: "Giảm thời gian và tiền mỗi bài: nhanh hơn 3 lần, tiền chưa đạt, cổng chấm mù chưa qua"
date: 2026-11-20
summary: "BERT 15,9 → 5,1 phút, 0,30 → 0,27 USD; mục tiêu tiền và cổng chấm mù chưa đạt; đã tiêu ≈ 0,97/1 USD."
---

# Giảm thời gian và tiền mỗi bài: nhanh hơn 3 lần, tiền chưa đạt, cổng chấm mù chưa qua

## What happened
- Thêm đo tiền và giờ theo lượt vào `result.json` và thanh thông tin của app. OpenRouter trả `usage.cost` mặc định nên không cần bảng giá riêng.
- Số gốc: BERT 15,9 phút và 0,3016 USD, Attention 13,2 phút và 0,1533 USD. Đã chạm trần 1 USD ngay sau phase 2; người dùng chọn giữ trần và đo bằng lần chạy ngắn.
- Sau tối ưu: BERT 5,1 phút và 0,2734 USD. Thời gian đạt mục tiêu (tối đa 8 phút), tiền chưa (mục tiêu 0,15 USD).
- Chấm mù A/B trên 5 đoạn BERT: bản cuối 0 thắng, bản gốc 3 thắng, 2 hòa. Cổng yêu cầu không thua nên chưa đạt. Cổng tham khảo Attention trang 10-12 đạt.

## Lessons
- pdf2zh_next lấy số request song song bằng đúng QPS, nên QPS mặc định 4 là điểm nghẽn thời gian dịch.
- Lượt 0 chậm vì các đợt soát bảng thuật ngữ chạy tuần tự; thêm luồng ở lượt rút khối không giúp. Cho soát chạy song song giảm lượt 0 từ 7,4 xuống 1,2 phút.
- Khối 1200 token và prompt soát chỉ trả các sửa đều làm bảng thuật ngữ kém (mất thuật ngữ thật, "nhiệm vụ" tái xuất hiện). Đã bỏ cả hai.
- Cờ "có chữ số" của proxy bị nhiễu bởi id trong thẻ `<style id='1'>`; phải bỏ thẻ và placeholder trước khi kiểm.
- Soát chọn lọc không đạt: bỏ mọi đoạn không có số chỉ tiết kiệm 18% token soát, vì nội dung bài báo khoa học dày chữ số.
- Bảng thuật ngữ khác nhau nhiều giữa các lần chạy cùng mã nguồn (150 mục), nên phép chấm 5 đoạn không đủ để tách tác động của một thay đổi.

## Decision
- Giữ QPS 8, workers 8, soát bảng song song, dùng lại bảng, `--pages` cho lượt 0. Bỏ khối 1200 và prompt chỉ-trả-sửa. Không áp soát chọn lọc.
- Chưa chốt việc cắt phần tham khảo ở lượt 0 vì cổng chấm mù; chờ người dùng.

## Next steps
- Người dùng chọn: chấp nhận nhiễu và chốt, hoặc bỏ phần cắt tham khảo rồi chấm lại (cần thêm khoảng 0,4 USD, vượt trần).
- Quyết định có chấp nhận mục tiêu tiền thấp hơn một nửa, hoặc dùng `--no-review` làm chế độ nhanh.
- Chi tiết: `plans/reports/cost-261120-giam-chi-phi-moi-bai.md`.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
