---
phase: 5
title: "Soát chọn lọc (chỉ khi chưa đạt mục tiêu)"
status: skipped
priority: P2
effort: "1d"
dependencies: [4]
---

# Phase 5: Soát chọn lọc (chỉ khi chưa đạt mục tiêu)

## Goal

Nếu sau phase 4 vẫn chưa đạt mục tiêu, bỏ lượt soát cho đoạn ít rủi ro mà vẫn giữ đoạn mà lượt soát thật sự sửa có ích. Nếu đã đạt, đánh dấu phase này bỏ qua kèm số liệu.

## Bối cảnh

- `ProxyState.handle` ([review.py](../../src/pdf_translate/review.py)) lấy nháp rồi soát mọi request có `kind` (`batch` hoặc `single`), chỉ trả nguyên văn mục tham khảo.
- `review_batch` soát cả mảng đoạn trong một lần gọi; bỏ soát theo đoạn nghĩa là gửi ít đoạn hơn, và bỏ hẳn lần gọi khi không còn đoạn nào cần soát.
- Bằng chứng để chọn ngưỡng là `review.jsonl` của các lần chạy gốc (phase 2): những đoạn lượt soát đã sửa và được chấp nhận.

## Files to Create / Modify

- Modify: `src/pdf_translate/review.py` (hàm quyết định một đoạn có cần soát không; áp trong `review_batch` và `review_single`)
- Modify: `src/pdf_translate/pipeline.py` và `cli.py` chỉ nếu cần một cờ tắt soát chọn lọc (`--review all`) để so sánh
- Create: `eval/review-selectivity.py` (đọc `review.jsonl` gốc, áp luật chọn lọc, in bao nhiêu sửa có ích sẽ bị bỏ lỡ)

## Tasks & Steps

- [ ] Kiểm điều kiện vào: so số sau phase 4 với mục tiêu trong report. Nếu đạt, ghi "bỏ qua phase 5" kèm số và đánh dấu completed.
- [ ] Viết luật `needs_review(src)`: soát khi đoạn có chữ số, hoặc chứa một thuật ngữ trong bảng thuật ngữ đang dùng, hoặc dài hơn ngưỡng ký tự; không soát tiêu đề ngắn, chú thích hình ngắn, và đoạn dưới ngưỡng không có số.
- [ ] `eval/review-selectivity.py`: trên `review.jsonl` của BERT và Attention gốc, đếm số thay đổi được chấp nhận sẽ bị bỏ lỡ và phần trăm token soát tiết kiệm được với vài ngưỡng (ví dụ 80, 150, 250 ký tự). Chọn ngưỡng bỏ lỡ tối đa 10% số sửa có ích; đọc tay từng sửa bị bỏ lỡ để chắc nó không phải lỗi nghĩa.
- [ ] Áp luật trong proxy; bản đoạn không soát vẫn đi qua chốt chặn tham khảo như cũ. Ghi `stats["skipped_review"]`.
- [ ] Chạy test gieo lỗi (`eval/review-seeded.py`); các ca của nó là đoạn dài nên luật không được làm đổi kết quả, nếu đổi thì luật sai.
- [ ] Chạy trọn BERT và Attention `--pages 1-5,10-12` <!-- Updated: Validation Session 1 - trần 1 USD -->, `import-pdf --system pdf-cost-selective`, chấm mù so với `pdf-cost-baseline`, ghi report.

## Verification

- `uv run python eval/review-selectivity.py` in bảng ngưỡng và số sửa bỏ lỡ; ngưỡng đã chọn bỏ lỡ tối đa 10%.
- Test gieo lỗi giữ 9/9, 5/6, 6/7, sửa nhầm tối đa 2/10.
- Chấm mù không thua; `tests/progress-json-smoke.py` qua.

## Risk Assessment

- Lượt soát bắt lỗi nghĩa ở đoạn ngắn (ví dụ "dịch máu" trong một câu ngắn): tín hiệu là có sửa lỗi nghĩa trong danh sách bỏ lỡ; phản ứng là hạ ngưỡng hoặc bỏ phase này.
- Nếu không có ngưỡng nào vừa tiết kiệm đáng kể (trên 20% token soát) vừa bỏ lỡ dưới 10%: không áp, ghi lý do, và hỏi người dùng có chấp nhận mục tiêu thấp hơn không (điều kiện dừng).

## Ghi chú

- Bỏ qua 2026-11-20. Mục tiêu tiền chưa đạt, nhưng `eval/review-selectivity.py` cho thấy bỏ soát mọi đoạn không có chữ số chỉ tiết kiệm 18,2% ký tự soát (dưới ngưỡng 20%) và bỏ lỡ khoảng 10% số sửa; ngưỡng độ dài còn kém hơn (5,3% ở 150 ký tự). Không áp luật, ghi lý do trong report.
- `review.jsonl` giờ có thêm dòng `status: items` cho mọi đoạn đã soát (độ dài nguồn, có chữ số thật, có được sửa) để đo lại được.
