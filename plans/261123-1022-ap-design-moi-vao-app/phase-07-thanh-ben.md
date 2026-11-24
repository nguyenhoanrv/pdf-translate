---
phase: 7
title: "Thanh bên"
status: completed
priority: P1
effort: "14h"
dependencies: [3, 4, 6]
---

# Phase 7: Thanh bên

## Mục tiêu

Thanh bên dạng cột icon 52px có hai nhóm, bảy tab, theo prototype: ba tab mới (Các trang, Bản dịch, Ghi chú có màu) và dựng lại các tab cũ.

## File

- Xóa: `app/src/ui/Sidebar.tsx`, `ui/NotesTab.tsx`, `ui/ChatTab.tsx`, `ui/library-glossary-export.test.tsx` (các ca thuật ngữ, xuất CSV, xuất ghi chú chuyển sang test mới). Trong `ui/reading-tabs.test.tsx` chỉ chuyển các ca của tab; file này bị xóa ở phase 8 vì còn kiểm `SelectionToolbar` và `ClickToolbar`.
- Sửa: `app/src/pdf/search.ts` (trả danh sách kết quả có trích đoạn và trang, không chỉ số đếm).
- Tạo trong `app/src/reader/sidebar/`: `sidebar.tsx`, `outline-tab.tsx`, `search-tab.tsx`, `pages-tab.tsx`, `report-tab.tsx`, `glossary-tab.tsx`, `notes-tab.tsx`, `chat-tab.tsx`.

## Yêu cầu

1. **Cột icon** (`tabs` dọc + `tooltip`): nhóm Đọc (Mục lục, Tìm, Các trang), vạch ngăn, nhóm Làm việc (Bản dịch, Thuật ngữ, Ghi chú có số highlight, Hỏi AI). Mũi tên chuyển tab. Nền xám nhạt. Thanh rộng 248px ở ≤1180px. Cửa sổ hẹp hơn 1100px thì đóng sẵn; ≤900px mở dạng `sheet` phủ lên trang. Bài chưa dịch mà đang ở tab cần bản dịch thì tự chuyển sang Mục lục.
2. **Mục lục**: tô mục đang đọc theo vị trí cuộn; ghi "Mục lục tự tạo từ tiêu đề" khi tự dựng; mục lục trống có nút sang tab Các trang.
3. **Tìm**: `toggle-group` tìm trong Bản dịch / Bản gốc; danh sách kết quả nhóm theo trang có trích đoạn, bấm để tới; trước/sau, ⌘F, ⌘G; không thấy thì có "Thử tìm trong bản gốc/bản dịch".
4. **Các trang**: lưới ảnh thu nhỏ của khung đang chọn, số trang, chấm màu highlight (đúng màu), nhãn "đã sửa", "bị từ chối", chấm "cần kiểm tra"; có chú giải; bấm để tới trang. Ảnh nhỏ dựng lười, dùng chung cache và giới hạn an toàn với bìa phase 5.
5. **Bản dịch**: model, ngày, thời gian; chi phí theo ba lượt của lần chạy đầu và tổng tiền mọi lần chạy (từ `runs.jsonl` qua `run-stats.ts`); số đoạn lượt soát đã soát, đã sửa, đã từ chối (`reviewed_items`, `changed_items`); phần `InfoBar` cũ: token, nguồn đoạn, thời gian OCR, câu "số tiền là ước tính khi nhà cung cấp không báo giá". Danh sách "Cần kiểm tra" chỉ gồm chỗ sửa tay bị lõi từ chối và chỗ lượt soát bị chốt chặn từ chối (`load_review`), mỗi mục có trang và bấm để tới; không làm cảnh báo bố cục hay khối chữ trong ảnh vì lõi không sinh (anh chốt ở lượt kiểm định 1). Nút "Xem các chỗ sửa" mở hộp thoại phase 9. Bài đang dịch, đang chờ, lỗi, chưa dịch hiện câu giải thích và nút phù hợp như prototype (nút Dịch mở hộp thoại).
6. **Thuật ngữ**: giữ sửa, thêm (kiểm trùng), quay về bản lượt 0, lọc, xuất CSV; báo lỗi khi `glossary-user.csv` hỏng; dựng bằng `table` hoặc danh sách theo design.
7. **Ghi chú**: lọc theo 4 màu và "có ghi chú" (`toggle-group`); mỗi mục có trích đoạn, màu, ghi chú, trang; bấm để tới đoạn, sửa mở thẻ ghi chú nổi của phase 8, xóa có toast Hoàn tác. Highlight bị chuyển thành cả đoạn mang nhãn "Đã mở rộng thành cả đoạn" (không dùng chữ "Cần xem lại", trùng tên màu xanh). "Xuất PDF" ở đầu tab chọn bên (gốc/dịch), báo số chú thích và lý do bỏ qua, mở file đã xuất.
8. **Hỏi AI**: giữ chat hiện có (`message`, `bubble`, `message-scroller`, markdown an toàn), Stop, chip ngữ cảnh khi hỏi từ đoạn đã chọn (xóa được), xóa lịch sử có xác nhận, gợi ý câu hỏi chung khi trống (không gắn với bài cụ thể). Trả lời dùng `font-serif` 16px.

## Test

Theo `test-map.md`: tìm trước/sau và danh sách kết quả; sửa, thêm trùng, quay về thuật ngữ; xuất CSV; xuất ghi chú (từ `library-glossary-export.test.tsx:189-204`); lọc ghi chú theo màu; chat gửi, hủy, Enter khi đang soạn chữ Telex không gửi (`reading-tabs.test.tsx:255`), model trống vẫn gửi (`:265`), xóa lịch sử phải xác nhận (`:288`); markdown lồng sâu không sập. Thêm: tab Bản dịch với `result.json` và `runs.jsonl` fixture, mỗi mục cần kiểm tra trỏ đúng trang.

## Nghiệm thu

- Đặt cạnh prototype ở 1400 và 900 px cho từng tab.
- Thu cửa sổ dưới 1100px: thanh bên đóng sẵn; ≤900px mở là `sheet`.
