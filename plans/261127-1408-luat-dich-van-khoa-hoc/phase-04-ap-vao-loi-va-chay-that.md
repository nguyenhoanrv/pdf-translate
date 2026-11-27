---
phase: 4
title: "Áp vào lõi và chạy thật"
status: done
priority: P2
effort: "4h"
dependencies: [3]
---

# Phase 4: Áp vào lõi và chạy thật

## Goal

Prompt được chọn nằm trong `system-vi.txt`, test qua, và một lần dịch PDF thật cho thấy luật áp đúng trên trang, tham khảo không bị dịch, tiền tăng trong ngưỡng.

## Files to Create / Modify

- Modify: `src/pdf_translate/prompts/system-vi.txt` (phần system của biến thể được chọn)
- Modify: `tests/japanese-text-check.py` (`EN_HASHES["system"]`)
- Create: `plans/reports/eval-261127-luat-dich-van-khoa-hoc.md`

## Tasks & Steps

1. Chép phần system của biến thể được chọn vào `system-vi.txt`, giữ nguyên năm luật cũ trừ chỗ đã gộp ở phase 2.
2. Cập nhật hash `system` trong `EN_HASHES`; chạy `uv run python tests/japanese-text-check.py` và `uv run python tests/source-lang-check.py`.
3. Chạy `eval/review-seeded.py` với bản dịch của biến thể được chọn (cổng 3).
4. Dịch thật, mỗi lần vào thư mục ra mới hoặc kèm `--ignore-cache` vì bộ nhớ bản dịch khóa theo chữ nguồn:
   - Attention `--pages 3,10-12`: kiểm tham khảo trang 10-12 không bị dịch (cổng 4) và "Hình/Bảng" trên trang 3; ghi token vào mỗi request để đối chiếu với số đếm của phase 2.
   - Bài mẫu khoa học mới, 2-3 trang có nhiều câu rào đón: đọc tay các câu đó trên PDF dịch.
   - Không dịch trọn BERT (khoảng 0,27 USD một lần, gần hết trần). Cổng tiền dùng số đếm token của phase 2 nhân 178 request.
   Dừng và hỏi người dùng nếu tổng tiền của plan sắp vượt 0,3 USD; chừa ít nhất 0,05 USD cho phase 5.
   <!-- Updated: Validation Session 1 - trần 0,3 USD, bỏ lần dịch trọn BERT -->
5. Commit thay đổi tiếng Anh riêng trước khi sang phase 5, để có thể trả lại từng phần.
6. Viết report: số gốc, bảng token, kết quả `style-check`, chấm mù, gieo lỗi, tham khảo, tiền mỗi lần chạy và tổng, quyết định cuối, câu hỏi còn mở.
7. Cập nhật memory dự án về quyết định này (sau phase 5).

## Verification

- `uv run python tests/japanese-text-check.py` và `uv run python tests/source-lang-check.py` qua.
- Report có đủ năm cổng, mỗi cổng ghi đạt hay không với số đo.

## Rollback

Trả `system-vi.txt` và hash về bản trước bằng `git checkout -- src/pdf_translate/prompts/system-vi.txt tests/japanese-text-check.py`; các file trong `eval/` giữ lại làm bằng chứng.
