---
phase: 2
title: "Viết luật và hai biến thể prompt"
status: done
priority: P2
effort: "3h"
dependencies: [1]
---

# Phase 2: Viết luật và hai biến thể prompt

## Goal

Có hai biến thể prompt: một chỉ thêm luật, một thêm luật cùng ba cặp ví dụ ngắn, cả hai đã dịch xong toàn bộ đoạn mẫu và đã đo token.

## Files to Create / Modify

- Create: `eval/prompts/vi-rules.txt`
- Create: `eval/prompts/vi-rules-shots.txt`

## Tasks & Steps

1. Viết các luật mới bằng lời của mình, nối tiếp năm luật hiện có của `system-vi.txt`:
   - Giữ đúng mức độ chắc chắn của nguồn: "may/might/suggest/likely" vẫn là khả năng; không biến tương quan ("associated with", "correlated") thành nhân quả; giữ phủ định, điều kiện và phạm vi.
   - "we" là nhóm tác giả (làm thí nghiệm, đề xuất, báo cáo) thì dịch "chúng tôi"; "we" dẫn người đọc qua suy luận hay phép tính thì dịch "ta" hoặc viết câu không chủ ngữ.
   - Figure/Fig. N là "Hình N", Table N là "Bảng N", Equation/Eq. N là "Phương trình N", Section N là "Mục N", giữ đúng số.
   Gộp vào luật 3 (văn phong) nếu được, để prompt không dài thêm quá cần thiết.
2. `vi-rules.txt`: phần system là `system-vi.txt` cộng các luật trên; phần user giống `vi-current.txt`.
3. `vi-rules-shots.txt`: như `vi-rules.txt` cộng ba cặp ví dụ một câu (một câu rào đón, một câu "we" dẫn người đọc, một câu có tham chiếu hình). Câu ví dụ tự viết, không lấy từ đoạn mẫu chấm để tránh chấm trên chính ví dụ.
4. Đo số token phần system của ba prompt (`vi-current`, `vi-rules`, `vi-rules-shots`) bằng `litellm.token_counter` với model mặc định; ghi phần chênh mỗi request và ước tiền thêm mỗi bài BERT (chênh × 178 × 0,28 USD/M).
5. Nếu `vi-rules-shots` vượt 400 token chênh, rút ví dụ cho tới khi vừa; không được thì chỉ đem `vi-rules` sang phase 3.
6. `blind-eval.py translate --system vi-rules` và `--system vi-rules-shots`; chạy `style-check.py` cho cả hai.

## Verification

- Hai file `eval/outputs/vi-rules.json` và `eval/outputs/vi-rules-shots.json` có đủ bản dịch cho mọi đoạn.
- Bảng token và `style-check` của ba prompt đã ghi vào report.
