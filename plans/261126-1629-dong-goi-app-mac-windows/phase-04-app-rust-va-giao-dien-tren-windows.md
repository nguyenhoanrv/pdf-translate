---
phase: 4
title: "App Rust và giao diện trên Windows"
status: completed
priority: P1
effort: "6h"
dependencies: [2]
---

# Phase 4: App Rust và giao diện trên Windows

## Goal

Phần Rust biên dịch và chạy đúng trên Windows với cùng hợp đồng với lõi; giao diện dùng đường dẫn và nhãn phím tắt đúng nền; trên macOS hành vi không đổi.

## Bối cảnh (các chỗ đã tìm thấy)

| File | Phụ thuộc Unix | Hướng sửa |
|---|---|---|
| `translate.rs`, `assist.rs` | `Command::process_group(0)`, `libc::killpg` với SIGTERM rồi SIGKILL sau thời gian chờ | `process-wrap` 11: process group trên Unix (giữ SIGTERM rồi SIGKILL), Job Object trên Windows (dừng cả cây; Windows không có SIGTERM nên dừng thẳng, chấp nhận vì lõi ghi file nguyên tử) |
| `translate.rs` | `NO_ENV_FILE = "/dev/null"` | hằng theo nền: `NUL` trên Windows; kiểm lõi đọc `--env-file NUL` không lỗi |
| `sidecar_files.rs` | mở bằng `O_NOFOLLOW`, bắt `ELOOP`, `mkfifo` trong test | Windows: mở với `FILE_FLAG_OPEN_REPARSE_POINT` rồi từ chối nếu là reparse point (symlink, junction), kiểm loại và cỡ trên handle đã mở; test `mkfifo` chỉ chạy trên Unix |
| `onboarding.rs` | `DirBuilderExt`/`OpenOptionsExt` quyền 0700/0600 | Unix giữ nguyên; Windows bỏ quyền (thư mục người dùng đã chặn người khác), ghi lý do |
| `export_notes.rs` | `MetadataExt` (dev, ino) để không ghi đè PDF nguồn | `same-file` cho mọi nền |
| `core_locator.rs` | PATH thêm `/opt/homebrew/bin`, `~/.cargo/bin`; lõi gói là `core/bin/pdf-translate` | lõi gói gọi `python -s core/launch.py` (phase 2) trên mọi nền; PATH và tên `uv.exe` theo nền |
| test trong `*_tests.rs`, `assist.rs` | shell script giả lõi, `std::os::unix::fs::symlink` | `#[cfg(unix)]` hoặc viết lại bằng chương trình giả chạy được trên Windows |
| `app/src/translate/client.ts` và các chỗ ghép `${dir}/…` (`controller.ts`, `log-dialog.tsx`, `step-pick-env.tsx`) | tách và ghép đường dẫn bằng `/` | `@tauri-apps/api/path` (`join`, `dirname`, `basename`) hoặc một hàm tách nhận cả `\` và `/` |
| nhãn phím tắt (44 chỗ có `Cmd`/`⌘`) | phím tắt đã nhận `ctrlKey`, nhưng chữ hiển thị là Cmd | một hàm nhãn theo nền (`Ctrl` trên Windows) |

## Files to Create / Modify

- Modify: `app/src-tauri/Cargo.toml` — thêm `process-wrap` (tính năng process group và job object), `same-file`; `libc` chỉ cho `cfg(unix)`; `windows-sys` cho hằng `FILE_FLAG_OPEN_REPARSE_POINT` nếu cần.
- Modify: các file Rust ở bảng trên.
- Modify: các file TypeScript ở bảng trên; thêm một hàm nhãn phím tắt dùng chung.
- Modify: `app/src-tauri/tauri.conf.json` — `bundle.targets` gồm `app`, `dmg`, `nsis` (Tauri bỏ qua mục không hợp nền); `bundle.macOS.minimumSystemVersion` khớp bản macOS tối thiểu mà wheel chip Apple đòi; `bundle.windows.nsis` (cài cho người dùng hiện tại, không cần quyền admin; ngôn ngữ trình cài); WebView2 theo mặc định (tải khi máy chưa có).

## Tasks & Steps

1. **Dừng cây tiến trình**: thay `process_group`/`killpg` bằng `process-wrap` trong `translate.rs` và `assist.rs`, giữ thứ tự SIGTERM → chờ → SIGKILL trên Unix. Các test hiện có về hủy dịch, Dừng hai lần, trợ lý khởi động lại phải đạt trên macOS.
2. **Lõi gói**: `core_locator` tạo lệnh `python -s launch.py` cho lõi gói (tên `python.exe` trên Windows, `python3` trên macOS), `check_core` vẫn chạy `translate --help` như cũ; PATH mở rộng theo nền.
3. **File cạnh bản dịch, quyền, cùng file**: sửa theo bảng; test chỉ Unix gắn `#[cfg(unix)]`, test tương đương cho Windows khi viết được bằng API chuẩn.
4. **Giao diện**: đường dẫn và nhãn phím tắt; `cd app && npm test` đạt, thêm test cho hàm tách đường dẫn với đường dẫn Windows (`C:\Users\…\bài báo.pdf`).
5. **Biên dịch thử cho Windows trên Mac này** nếu được (`cargo check --target x86_64-pc-windows-msvc` cần SDK Windows nên có thể không chạy được; khi đó để CI phase 5 bắt). `cargo test` trên macOS đạt.

## Verification

```bash
cd app/src-tauri && cargo test
cd app && npm test
```

Đạt trên macOS; `git grep -n "libc::" app/src-tauri/src` chỉ còn trong khối `cfg(unix)`. Windows được kiểm ở phase 6 (`cargo test` trên runner).

## Risks

- **Hành vi hủy khác nhau giữa hai nền** (Windows dừng thẳng không có SIGTERM): lõi ghi `translations.json` và các file cạnh bản dịch theo kiểu ghi tạm rồi đổi chỗ, nên dừng thẳng không làm hỏng bản cũ; kiểm lại bằng test hủy giữa chừng trên runner Windows.
- **`process-wrap` 11 đổi API so với tài liệu cũ**: đọc tài liệu hiện tại (Context7) trước khi viết.
- **Đường dẫn Windows trong `recents.json`** và so khớp thư mục đã biết (`recents.rs`) có thể khác hoa thường: so bằng `PathBuf` đã chuẩn hoá, có test.

## Todo

- [x] Dừng cả cây tiến trình: `proc_tree.rs` (Unix process group như cũ, Windows Job Object KILL_ON_JOB_CLOSE qua `windows-sys`) thay `process-wrap`, vì mã hiện có dừng theo pid từ nhiều chỗ (hàng đợi, trợ lý, khi thoát app) và `process-wrap` cần giữ handle của tiến trình con; test hủy đạt trên macOS
- [x] `NO_ENV_FILE` theo nền; lõi gói gọi `python -B -s launch.py`; PATH theo nền; lần thử lõi và lõi chạy với CREATE_NO_WINDOW
- [x] `sidecar_files` từ chối reparse point trên Windows; quyền và `same-file`; mở PDF đã xuất và file cấu hình mới qua `tauri-plugin-opener` trên Windows
- [x] Test chỉ Unix gắn `cfg(unix)`; `cargo check --tests --target x86_64-pc-windows-msvc` sạch trên Mac này
- [x] Giao diện: đường dẫn Windows (`joinPath`), nhãn Ctrl (`lib/platform.ts`); `npm test` đạt
- [x] `tauri.conf.json`: dmg, nsis, macOS tối thiểu 15.0 (wheel opencv, orjson, pikepdf cho chip Apple chỉ có từ macOS 15)

## Sửa sau review (2026-11-27)

- Dừng êm trên Windows: app đóng stdin của lõi (`translate --cancel-on-stdin-eof`), lõi dọn dẹp và thoát mã 130 như khi nhận SIGTERM; lời hủy đến giữa lúc đổi chỗ bộ file được giữ tới cuối (`events.cancel_deferred`). Bài kiểm lõi có đường "hủy bằng cách đóng stdin".
- Lệnh buộc dừng hẹn giờ chỉ chạm đúng job nó nhắm (số thế hệ của job), vì Windows dùng lại pid ngay.
- Không gắn được Job Object thì giết tiến trình và báo lỗi thay vì chạy mà không dừng được.
- `dunce::canonicalize` thay `std::fs::canonicalize` (Windows không trả dạng `\\?\C:\...`).
- OCRmyPDF luôn chạy bằng `python -m ocrmypdf` của chính lõi khi có, không lấy bản khác trên PATH.
- Lõi Windows kèm DLL runtime Visual C++ (msvcp140...) từ Redist của Visual Studio trên máy dựng: wheel onnxruntime và opencv không kèm.
- git và lần thử lõi chạy với CREATE_NO_WINDOW.
