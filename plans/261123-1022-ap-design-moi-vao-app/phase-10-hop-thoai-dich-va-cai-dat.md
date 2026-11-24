---
phase: 10
title: "Hộp thoại Dịch và Cài đặt"
status: completed
priority: P1
effort: "9h"
dependencies: [3, 4]
---

# Phase 10: Hộp thoại Dịch và Cài đặt

## Mục tiêu

Hộp thoại Dịch là cửa duy nhất để bắt đầu một lần dịch tốn tiền: có ước tính trước khi bấm, chọn chương, và dạng gộp cho nhiều file. Cài đặt theo prototype.

## File

- Xóa: `app/src/ui/TranslateOptions.tsx`, `ui/SettingsDialog.tsx`, `ui/translate-options.test.tsx`.
- Chuyển: `ui/use-book-plan.ts` → `app/src/dialogs/`.
- Tạo: `app/src/dialogs/translate-dialog.tsx`, `settings-dialog.tsx`.
- Sửa: `app/src/translate/estimate.test.ts` theo `estimate.ts` mới (phase 3).

## Yêu cầu

1. **Một cửa**: mọi lần bắt đầu dịch, dịch thêm hay dịch lại (nút Dịch, menu thẻ tài liệu, khung bản dịch trống, băng "chưa dịch", toast lệch bản dịch, nhiều file từ Thư viện) đều mở hộp thoại này. Ngoại lệ duy nhất là "Thử lại" sau lỗi, vì người dùng đã đồng ý lựa chọn đó và lõi không trả tiền lại phần đã xong.
2. **Ba ô số liệu** (`card` nhỏ, số `font-mono`): số trang sẽ dịch, thời gian ước tính, chi phí ước tính, từ `estimate.ts`; cập nhật khi gõ trang, chọn chương, bật tắt lượt soát. Khi `rough` thì ghi "ước tính thô, đo từ một bài với model mặc định". Ở ≤900px xếp 2×2.
3. **Nhiều file** (chọn nhiều bài trong Thư viện rồi Dịch): một hộp gộp liệt kê từng bài kèm ước tính và tổng.
4. Ô trang: kiểm khi rời ô; lỗi nói rõ lý do và cách sửa ("Trang 40 vượt quá 26 trang của tài liệu", "Dùng dấu phẩy hoặc gạch ngang, ví dụ 1-3, 7"). Để trống là cả tài liệu.
5. **Chương** (app có, design chưa vẽ): danh sách chương có ô chọn, chương đã dịch hiện "Đã dịch" và khóa, chương trong hàng đợi ghi "Trong hàng đợi"; gõ trang tay cộng thêm. Khi bài đã có bản dịch một phần, tách rõ "Dịch thêm" với "Dịch lại cả bản".
6. Hai `switch`: Soát lại bản dịch (mặc định lấy từ settings, đổi ở đây không ghi vào settings), Dịch lại từ đầu. Dòng model đang dùng có "Đổi model" mở Cài đặt rồi quay lại. Bài khác đang dịch thì `alert` "sẽ vào hàng đợi". Thiếu key hoặc lõi thì khóa nút Bắt đầu và nói lý do kèm "Mở Cài đặt". Enter để bắt đầu. Bấm Bắt đầu thì toast "Đã thêm vào hàng đợi".
7. **Cài đặt** (`dialog`, nhóm như design; áp khi bấm "Lưu cài đặt", đóng mà không Lưu thì bỏ thay đổi; riêng chủ đề xem trước ngay và quay lại nếu không Lưu (anh chốt)):
   - Kết nối: file cấu hình và trạng thái key (giữ các thông báo lỗi key/model hiện có, giá trị chỉ đọc trong file), Chọn…; lõi dịch: trạng thái, thông tin lõi, Chọn…, "Về tự tìm", Kiểm tra lại, lệnh cài lõi kèm "Sao chép lệnh" (thay `CoreMissing`).
   - Model: ô model với gợi ý cú pháp LiteLLM.
   - Giao diện: `toggle-group` Hệ thống/Sáng/Tối.
   - Chân: Phím tắt, Hướng dẫn cài đặt (mở Màn chào), Lưu cài đặt.

## Test

Theo `test-map.md`: chọn chương, ghép trang, chương đã dịch bị khóa. Thêm: ước tính có lịch sử và `rough`; lỗi ô trang chỉ hiện sau khi rời ô và đúng câu; khóa khi thiếu key; hộp gộp cộng đúng tổng; Cài đặt không Lưu thì không đổi gì (kể cả chủ đề); không đường nào ngoài "Thử lại" gọi `enqueue` mà không qua hộp thoại.

## Nghiệm thu

Đặt cạnh prototype ở 1400, 760, 420 px và cửa sổ cao 720 px (chân hộp thoại cố định, thân cuộn).
