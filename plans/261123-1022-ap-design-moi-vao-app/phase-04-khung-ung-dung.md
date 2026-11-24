---
phase: 4
title: "Khung ứng dụng"
status: completed
priority: P1
effort: "14h"
dependencies: [1, 3]
---

# Phase 4: Khung ứng dụng

## Mục tiêu

Dựng khung mới theo prototype: thanh tiêu đề ba cụm, nút trạng thái, toast, thanh trang nổi tự ẩn, chế độ Tập trung, chia khung kéo được, phím tắt và bảng tra, điểm ngắt co giãn, kéo thả. Xóa dải banner và thanh công cụ cũ mà không làm mất hành vi hay test nào.

## Cấu trúc thư mục mới

```
app/src/
  shell/        app-shell.tsx, title-bar.tsx, status-button.tsx, page-bar.tsx, shortcuts.ts, shortcuts-dialog.tsx, log-dialog.tsx
  reader/       (phase 4 chuyển panes; phase 6, 7, 8 thêm)
  library/      (phase 5)
  dialogs/      (phase 9, 10)
  stats/        (phase 11)
  onboarding/   (phase 12)
```

Trạng thái Tập trung và điểm ngắt nằm ngay trong `app-shell.tsx` (không tách file riêng cho vài giá trị).

## Luật xóa file cũ (áp cho phase 4–12)

- Chuyển logic ra trước, xóa sau. Mỗi phase chỉ xóa component cùng test của chính nó; không xóa test của component còn sống tới phase sau.
- Phase 4 lập bảng `plans/261123-1022-ap-design-moi-vao-app/reports/test-map.md`: mọi ca `it(` trong `app/src/ui/*.test.tsx` → ca mới thay thế (phase, file). Mỗi phase cập nhật bảng; phase 13 kiểm không còn ca nào bị bỏ mà không có lý do.

## File

- Chuyển không đổi logic: `ui/shortcuts.ts` → `shell/shortcuts.ts` (giữ `shortcutFor`, sửa import ở `pdf/reader-logic.test.ts:4`, `state/settings.test.ts:7`, `App.tsx:22`); `ui/use-reader.ts`, `ui/Panes.tsx` → `reader/`; `ui/safe-markdown.tsx` và hai test → `reader/`.
- Xóa (kèm test của riêng chúng): `ui/Toolbar.tsx`, `ui/Notices.tsx`, `ui/ProgressBar.tsx`, `ui/LogPanel.tsx`, `ui/info-bar.test.tsx`. `ui/ChangesBar.tsx` **chưa xóa** (test `edit-paragraph.test.tsx:7` còn dùng; phase 9 xóa); phase 4 chỉ gỡ nó khỏi `App.tsx`.
- Tạo: các file trong `shell/`.
- Sửa: `app/src/App.tsx` thành lớp mỏng chọn màn (Thư viện, Trình đọc, Thống kê, Màn chào), gắn `ThemeProvider` và `Toaster`.

## Yêu cầu

1. **Thanh tiêu đề** cao 64px. Trái: về Thư viện, bật tắt thanh bên (⌘\\), tên bài hai dòng tự rút gọn (dòng phụ ẩn ở ≤1180px, cả tên ẩn ở ≤900px). Giữa: `toggle-group` Song song / Song ngữ (khóa khi chưa có bản dịch). Phải: nút trạng thái, Tập trung (ẩn ở ≤560px), Dịch (chỉ icon ở ≤760px; nhãn "Dịch" / "Dịch thêm" / "Dịch lại" theo trạng thái bản dịch; khóa khi đang dịch bài này), Cài đặt. Ở Thư viện: thương hiệu, Mở PDF (chỉ icon ở ≤560px), Cài đặt.
2. **Nút trạng thái**, thứ tự ưu tiên: đang dịch hoặc dựng lại bài này (thanh tiến độ nhỏ có phần trăm, bấm để xem chi tiết và Dừng) > dựng lại đã xếp hàng > "N chỗ sửa bị từ chối" (nhảy tới đoạn đầu) > "Dựng lại · N". Cho tới khi phase 9 có hộp xem trước, "Dựng lại · N" gọi thẳng `rebuild()` để chỗ sửa thuật ngữ vẫn dựng lại được. Ở ≤760px chỉ còn icon và số.
3. **Thông báo**: `ErrorBanner`, `NoticeBanner`, `BookRevWarning`, `CoreMissing` thành toast qua `state/toasts.ts`; toast lỗi không tự tắt. `CoreMissing` có "Mở Cài đặt". Lỗi có nhật ký lõi kèm "Xem nhật ký": hộp thoại hiện đuôi log, cập nhật trực tiếp khi job đang chạy, có "Mở trong Finder" (giữ chức năng của `LogPanel`). `InfoBar` (token, nguồn đoạn, thời gian OCR, câu "số tiền là ước tính") **không** thành toast: chuyển vào tab Bản dịch (phase 7). `ParmapHint` chuyển thành nút trạng thái hoặc toast ở phase 6.
4. **Thanh trang** nổi ở đáy vùng đọc, nền đặc: cuộn đồng bộ, trang trước/sau, ô số trang, zoom −/%/+ (cụm zoom ẩn ở ≤1024px), bấm % để vừa khung; zoom giữ trang đang đọc. Ẩn khi đang cuộn, hiện lại sau khoảng 1 giây ngừng cuộn, khi rê chuột xuống đáy, và không ẩn khi focus đang ở trong thanh.
5. **Tập trung**: phím F hoặc nút; ẩn thanh tiêu đề và thanh bên; nút "Thoát chế độ tập trung · Esc".
6. **Chia khung** (`resizable`): `defaultSize` 50% mỗi bên (hiện `Panes.tsx` đặt 100/0, bấm đúp sẽ về đúng giá trị này), `minSize` 25%, `maxSize` 75%. Bấm đúp về 50% (có sẵn trong `react-resizable-panels` 4.24, về `defaultSize`), mũi tên đổi 5%, Home/End tới biên, Enter về 50%, `aria-valuetext` "Bản gốc N%". Mỗi khung vừa theo bề rộng của nó bằng `ResizeObserver`. Ở ≤760px chỉ một khung: nút Gốc/Dịch trên thanh tiêu đề, vuốt (cả trackpad), giữ vị trí khi chuyển khung, gợi ý vuốt chỉ hiện lần đầu, nhảy tới đoạn bên kia thì tự chuyển khung.
7. **Phím tắt**: ← → Space ⇧Space PageUp PageDown lật trang, F, ⌘\\, ⌘O, ⌘F, ⌘G, ⌘,, ⌘/ hoặc ? mở bảng tra (`dialog` + `kbd`). Phím không có ⌘ bị bỏ qua khi `e.isComposing`, khi có Alt, khi focus ở ô nhập, `textarea`, `contenteditable` (CodeMirror) hoặc trong `ESC_OWNERS`, khi có hộp thoại mở, và khi focus ở cột tab hay vạch chia (ở đó mũi tên thuộc về component).
8. **Điểm ngắt** 1180/1024/900/760/560 px và cao ≤720 px như bảng mục 8 của báo cáo design, viết bằng tiền tố Tailwind.
9. **Kéo thả và Mở PDF** (anh chốt): thả hoặc chọn một file thì mở nó; nhiều file thì chỉ thêm vào Thư viện ở trạng thái Chưa dịch. Lớp phủ ghi "Thả PDF để thêm vào Thư viện". Không đường nào bắt đầu dịch mà không qua hộp thoại Dịch (phase 10).
10. Mọi phần tử nổi mới (thanh trang, thanh tiêu đề, toast) mang lớp `pt-ui`.

## Test

- Thanh trang: ẩn và hiện theo thời gian (fake timers), không ẩn khi có focus bên trong.
- Phím: F, Esc, ⌘/ đổi đúng trạng thái; gõ "f", Space, mũi tên trong textarea, trong ô CodeMirror và khi đang soạn chữ (Telex) không đổi trạng thái; Esc vẫn tới bộ nghe toàn cục khi thanh nổi mở (hành vi của commit `d4b0cfe`).
- Vạch chia: mũi tên 5%, bấm đúp và Enter về 50%, giới hạn 25–75.
- Nút trạng thái: đủ bốn dạng theo thứ tự ưu tiên.
- Thả nhiều file không gọi `enqueue`.
- `pointerup` trên thanh trang không gọi `readSelection`.

## Nghiệm thu

- `npm test`, `npm run build` qua; các file liệt kê ở mục Xóa không còn; `test-map.md` có đủ ca của các file đã xóa.
- Mở app thật ở 1400 và 420 px: không thanh nào tràn, không dải banner nào đẩy vùng đọc.
