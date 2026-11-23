---
title: "Phase 7: Ghi chú và Chat"
status: done
priority: P1
effort: 6h
dependencies: [3, 6]
---

# Phase 7: Ghi chú và Chat

## Mục tiêu

Dựng lại tab Ghi chú và tab Chat. Tab Chat dùng Message Scroller của shadcn thay vòng cuộn thủ công, và `react-markdown` (phase 3) cho câu trả lời.

## Tài liệu đã đọc (Context7)

- **Message Scroller** (`@shadcn/react`, bản 0.3.1): `MessageScrollerProvider autoScroll` bọc `MessageScroller` > `MessageScrollerViewport` > `MessageScrollerContent` > `MessageScrollerItem messageId scrollAnchor`; `MessageScrollerButton` hiện khi cuộn lên. `autoScroll` chỉ theo nội dung mới khi người đọc đang ở đáy; cuộn lên là tự thả. `MessageScrollerContent` mặc định `role="log"` và `aria-relevant="additions"`. `scrollAnchor` đặt trên lượt của người hỏi. `defaultScrollPosition` mặc định `"end"`; viewport có `data-pending-scroll` cho tới khi đặt xong vị trí, nên ẩn viewport khi thuộc tính đó còn.
- **Bộ Chat** = Message Scroller + Message (`align="end"|"start"`) + Bubble (`variant="muted"|"ghost"`) + Input Group.
- **Input Group:** `InputGroup` > `InputGroupTextarea` + `InputGroupAddon align="block-end"` > `InputGroupButton`. **Field:** `Field`, `FieldLabel`, `FieldDescription`, `FieldGroup`, `FieldSet`.

## File

- Sửa: [ChatTab.tsx](../../app/src/ui/ChatTab.tsx) (170 dòng), [NotesTab.tsx](../../app/src/ui/NotesTab.tsx) (231 dòng), `ui/reading-tabs.test.tsx`, `ui/library-glossary-export.test.tsx` (các ca `ExportNotes` của NotesTab, dòng 16 và 189–208 đọc `.checked`/`.disabled` của radio).
- Không đổi: `state/chat.ts`, `state/notes.ts` (ngoài phase 3).

## Các bước

### Chat

1. Giữ `useChat`, `ChatStore`, `showQuote`, `jump`, nút "Xóa lịch sử" với xác nhận ngay tại chỗ (không đổi sang AlertDialog để không đổi hành vi).
2. Danh sách: `MessageScrollerProvider autoScroll` > ... Mỗi `ChatEntry` là một `MessageScrollerItem messageId={e.id} scrollAnchor={e.role === "user"}`; người dùng `Message align="end"` + `Bubble variant="muted"` chứa chữ thường; trợ lý `Message align="start"` + `Bubble variant="ghost"` chứa `SafeMarkdown`. Mục đang chạy (`snap.live`) là một item cuối với `aria-busy`.
3. **Xóa** `useEffect` đặt `scrollTop = scrollHeight` và ref `list`.
4. Trích dẫn (`showQuote`, `e.quote`) giữ nút nhảy tới đoạn; "Sao chép" giữ `navigator.clipboard`; "Stop" và "Đang dừng…" giữ tên (test dùng `getByRole("button", { name: "Stop" })`); chờ trả lời giữ `role="status"` và `aria-label="Đang chờ trả lời"` (dùng `Spinner`).
5. Ô nhập là **form React Hook Form**: `useForm({ defaultValues: { question: "" }, resolver: zodResolver(schema) })` với schema `question` chuỗi, bỏ khoảng trắng đầu cuối, 1 đến 8000 ký tự (thay `maxLength={8000}` và điều kiện `!draft.trim()`); `<form onSubmit={form.handleSubmit(send)}>` > `InputGroup` > `Controller` > `InputGroupTextarea {...field}` (`aria-label="Câu hỏi"`) + `InputGroupAddon align="block-end"` với `InputGroupButton type="submit"` "Gửi" (`disabled` khi đang trả lời hoặc trạng thái chưa `ready`). `handleSubmit` tự `preventDefault`, nên không có nguy cơ nạp lại trang; **mọi form luôn đi qua `handleSubmit`**. Lý do từ `store.send` (biến `problem`) hiển thị bằng `form.setError("root", ...)` và `FieldError` có `role="alert"`; thành công thì `form.reset()` (thay `setDraft("")`). **Giữ y nguyên xử lý phím** trong `onKeyDown` riêng đặt cạnh `{...field}`: Enter (không Shift) gọi `form.handleSubmit(send)()` khi không đang trả lời, Shift+Enter xuống dòng, **bỏ qua khi `isComposing`** (bộ gõ tiếng Việt, `ChatTab.tsx:131-136`). Test hiện có chỉ giả lập `isComposing: true` (`reading-tabs.test.tsx:269-274`), chưa phản ánh WebKit (có thể phát `compositionend` trước `keydown`); **không đổi logic phím khi chưa có bằng chứng**. Tiêu chí đạt khi kiểm trong app: gõ Telex "hỏi" rồi Enter chốt dấu **không gửi**; nếu có lỗi, ghi lại và hỏi anh trước khi thêm điều kiện `keyCode === 229`. Test gửi tin phải `await` kết quả `handleSubmit` (quy tắc 1, ngoại lệ h).
6. Ngữ cảnh trích dẫn (`chatContext`) hiển thị bằng `Badge` hoặc `Alert` nhỏ có nút bỏ (`aria-label="Bỏ trích dẫn"`).

### Ghi chú

7. Danh sách highlight: mỗi mục `Item`-style bằng `div` flex; trích dẫn là `Button variant="link"`; sửa ghi chú → form RHF cho từng highlight (`values: { note: h.note }`, `Controller` + `Textarea`, `handleSubmit` gọi `onSave`) + `Button`; xóa → `Button` icon `aria-label` giữ nguyên (`Xóa highlight trang N`).
8. Khối xuất ghi chú: hai lựa chọn nguồn/bản dịch (`input type="radio" name="export-side"`) → `RadioGroup` qua `Controller` của một form RHF (`side: "src" | "dst"`, `disabled` khi không có bản dịch; test dùng `getByRole("radio", { name: "Bản dịch" })`). Base UI Radio không phải `<input>`: test đọc `.checked`/`.disabled` đổi sang `aria-checked`/`aria-disabled` (quy tắc 1, ngoại lệ d). Nút "Xuất ghi chú…" giữ tên; kết quả xuất hiện trong `Alert`.
9. `NotesTab` **không** nhập icon nào từ `SelectionToolbar` (`NotesTab.tsx:1-7`); dùng lucide trực tiếp cho nút sửa, xóa. Các icon `IconNote`, `IconEdit`, `IconTrash`, `IconList` chỉ được `ClickToolbar` nhập; chuyển ở phase 8.
9b. `NotesTab` hiển thị `SafeMarkdown text={h.note}` (`NotesTab.tsx:211`); ghi chú có thể là câu trả lời Explain đã lưu, tức chữ không tin cậy, nên kiểm bằng mắt rằng hợp đồng an toàn của phase 3 vẫn đúng ở đây.

### Test

10. Test Message Scroller dưới happy-dom: dùng polyfill đã thêm ở phase 2; nếu không đủ (ví dụ `IntersectionObserver`), thêm vào `src/test/setup.ts`, **không** mock chính Message Scroller.
11. Commit tách: `refactor(app): dựng lại tab chat bằng message scroller`, `refactor(app): dựng lại tab ghi chú bằng shadcn`.

## Kiểm chứng

`npm test` (nhất là `reading-tabs.test.tsx`), `npm run build`; trong app: gửi một câu hỏi (dùng chế độ giả của test nếu có; tránh gọi mô hình thật), cuộn lên khi câu trả lời chạy ra rồi xác nhận không bị kéo xuống, nút "Cuộn xuống" hiện; gõ tiếng Việt có dấu và nhấn Enter giữa chừng.

## Rủi ro và hoàn tác

- `@shadcn/react` ở bản 0.x có thể đổi API: ghim bản cụ thể trong lockfile, ghi vào báo cáo.
- Message Scroller đo kích thước: nếu không chạy trong happy-dom thì cần polyfill hoặc test bằng trình duyệt thật (ghi vào "chưa kiểm chứng").
- Hoàn tác bằng `git revert`.

## Todo

- [x] Chat: Message Scroller, Bubble, InputGroup
- [x] Giữ IME, Stop, Sao chép, trích dẫn
- [x] Ghi chú: danh sách, sửa (RHF), xóa, xuất (RHF)
- [x] Chat: form RHF, `handleSubmit`, giữ IME
- [x] Test qua

## Tiêu chí hoàn thành

Không còn vòng cuộn thủ công trong Chat; `reading-tabs.test.tsx` qua; cuộn lên khi đang chạy ra không bị kéo xuống.
