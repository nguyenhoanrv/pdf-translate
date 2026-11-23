---
title: "Phase 5: Màn Thư viện"
status: done
priority: P2
effort: 3h
dependencies: [4]
---

# Phase 5: Màn Thư viện

## Mục tiêu

Dựng lại màn Thư viện (danh sách tài liệu gần đây và hàng đợi dịch) bằng component shadcn mặc định.

## Tài liệu đã đọc (Context7)

- **Empty, Badge, Progress, Button, Input:** component CLI sinh, dùng nguyên.
- Test hiện có truy vấn `getByRole("region", { name: "Thư viện" })` và `getByRole("button", { name: "Mở" })`, nên giữ vùng có tên "Thư viện" và nút tên "Mở".

## File

- Sửa: [Library.tsx](../../app/src/ui/Library.tsx), `ui/library-glossary-export.test.tsx` (dòng 17, 55, 58, 70, 129–134: truy vấn theo `listitem`, `strong` và `className`).

## Các bước

1. Đọc `Library.tsx` (151 dòng) và test liên quan.
2. Vùng ngoài: `<section aria-label="Thư viện">`; ô lọc/tìm là form React Hook Form (`useForm({ defaultValues: { query: "" } })`, `Controller` + `Input type="search"`, danh sách lọc theo `useWatch({ name: "query" })`; không cần `handleSubmit` vì lọc ngay khi gõ); danh sách giữ `ul` và `li` (test dùng `queryAllByRole("listitem")` và `li.querySelector("strong")` cho tên file), mỗi `li` là một hàng `flex` với tên file trong `strong`, ngày, mô tả; trạng thái "Không tìm thấy file gốc", "Thiếu file kết quả" → `Badge` hoặc chữ `text-muted-foreground`; nút "Mở", "Mở để dịch lại", "Quên", "Hủy", "Bỏ" → `Button`.
3. Hàng đợi: `<progress>` → `Progress`; trạng thái job (đang chờ, đang chạy, lỗi) hiển thị bằng `Badge`.
4. Trạng thái rỗng → `Empty` (chữ hướng dẫn hiện tại giữ nguyên).
5. Giữ nguyên `formatDate`, `describeRecent`, `baseName` (logic), chỉ đổi cách trình bày.
6. Sửa test chỉ ở truy vấn theo class cũ.
7. Commit: `refactor(app): dựng lại màn thư viện bằng shadcn`.

## Kiểm chứng

`npm test`, `npm run build`; xem màn Thư viện khi chưa mở tài liệu, khi có job chạy và khi có mục thiếu file.

## Rủi ro và hoàn tác

Rủi ro thấp; hoàn tác bằng `git revert`.

## Todo

- [x] Danh sách gần đây
- [x] Hàng đợi và tiến độ
- [x] Trạng thái rỗng
- [x] Test qua

## Tiêu chí hoàn thành

Màn Thư viện không còn class CSS cũ; test qua.
