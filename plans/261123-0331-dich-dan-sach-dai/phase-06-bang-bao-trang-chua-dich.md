---
phase: 6
title: "Băng báo trang chưa dịch"
status: completed
priority: P2
effort: "1d"
dependencies: [5]
---

# Phase 6: Băng báo trang chưa dịch

## Goal

Ở khung bản dịch, trang chưa dịch của một bản dịch một phần hiện trang gốc kèm băng "Chương này chưa dịch" và nút "Dịch chương này", mở hộp Dịch với đúng chương đó chọn sẵn.

## Files to Create / Modify

- Modify: `app/src/pdf/overlay.ts` (lớp băng theo trang ở khung dịch, vẽ cùng nhịp `pagerendered`)
- Modify: `app/src/ui/use-reading.ts`, `app/src/App.tsx` (truyền tập trang đã dịch; nút mở hộp Dịch)
- Modify: `app/src/App.css`
- Modify tests: `app/src/pdf/overlay.test.ts`, `app/src/ui/reading-tabs.test.tsx` hoặc test mới

## Tasks & Steps

1. `overlay.setTranslatedPages(set | null)`; `null` (cả cuốn) thì không vẽ băng nào. Tập này thuộc về bản dịch đang mở: đổi tài liệu, hay nạp lại sau dịch thêm hoặc dựng lại, thì đặt lại.
2. Mỗi trang không thuộc tập ở khung dịch có một băng nhỏ ở mép trên trang, không che chữ, dùng `pt-ui`, không xoay theo `rotateBox` (băng gắn với khung trang chứ không với chữ). Băng ghi tên chương chứa trang (từ `chapters.ts`), hoặc "Trang này chưa dịch" khi không có mục lục.
3. <!-- Red team: khóa cả khi job đang chờ -->Nút "Dịch chương này" mở hộp Dịch với chương đó chọn sẵn (không có mục lục thì chọn sẵn đúng trang đó). Khi đã có job dịch thêm đang chờ hay đang chạy cho tài liệu này, nút vẫn bấm được và hợp hay xếp theo quy tắc của phase 4 bước 3; băng của trang đã nằm trong job đó ghi "Đang chờ dịch".
4. Làm sáng chéo, highlight và nút Sửa không bật trên trang chưa dịch ở khung dịch (không có đoạn trong bản đồ, nên chỉ cần kiểm không lỗi).

## Verification

- `npm test` qua, có test: không vẽ băng khi `null`; vẽ đúng trang ngoài tập; nút gọi hàm mở hộp với chương đúng; băng "Đang chờ dịch" cho trang trong job đang chờ; tập được đặt lại khi đổi tài liệu.
- Chụp ảnh trên app đã cài (`app/scripts/install-local.sh`), hoặc nhờ người dùng xem một trang chưa dịch của `optimization.pdf`.
