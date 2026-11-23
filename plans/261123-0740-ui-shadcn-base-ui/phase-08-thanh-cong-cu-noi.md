---
title: "Phase 8: Thanh công cụ nổi"
status: done
priority: P1
effort: 7h
dependencies: [3, 4]
---

# Phase 8: Thanh công cụ nổi

## Mục tiêu

Dựng lại bốn thành phần nổi trên trang bằng Popover của Base UI với anchor ảo (Floating UI bên trong), bỏ các hàm tính vị trí tự viết: `SelectionToolbar`, `ClickToolbar`, `NoteComposer`, `ExplainCard`. Đây là phần rủi ro nhất của đợt này, nên **làm thử trước khi viết phần còn lại**.

## Tài liệu đã đọc (Context7)

- **Base UI 1.9.0, Popover.Positioner:** prop `anchor` nhận `Element | VirtualElement | RefObject | (() => Element | VirtualElement | null)`; mặc định neo vào trigger nên không có trigger thì phải truyền `anchor`. `collisionAvoidance` (`side`: `flip`|`shift`|`none`; `align`; `fallbackAxisSide`), `collisionBoundary` mặc định `clipping-ancestors`, `collisionPadding` mặc định `5`.
- **Popover.Root:** `open` và `onOpenChange(open, eventDetails)` điều khiển được; `eventDetails.reason` là một trong `escape-key`, `outside-press`, `close-press`, `focus-out`, `imperative-action`…; `eventDetails.cancel()` chặn Base UI tự đóng. `modal` mặc định `false`.
- **Popover.Popup:** có `finalFocus` (`false` = không trả focus). Prop `initialFocus` **phải kiểm trong docs khi làm** (docs đã đọc chỉ xác nhận `finalFocus`). Nếu không có prop tắt focus ban đầu, dùng `render` để thay phần tử hoặc truyền `tabIndex={-1}` và `onFocus` hoàn trả focus; ghi vào `reports/`.
- **shadcn Popover (bản Base UI):** `PopoverContent` có `side`, `align`; chưa rõ có chuyển `anchor`, `collisionPadding`, `initialFocus` xuống không: dùng kết quả bước 9 của phase 2.

## File

- Tạo: `app/src/ui/floating.tsx` (tạo anchor ảo từ `{ top, bottom, left, right }`, bọc `Popover` điều khiển không trigger).
- Sửa: [SelectionToolbar.tsx](../../app/src/ui/SelectionToolbar.tsx), [ClickToolbar.tsx](../../app/src/ui/ClickToolbar.tsx), [NoteComposer.tsx](../../app/src/ui/NoteComposer.tsx), [ExplainCard.tsx](../../app/src/ui/ExplainCard.tsx), `components/ui/popover.tsx` (có thể sửa tay để chuyển prop; **sau đó không chạy `shadcn add popover --overwrite`**), `ui/note-composer.test.tsx`, `ui/explain-card.test.tsx`, `ui/reading-tabs.test.tsx`.

## Các bước

### Làm thử (gate)

1. Viết `floating.tsx`: nhận `anchor`, tạo `VirtualElement` `{ getBoundingClientRect: () => new DOMRect(left, top, right-left, bottom-top) }` (bọc `useMemo`), render `Popover` với `open` do cha điều khiển, `modal={false}`, `Positioner anchor={virtual} side="top" align="center" sideOffset={8} collisionPadding={{ top: 56 }}`, **không lấy focus khi mở** (quy tắc 3) và `finalFocus={false}`.
2. Gắn vào `SelectionToolbar`; chạy app thật với một PDF đã dịch và **xác nhận 6 điều**:
   - (a) toolbar xuất hiện đúng trên vùng chọn;
   - (b) bấm nút trên toolbar không làm mất vùng chọn;
   - (c) sát mép trên cửa sổ thì lật xuống dưới;
   - (d) cuộn trang thì toolbar không lệch quá nhiều hoặc biến mất như hiện nay;
   - (e) bấm ra ngoài vẫn xóa vùng chọn theo `overlay.ts`;
   - (f) **ngay sau khi toolbar hiện**, `window.getSelection().toString()` vẫn khác rỗng và màu bôi đen còn (popover lấy focus lúc mở có thể xóa vùng chọn trong WKWebView; điều này chỉ kiểm được trong `tauri dev`, không kiểm được trong happy-dom).
3. **Nếu không đạt, dừng và hỏi anh** (phương án quay về: Floating UI trực tiếp, không qua Popover).

### Dựng lại

4. `SelectionToolbar`: `ButtonGroup` các `Button size="sm"` có icon lucide (`Highlighter`, `StickyNote`, `MessageSquare`, `Sparkles`, `Pencil`) và chữ; giữ `role="toolbar"` (đặt trên phần tử bao các nút, không bọc `Tooltip` làm đổi cấu trúc con trực tiếp), `aria-label`, `title`, `disabled`. **Xóa `toolbarPosition`** cùng ba ca kiểm ở `reading-tabs.test.tsx` (dòng 84–86), thay bằng test hành vi. `ClickToolbar` cũng gọi `toolbarPosition` (`ClickToolbar.tsx:3,33`), chuyển cùng lúc.
5. `ClickToolbar`: cùng cách, các nút Sửa, Bỏ highlight, Ghi chú, Danh sách (test dùng `getByText("Bỏ highlight")`, giữ chữ). Icon `IconNote`, `IconEdit`, `IconTrash`, `IconList` **chỉ** được `ClickToolbar` nhập từ `SelectionToolbar` (`ClickToolbar.tsx:3`); thay bằng lucide và xóa export cũ.
6. `NoteComposer` là **form React Hook Form**: `useForm({ defaultValues: { note: initial } })`, `Controller` + `Textarea autoFocus` (ô ghi chú là thứ **cần** focus), nút Hủy/Lưu. Điều kiện lưu giữ nguyên: highlight mới lưu được khi chưa gõ gì, còn sửa ghi chú cũ thì `note.trim() !== initial.trim()` (tính từ `useWatch`, không dùng `isDirty` vì có `trim`). `handleSubmit` gọi `onSave`; lý do trả về (chuỗi) hiển thị bằng `form.setError("root", ...)` + `FieldError` `role="alert"` và **ô vẫn mở để không mất chữ**; thành công thì gọi `onClose`. **Giữ Cmd+Enter lưu** (`form.handleSubmit(...)()`) **và Esc đóng không lưu** (qua `onOpenChange` với `reason: "escape-key"`, gọi `onClose` rồi `cancel()` để không đóng hai lần). **Xóa `composerPosition`** và bốn ca kiểm ở `note-composer.test.tsx` (dòng 51–54); các ca lưu và lỗi phải `await` (quy tắc 1, ngoại lệ h).
7. `ExplainCard`: `role="dialog"` giữ `aria-label="Explain this"`, rộng 380, `ScrollArea` cho nội dung, nút Đóng, Thu gọn/Xem hết (`aria-expanded`), Stop, Sao chép, Lưu ghi chú, Hỏi tiếp (giữ tên truy cập trong test).
   - **Hợp đồng đóng giữ nguyên** (`ExplainCard.tsx:38-41`, `explain-card.test.tsx:147-153`): thẻ **chỉ đóng bằng nút ✕** hoặc khi mở thẻ mới; **không đóng khi Esc, bấm ra ngoài hay mất focus** (`focus-out`), vì người dùng vừa đọc vừa chọn chữ khác trên trang và đóng sẽ hủy request đang chạy. Do đó `onOpenChange` gọi `cancel()` cho **mọi** lý do trừ nút ✕. Không chép mẫu xử lý Esc của `NoteComposer`.
   - **Hướng mở khóa một lần lúc mở** theo khoảng trống (như `ROOM_BELOW` hiện tại, `ExplainCard.tsx:23-26`) và truyền `collisionAvoidance={{ side: "none" }}`; giới hạn chiều cao bằng `max-h` cộng `ScrollArea`. Nếu để mặc định (`flip`), thẻ nhảy trên/dưới mỗi lần câu trả lời dài thêm.
   - **Xóa `cardPosition`** và nhóm `describe("cardPosition")` ở `explain-card.test.tsx` (dòng 185–195); giữ `clipQuote` và các ca khác.
8. **`pt-ui` (quy tắc 2):** gắn cho **cả Positioner lẫn Popup** của mọi popover (sửa `components/ui/popover.tsx` hoặc truyền `className` qua wrapper `floating.tsx`).
9. **Test (quy tắc 1, ngoại lệ e):** các test hiện dùng `container.querySelectorAll("[role=toolbar]")`, `"[role=toolbar] > button"`, `container.firstChild` là null, `box.style.left`, `view.container.querySelector(".explain-body")` (`reading-tabs.test.tsx:94-107,156-159`, `explain-card.test.tsx:172-173`). Popover render vào portal ngoài `container` nên chuyển sang `screen` và `within(screen.getByRole("toolbar"))`; ca "không vẽ gì" viết lại bằng `screen.queryByRole("toolbar")` là null (ca cũ sẽ **luôn qua** dù toolbar vẫn hiện). Giữ kỳ vọng "đúng 1 toolbar, 4 nút". Ca an toàn của ExplainCard (không `<img>`, `<script>`, `<a>`, `<iframe>`) giữ bằng cách truy vấn qua `screen.getByRole("dialog", { name: "Explain this" })`. Ghi vào `reports/test-changes.md`.
10. Commit riêng cho từng thành phần: `refactor(app): thanh công cụ nổi dùng popover base ui` và ba commit tiếp theo.

## Kiểm chứng

`npm test`, `npm run build`; kiểm bằng mắt tám tình huống: bôi đen trong khung gốc, trong khung dịch, sát mép trên, sát mép dưới, bấm một highlight, mở ghi chú, mở Explain (chỉ giao diện, tránh gọi mô hình thật), và **câu trả lời Explain dài dần không làm thẻ nhảy trên dưới**.

## Rủi ro và hoàn tác

- Base UI tự quản focus: nếu toolbar lấy focus làm mất vùng chọn và không có cách tắt, dừng ở gate.
- `outside-press` của Popover và logic xóa vùng chọn của `overlay.ts` có thể đóng hai lần: `open` do `App` điều khiển nên bỏ qua `onOpenChange` cho `outside-press` ở Selection/Click toolbar.
- Hoàn tác bằng `git revert`.

## Todo

- [x] Gate: toolbar nổi thử trên PDF thật (đạt trong Chromium; (f) xác nhận thêm trong WKWebView; thanh sát mép trên/dưới và ClickToolbar chưa xem bằng mắt)
- [x] SelectionToolbar, ClickToolbar
- [x] NoteComposer, ExplainCard (hợp đồng đóng, hướng mở khóa)
- [x] `pt-ui` cho Positioner và Popup
- [x] Xóa ba hàm vị trí và 11 ca test; test chuyển sang `screen`
- [x] Icon lucide, bỏ export cũ

## Tiêu chí hoàn thành

Không còn `toolbarPosition`, `composerPosition`, `cardPosition`; sáu điều kiện gate đều đạt; thẻ Explain giữ hợp đồng đóng cũ; test qua.
