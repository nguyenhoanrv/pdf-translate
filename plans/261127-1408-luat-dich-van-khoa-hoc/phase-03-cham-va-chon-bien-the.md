---
phase: 3
title: "Chấm và chọn biến thể"
status: done
priority: P2
effort: "3h"
dependencies: [2]
---

# Phase 3: Chấm và chọn biến thể

## Goal

Chọn một biến thể prompt qua đủ cổng 1, 2 và 5 của plan, hoặc kết luận có căn cứ rằng không biến thể nào đáng chốt.

## Files to Create / Modify

- Create: `eval/rounds/round-N.html`, `round-N.key.json`, `round-N.answers.json` (N tiếp theo sau round 4 đang có)
- Modify: `prompts` của biến thể được chọn nếu cần sửa nhỏ rồi chấm lại

## Tasks & Steps

1. Loại biến thể nào trượt `style-check.py` hoặc vượt 400 token chênh. Với mỗi ca trượt, đọc tay để tách lỗi nhãn kiểm và lỗi thật của prompt.
2. Với mỗi biến thể còn lại: `blind-eval.py render --round N --systems vi-current,<biến thể>`, giao file HTML cho một subagent Claude chấm, không đưa file key; subagent ghi `round-N.answers.json`; rồi `blind-eval.py score --round N`.
3. Chọn biến thể theo thứ tự: qua `style-check`, không thua chấm mù, ít token hơn. Hai biến thể cùng qua thì lấy biến thể ít token hơn, trừ khi biến thể kia thắng chấm mù rõ (hơn ít nhất 2 đoạn).
4. Sửa nhỏ một biến thể rồi chấm lại tối đa hai lần. Vẫn trượt thì dừng, ghi lý do và hỏi người dùng.
5. Ghi bảng thắng thua theo từng đoạn, theo nhóm đoạn (cũ AI, mới khoa học) và token vào report.

## Verification

- `uv run python eval/blind-eval.py score --round N` in số thắng; biến thể được chọn có số thắng lớn hơn hoặc bằng `vi-current`.
- `uv run python eval/style-check.py eval/outputs/<biến thể>.json` thoát mã 0.

## Risks

- Mười mấy đoạn là mẫu nhỏ; plan trước đã gặp kết quả 0-3 có thể do nhiễu. Ghi rõ cỡ mẫu trong report; không coi một trận hòa là bằng chứng bản mới tốt hơn.
