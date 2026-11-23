---
phase: 7
title: "Kiểm bằng model thật"
status: completed
priority: P1
effort: "0.5d"
dependencies: [3, 6]
---

# Phase 7: Kiểm bằng model thật

## Goal

Đo các tiêu chí chấp nhận cần model thật trên `optimization.pdf` và ghi báo cáo đánh giá.

## Files to Create / Modify

- Create: `plans/reports/eval-261123-dich-dan-sach-dai.md`
- Create (scratchpad, không vào repo): script chạy đo

## Tasks & Steps

1. Dùng một thư mục bản dịch mới cho `optimization.pdf`; không đụng `~/Documents/optimization-vi` hiện có, trừ khi người dùng đồng ý. <!-- Red team: bản dịch cũ thiếu bộ nhớ -->Kiểm riêng: dịch thêm vào `optimization-vi` (bản dịch cũ, chưa có bộ nhớ) bị từ chối kèm lời nhắn, và không file nào trong đó thay đổi. Ghi ước tính của app cho chương 1 và chương 2 trước khi chạy.
2. Dịch chương 1, rồi dịch thêm chương 2, bằng model và file cấu hình người dùng đã chọn trong app. Nếu không đọc được file cấu hình vì hook riêng tư, nhờ người dùng chạy hai lần dịch trong app và gửi lại thư mục kết quả.
3. Đo:
   - tiêu chí 1: chữ chương 1 giống hệt trước khi thêm chương 2;
   - tiêu chí 2: `proxy_stats` của lần thêm không có request cho chương 1; thời gian lần thêm so với lần dịch riêng chương 2 (đo riêng nếu ngân sách cho phép, không thì so với thời gian/ký tự của chương 1);
   - tiêu chí 3: tạo 3 highlight có ghi chú và 1 chỗ sửa ở chương 1 trước khi thêm, kiểm còn nguyên sau;
   - tiêu chí 4: thuật ngữ của chương 1 trong bảng không đổi;
   - tiêu chí 5: chi phí thật so với ước tính của từng chương;
   - tiêu chí 7: sửa một đoạn ở chương 1, dựng lại, chỉ phần chương 1 chạy lại.
4. Ghi báo cáo với số đo và chi phí đã tiêu.

## Verification

<!-- Updated: Validation Session 1 - mức trần 1 USD -->
- Báo cáo có kết quả từng tiêu chí 1–8 (đạt, trượt, hay chưa đo kèm lý do) và tổng USD đã tiêu, không vượt **1 USD** cho mọi lần chạy bằng model thật của plan (người dùng duyệt ngày 2026-11-23). Nếu ước tính cho thấy sẽ vượt, dừng và hỏi trước khi chạy.
