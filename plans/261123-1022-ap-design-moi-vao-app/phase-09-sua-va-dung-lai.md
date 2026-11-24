---
phase: 9
title: "Sửa bản dịch và dựng lại"
status: completed
priority: P1
effort: "9h"
dependencies: [3, 4, 8]
---

# Phase 9: Sửa bản dịch và dựng lại

## Mục tiêu

Hộp thoại Sửa bản dịch, Xem lại trước khi dựng lại, và Các chỗ lượt soát đã sửa theo prototype.

## File

- Xóa: `app/src/ui/EditParagraph.tsx`, `ui/ChangesBar.tsx`, `ui/edit-paragraph.test.tsx` (các ca chuyển theo `test-map.md`, gồm `describePending` ở dòng 275-330).
- Chuyển không đổi logic: `ui/token-editor.tsx`, `ui/token-editor-test-utils.ts`, `ui/token-editor.test.tsx` → `app/src/dialogs/`.
- Tạo: `app/src/dialogs/edit-paragraph-dialog.tsx`, `rebuild-preview-dialog.tsx`, `review-changes-dialog.tsx`.
- Sửa: `shell/status-button.tsx`: "Dựng lại · N" mở hộp xem trước thay vì gọi thẳng `rebuild()`.

## Yêu cầu

1. **Sửa bản dịch** (`dialog` rộng): bên trái đoạn gốc chỉ đọc (`font-serif`), bên phải ô CodeMirror có chip thẻ (`token-editor`) kèm hàng nút chèn lại thẻ đã bị xóa (giữ chức năng hiện có). Dưới ô: lời nhắc giữ số và ký hiệu; kiểm số ngay khi gõ theo cùng luật `override_rejected` của lõi, lỗi hiện cạnh ô. Lý do nếu lần trước bị từ chối; cảnh báo khi đoạn giống hệt xuất hiện ở N chỗ khác. "Về bản máy dịch" và "Lưu và dựng lại" giữ hành vi hiện tại. Lưu xong hiện toast "Đã lưu chỗ sửa. Dựng lại để áp vào file PDF" có "Xem và dựng lại".
2. **Xem lại trước khi dựng lại** (`dialog` rộng): danh sách đoạn và thuật ngữ đã sửa (thêm, đổi, quay về), mỗi mục "cũ → mới" (cũ gạch ngang), ô chọn. Nút chân đổi nhãn theo lựa chọn ("Dựng lại N mục" / "Hủy mọi chỗ sửa"). Bỏ chọn rồi bấm thì hủy chỗ sửa đó (toast Hoàn tác, khóa Hoàn tác khi job dựng lại đã bắt đầu). Chân ghi số đoạn sẽ dịch lại (đếm từ bản đồ đoạn: đoạn có chỗ sửa và đoạn chứa thuật ngữ đã đổi) và ước tính tiền, thời gian từ `estimate.ts` theo số chữ của các đoạn đó. Dựng lại xong hiện toast tóm tắt từ `proxy_stats`.
3. **Các chỗ lượt soát đã sửa** (`dialog` rộng, mở từ tab Bản dịch): dữ liệu từ `load_review` (chỉ lần chạy còn hiệu lực, mỗi đoạn dòng mới nhất), nối với bản đồ đoạn qua `source_key`; lọc theo trang (`toggle-group`); mỗi mục "Trang N · đoạn", bản nháp gạch ngang, bản sau khi soát, lý do khi dòng có `reason` (ví dụ "giữ nguyên văn tài liệu tham khảo" ở `review.py:255`), "Tới đoạn". Dòng không nối được vào "Không rõ trang". Ghi chú dưới tiêu đề: đoạn lấy từ bộ nhớ đệm không qua lượt soát lần này nên không có trong danh sách.

## Test

Theo `test-map.md`: khóa khi lõi đang chạy, lưu, về bản máy dịch, đoạn bị từ chối, `describePending`. Kiểm số: thiếu số, thừa số, số trong thẻ (`state/fixtures/override-guard-cases.json`). Xem trước: bỏ chọn hủy đúng chỗ sửa, nhãn nút đổi (`pending-changes-cases.json`). Nối `load_review` với bản đồ đoạn, dòng có `reason`.

## Nghiệm thu

Trên app thật: sửa một đoạn và một thuật ngữ, mở xem trước, bỏ chọn một mục, dựng lại; mở Các chỗ lượt soát đã sửa của bài dịch ở phase 2.
