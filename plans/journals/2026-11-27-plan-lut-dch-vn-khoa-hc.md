---
title: Plan luật dịch văn khoa học
date: 2026-11-27
summary: "Lập plan thêm luật rào đón, we, Hình/Bảng/Phương trình vào prompt EN và JA, học ý từ Luka-Loop"
---

# Plan luật dịch văn khoa học

## What happened
So repo kiencang/Luka-Loop (agent dịch PDF EN→VI bằng skill, MIT) với pdf-translate. Cùng mục tiêu, khác cách làm. Ý đáng học nhất là bộ quy tắc dịch học thuật si_academic_html.md: giữ mức độ khẳng định, hai nghĩa của "we", đổi Figure/Table/Eq. nhất quán, có ví dụ mẫu.

## Decision
Plan plans/261127-1408-luat-dich-van-khoa-hoc/ có 5 phase: bộ chấm và bài mẫu khoa học mới, hai biến thể prompt (chỉ luật, luật cộng 3 ví dụ), chấm mù và chọn, áp vào system-vi.txt và chạy thật vài trang, rồi luật cho system-vi.ja.txt. Người dùng chốt trần 0,3 USD, tối đa 400 token thêm mỗi request, làm luôn phần tiếng Nhật. Không lấy luật đổi đơn vị và dấu thập phân.

Dữ kiện quan trọng: prompt đi kèm khoảng 178 request mỗi bài BERT; tests/japanese-text-check.py khóa hash prompt EN; memory.py khóa bản dịch theo chữ nguồn nên khi chạy thật phải dùng --ignore-cache. Vì trần tiền, không dịch trọn BERT; cổng tiền đo bằng cách đếm token.

## Next steps
Chạy /ak-cook với plan.md. Trước khi tải bài mẫu khoa học mới phải hỏi người dùng.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
