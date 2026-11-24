---
phase: 6
title: "Trình đọc"
status: completed
priority: P1
effort: "10h"
dependencies: [3, 4]
---

# Phase 6: Trình đọc

## Mục tiêu

Vùng đọc hai khung theo prototype: đầu khung, trạng thái khung bản dịch, trang tải dần, nhớ chỗ đọc, đoạn bị từ chối và đoạn đã sửa hiện trên trang, mục lục tự tạo, và băng "chưa dịch" của chế độ dịch dần.

## File

- Sửa: `app/src/reader/panes.tsx`, `app/src/pdf/viewer.ts`, `app/src/pdf/overlay.ts`, `app/src/pdf/outline.ts`, `app/src/pdf/parmap.ts` (đọc `layout_label`), `app/src/pdf/pdf-layer.css`.
- Tạo: `app/src/reader/pane-head.tsx`, `reader/translated-pane-state.tsx`, `reader/resume-reading.ts`, `reader/rejected-card.tsx`.

## Yêu cầu

1. **Đầu khung**: `badge` EN "Bản gốc" và VI "Bản dịch", tên file bên gốc, "model · ngày dịch" bên bản dịch. Ở ≤760px thay bằng gợi ý vuốt và chấm.
2. **Khung bản dịch khi chưa có bản dịch** (hiện app thu khung về 0): chưa dịch thì thẻ `empty` "Chưa có bản dịch" kèm nút Dịch… (mở hộp thoại); đang dịch thì tiến độ 3 bước rút gọn; đang chờ thì "Thứ N trong hàng đợi"; lỗi thì thẻ lỗi như phase 5. Khi chưa có bản dịch, Song ngữ và Cuộn đồng bộ bị khóa.
3. **Trang tải dần**: khung chờ đúng tỉ lệ giấy có hiệu ứng lấp lánh, rồi trang hiện dần; tắt khi giảm chuyển động. Khung chờ do `viewer.ts` tạo ngoài React nên dùng lớp trong `pdf-layer.css`, có comment lý do.
4. **Nhớ chỗ đọc**: mở bài có `last_page` thì mở thẳng ở trang đó (`openLeft(bytes, page)` đã hỗ trợ) và hiện toast "Tiếp tục ở trang X, chỗ bạn đọc lần trước" có "Về trang đầu". Đổi trang gọi `set_last_page` (debounce ở phase 3).
5. **Liên kết đoạn khi rê chuột**: giữ tính năng hiện có, màu `link-pair`. Nhảy tới một đoạn (từ mục lục, tìm, ghi chú, danh sách cần kiểm tra) thì đoạn đó nháy sáng một lần.
6. **Đoạn bị từ chối**: gạch dưới lượn sóng màu nguy hiểm và nhãn "Bị từ chối" trên đoạn ở khung bản dịch. Bấm vào mở thẻ (`popover`, ≤560px là `drawer`, có `pt-ui`) gồm lý do, bản anh đã sửa, "Sửa lại" (mở hộp thoại sửa) và "Bỏ chỗ sửa" (toast Hoàn tác; Hoàn tác bị khóa khi job dựng lại đã bắt đầu).
7. **Đoạn đã sửa mà chưa dựng lại**: gạch đứt dưới đoạn.
8. **Mục lục tự tạo** (PDF không có outline): trang đã dịch dùng các đoạn `layout_label: "title"` trong `paragraphs.json` (phase 2), có đủ mục con; trang chưa dịch dùng dò cỡ chữ trên lớp chữ PDF.js, chỉ cấp 1 và bỏ chữ xoay dọc. Đánh dấu "tự tạo". **Không** dùng mục lục tự tạo cho danh sách chương của chế độ dịch dần (`pdf/chapters.ts` giữ nguyên nguồn hiện tại), để `Chapter.id` không đổi theo ngưỡng dò.
9. **Băng "chưa dịch"** (app có, design chưa vẽ): khung bản dịch ở trang chưa dịch hiện thẻ giữa trang kiểu `empty`: tên chương, "Chương này chưa dịch", "Dịch chương này" mở hộp thoại Dịch đã chọn sẵn chương, hoặc "Đang chờ dịch". Băng do `overlay.ts` tạo nên giữ lớp `pt-ui` như `overlay.ts:328`.
10. **Bản đồ đoạn hỏng** (`result.paragraph_map_error`): bản dịch vẫn đọc được; nút trạng thái có mục "Làm sáng chéo đang tắt" kèm lý do (thay `ParmapHint`).
11. **Lệch bản dịch theo chương** (`BookRevWarning`): toast có "Dịch lại…" mở hộp thoại Dịch, không chạy thẳng.
12. **Song ngữ một cột**: giữ, dùng đầu khung VI.

## Test

- `outline.ts`: dựng từ `layout_label` (fixture `paragraphs.json` nhỏ có nhãn), dò cỡ chữ bỏ chữ xoay dọc, trường hợp có outline sẵn (`optimization-toc.json`).
- Nhớ chỗ đọc: mở bài có `last_page` thì mở đúng trang và hiện toast.
- Khung bản dịch: đủ bốn trạng thái ở yêu cầu 2.
- Thẻ bị từ chối: Bỏ chỗ sửa gọi `overrides.restore`, Hoàn tác đặt lại, Hoàn tác bị khóa khi đang dựng lại.

## Nghiệm thu

- Dùng bài dịch thật ở phase 2 (đúng định dạng mới; không dùng `samples/cost-runs/final-bert` vì thiếu `paragraphs.json` và `translations.json`): thấy khung chờ, liên kết đoạn, mục lục tự tạo, đoạn bị từ chối (tạo một chỗ sửa thiếu số rồi dựng lại).
- Đặt cạnh prototype ở 1400 và 760 px.
