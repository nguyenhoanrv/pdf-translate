# Nghiệm thu (2026-11-23)

Nhánh `feat/ui-shadcn-base-ui`. Kết luận: phần có thể kiểm bằng lệnh và test **đạt**; phần kiểm bằng app thật **chưa đủ** (xem "Chưa kiểm được").

## Lệnh (chạy lại ở phase 11)

| Lệnh | Kết quả | Baseline (phase 1) |
|---|---|---|
| `npm test` | 31 file, 441 test qua (415 trước khi thêm ô sửa bằng CodeMirror) | 28 file, 402 test (TypeScript 6.0.3) |
| `npm run build` | qua; `index-*.js` 1.873 kB (gzip 587 kB; 1.602 kB trước khi thêm CodeMirror), `index-*.css` 323 kB (gzip 57 kB), `pdf.worker` 1.272 kB | JS 997 kB (gzip 303 kB), CSS 245 kB |
| `npx tsc --noEmit` | sạch, TypeScript 7.0.2 | |
| `npm outdated` | rỗng | |
| `npm audit --omit=dev` | 0 lỗ hổng | 0 |
| `npm audit` (cả dev) | 4 mức moderate, chỉ trong CLI `shadcn` (`minimatch` qua `ts-morph`); không vào bundle; `audit fix --force` hạ shadcn về 1.0.0 nên không áp dụng | 0 |
| `npm audit signatures` | 121 gói có chứng thực, không gói nào sai chữ ký | 39 gói |

`npm ci` không chạy lại ở phase 11 (lockfile đã được cài và kiểm từng lần cài gói, xem `dependencies.md`).

## Tiêu chí trong plan.md

1. **`App.css` bị xóa, chỉ còn hai file CSS: đạt.** `git ls-files '*.css'` ra đúng `src/index.css` (137 dòng) và `src/pdf/pdf-layer.css` (112 dòng).
2. **Mọi form dùng React Hook Form + `Field`: đạt, có một điểm cần lưu ý.** `grep "<form\|<input\|<textarea" src/ui` còn 9 thẻ `<form>` (TranslateOptions, NotesTab ×2, Toolbar, NoteComposer, ChatTab, Sidebar, EditParagraph, và một chú thích trong safe-markdown); mỗi form gọi `handleSubmit`; không còn `<input>` hay `<textarea>` thô (đều qua `Input`, `Textarea`, `Checkbox`, `RadioGroup` của shadcn); không `useState` giữ chữ ô nhập; ô sửa bản dịch là `TokenEditor` (CodeMirror) bọc trong `Controller` (`ChangesBar` có `useState<string>` nhưng giữ đường dẫn đang ẩn, không phải ô nhập). Lưu ý: `TranslateOptions` giữ thêm state `chosen` (tập chương) song song với trường `chapters` của RHF, vì dữ liệu này cũng đọc bởi `use-book-plan`; hai bên được đồng bộ trong `submit` và test.
3. **Không còn `safe-markdown.tsx` tự viết, `glossary-csv.ts` tự viết, kiểm kiểu thủ công ở loader: đạt.** `safe-markdown.tsx` còn lại là lớp bọc mỏng quanh `react-markdown` (tên `SafeMarkdown` được plan cho phép); `glossary-csv.ts` dùng Papa Parse; loader sidecar qua schema Zod, có `state/sanitize-zod.test.ts` và snapshot đối chiếu với bản cũ trước khi xóa. `grep "parseMarkdown|parseInline|toolbarPosition|composerPosition|cardPosition" src` rỗng.
4. **`npm test`, `npm run build`, `npm outdated`, `tsc --noEmit`: đạt** (bảng trên).
5. **Chạy thử app thật: đạt một phần.** Xem dưới.

## Chạy thử app thật

Bản build debug trong WKWebView (chi tiết ở `verification.md`):
- Đạt: mở PDF đã dịch từ Thư viện, hai khung, bôi đen ở khung dịch, **thanh công cụ nổi hiện trên vùng chọn mà vùng chọn không mất** (gate f của phase 8), highlight chéo.
- Đạt trên trang thử Chromium (phase 2, 4, 8): theme sáng/tối theo `prefers-color-scheme` không cần nạp lại; kéo thanh chia dựng lại trang, zoom số giữ nguyên, chuyển một khung và hai khung không mở lại file; ô ghi chú lấy focus, Esc đóng không lưu; thẻ Explain không đóng khi Esc hay bấm ngoài.

## Điều kiện đã gác (4c)

| Điều kiện | Bằng chứng |
|---|---|
| Vùng chọn còn nguyên ngay sau khi toolbar hiện | WKWebView (bản build debug) và Chromium |
| Esc trong hộp thoại không xóa vùng chọn | Test `ui/pt-ui.test.tsx` và `ESC_OWNERS` có `[role='dialog']`; **chưa thử trong app thật** |
| Thẻ Explain không đóng khi Esc hay mất focus | Test `explain-card.test.tsx` và trang thử Chromium |
| Zoom số giữ sau khi kéo thanh chia | Trang thử Chromium; logic `Reader.relayout()` chỉ áp lại preset zoom |
| Telex chốt dấu bằng Enter không gửi tin | Giữ kiểm `isComposing` trong `ChatTab.tsx` và có test; **chưa thử IME thật** |

## An toàn markdown và test

- Các ca an toàn trong `safe-markdown.test.tsx` giữ nguyên ý nghĩa; chỉ ca "never loads images" đổi vì parser mới giữ chữ alt thay vì in nguyên cú pháp ảnh (ngoại lệ f, ghi ở `test-changes.md`); thêm ca mới cho bảng, autolink, `javascript:`, footnote, task list, thuộc tính do parser sinh.
- Mọi test sửa hay xóa đều có dòng trong `test-changes.md` kèm lý do và ca thay thế. Không test nào bị làm yếu đi.
- Mọi gói mới có bản, ngày phát hành, lý do trong `dependencies.md`; hai quyết định về gói dưới 7 ngày tuổi đã hỏi và được duyệt.

## Chưa kiểm được (không bỏ qua)

- **Console và CSP ở bản build:** WKWebView không cho đọc console từ ngoài; chỉ có bằng chứng tĩnh (không `<style>` trong `index.html`, mã của app không tạo thẻ `<style>`, nhưng PDF.js và CodeMirror tạo lúc chạy (cần `style-src 'unsafe-inline'`, đã có), font Geist là file `.woff2` cùng gốc, CSP không đổi). `npm run tauri dev` cũng không có CSP. Ai muốn chắc: mở bản build, bật Web Inspector (Develop > PDF Translate) và đọc console.
- **Chưa thử trong app thật (user ngắt phiên điều khiển GUI):** kéo thanh chia và cuộn đồng bộ sau khi kéo trong WKWebView, hộp thoại Cài đặt và Tùy chọn dịch, Esc khi đang bôi đen với hộp thoại mở, đổi sáng/tối của macOS lúc app chạy, Thư viện/hàng đợi sau khi chuyển sang shadcn, kéo thả file, tab Ghi chú/Chat/Thuật ngữ, sửa đoạn và nút dựng lại. Các màn này có test đơn vị và (một phần) kiểm trên trang thử Chromium.
- **Ảnh chụp các màn chính (sáng và tối) trong `reports/`:** chưa lưu; các ảnh chụp trong phiên không được ghi ra file.
- **Thanh cuộn của `ScrollArea` ở bản build:** chưa có dịp xem (chỉ dùng trong thẻ Explain và Cài đặt).
- **Gọi mô hình thật** (Explain, Chat, Hỏi, dựng lại): không chạy để khỏi tốn tiền; chỉ kiểm giao diện. Thời gian phản hồi và câu trả lời Explain dài dần chưa đo (thẻ đã chốt hướng mở và giới hạn chiều cao nên không có lý do để nhảy).
- **Telex/IME thật trong WebKit:** chỉ có test đơn vị với `isComposing`.
- Chưa kiểm bằng mắt: thanh nổi sát mép trên và mép dưới, bấm một highlight (`ClickToolbar`); chỉ có test.

## Lệch so với plan

- Sau nghiệm thu, ô "Bản dịch (thô)" đổi từ `Textarea` sang CodeMirror 6 theo yêu cầu thêm của anh (chip cho `<b>`, `{v1}`…); xem `verification.md` mục CodeMirror, `dependencies.md` và `test-changes.md`. Telex/IME thật và CSP của thẻ `<style>` CodeMirror ở bản build vẫn chưa kiểm.

- `cn` (gói của shadcn) thay cho cặp `clsx` + `tailwind-merge` mà CLI hiện tại không còn sinh.
- `shadcn` là devDependency ghim bản (`4.23.0`), không phải dependency; kéo theo audit dev moderate nói trên.
- Bundle JS tăng 997 → 1.602 kB; không tách chunk vì app tải từ đĩa.
- `@hookform/resolvers` 7.0.8, `lucide-react` 1.78.0, `react-resizable-panels` 4.24.1: đã hỏi anh và chọn bản mới nhất.
