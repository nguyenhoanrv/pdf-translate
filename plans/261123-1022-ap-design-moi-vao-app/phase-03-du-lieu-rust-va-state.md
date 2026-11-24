---
phase: 3
title: "Dữ liệu Rust và state theo định dạng mới"
status: pending
priority: P1
effort: "14h"
dependencies: [2]
---

# Phase 3: Dữ liệu Rust và state theo định dạng mới

## Mục tiêu

Chuẩn bị đủ dữ liệu thật và logic dùng chung cho giao diện mới, gỡ nhánh tương thích với phiên bản cũ, và chuyển logic còn nằm trong `app/src/ui/` ra ngoài trước khi các phase sau xóa thư mục đó.

## File

| Hành động | File | Việc |
|---|---|---|
| Sửa | `app/src-tauri/src/recents.rs` | Trường mới, `upsert` giữ trường do app quản lý, lệnh `set_last_page`, bỏ nhánh lõi cũ |
| Sửa | `app/src-tauri/src/sidecar_files.rs` | `load_review`, `list_run_stats`, `recent_dirs` qua `trusted`, phiên bản riêng từng loại file, bỏ nhánh `status` mặc định `ok` (dòng 93) |
| Tạo | `app/src-tauri/src/onboarding.rs` | `copy_env_template`, `check_connection` (spawn `pdf-translate check`) |
| Sửa | `app/src-tauri/src/lib.rs` | Đăng ký lệnh mới |
| Tạo | `app/src-tauri/tests/fixtures/` | Thư mục kết quả mẫu nhỏ (không đọc `samples/`, vốn bị gitignore) |
| Sửa | `app/src/translate/sidecar.ts`, `app/src/translate/client.ts` | Kiểu mới: `Highlight.color`, `RecentEntry` mới, `TranslateEvent.cost_usd`, `ProxyStats` đủ trường, `RunRecord`, `ReviewEntry`, `result.title/title_vi/run_id/run_ids` |
| Sửa | `app/src/state/notes.ts`, `app/src/pdf/overlay.ts` | `color` bắt buộc; vẽ theo màu |
| Sửa | `app/src/state/queue.ts`, `app/src/state/controller.ts` | Lựa chọn của job, chi phí, mốc từng bước, khôi phục, thêm PDF chưa dịch vào thư viện, bỏ `status ?? "ok"` (dòng 124) |
| Sửa | `app/src/translate/estimate.ts` | Nguồn ước tính duy nhất |
| Tạo | `app/src/state/run-stats.ts` | Gộp số liệu từ `runs.jsonl` |
| Tạo | `app/src/state/toasts.ts` | Hàm gọi `sonner` có phạm vi và Hoàn tác |
| Chuyển | `ui/Library.tsx` (`describeRecent`, `formatDate`) → `state/library.ts`; `ui/run-cost.ts` (+ test) → `state/run-cost.ts` | Sửa import của `state/library.test.ts:1` |

## Yêu cầu

1. **Recents.** `RecentEntry` thêm `last_page: Option<u32>`, `last_read_at: Option<String>`, `title`, `title_vi` (đọc từ `result.json`, cắt 300 ký tự, bỏ ký tự điều khiển và ký tự đảo chiều U+202A–202E, U+2066–2069); mọi trường mới có `#[serde(default)]`. `upsert` giữ `last_page`, `last_read_at` của mục cũ khi mục mới không có. Trạng thái: `new` (chưa dịch), `ok`, `error`, `needs_retranslate` (thiếu `status`/`finished_at` trong `result.json`). Thiếu `paragraphs.json` mà `result.paragraph_map_error` có giá trị **không** phải `needs_retranslate`: bản dịch vẫn đọc được, app tắt làm sáng chéo và báo lý do (phase 6).
2. **`set_last_page(pdf: String, page: u32)`**: chỉ sửa `last_page` và `last_read_at` của mục đã có trùng `pdf`, chặn `page` trong `1..=total_pages`, không tạo mục mới, không nhận `out_dir`. Bên TS gọi sau 1 giây kể từ lần đổi trang cuối (debounce), rồi qua `write-queue.ts`.
3. **Thêm PDF chưa dịch vào Thư viện**: mở hoặc thả PDF chưa có bản dịch thì `add_recent` với `status: "new"` (anh chốt: thả nhiều file chỉ thêm vào Thư viện, không vào hàng đợi). `recent_dirs` đọc qua `trusted(...)` như `list_recents`.
4. **`load_review(out_dir)`**: qua `known_out_dir`, tên file cố định, `read_limited` tối đa 64 MB; bỏ dòng hỏng; chỉ trả dòng có `run_id` thuộc `result.run_ids`; mỗi `source_key` giữ dòng mới nhất.
5. **`list_run_stats()`**: không tham số; duyệt `trusted(read_recents)`, đọc `runs.jsonl` của từng bài bằng `read_limited`, cache theo `mtime`; trả các dòng và số bài bị bỏ qua. Ghi chú: thư mục bản dịch do người khác làm sẵn cũng có thể mang `runs.jsonl`; con số chỉ dùng để thống kê và ước tính, không cấp thêm quyền gì.
6. **`copy_env_template(dest)`**: tự tìm `.env.example` bằng `core_locator::repo_root()`; `dest` do người dùng chọn qua hộp lưu file (mặc định `~/.config/pdf-translate/.env`); từ chối khi `dest` tên là `.env.example`, khi đã tồn tại, hoặc khi nằm trong một thư mục git mà không bị ignore; ghi quyền `0600`; mở bằng `open -t` với đường dẫn vừa ghi. Không nới capability `opener`.
7. **`check_connection(env_file, model)`**: spawn `pdf-translate check`, trả nguyên JSON của lõi (đã che key). Rust không tự gọi mạng.
8. **File phụ**: mỗi loại file có hằng `VERSION` riêng (bỏ kiểm cứng `!= 1` dùng chung ở `sidecar_files.rs:206`); `notes.json` là 2, `chat.json` và `overrides.json` giữ 1. Sửa test dòng 783, `translate_integration_tests.rs`, `notes.test.ts`, `controller.test.tsx`. Ghi chú thử nghiệm cũ trên máy anh sẽ bị khóa ghi (báo "không đọc được"); xóa tay các `notes.json` cũ khi gặp, không viết code chuyển đổi.
9. **Hàng đợi**: lúc xếp hàng chụp `{kind, model, noReview, ignoreCache, pages}` vào `QueueJob` (hiện job đọc settings lúc bắt đầu chạy, `controller.ts:371,384-385`). Thêm `costUsd`, mốc bắt đầu từng bước, `estimate` lúc xếp hàng; `startedAt` và `stage` đã có thì dùng lại. Action `restore(job, index)` đặt lại đúng chỗ cũ (Hoàn tác "Bỏ khỏi hàng đợi"). `retry(job)` tạo job cùng `kind` và lựa chọn, `ignoreCache: false`.
10. **Ước tính** (`estimate.ts` là nguồn duy nhất, theo số chữ như hiện nay): học hệ số tiền và thời gian theo chữ từ `runs.jsonl` của mọi bài cùng model, có và không có lượt soát. Chưa có lịch sử thì dùng hệ số đo từ bài BERT hiện có và đánh dấu `rough: true` để giao diện ghi "ước tính thô, đo từ một bài với model mặc định" (anh chốt 2026-11-24). Thêm ước tính thời gian từng bước (OCR, thuật ngữ, dịch, bản đồ) từ `timing` cho phase 5.
11. **`run-stats.ts`**: gộp theo tháng, theo lượt, theo model; chi phí mỗi trang; tỉ lệ đoạn phải sửa = `changed_items / reviewed_items`; tính cả lần chạy lỗi và bị hủy vào tiền đã tiêu.
12. **Toast** (`toasts.ts` bọc `sonner`, không tự viết hàng đợi nếu `sonner` có sẵn giới hạn số toast hiện cùng lúc; kiểm khi cài): mỗi toast mang `scope` (`outDir` hoặc job id); đổi tài liệu thì đóng toast thuộc tài liệu cũ; hàm Hoàn tác trả `boolean`, `false` thì hiện toast lỗi; toast lỗi không tự tắt; nhiều lần xóa liên tiếp gộp thành một toast "Đã xóa N … · Hoàn tác".
13. Bỏ mọi nhánh lõi cũ: `controller.ts:124` (`?? "ok"`), `recents.rs:18`, `recents.rs:61`, `sidecar_files.rs:12`, `sidecar_files.rs:93`, test `scratch("legacy")`.

## Test

| Mức | Kịch bản |
|---|---|
| Rust | `add_recent` sau `set_last_page` không mất trang; `set_last_page` với `pdf` lạ không thêm mục; `recents.json` không có trường mới vẫn đọc được |
| Rust | `load_review`: lọc `run_ids`, giữ dòng mới nhất, file quá cỡ, symlink, FIFO |
| Rust | `list_run_stats`: fixture có dịch thường, dựng lại, dịch thêm, lần lỗi |
| Rust | `copy_env_template`: từ chối ghi đè, từ chối `.env.example`, quyền `0600` |
| Rust | `notes.json` v2 đọc ghi được; v1 báo không đọc được, không ghi đè |
| TS | `estimate.ts`: có lịch sử cùng model, không có (cờ `rough`), trang ảnh |
| TS | `run-stats.ts`: tháng có dựng lại không làm mất tiền tháng trước; lần lỗi được tính |
| TS | `queue.ts`: job giữ lựa chọn khi settings đổi; `restore` về đúng chỗ; `retry` cùng `kind`; `costUsd` theo sự kiện |
| TS | `toasts.ts`: đổi tài liệu đóng toast cũ; Hoàn tác trả `false` hiện lỗi; gộp lần xóa |

## Nghiệm thu

- `cargo test`, `npm test`, `npm run build` qua.
- `grep -rnE 'lõi cũ|phiên bản cũ|legacy|\?\? "ok"' app/src app/src-tauri/src` rỗng.
