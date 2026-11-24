---
phase: 8
title: "Thanh nổi và highlight"
status: completed
priority: P1
effort: "9h"
dependencies: [3, 4, 6]
---

# Phase 8: Thanh nổi và highlight

## Mục tiêu

Một thanh nổi cho bôi chọn và bấm đoạn, highlight 4 màu, thẻ Ghi chú và thẻ Giải thích theo prototype.

## File

- Xóa: `app/src/ui/SelectionToolbar.tsx`, `ui/ClickToolbar.tsx`, `ui/NoteComposer.tsx`, `ui/ExplainCard.tsx`, `ui/floating.tsx`, và test `note-composer.test.tsx`, `explain-card.test.tsx`, `reading-tabs.test.tsx` (phần còn lại), `pt-ui.test.tsx` (ý của nó đã chuyển sang test phase 1 và 4).
- Chuyển: `ui/use-reading.ts` → `app/src/reader/use-reading.ts`, gộp luồng bôi chọn và bấm đoạn; sửa import trong `ui/token-editor.test.tsx:8` (file này chuyển ở phase 9).
- Tạo trong `app/src/reader/floating/`: `selection-bar.tsx`, `note-card.tsx`, `explain-card.tsx`, `anchor.ts` (vị trí neo tính theo mép dưới thanh tiêu đề).
- Sửa: `app/src/pdf/overlay.ts`, `pdf-layer.css`: vẽ highlight theo 4 màu.

## Yêu cầu

1. **Thanh bôi chọn** (`popover` neo ảo, `pt-ui`): 4 ô màu highlight (vàng ý chính, xanh dương cần xem lại, đỏ dịch sai, xanh lá ghi nhớ), Ghi chú, Giải thích, Hỏi, Sửa bản dịch (chỉ bên bản dịch). Nút bị khóa có tooltip lý do (đang dịch, `overrides.json` hỏng, vùng chọn vắt qua nhiều đoạn). Phím H (màu dùng gần nhất), N, E sau khi bôi chọn, theo luật chặn phím ở phase 4. Highlight xong hiện toast "Đã highlight" có "Thêm ghi chú". Ở 420px tự xuống dòng.
2. **Bấm vào một đoạn bên bản dịch** (không bôi chọn): thanh nổi có Sửa bản dịch với mọi đoạn (anh chốt, giữ hành vi hiện tại). **Bấm vào highlight** mở thẻ ghi chú: đổi màu (`toggle-group` có nhãn ý nghĩa), ô ghi chú, Sao chép, Giải thích, Hỏi, Sửa bản dịch, "Mở trong tab Ghi chú" (thay nút Danh sách của `ClickToolbar`), "Bỏ highlight" (toast Hoàn tác).
3. **Highlight 4 màu**: đổi màu cập nhật ngay trên trang và trong tab Ghi chú; màu vẽ lấy từ token phase 1.
4. **Giải thích**: thẻ stream câu trả lời, trích đoạn (đoạn dài có "Xem thêm/Thu gọn"), dòng model và chi phí lần hỏi, Stop khi đang trả lời, báo lỗi khi trợ lý không chạy, Sao chép, "Hỏi tiếp" sang tab Hỏi AI kèm ngữ cảnh, "Lưu thành ghi chú" (lỗi thì "Thử lưu lại"; xong thì toast có "Xem"). Sửa lỗi mất phần đầu khi trả lời xong bằng `focus({ preventScroll: true })` và tính lại vị trí.
5. **Đóng thẻ** (anh chốt): Esc đóng thẻ Giải thích và thẻ Ghi chú; bấm ra ngoài **không** đóng, để không mất câu trả lời đang stream hay chữ đang gõ. Esc vẫn tới bộ nghe toàn cục như hiện nay.
6. Ở ≤560px thẻ Giải thích, Ghi chú trượt lên từ đáy (`drawer`, có `pt-ui`).

## Test

Theo `test-map.md`: Esc đóng, giữ hướng mở cố định, lưu ghi chú, Explain stream và hủy (`test/fake-assist.ts`), các ca `SelectionToolbar`/`ClickToolbar` của `reading-tabs.test.tsx:36-137`. Thêm: bấm ra ngoài không đóng thẻ; đổi màu lưu đúng `color`; H dùng màu gần nhất; Bỏ highlight và Hoàn tác; bấm nút Highlight không phát lại `onSelect`.

## Nghiệm thu

Trên app thật: bôi chọn ở hai khung, tạo highlight 4 màu, Giải thích một đoạn rồi lưu thành ghi chú, bấm một đoạn thường bên bản dịch thấy Sửa bản dịch.
