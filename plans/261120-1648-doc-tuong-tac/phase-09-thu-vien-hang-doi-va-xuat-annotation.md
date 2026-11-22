---
phase: 9
title: "Thư viện, hàng đợi và xuất annotation"
status: completed
priority: P2
effort: "3d"
dependencies: [5, 8]
---

# Phase 9: Thư viện, hàng đợi và xuất annotation

## Goal

Ba việc trong phase này:

- Màn hình chính thành thư viện liệt kê mọi tài liệu đã dịch hoặc đã mở trong app, có ô tìm theo tên.
- Kéo nhiều PDF vào để dịch lần lượt trong lúc vẫn đọc tài liệu khác.
- Xuất highlight và ghi chú ra PDF dạng annotation để mở bằng Preview.

## Requirements

### Thư viện

- Nâng cấp từ `recents.json`, không dựng kho mới. Phạm vi là tài liệu đã dịch hoặc đã mở trong app; bản dịch làm bằng dòng lệnh không tự hiện ra (quyết định của người dùng ngày 2026-11-21).
- Bỏ giới hạn `MAX_RECENTS` (`recents.rs:8`). Mỗi mục hiện tên, ngày dịch, số trang và model, như `Home.tsx` đang làm.
- Ô tìm theo tên file, lọc ngay khi gõ, không phân biệt dấu tiếng Việt và hoa thường.
- Xếp theo lần mở gần nhất, như hiện nay.
- Mục có file gốc đã mất vẫn hiện mờ như hiện nay, kèm nút Quên.

### Hàng đợi

- Kéo nhiều PDF vào cửa sổ, hoặc chọn nhiều file trong hộp thoại Mở, thì các file được thêm vào hàng đợi.
- Dịch lần lượt từng file: mỗi lúc chỉ một lõi chạy, như hiện nay.
- Hàng đợi hiện trong thư viện với các trạng thái: đang chờ, đang dịch (có thanh tiến độ), xong, lỗi. Bỏ được một file khỏi hàng đợi, hủy được file đang dịch.
- Lần "Dựng lại" (phase 8) được chen lên đầu hàng đợi (quyết định của người dùng ngày 2026-11-21).
- Cả hàng đợi dùng tùy chọn dịch trong Cài đặt. Hàng đợi không cần còn lại sau khi tắt app.

### Tách job khỏi tài liệu đang mở

Hiện app chỉ có một ô job, gắn với tài liệu đang mở:

- `open_doc` đặt lại job (`store.ts:105`).
- `exit` lấy kết quả của job làm bản dịch của tài liệu đang mở, dù đó là tài liệu nào (`store.ts:134-140`).
- Sự kiện `translate://` không mang mã job (`translate.rs:45-49`).

Vì vậy cần các thay đổi sau:

- Mỗi job có `job_id` cùng `pdf` và `out_dir`. Rust gắn `job_id` vào mọi sự kiện `translate://`.
- `store.ts` tách phần hàng đợi và job khỏi `doc` và `translation`. `open_doc` không đụng tới hàng đợi.
- Khi một job xong, `translation` chỉ được cập nhật nếu `job.pdf === doc.path`.
- `addRecent` được gọi khi một job xong (từ hàng đợi), không chỉ từ effect của tài liệu đang mở (`controller.ts:93-111`), nên file dịch nền cũng vào thư viện.
- Trong lúc hàng đợi chạy, vẫn mở và đọc tài liệu khác được. Kéo thả file khi đang dịch thì thêm vào hàng đợi, không bị bỏ qua như hiện nay (`App.tsx:33`).

### Xuất annotation

- Lệnh lõi `pdf-translate annotate <pdf> --notes <out>/notes.json --side src|dst --out <file>` dùng PyMuPDF:
  - thêm highlight bằng `add_highlight_annot`, theo các hình chữ nhật đã lưu, quy đổi từ 0..1 về tọa độ trang;
  - thêm ghi chú làm nội dung của annotation.
- Highlight được đánh dấu "cần xem lại" (phase 5) thì xuất thành highlight cả đoạn.
- Trong app: nút "Xuất ghi chú…" ở tab Ghi chú. Người dùng chọn bên (bản gốc hoặc bản dịch) và nơi lưu qua hộp thoại lưu của macOS. Cần thêm quyền `dialog:allow-save` vào `capabilities/default.json`. Lõi tự ghi file, webview không ghi.
- Highlight làm ở bên kia được quy đổi thành highlight cả đoạn tương ứng.

## Files

- Create:
  - `src/pdf_translate/annotate.py`
  - `tests/annotate-check.py`
  - `app/src/ui/Library.tsx`
  - `app/src/state/queue.ts`
  - `app/src/state/queue.test.ts`
- Modify:
  - `src/pdf_translate/cli.py`: lệnh `annotate`, docstring usage.
  - `app/src-tauri/src/recents.rs`: bỏ giới hạn.
  - `app/src-tauri/src/translate.rs`: `job_id` trong sự kiện; một lõi chạy mỗi lúc.
  - `app/src-tauri/capabilities/default.json`: `dialog:allow-save`.
  - `app/src-tauri/src/lib.rs`
  - `app/src/state/store.ts`: tách hàng đợi và job khỏi tài liệu.
  - `app/src/state/controller.ts`: hàng đợi, `addRecent` khi job xong.
  - `app/src/translate/client.ts`: kiểu sự kiện có `job_id`.
  - `app/src/App.tsx`: kéo thả nhiều file, kể cả khi đang dịch.
  - `app/src/ui/Home.tsx`: dùng `Library`.
  - `app/src/ui/NotesTab.tsx`: nút xuất.
  - `app/src/state/store.test.ts`
  - `README.md`

## Steps

1. Viết `annotate.py` kèm test trên PDF tổng hợp: đếm annotation, kiểm nội dung, kiểm highlight cả đoạn.
2. Sửa `translate.rs` và `client.ts` để sự kiện mang `job_id`. Sửa test tích hợp.
3. Viết `queue.ts` như một máy trạng thái thuần, có test: thêm, bỏ, hủy, dựng lại chen lên đầu, job xong cho tài liệu không mở.
4. Tách state trong `store.ts`, nối vào `controller.ts`, xử lý kéo thả.
5. Viết `recents.rs` và `Library.tsx` cùng ô tìm.
6. Thêm nút xuất ghi chú và quyền mới.
7. Kiểm bằng tay:
   - Kéo 3 PDF mẫu vào (2 trang mỗi file, qua `--pages` trong Cài đặt). Đọc file thứ nhất trong lúc file thứ hai đang dịch: khung dịch của file thứ nhất không bị thay. File thứ hai xong thì hiện trong thư viện.
   - Xuất ghi chú của BERT rồi mở bằng Preview.

## Verification

- `uv run python tests/annotate-check.py`, `cd app && npm test`, `cargo test`.
- PDF xuất ra mở trong Preview thấy highlight vàng và ghi chú đúng vị trí.
- Mở một tài liệu khác trong lúc hàng đợi chạy không làm mất tiến độ hay kết quả của job.

## Risk Assessment

- Dịch nền trong lúc đọc tranh CPU với PDF.js: chấp nhận được. Nếu bị giật thì hạ QPS cho hàng đợi.

<!-- Updated: Red Team 2026-11-21 - tách job khỏi tài liệu đang mở, job_id trong sự kiện, addRecent khi job xong, dialog:allow-save và lõi tự ghi file, bỏ sắp xếp theo tên và đếm ghi chú, README thay cho docs/cli.md -->
<!-- Updated: Validation 2026-11-21 - thư viện chỉ gồm tài liệu dịch hoặc mở trong app; Dựng lại chen lên đầu hàng đợi -->
