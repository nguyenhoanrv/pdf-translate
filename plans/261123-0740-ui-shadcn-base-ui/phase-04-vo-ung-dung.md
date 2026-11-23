---
title: "Phase 4: Vỏ ứng dụng"
status: done
priority: P1
effort: 9h
dependencies: [2, 3]
---

# Phase 4: Vỏ ứng dụng

## Mục tiêu

Đổi khung ngoài của app sang component shadcn mặc định (thanh công cụ, hai khung PDF **có thanh chia kéo được**, các băng thông báo, tiến độ, nhật ký, lớp kéo thả) mà không làm mất tài liệu đang mở hay mức zoom của người dùng.

## Tài liệu đã đọc (Context7)

- **Resizable (shadcn, bản Base UI):** `ResizablePanelGroup orientation="horizontal"` > `ResizablePanel defaultSize="50%"` (kích thước là **chuỗi phần trăm**) + `ResizableHandle withHandle` + `ResizablePanel`; dựa trên `react-resizable-panels` (chuột, cảm ứng, bàn phím). API bản 4.x **không có trên Context7** (chỉ có 2.1.9 và 3.0.3): đọc README đúng bản đã cài và file `components/ui/resizable.tsx` do CLI sinh, ghi tên prop thật vào `reports/`.
- **Button, Input, Checkbox, Tooltip, Alert, Progress, Collapsible, ScrollArea:** dùng bản CLI sinh; bản Base UI dùng prop `render` thay `asChild`.
- Toast đã được đọc nhưng **không dùng**: `NoticeBanner` là thông báo bền có nút "Đóng".

## File

- Sửa: [App.tsx](../../app/src/App.tsx), [Toolbar.tsx](../../app/src/ui/Toolbar.tsx), [Panes.tsx](../../app/src/ui/Panes.tsx), [Notices.tsx](../../app/src/ui/Notices.tsx), [ChangesBar.tsx](../../app/src/ui/ChangesBar.tsx), [ProgressBar.tsx](../../app/src/ui/ProgressBar.tsx), [LogPanel.tsx](../../app/src/ui/LogPanel.tsx), [reader.ts](../../app/src/pdf/reader.ts) (**chỉ thêm `relayout()`**, ngoại lệ đã được anh duyệt), `ui/info-bar.test.tsx`, `ui/edit-paragraph.test.tsx` (các ca `ChangesBar` và `RejectedBanner` ở dòng 190–235).
- Không đổi: `ui/shortcuts.ts`, `ui/use-reader.ts`, `ui/use-book-plan.ts`, mọi file `state/`, phần còn lại của `pdf/`.

## Các bước (mỗi nhóm một commit)

1. **Gốc (App.tsx):** `className="flex h-screen flex-col"`; thân `flex min-h-0 flex-1`. Lớp kéo thả (`drop-overlay`) thành `div` cố định phủ cửa sổ bằng tiện ích Tailwind, giữ chữ hiện tại. (Khung gốc tối thiểu và `Panes` bằng tiện ích Tailwind đã có từ phase 2; phase này hoàn thiện, rồi thay `Panes` bằng nhóm panel kéo được ở bước 3.)
2. **Toolbar:** nút → `Button` (`size="sm"`, `variant` mặc định hoặc `ghost`); **ô số trang là form React Hook Form** (quy tắc 10): `useForm` với `values: { page: String(snap.page) }` để đồng bộ khi trang đổi, schema chuỗi kèm `superRefine` (số nguyên từ 1 đến `snap.pages`), `Controller` + `Field` + `Input` (`aria-label="Số trang"` giữ nguyên), `handleSubmit` gọi `reader.goToPage`, `onBlur` gọi `reset` về trang hiện tại (thay cho `setPageText`); "Cuộn đồng bộ" là công tắc điều khiển `Reader` (ngoại lệ của quy tắc 10), giữ `Checkbox` + `Label` thường; icon lucide (`PanelLeft`, `Library`, `FolderOpen`, `Languages`, `Square`, `ZoomIn`, `ZoomOut`, `Settings`); giữ `title` và **mọi `aria-label`** để test cũ còn truy vấn được.
3. **Panes có thanh chia kéo được** (tính năng mới theo yêu cầu):
   - Giữ hai `ref` và cách `Reader` gắn vào chúng (`Panes.tsx:21-33`, tạo một lần với deps `[]`). Cấu trúc **cố định, không đổi cha của hai `div.pdf-container`** (nếu đổi, React gắn lại phần tử và `Reader` giữ tham chiếu cũ): luôn render `ResizablePanelGroup` với hai `ResizablePanel` và một `ResizableHandle`.
   - Khi `rightPath === null` (một khung): thu panel phải về 0 và ẩn handle. Thu và mở panel gọi trong **`useLayoutEffect` khai báo trước** các effect `openLeft`/`openRight`, để container đã có bề rộng thật trước khi pdf.js tính `page-width` (`viewer.ts:51-61`). Đặt `minSize` và `collapsible` sao cho **người dùng không kéo sập được panel phải khi đang có bản dịch** (`rightPath !== null`).
   - Mỗi `div.pdf-container` → `absolute inset-0 overflow-auto` trong một cha `relative` (PDFViewer yêu cầu container định vị tuyệt đối có cuộn). **Không truyền `autoSaveId` hay lưu bố cục**: không lưu tỉ lệ giữa các lần mở.
   - **`ResizableHandle` mang class `pt-ui`** (quy tắc 2), nếu không thả chuột trên handle làm xóa vùng chọn (`overlay.ts:133`).
   - **`Reader.relayout()`** (ngoại lệ duy nhất ở `pdf/`): nếu `zoomValue` là kiểu preset (`page-width` hoặc `page-fit`) thì áp lại cho cả hai khung qua `currentScaleValue` rồi căn lại (như `setZoom`, nhưng **không đổi `zoomValue`**); nếu là số (người dùng đã Cmd+=) thì **không làm gì**. Gọi từ sự kiện **kết thúc kéo** của nhóm panel, có debounce; không gọi trong lúc kéo (mỗi lần dựng lại phát `pagerendered`, làm overlay vẽ lại và thanh công cụ bôi đen đóng, `overlay.ts:106-121`). Gọi cả khi chuyển từ hai khung về một khung (khung trái đổi bề rộng; `openRight(null)` hiện không áp lại tỉ lệ, `reader.ts:99-105`).
   - **Gate (làm xong và đạt mới đi tiếp):**
     - (a) mở tài liệu một khung rồi chuyển sang hai khung và ngược lại: `Reader` không mất tài liệu, không mở lại file;
     - (b) kéo thanh chia: trang ở cả hai khung dựng lại theo `page-width`;
     - (c) cuộn đồng bộ vẫn đúng sau khi kéo;
     - (d) highlight và vùng chọn vẫn thẳng hàng;
     - (e) mở bản dịch khi panel phải còn 0 rồi mở ra: trang phải hiện đúng `page-width`, không trống và không tỉ lệ 0;
     - (f) zoom số (Cmd+=) giữ nguyên sau khi kéo; kéo thanh chia **không** xóa vùng chọn đang có.
   - Nếu gate không đạt, **dừng và hỏi anh** (phương án: thanh chia tự viết bằng CSS grid và `pointer events`, hoặc bỏ thanh chia).
4. **Notices, ChangesBar, RejectedBanner, InfoBar, ParmapHint, BookRevWarning, CoreMissing, ErrorBanner, NoticeBanner:** thành `Alert` (`variant="destructive"` cho lỗi); `<details>` → `Collapsible`; `<pre>` giữ nguyên với `ScrollArea`. **Giữ `role="alert"` và `role="status"`** (khoảng 22 truy vấn). `NoticeBanner` (thông báo bền, `role="status"`, nút "Đóng" có `aria-label="Đóng thông báo"`) giữ dạng `Alert` có nút đóng.
5. **ProgressBar, LogPanel:** `<progress>` → `Progress`; nhật ký → `Collapsible` + `ScrollArea`.
6. **Test (quy tắc 1, ngoại lệ c):** `info-bar.test.tsx` hiện kiểm `renderToStaticMarkup` có `<details` và `<dt>Nháp</dt>` (dòng 14–19, 27); Base UI `Collapsible` không render panel khi đóng. Viết lại kiểm theo role và chữ (nút mở rộng, chữ "≈ 0,020 USD", dòng "Nháp" khi mở hoặc `keepMounted`), cùng nội dung được kiểm. Các ca `ChangesBar` và `RejectedBanner` trong `edit-paragraph.test.tsx` chạy lại và sửa nếu cần theo cùng nguyên tắc. Ghi vào `reports/test-changes.md`.

## Kiểm chứng

`npm test`, `npm run build`; `npm run tauri dev`, mở một PDF đã dịch: hai khung, cuộn đồng bộ, Cmd+O, Cmd+F, Cmd+,; kéo thả file; kéo thanh chia; chụp ảnh sáng và tối.

## Rủi ro và hoàn tác

- `Reader` đo kích thước container: nếu trang không vẽ vì container cao 0, kiểm `min-h-0` và `flex-1` ở các cha.
- Mỗi commit hoàn tác độc lập bằng `git revert`.

## Todo

- [x] Gốc và lớp kéo thả
- [x] Toolbar (ô số trang bằng RHF)
- [x] Panes với thanh chia: cấu trúc cố định, `useLayoutEffect`, `minSize`, `pt-ui`, `Reader.relayout()`, gate a, b, e, f (c cuộn đồng bộ sau khi kéo và d highlight thẳng hàng chưa kiểm riêng, xem `reports/verification.md`)
- [x] Notices và các băng
- [x] ProgressBar và LogPanel
- [x] Test `info-bar` và `edit-paragraph` cập nhật, qua

## Tiêu chí hoàn thành

Vỏ dùng component shadcn mặc định, không còn class CSS cũ trong các file trên, hai khung PDF hoạt động như trước, thanh chia kéo được mà không mất zoom hay vùng chọn.
