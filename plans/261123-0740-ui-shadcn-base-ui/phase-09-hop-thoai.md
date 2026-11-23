---
title: "Phase 9: Hộp thoại"
status: done
priority: P2
effort: 6h
dependencies: [4, 8]
---

# Phase 9: Hộp thoại

## Mục tiêu

Dựng lại ba hộp thoại: Cài đặt, Tùy chọn dịch, Sửa đoạn dịch. Hai cái đầu hiện dùng thẻ `<dialog>` gốc với `showModal()`; cái thứ ba dùng lớp nền tự dựng. Đồng thời sửa các chỗ khác đang dựa vào thẻ `<dialog>` gốc.

## Tài liệu đã đọc (Context7)

- **shadcn Dialog (Base UI):** `Dialog` điều khiển bằng `open` và `onOpenChange`; `DialogContent` > `DialogHeader` (`DialogTitle`, `DialogDescription`) và `DialogFooter`; `showCloseButton={false}` ẩn nút đóng; `DialogClose` nhận `render={<Button />}`.
- **Field:** `FieldSet` > `FieldGroup` > `Field` > `FieldLabel` + control + `FieldDescription`.

## File

- Sửa: [SettingsDialog.tsx](../../app/src/ui/SettingsDialog.tsx), [TranslateOptions.tsx](../../app/src/ui/TranslateOptions.tsx), [EditParagraph.tsx](../../app/src/ui/EditParagraph.tsx), [use-reading.ts](../../app/src/ui/use-reading.ts) (dòng 101), `components/ui/dialog.tsx` (gắn `pt-ui` cho Overlay), `ui/translate-options.test.tsx`, `ui/edit-paragraph.test.tsx`.
- Không đổi: `state/settings.ts` (ngoài phase 3), `ui/use-book-plan.ts`, `translate/estimate.ts`.

## Các bước

1. **SettingsDialog (form RHF áp dụng ngay):** thay `<dialog ref>` và `showModal()` bằng `Dialog open={open} onOpenChange={(o) => !o && onClose()}`. Form: `useForm({ values: { model: settings.model, review: !settings.noReview }, resolver: zodResolver(settingsSchema.pick({ model: true }).extend({ review: z.boolean() })) })`; `FieldGroup` cho model (`Controller` + `Input`), công tắc soát lại (`Controller` + **`Checkbox`**, không cài `switch`; ánh xạ `review` ngược lại thành `noReview` khi gọi `onChange`); thông báo `role="status"`. **Mỗi trường bọc `field.onChange` để gọi ngay `onChange(patch)` của store** (không dùng `subscribe`, tránh lặp vòng với `values`); file env và lõi dịch vẫn là chữ chỉ đọc kèm nút chọn. "Lõi dịch" `<details>` → `Collapsible`. **Giữ hiệu ứng "mở lại thì kiểm file"**: `useEffect` gọi `onRecheckEnv()` khi `open` đổi sang `true`. Nút "Xong" dùng `DialogClose`.
2. **TranslateOptions (form RHF):** `useForm({ values: { pages: settings.pages, chapters: [...chosen], ignoreCache: settings.ignoreCache } })`; `pages`: `Controller` + `Input` (giữ `placeholder`), kiểm bằng `superRefine` dùng đúng hàm phân tích trang hiện có (`pdf/page-set`, nơi tính `typed.error` hôm nay), áp ngay vào store qua bọc `field.onChange`; `chapters`: nhóm `Checkbox` theo mẫu mảng của shadcn (`checked={field.value.includes(id)}`, `onCheckedChange` thêm/bớt id; chương `status === "done"` luôn bị chọn và `disabled`); `ignoreCache`: `Checkbox` trong `Collapsible` "Dịch lại". `handleSubmit` thay cho `onSubmit` hiện tại (nút "Dịch" `type="submit"`, điều kiện `disabled` giữ nguyên: `blocker !== null`, lỗi trang, `!wholeBook && n === 0`); nút Hủy giữ `type="button"`. Khối ước tính giữ `role="status"`. Test `translate-options.test.tsx:57,138` đọc `(el as HTMLInputElement).checked` và `.disabled`: Base UI Checkbox không phải `<input>`, nên đổi sang `aria-checked` và `aria-disabled` (quy tắc 1, ngoại lệ d), cùng trạng thái được kiểm; các ca gửi phải `await`.
3. **EditParagraph (form RHF):** `useForm({ defaultValues: { text } })`, `Controller` + `Textarea autoFocus` (lấy ref bằng `field.ref` để chèn placeholder đúng chỗ con trỏ: dùng `setValue("text", ..., { shouldDirty: true })` rồi đặt lại vùng chọn của textarea). Các kiểm tra hiện có của đoạn (placeholder bị xóa hay thừa, lỗi do khóa) chuyển thành `superRefine` hoặc lỗi `root` của form; đọc `EditParagraph.tsx` trước khi viết và giữ nguyên thông điệp. Hộp thoại modal: `Dialog`; **giữ Esc đóng, danh sách placeholder (nút chèn lại, `disabled` khi bị khóa), xem trước, thông báo `role="alert"/"status"/"note"`, và các nút "Lưu và dựng lại", "Khôi phục bản máy dịch", "Hủy"** (test dùng đúng các tên này). **Bấm ra ngoài vẫn đóng** như hiện nay (`outside-press`). `handleSubmit` gọi `onSave`; lý do trả về hiện bằng `FieldError`.
4. **`pt-ui` (quy tắc 2):** gắn cho **`DialogContent` và `DialogOverlay`/Backdrop** (hiện lớp nền tự dựng mang `pt-ui`, `EditParagraph.tsx:89`). Nếu chỉ gắn `DialogContent`, `pointerup` trên Backdrop khi bấm để đóng hộp làm `readSelection()` chạy và xóa hoặc đổi vùng chọn. Thêm test cho `EditParagraph`: bấm Backdrop thì đóng và không phát `onSelect`.
5. **`use-reading.ts:101`:** bộ lọc Esc bỏ qua khi `t.closest("input, textarea, select, dialog, [contenteditable='true']")`. Sau phase này không còn `<dialog>` gốc nên Esc trong Cài đặt (focus ở nút hay Checkbox) sẽ vừa đóng hộp thoại vừa xóa vùng chọn (`setSelection(null)`). Đổi selector thành `"input, textarea, select, dialog, [role='dialog'], [contenteditable='true']"` và thêm một test: Esc khi focus nằm trong `role="dialog"` không gọi `setSelection(null)`.
6. **Focus:** đóng hộp thoại trả focus về đúng chỗ (Base UI làm sẵn); kiểm với Cmd+, rồi Esc.
7. Sửa test chỉ theo các ngoại lệ của quy tắc 1; Dialog mở trong portal nên truy vấn qua `screen`, không qua `container`. Ghi vào `reports/test-changes.md`.
8. Commit tách: `refactor(app): hộp thoại cài đặt bằng shadcn dialog`, `refactor(app): hộp thoại tùy chọn dịch`, `refactor(app): hộp thoại sửa đoạn`, `fix(app): bộ lọc esc nhận role dialog`.

## Kiểm chứng

`npm test`, `npm run build`; trong app: Cmd+, mở Cài đặt, đổi model, chọn file env, nhấn Esc **khi đang bôi đen** (vùng chọn không mất); mở Tùy chọn dịch với tài liệu nhiều chương (không bấm Dịch để khỏi tốn tiền); mở Sửa đoạn từ toolbar, xóa một placeholder và chèn lại, bấm nền để đóng, nhấn Esc.

## Rủi ro và hoàn tác

- Dialog modal của Base UI khóa cuộn và chặn chuột ngoài; hộp Sửa đoạn vẫn phải đóng được bằng bấm ra ngoài.
- Hoàn tác bằng `git revert` từng commit.

## Todo

- [x] SettingsDialog (RHF áp dụng ngay)
- [x] TranslateOptions (RHF, test `aria-checked`)
- [x] EditParagraph (RHF, Backdrop `pt-ui`, test bấm nền)
- [x] `use-reading.ts:101` nhận `[role='dialog']`, có test
- [x] Test qua

## Tiêu chí hoàn thành

Không còn thẻ `<dialog>` gốc và lớp nền tự dựng; ba hộp thoại giữ nguyên hành vi; Esc trong hộp thoại không xóa vùng chọn.
