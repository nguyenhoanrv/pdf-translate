---
title: "Phase 6: Thanh bên"
status: done
priority: P2
effort: 4h
dependencies: [4]
---

# Phase 6: Thanh bên

## Mục tiêu

Dựng lại khung thanh bên và ba tab Mục lục, Tìm kiếm, Thuật ngữ. Hai tab Ghi chú và Chat nằm ở phase 7 nhưng dùng chung khung này.

## Tài liệu đã đọc (Context7)

- **Tabs (Base UI):** component điều khiển được bằng `value` và `onValueChange`; mỗi tab có `TabsTrigger` và `TabsContent`. Dùng điều khiển được để giữ `sidebar.tab` trong store (`dispatch({ type: "set_sidebar", tab })`).
- **Table, Input, Button, ScrollArea:** bản CLI sinh.

## File

- Sửa: [Sidebar.tsx](../../app/src/ui/Sidebar.tsx) (OutlineTab, SearchTab, GlossaryTab và khung ngoài), `ui/library-glossary-export.test.tsx` (các ca `GlossaryTab`; sửa theo các ngoại lệ của quy tắc 1, ghi vào `reports/test-changes.md`).
- Không đổi: `pdf/outline.ts`, `pdf/search.ts`, `state/edits.ts`.

## Các bước

1. Đọc nốt `Sidebar.tsx` (phần GlossaryTab chưa đọc) và các test đang dùng nó.
2. Khung: `aside` rộng cố định bằng tiện ích Tailwind, `aria-label="Thanh bên"` giữ nguyên; năm tab → `Tabs` với `value={sidebar.tab}`. Chỉ hiển thị nội dung tab đang chọn (như hiện nay) để các tab nặng không chạy ngầm.
3. **Mục lục:** cây lồng nhau bằng `ul` lồng; mỗi mục là `Button variant="ghost"`; mục đang đọc có trạng thái nhấn (`aria-current`). Giữ `role="tree"` và `role="treeitem"` nếu test cần.
4. **Tìm kiếm (form RHF):** `useForm({ defaultValues: { query } })`, `Controller` + `Input` (giữ `ref` để focus theo `searchFocus`: dùng `field.ref`); Enter gọi `handleSubmit` rồi `find` nếu chữ đổi hoặc `next`; Shift+Enter gọi `prev` (đọc `e.shiftKey` trong `onKeyDown`); Esc `reset` và `reader.search.clear()`; chọn khung tìm (gốc hoặc dịch) bằng `RadioGroup` qua `Controller`; hiển thị số kết quả bằng chữ nhỏ; nút trước/sau bằng `Button` icon.
5. **Thuật ngữ (form RHF):** bảng → `Table`; ô lọc là form RHF với `useWatch`; **form thêm thuật ngữ** (`Sidebar.tsx` khoảng dòng 313–324: hai ô nguồn và đích) dùng `useForm` + schema Zod (cả hai ô không rỗng sau `pyStrip`, dùng hàm sẵn có), `handleSubmit` thêm thuật ngữ rồi `reset`, lỗi bằng `FieldError`; ô sửa tại chỗ (khoảng dòng 264) cũng là form RHF; nút nhập CSV (dùng `readTextFile` và `parseGlossary` từ phase 3), xóa, xuất. Đọc `Sidebar.tsx` dòng 120–330 và liệt kê hết ô nhập (dòng 127, 145, 223, 264, 313–324) trước khi sửa.
6. Nút icon dùng lucide (`ChevronUp`, `ChevronDown`, `Search`, `Trash2`).
7. Commit: `refactor(app): dựng lại thanh bên bằng shadcn`.

## Kiểm chứng

`npm test`, `npm run build`; chạy app: mở mục lục có nhiều cấp, tìm một từ trong khung gốc và khung dịch (chú ý dấu tiếng Việt), nhập một file CSV thuật ngữ nhỏ.

## Rủi ro và hoàn tác

`Tabs` điều khiển được có thể mount nội dung các tab cùng lúc; kiểm bằng cách đếm tab đang mount. Hoàn tác bằng `git revert`.

## Todo

- [ ] Khung và Tabs
- [ ] Mục lục
- [ ] Tìm kiếm (RHF)
- [ ] Thuật ngữ (lọc, thêm, sửa bằng RHF)
- [ ] Test qua

## Tiêu chí hoàn thành

Ba tab dùng component shadcn, hành vi giữ nguyên.
