---
title: Lập plan giảm thời gian và tiền mỗi bài báo
date: 2026-11-20
summary: "Sau trình đọc, chọn giảm chi phí trước khi dùng thật; plan 6 phase đo gốc rồi mới tối ưu, trần thử nghiệm 1 USD"
---

# Lập plan giảm thời gian và tiền mỗi bài báo

## Chuyện gì đã xảy ra

Phiên `/ak-advise` hỏi "làm gì tiếp theo" sau khi plan trình đọc song song xong. Người dùng chưa dùng công cụ cho tài liệu thật; tài liệu đầu tiên sẽ là bài báo khoa học. Mình khuyên dùng thật vài bài trước, người dùng chọn giảm chi phí trước (cả thời gian lẫn tiền, không tụt chất lượng tiếng Việt) và đồng ý đo gốc trước khi đặt mục tiêu. Từ đó lập plan `plans/261120-0354-giam-chi-phi-moi-bai/` gồm 6 phase: đo tiền và giờ theo lượt, đo gốc thật, chỉnh cấu hình, lượt 0 gọn, soát chọn lọc (chỉ khi chưa đạt), chốt mặc định.

## Phát hiện khi scout

- Bảng giá của LiteLLM 1.110.1 không có `openrouter/deepseek/deepseek-chat`, nên `completion_cost` không dùng được cho model mặc định; phase 1 lấy tiền từ `usage.cost` của OpenRouter trước (chưa kiểm bằng lần gọi thật).
- `extract_glossary` không nhận khoảng trang: lượt 0 luôn đọc cả PDF kể cả phần tham khảo (bản stub 2 trang BERT vẫn tốn 30 789 token vào).
- Hàm phân tích `--pages` duy nhất là `TranslationConfig.parse_pages` của BabelDOC, là nội bộ nên plan tự viết hàm cùng cú pháp.
- `Settings.workers` không có biến môi trường hay cờ.

## Quyết định

Người dùng chốt khi validate: trần tiền thử nghiệm 1 USD cho cả plan (chặt hơn đề xuất 3 USD), nên phase 3-5 chỉ dịch trọn BERT cộng Attention `--pages 1-5,10-12`; chấm mù do subagent Claude không xem khóa; soát chọn lọc bỏ lỡ tối đa 10% số sửa có ích và đọc tay từng sửa bị bỏ lỡ. Không bắt đầu dịch trước khi lượt 0 xong, không gộp nháp với soát.

## Việc tiếp theo

Thực thi phase 1 bằng `/ak-cook plans/261120-0354-giam-chi-phi-moi-bai/plan.md`; phase 2 cần key OpenRouter có credit trong file cấu hình ở gốc repo.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
