---
phase: 5
title: "Thư viện và hàng đợi"
status: completed
priority: P1
effort: "12h"
dependencies: [3, 4]
---

# Phase 5: Thư viện và hàng đợi

## Mục tiêu

Màn Thư viện theo prototype: ô tóm tắt tháng, hàng Đọc tiếp, hàng đợi ba bước, lưới tài liệu có bìa, lọc và tìm.

## File

- Xóa: `app/src/ui/Library.tsx` (logic đã chuyển sang `state/library.ts` ở phase 3). Ca test thư viện trong `ui/library-glossary-export.test.tsx` chuyển sang test mới; phần thuật ngữ và xuất ghi chú của file đó giữ tới phase 7.
- Tạo: `app/src/library/library-screen.tsx`, `summary-tiles.tsx`, `continue-row.tsx`, `queue-list.tsx`, `queue-item.tsx`, `doc-grid.tsx`, `doc-card.tsx`, `doc-cover.ts`.

## Yêu cầu

1. **Đầu màn**: tiêu đề "Thư viện", `toggle-group` lọc Tất cả / Đang đọc (có `last_page` và chưa tới trang cuối) / Đã dịch / Chưa dịch (`status: new`) / Cần xử lý (lỗi, Cần dịch lại, thiếu file), ô tìm theo tên bài hoặc tác giả, không phân biệt dấu (`input-group`). Tiêu đề mục có số đếm. Ở ≤760px thanh lọc xếp dọc.
2. **Ô tóm tắt** (`card`, số bằng `font-mono`): chi phí tháng này so với tháng trước, số trang đã dịch tháng này kèm chi phí mỗi trang, số bài đang đọc dở (bấm để lọc Đang đọc), ô dẫn tới Thống kê. Số từ `run-stats.ts`.
3. **Đọc tiếp**: tối đa 3 bài có `last_page` gần nhất theo `last_read_at`, "Trang X/Y · đọc lúc …" kèm thanh tiến độ mảnh; bấm mở đúng trang. Ở ≤900px cuộn ngang mà không đẩy lưới rộng hơn màn hình.
4. **Hàng đợi** (`collapsible`): mỗi việc có tên, "Bước N/3: …" hoặc "Thứ N trong hàng đợi", thời gian còn lại, `progress` mảnh. Mở ra thấy 3 bước (Đọc chữ OCR, Rút thuật ngữ, Dịch và dựng PDF). Bước nào không xảy ra (không OCR với PDF có lớp chữ, không rút thuật ngữ khi dùng lại bảng cũ hoặc dịch thêm) ghi "bỏ qua", suy ra từ chuỗi sự kiện `stage` thật. Có thời gian đã chạy, thời gian còn lại, tiền đã tốn (`cost_usd` của sự kiện) so với ước tính lúc xếp hàng. Thời gian còn lại tính theo từng bước bằng ước tính thời gian từng bước của `estimate.ts` (phase 3), trừ phần đã chạy của bước hiện tại theo phần trăm của bước đó; thiếu số liệu thì không hiện. Bước "Dựng bản đồ đoạn" (phần trăm đứng ở 100) hiện "Đang hoàn tất".
5. **Dừng** bấm hai lần: lần đầu đổi nhãn "Bấm lần nữa để dừng" trong 3 giây. Việc đang chờ có "Bỏ khỏi hàng đợi" với toast Hoàn tác (`restore` về đúng chỗ). Việc đang chạy của bài đang mở có "Đọc bản gốc".
6. **Thẻ lỗi** (`alert`, toast không tự tắt): nguyên nhân bằng câu dễ hiểu theo bảng chuyển thông báo của lõi (thiếu key, 401, 402 hết hạn mức, 429, mạng, lõi không chạy, hủy), "đã dịch X/Y trang" từ sự kiện `progress`, cách xử lý. Nút "Thử lại" (`retry`: cùng loại việc và lựa chọn đã chụp lúc xếp hàng, không bỏ bộ nhớ đệm; lõi dùng lại phần đã dịch nên không trả tiền hai lần, phase 2), "Mở Cài đặt", "Xem nhật ký", ✕ bỏ thẻ kèm Hoàn tác.
7. **Xong việc**: toast "Đã dịch xong · X USD" có nút Mở; việc đã xong rời hàng đợi.
8. **Lưới tài liệu** (`card`, `dropdown-menu` cho Mở, Dịch…, Quên): bìa là ảnh trang 1; nhãn VI khi đã dịch; tên tiếng Việt từ `title_vi`, không có thì `title`, không có nữa thì tên file <!-- Updated: Validation Session 1 - tên VI do lõi ghi -->; tác giả từ metadata PDF (PDF.js `getMetadata().info.Author`, đọc cùng lúc dựng bìa). Chấm trạng thái kèm chữ: Đã dịch, Đã dịch trang X–Y, Chưa dịch, Đang chờ dịch, Đang dịch, Lỗi, Cần dịch lại, Không thấy file gốc, Thiếu file kết quả. "Dịch…" mở hộp thoại Dịch (phase 10), không chạy thẳng. Quên có toast Hoàn tác. Thẻ nhấc 2px khi rê.
9. **Trống** (`empty`): thư viện trống thì hiện khung kéo thả và Mở PDF; lọc không ra kết quả thì có "Xóa bộ lọc".
10. **Ảnh bìa**: dựng lần lượt khi thẻ vào khung nhìn, ở độ rộng nhỏ, `skeleton` khi đang dựng. Bỏ qua file lớn hơn 200 MB (`stat` trước khi đọc); `getDocument` với `maxImageSize` và `canvasMaxAreaInBytes` giới hạn; có hạn giờ. Bìa lỗi hiện ô chữ thay bìa, và nhớ "đã lỗi" theo `mtime` trong thư mục dữ liệu app để lần sau không thử lại (tránh một PDF hỏng làm treo màn đầu tiên mỗi lần mở app).

## Test

- Lọc (đủ năm bộ lọc theo định nghĩa ở yêu cầu 1), tìm không dấu; trạng thái suy ra đúng cho từng loại recents.
- Hàng đợi với chuỗi sự kiện thật ghi từ `--progress-json` (lưu làm fixture): 3 bước, bước bỏ qua, thời gian còn lại theo từng bước, tiền đã tốn; Dừng cần hai lần bấm.
- Thử lại giữ lựa chọn cũ khi settings đã đổi; Bỏ khỏi hàng đợi rồi Hoàn tác về đúng chỗ.
- Bìa: file quá cỡ và PDF lỗi không chặn màn.

## Nghiệm thu

- Đặt cạnh prototype ở 1400, 900, 420 px, sáng và tối.
- Dịch thật một bài ngắn: hàng đợi chạy qua các bước, tiền tăng dần; hủy giữa chừng rồi Thử lại, tổng tiền xấp xỉ một lần chạy trọn.
