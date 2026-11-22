---
phase: 5
title: "Thanh công cụ, Explain, highlight và ghi chú"
status: completed
priority: P1
effort: "3.5d"
dependencies: [2, 3, 4]
---

# Phase 5: Thanh công cụ, Explain, highlight và ghi chú

## Goal

Bôi đen chữ ở bên nào cũng hiện thanh công cụ gồm Highlight, Hỏi và Explain. Bấm Explain thì mở một thẻ nổi trả lời theo ngữ cảnh. Highlight và ghi chú được lưu lại và hiện ở cả hai bên.

## Requirements

### Thanh công cụ khi bôi đen

- Hiện ngay trên vùng chọn (hoặc dưới, nếu vùng chọn sát mép trên) khi nhả chuột và vùng chọn không rỗng. Áp dụng cho cả khung gốc lẫn khung dịch.
- Ba nút, mỗi nút có icon và tooltip:
  - **Highlight**.
  - **Hỏi**: mở tab Chat ở sidebar, lấy vùng chọn làm ngữ cảnh. Tab Chat có từ phase 7, nên trước đó nút này ẩn.
  - **Explain**.
- Ẩn khi bấm ra ngoài, khi cuộn, hoặc khi nhấn Esc.

### Thẻ Explain (theo ảnh người dùng gửi)

- Thẻ nổi đặt gần vùng chọn. Tiêu đề là "Explain this", giữ nguyên chữ tiếng Anh như trong ảnh, kèm nút đóng ✕.
- Câu được chọn hiện trên một dòng; bấm ⌄ để mở hết.
- Câu trả lời chạy ra dần. Trong lúc chờ chữ đầu tiên thì hiện ba chấm. Nút "Stop" ở góc dưới trái gửi `cancel`.
- Không có chọn model, không có ghim.
- **Hiển thị câu trả lời:** dạng chữ thường, hoặc markdown đã tắt HTML và ảnh; link chỉ hiện thành chữ, không bấm mở được. Không dùng `innerHTML` với nội dung từ LLM.
- Khi trả lời xong, hiện ba nút:
  - **Lưu ghi chú**: tạo highlight cho vùng chọn, gắn lời giải thích làm ghi chú.
  - **Hỏi tiếp**: mở chat với vùng chọn và lời giải thích làm lượt đầu. Trước phase 7 thì nút này ẩn.
  - **Sao chép**.
- Mỗi lúc chỉ có một thẻ Explain. Mở thẻ mới thì hủy request của thẻ cũ.

### Highlight và ghi chú

- **Mỗi highlight lưu:**
  - `id`, `paragraph_id`, `side`, `page`;
  - các hình chữ nhật của vùng chọn, chuẩn hóa 0..1;
  - `text` (chữ đã chọn) và `offset` (vị trí của `text` trong `src_text` hoặc `dst_text` của đoạn);
  - `note` (tùy chọn), `created_at`.

  Chỉ có một màu (vàng), nên không lưu trường màu.
- **Hiển thị:** bên đã chọn sáng đúng vùng chọn. Bên kia sáng nhạt cả đoạn tương ứng.
- **Bám lại sau khi dựng lại** (phase 8 gọi bước này): với highlight bên dịch mà chữ của đoạn đã đổi, tìm lại `text` trong đoạn mới và tính lại hình chữ nhật từ text layer. Nếu không tìm thấy, chuyển thành highlight cả đoạn (`dst_boxes`) và gắn nhãn "cần xem lại".
- **Tab Ghi chú** trong sidebar: danh sách xếp theo thứ tự trang; bấm vào một mục thì nhảy tới đó; sửa ghi chú ngay tại chỗ; xóa.
- **Lưu file:** `<out>/notes.json`, ghi qua lệnh Rust có kiểu riêng (xem mục dưới).

### Lệnh Rust cho file cạnh bản dịch

- `assist.rs` nhận request từ webview dưới dạng struct có kiểu, kiểm kích thước, rồi tự serialize thành một dòng JSON. Webview không bao giờ gửi chuỗi thô xuống stdin.
- `load_notes(out_dir)` và `save_notes(out_dir, notes)`:
  - tên file cố định;
  - Rust tự serialize;
  - chỉ nhận `out_dir` là thư mục bản dịch đã biết (qua `probe` hoặc có trong recents);
  - ghi nguyên tử (file tạm rồi đổi tên).

  Phase 7 và 8 dùng lại cùng một hàm ghi.
- Không cấp quyền `fs:write` cho webview. Mọi quyền mới được ghi vào `app/src-tauri/capabilities/default.json`.

### Tiến trình trợ lý

- `assist.rs` spawn `assist --stdio` ở lần cần đầu tiên, qua `core_locator`, với môi trường đã dọn và `--env-file` như phase 2. Nó đợi sự kiện `ready`, rồi chuyển mỗi dòng stdout thành sự kiện Tauri `assist://event`.
- Khi tiến trình con thoát: gửi `error` cho mọi id còn đang chờ, rồi khởi động lại có giãn cách (tối đa 3 lần trong 1 phút; quá số đó thì báo lỗi lên giao diện).
- Sau khi Cài đặt đổi file env thì khởi động lại tiến trình. Model đã đi kèm từng request nên không cần khởi động lại khi đổi model.
- App thoát thì tắt tiến trình như `translate::shutdown`. Tiến trình cũng tự thoát khi stdin đóng (phase 4).

### Bảo mật hiển thị

- Bật CSP chặt trong `tauri.conf.json` (`default-src 'self'; img-src 'self' blob: data:; connect-src ipc: http://ipc.localhost`, và thêm những gì PDF.js cần). Kiểm rằng PDF.js, worker và font vẫn chạy.

## Files

- Create:
  - `app/src-tauri/src/assist.rs`
  - `app/src-tauri/src/sidecar_files.rs`
  - `app/src/translate/assist.ts`
  - `app/src/ui/SelectionToolbar.tsx`
  - `app/src/ui/ExplainCard.tsx`
  - `app/src/ui/NotesTab.tsx`
  - `app/src/state/notes.ts`
  - `app/src/state/notes.test.ts`
  - `app/src/ui/explain-card.test.tsx`
- Modify:
  - `app/src-tauri/src/lib.rs`: lệnh assist và notes, tắt assist khi thoát.
  - `app/src-tauri/tauri.conf.json`: CSP.
  - `app/src-tauri/capabilities/default.json`: nếu cần thêm quyền.
  - `app/src/pdf/reader.ts`, `app/src/pdf/parmap.ts`: vẽ highlight, bám lại.
  - `app/src/ui/Sidebar.tsx`: tab Ghi chú.
  - `app/src/state/store.ts`
  - `app/src/App.tsx`
  - `app/src/App.css`

## Steps

1. Viết `sidecar_files.rs`: kiểm `out_dir`, ghi nguyên tử, đọc. Test đơn vị, gồm một ca `out_dir` lạ phải bị từ chối.
2. Viết `assist.rs` với request có kiểu, bảng id đang chờ, khởi động lại có giãn cách.
3. Viết `assist.ts`: hàm `ask(req)` trả về AsyncIterable các delta, và `cancel(id)`.
4. Viết `SelectionToolbar.tsx`, định vị bằng `Range.getBoundingClientRect()`.
5. Viết `ExplainCard.tsx` theo ảnh. Test các trạng thái: đang chờ, đang stream, đã dừng, xong, lỗi; và test rằng HTML hay ảnh trong câu trả lời chỉ hiện thành chữ.
6. Viết `notes.ts` gồm nạp, lưu, thêm, sửa, xóa và bám lại. Test.
7. Vẽ highlight trong lớp của phase 3; viết `NotesTab.tsx`.
8. Bật CSP rồi kiểm PDF.js.
9. Đo thời gian tới chữ đầu tiên của Explain: 5 lần, tính từ lúc bấm tới khi delta đầu tiên hiện ra. Ghi trung vị vào `plans/reports/`.

## Verification

- `cd app && npm test`, `cargo test`.
- Kiểm bằng tay trên BERT:
  - bôi đen bên gốc và bên dịch đều hiện thanh công cụ;
  - Explain chạy ra dần, Stop dừng được;
  - Lưu ghi chú tạo highlight hiện ở cả hai bên;
  - đóng rồi mở lại app, highlight vẫn còn.
- Kill tiến trình assist giữa lúc đang trả lời: thẻ Explain báo lỗi (không treo ba chấm), và lần hỏi sau vẫn chạy.
- Trung vị thời gian tới chữ đầu tiên của Explain không quá 3 giây.

## Risk Assessment

- Chọn chữ trên text layer của PDF.js có thể nhảy cả trang khi kéo qua khoảng trống (lỗi quen thuộc của pdf.js). Dùng lớp `endOfContent` như viewer mặc định; nếu vẫn lỗi thì giới hạn vùng chọn trong một trang.
- Text layer bên dịch do BabelDOC dựng có thể ngắt giữa từ (lỗi đã biết), nên chữ chọn được có thể lệch. Explain luôn gửi kèm đoạn đầy đủ lấy từ bản đồ.
- CSP chặt làm hỏng PDF.js (worker, font dạng blob): nới đúng nguồn mà PDF.js cần, và ghi lại lý do nới.

<!-- Updated: Red Team 2026-11-21 - hiển thị chữ thường hoặc markdown an toàn, CSP, lệnh Rust có kiểu cho file cạnh bản dịch, request assist có kiểu, khởi động lại có giãn cách và báo lỗi cho id đang chờ, lưu text và offset để bám lại sau khi dựng lại, bỏ trường màu và popup trên highlight -->
