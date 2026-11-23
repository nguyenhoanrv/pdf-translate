---
title: "Phase 11: Nghiệm thu"
status: done
priority: P1
effort: 4h
dependencies: [10]
---

# Phase 11: Nghiệm thu

## Mục tiêu

Chứng minh bằng lệnh và bằng app chạy thật rằng mọi mục "Done means" đã đạt, rồi cập nhật tài liệu.

## File

- Sửa: [app/README.md](../../app/README.md) (ngăn xếp giao diện, cách thêm component), có thể tài liệu kiến trúc nếu có nhắc `App.css` hoặc `safe-markdown`.
- Tạo: `plans/261123-0740-ui-shadcn-base-ui/reports/acceptance.md`.

## Các bước

1. **Lệnh:** `cd app && npm ci && npm test && npm run build && npx tsc --noEmit && npm outdated`. Ghi kết quả (số test, so với baseline ở Phase 1).
2. **Đếm:** `grep -rn "safe-markdown\|parseMarkdown\|parseInline\|toolbarPosition\|composerPosition\|cardPosition" app/src` rỗng (ngoài tên `SafeMarkdown` còn là lớp bọc mỏng); `git ls-files 'app/src/**/*.css'` đúng hai file.
3. **GUI** (cách GUI-test app Tauri đã ghi lại trong bộ nhớ dự án): `npm run tauri dev`, mở một tài liệu đã có bản dịch. Kiểm: hai khung, **kéo thanh chia rồi trang dựng lại đúng và cuộn đồng bộ vẫn đúng**, chuyển một khung/hai khung qua lại; tìm kiếm; mục lục; bôi đen ở cả hai khung; Highlight, Ghi chú nổi, Hỏi, Explain (chỉ giao diện); sửa đoạn và nút dựng lại (không bấm nếu gọi mô hình thật); tab Ghi chú, Chat, Thuật ngữ; thư viện và hàng đợi; Cài đặt và Tùy chọn dịch; kéo thả file; sáng và tối; đổi sáng/tối của macOS lúc app đang chạy.
4. **Console:** không có lỗi CSP hay cảnh báo React ở **cả** `npm run tauri dev` **và** bản build debug (`npm run tauri build -- --debug`; bản build thêm nonce vào `style-src`); chụp ảnh các màn chính (sáng và tối) lưu vào `reports/`. Thanh cuộn của `ScrollArea` hiện đúng ở bản build. Không đổi CSP hay bật `dangerousDisableAssetCspModification` nếu chưa hỏi anh.
4b. **Chuỗi cung ứng và test:** `reports/dependencies.md` liệt kê mọi gói mới (bản, ngày phát hành, lý do); `npm audit` và `npm audit signatures` không tệ hơn baseline; `reports/test-changes.md` liệt kê từng ca test đã sửa, xóa kèm lý do và ca mới tương ứng; đối chiếu rằng các ca an toàn markdown (`safe-markdown.test.tsx` dòng 8–35) không đổi.
4b2. **Form (quy tắc 10):** `grep -rn "<form\|<input\|<textarea" app/src/ui` — mỗi chỗ nhập dữ liệu nằm trong form React Hook Form (`useForm` + `Controller` + `Field`), trừ các công tắc điều khiển `Reader` đã nêu; không còn `useState` giữ giá trị ô nhập; không `<form>` nào thiếu `handleSubmit`; test form có `await`. Ghi kết quả vào `reports/acceptance.md`.
4c. **Điều kiện đã gác:** vùng chọn còn nguyên ngay sau khi toolbar hiện; Esc trong hộp thoại không xóa vùng chọn; thẻ Explain không đóng khi Esc hay mất focus; zoom số giữ sau khi kéo thanh chia; Telex chốt dấu bằng Enter không gửi tin.
5. **Mục chưa kiểm được** (ví dụ gọi mô hình thật, thời gian phản hồi) ghi rõ trong `acceptance.md`, không bỏ qua.
6. Cập nhật `app/README.md`: ngăn xếp (shadcn/ui trên Base UI, Tailwind v4), cách thêm component bằng `npx shadcn@latest add`, hai file CSS còn lại và lý do, hợp đồng an toàn của markdown.
7. Commit: `docs(app): cập nhật ngăn xếp giao diện`. Mở PR chỉ khi anh yêu cầu.

## Kiểm chứng

Mỗi mục "Tiêu chí hoàn thành" trong [plan.md](./plan.md) có bằng chứng (lệnh hoặc ảnh) trong `acceptance.md`.

## Rủi ro và hoàn tác

Phát hiện lỗi hồi quy: sửa trên cùng nhánh bằng commit riêng và cập nhật báo cáo; không gộp vào commit cũ.

## Todo

- [x] Lệnh xanh trên TypeScript 7
- [x] Đếm file CSS và code tự viết
- [ ] GUI đủ danh sách (một phần: xem `reports/acceptance.md`)
- [ ] Console sạch (chưa kiểm trong bản build: WKWebView không cho đọc console từ ngoài)
- [x] README cập nhật
- [x] `acceptance.md`

## Tiêu chí hoàn thành

Mọi tiêu chí trong plan.md đạt và có bằng chứng; mục chưa kiểm được nêu rõ.
