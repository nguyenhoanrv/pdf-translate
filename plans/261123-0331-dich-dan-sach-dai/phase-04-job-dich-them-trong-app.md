---
phase: 4
title: "Job dịch thêm trong app"
status: completed
priority: P1
effort: "2d"
dependencies: [2]
---

# Phase 4: Job dịch thêm trong app

## Goal

App xếp được job "dịch thêm" mang theo đúng dải trang của nó, hàng đợi không lặng lẽ bỏ job nào, Rust chạy lõi với `--append --pages P --out DIR` sau khi kiểm, và mọi chỗ đọc `pages` hiểu đó là tập trang đã dịch của cả cuốn.

## Files to Create / Modify

- Modify: `app/src/state/queue.ts` (job `kind: "append"` có `pages`; quy tắc gộp)
- Modify: `app/src/state/controller.ts` (`appendPages(spec)`; kiểm trang cho mọi loại job; "Dịch lại cả bản" của cuốn dịch một phần)
- Modify: `app/src/state/store.ts:158` (thông báo hủy hoặc lỗi của job dịch thêm: bản dịch cũ vẫn còn nguyên), `app/src/ui/ProgressBar.tsx:24`, `app/src/ui/Library.tsx:23,30,34,116`, `app/src/App.tsx:101` (các chỗ đọc `job.kind`)
- Modify: `app/src/translate/client.ts` (`TranslateOptions.append`, kiểu `segments`, `book_rev`, `book_rev_mismatch` trong `TranslateResult`; comment hợp đồng ở dòng 106)
- Modify: `app/src-tauri/src/translate.rs` (`append` trong options, comment ở dòng 146–147, `build_command`, `validate_append`, kiểm cú pháp `pages`)
- Modify: `app/src-tauri/src/translate_integration_tests.rs` (ba struct literal đầy đủ ở dòng 84, 238, 254 cần trường mới; ca `append` mới)
- Modify: `app/src/ui/Library.tsx` (`describeRecent`: "N/634 trang đã dịch"); `recents.rs` giữ nguyên vì `RecentEntry` đã có `pages` và `total_pages`
- Create: `app/src/pdf/page-set.ts` (tập trang dạng danh sách khoảng, nhận `numPages`); dùng chung cho phase 5–6
- Modify: `app/src/ui/Notices.tsx` (cảnh báo khi `book_rev_mismatch`)
- Modify tests: `app/src/state/controller.test.tsx`, `app/src/state/queue.test.ts`, `app/src/state/library.test.ts`, test Rust trong `translate.rs`

## Tasks & Steps

1. <!-- Red team: chỉ job dịch thêm mới chụp dải trang -->Job `append` mang `pages` chụp lúc xếp hàng. Các job khác giữ cách hiện nay (đọc `settings.pages` lúc chạy, `controller.ts:116` ghi rõ đó là cố ý).
2. `appendPages(spec)`: tài liệu đang mở đã có bản dịch ok (có bộ nhớ và bản đồ) thì xếp job `append` với `outDir` của bản dịch; chưa có bản dịch thì xếp job dịch thường với `pages` đó (lần đầu của cuốn sách). Bản dịch cũ thiếu bộ nhớ thì hiện lời nhắn của lõi (phase 2, bước 1).
3. <!-- Red team: quy tắc hàng đợi -->Quy tắc hàng đợi cho cùng một PDF:
   - `append` gặp `append` đang **chờ**: hợp hai tập trang vào job đang chờ, báo "Đã thêm vào lần dịch đang chờ";
   - `append` gặp job đang **chạy**: xếp job mới sau nó;
   - `rebuild` gặp `append` (chờ hay chạy): xếp `rebuild` sau, không gộp; lý do là `append` không dựng lại trang cũ;
   - `append` gặp `rebuild` hay dịch thường đang chờ: xếp sau;
   - mọi yêu cầu không được xếp thì hiện thông báo, không bao giờ im lặng;
   - `controller.rebuild()` không còn bỏ qua khi job đang chờ là `append` (`controller.ts:463`).
4. <!-- Red team: dịch lại thường ghi đè cuốn sách -->"Dịch lại cả bản" trên cuốn dịch một phần gửi `pages` = các trang đã dịch (không phải ô trang của cài đặt), để không biến cả cuốn về tiếng Anh hay dịch cả 634 trang; hộp Dịch hiện ước tính cho lần đó (phase 5).
5. <!-- Red team: kiểm trang trong Rust, PDF lạ -->Rust:
   - `append: bool`; bật thì thêm `--append --pages <P> --out <out_dir>`, không thêm `--ignore-cache`; `append` cùng `rebuild` thì từ chối;
   - `validate_append` luôn chạy khi `append` bật: `out_dir` qua `check_out_dir` và `KnownDirs` như dựng lại; `pages` rỗng thì từ chối, không lọc bỏ;
   - `validate_options` kiểm cú pháp `pages` cho mọi job (chữ số, dấu phẩy, gạch nối; tối đa 256 ký tự; mỗi số tối đa 6 chữ số); việc so với số trang của PDF và so PDF với cuốn sách do lõi làm (phase 2).
6. `page-set.ts`: hàm thuần `parseSpec(spec, numPages)`, `toSpec`, `union`, `minus`, `has`; lưu dạng danh sách khoảng (không bung ra từng trang); `null` là cả cuốn; số ngoài `[1, numPages]` bị cắt. Có test cho spec rỗng, trùng, đảo thứ tự, ngoài khoảng, khoảng mở (`5-`, `-3`), số rất lớn.
7. Kiểm trang trong `blockerNow` chạy cho mọi loại job, trên `job.pages` khi job có trường đó.
8. Thư viện hiện "N/634 trang đã dịch" khi bản dịch không phủ hết cuốn; InfoBar giữ như cũ: chi phí của lần vừa chạy.
9. Sau job `append` xong, app nạp lại bản dịch như sau dựng lại (giữ trang đang đọc, nạp bản đồ mới, bám lại highlight). `book_rev_mismatch` thì hiện cảnh báo và gợi ý Dựng lại.

## Verification

- `npm test` và `cargo test` (trong `app/src-tauri`) qua, có test mới cho:
  - job `append` mang `pages` của lúc xếp hàng; job dịch thường vẫn đọc cài đặt lúc chạy;
  - từng quy tắc ở bước 3, kể cả `rebuild` không bị nuốt bởi `append`;
  - "Dịch lại cả bản" trên cuốn dịch một phần gửi đúng các trang đã dịch;
  - argv của `append`; từ chối `append` khi `out_dir` lạ, khi `pages` rỗng, khi đi cùng `rebuild`; từ chối `pages` sai cú pháp hay quá dài;
  - `page-set.ts` với mọi ca ở bước 6;
  - thư viện với bản dịch một phần.
- `cargo test translate_integration -- --ignored --test-threads=1` có thêm một ca `append` với lõi thật qua stub (cổng chưa dùng, ví dụ 9935), kiểm sự kiện `done` và `result.pages` là hợp chuẩn hóa của hai phần.
