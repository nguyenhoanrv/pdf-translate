---
phase: 5
title: "Mở lại bản đã dịch và danh sách gần đây"
status: completed
priority: P2
effort: "2d"
dependencies: [3]
---

# Phase 5: Mở lại bản đã dịch và danh sách gần đây

## Goal

Mở một PDF đã dịch trước đó thì app nhận ra thư mục `<tên>-vi/` cạnh nó và mở hai khung ngay, không gọi LLM; màn hình đầu liệt kê các bản dịch gần đây.

## Context

- Lõi ghi mọi thứ vào `<tên>-vi/` cạnh file gốc (hoặc `--out`): `<tên>.vi.mono.pdf`, `<tên>.vi.dual.pdf`, `<tên>.glossary.csv`, `review.jsonl`, `run.log`, `result.json` (có `input`, `out_dir`, `outputs`, `elapsed_s`, `usage`, và từ phase 2 thêm `version`, `status`, `pages`).
- Dữ liệu của app để ở thư mục app data của Tauri (`appDataDir`), file `recents.json`.

## Files to Create / Modify

- Create: `app/src-tauri/src/recents.rs`: lệnh `probe_translation(pdf_path)` trả về `result.json` đã parse nếu `<tên>-vi/result.json` tồn tại và các `outputs` còn trên đĩa; lệnh `list_recents`, `add_recent`, `remove_recent` đọc/ghi `recents.json` (tối đa 50 mục: đường dẫn gốc, `out_dir`, ngày, số trang, model, trạng thái).
- Create: `app/src/ui/Home.tsx`: màn hình đầu với nút Mở PDF, vùng kéo thả, danh sách gần đây (tên, ngày, trạng thái, nút Mở, nút Xóa khỏi danh sách); mục có file thiếu được ghi "thiếu file" và cho dịch lại.
- Modify: `app/src/state/store.ts`: thêm recents và hành động mở lại.
- Modify: `app/src/ui/Toolbar.tsx`: khi mở PDF đã có bản dịch, nút Dịch đổi thành "Dịch lại" với tùy chọn bỏ cache; thanh thông tin ghi ngày dịch và model.

## Tasks & Steps

- [x] Viết `probe_translation` và dùng ngay khi mở PDF: có bản dịch thì mở hai khung, không thì một khung.
- [x] Ghi recents sau mỗi lần dịch xong và mỗi lần mở lại; sắp theo lần mở gần nhất.
- [x] Màn hình Home; mở app không có tài liệu thì hiện Home.
- [x] Xử lý trường hợp `result.json` có `pages` (bản dịch chỉ một số trang): ghi rõ trên thanh thông tin "đã dịch trang 1-3", vẫn mở vì mono giữ đủ trang.
- [x] Bản dịch từ `--out` tùy ý (không cạnh file gốc): chỉ mở lại được qua recents vì `probe` chỉ nhìn cạnh file; ghi giới hạn này trong README.

## Verification

- Mở `samples/bert/bert.pdf` khi đã có `samples/bert/bert-vi/` (tạo bằng stub LLM): hai khung mở trong dưới 2 giây, không có tiến trình `pdf-translate` nào được spawn (kiểm tra bằng log app).
- Khởi động lại app: danh sách gần đây còn mục vừa dịch; bấm Mở thì mở đúng hai khung.
- Xóa `bert.vi.mono.pdf` rồi mở lại: mục ghi "thiếu file", bấm Dịch lại chạy pipeline bình thường.
- `recents.json` hỏng (JSON sai): app vẫn khởi động, danh sách trống, log ghi cảnh báo.

## Risk & Rollback

- `result.json` của các lần chạy cũ thiếu `version`/`status`: coi là `ok` nếu `outputs` tồn tại.
- Đường dẫn gốc đổi (người dùng dời file): mục recents ghi "không tìm thấy" và cho xóa.

## Ghi chú thực hiện (2026-11-20)

- Đã kiểm trong ứng dụng thật: sau khi dịch, khởi động lại thì màn hình đầu liệt kê bản dịch (tên, ngày, "đã dịch trang 1-2 trên 16", model); bấm Mở mở ngay hai khung cùng thanh thông tin và không có tiến trình lõi nào được spawn. Test Rust: dò bản dịch với tên có dấu và khoảng trắng, `result.json` cũ không có `status`, thiếu file kết quả, trạng thái khác `ok`, `recents.json` hỏng, giới hạn 50 mục.
- Kiểm bằng tay lần hai: mở lại từ danh sách gần đây trên bản build mới vẫn mở ngay hai khung. **Chưa thử**: xóa `bert.vi.mono.pdf` rồi mở lại và nút Xóa khỏi danh sách (có test Rust cho cờ "thiếu file"), đo thời gian mở bằng đồng hồ.
- Khác kế hoạch: lõi ghi thêm `model`, `finished_at`, `total_pages` vào `result.json` để thanh thông tin và danh sách gần đây có dữ liệu thật (mặc định `review_model` chỉ ghi khi bật soát).
