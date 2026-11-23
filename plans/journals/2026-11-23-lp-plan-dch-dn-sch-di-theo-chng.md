---
title: Lập plan dịch dần sách dài theo chương
date: 2026-11-23
summary: "Plan 7 phase cho cách ghép từng phần; red team tìm 15 lỗi thiết kế, đều đã đưa vào plan"
---

# Lập plan dịch dần sách dài theo chương

## What happened

Người dùng chọn tính năng dịch dần sách dài sau khi `optimization.pdf` (634 trang) mới dịch trang 22–23. Brainstorm chốt bốn lựa chọn (chương hoặc dải trang, chỉ dịch khi bấm, luôn hiện ước tính, băng báo trang chưa dịch) và cách B: dịch trang mới trong thư mục tạm rồi ghép vào bản dịch của cả cuốn. Plan ở `plans/261123-0331-dich-dan-sach-dai/`, 7 phase, khoảng 12,5 ngày, phase 1 là spike làm cổng.

## Điều tìm ra khi rà soát

- Lần dịch với `--pages` đã cho ra PDF đủ trang, nhưng `translations.json`, `paragraphs.json` và bảng thuật ngữ bị thay bằng nội dung của lần đó.
- Bốn người duyệt red team tìm 35 phát hiện, gộp còn 15. Nặng nhất: dịch thêm sẽ dùng hết chỗ sửa thuật ngữ đang chờ (`pipeline.py:566-570,615`) mà không dựng lại chương cũ; `delete_page` của PyMuPDF 1.28.2 xóa mục lục và link trỏ tới trang bị thay (đã thử trên `optimization.vi.mono.pdf`), nên cách thay trang của `tocpage` không dùng nguyên được; hàng đợi gộp lần dựng lại vào job đang chờ (`queue.ts:141-147`).
- Bước bảng thuật ngữ đầu tiên của plan tự mâu thuẫn: truyền `opts.glossary` thì lượt 0 bị bỏ.

## Decision

- Áp cả 15 phát hiện. Đơn vị dựng lại là trang có đoạn lệch, dùng cùng quy tắc với `pendingChanges` của app, không phải cả phần.
- Validate: trần 1 USD cho các lần thử bằng model thật; từ chối dịch thêm vào bản dịch cũ thiếu bộ nhớ; "Dịch lại cả bản" trên cuốn dịch một phần chỉ dịch lại các trang đã dịch.

## Next steps

Làm phase 1 (spike ghép trang, thử thay trang bằng `set_toc` và thay nội dung tại chỗ). Spike trượt thì lùi về cách A, giữ phase 4–6.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
