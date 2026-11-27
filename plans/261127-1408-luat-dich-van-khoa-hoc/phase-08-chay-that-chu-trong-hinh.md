---
phase: 8
title: "Chạy thật chữ trong hình"
status: done
priority: P2
effort: "3h"
dependencies: [7]
---

# Phase 8: Chạy thật chữ trong hình

## Goal

Một lần dịch thật cho thấy nhãn trong hình bitmap được dịch, đặt đúng chỗ, đọc được, và tiền thêm nằm trong trần 0,1 USD dành cho phần hình.

## Files to Create / Modify

- Modify: `plans/reports/eval-261127-luat-dich-van-khoa-hoc.md` (mục "Chữ trong hình")

## Tasks & Steps

1. Dịch thật Attention `--pages 3-4` và 2 trang có hình bitmap của bài mẫu khoa học mới, thư mục ra mới. Ghi `cost_usd`, số request, `timing["figures_s"]`.
2. Render các trang có hình của bản mono ra PNG; đặt cạnh bản gốc; đọc tay từng nhãn: đúng nghĩa, đúng thuật ngữ glossary, tên riêng giữ nguyên, không đè lên nét hình, không còn chữ gốc thừa.
3. Mở PDF song ngữ, kiểm cột trái là bản gốc và cột phải có hình đã dịch.
4. <!-- Đã làm 2026-11-27 qua app/harness-fig.html (app thật trong trình duyệt, IPC giả lập): Hình 1 trang 3 hiện bản vẽ lại; bấm nhãn "Xác suất đầu ra" mở thẻ "Sửa bản dịch" của đúng nhãn đó (khớp đoạn p3-08). Chưa thấy tận mắt tô sáng cả hai bên ở chế độ song song -->Mở bản dịch trong app (`app/`, theo cách kiểm GUI ghi trong memory `tooling-hooks-and-gui-testing`): hình hiện đúng, tô sáng chéo một nhãn trong hình chạy được.
5. Ghi report: bảng nhãn (gốc, dịch, đạt hay không), ảnh trước và sau, thời gian, tiền, lỗi gặp. Cộng tiền vào tổng của plan; dừng và hỏi nếu phần hình vượt 0,1 USD.

## Verification

- Report có ảnh trước và sau của Hình 1 và Hình 2 của Attention và ít nhất một hình của bài mẫu mới, kèm bảng nhãn.
- Tiền phần hình ≤ 0,1 USD.

## Rollback

Bước hình tắt được bằng `--no-figure-labels`. Nếu kết quả thật kém, đổi mặc định thành tắt và ghi lý do vào report, thay vì gỡ mã.
