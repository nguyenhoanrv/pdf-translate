---
phase: 2
title: "Cài đặt và .app"
status: completed
priority: P1
effort: "1.5d"
dependencies: []
---

# Phase 2: Cài đặt và .app

## Goal

Chọn model và bật/tắt lượt soát ngay trong app. App được cài vào /Applications trên máy này và mở được mà không cần terminal. Lõi chỉ đọc cấu hình từ file env mà người dùng đã chọn trong app, không bị một file `.env` nào khác ghi đè.

Keychain đã bị bỏ khỏi plan (quyết định của người dùng ngày 2026-11-21). Key vẫn nằm trong file env người dùng chọn, giống trình đọc hiện nay.

## Requirements

- Màn hình Cài đặt (mở từ Toolbar hoặc bằng phím `Cmd+,`):
  - Chọn file env, lấy từ `TranslateOptions.tsx` hiện có.
  - Một ô **model** dùng cho cả dịch lẫn soát (quyết định ngày 2026-11-21: không có ô model soát riêng).
  - Công tắc **soát**.
- **Môi trường khi spawn lõi** (translate ở phase này, assist ở phase 5):
  - Rust xóa khỏi môi trường của tiến trình con mọi biến `*_API_KEY`, `*_API_BASE`, `PDF_TRANSLATE_*` và `LITELLM_*`, để chỉ file env đã chọn và các cờ của app quyết định cấu hình.
  - Rust luôn truyền `--env-file` rõ ràng: file người dùng đã chọn, hoặc `/dev/null` nếu chưa chọn. Nhờ vậy lõi không tự nạp `.env` ở thư mục làm việc (gốc repo hay thư mục của PDF). Đây là chỗ một file `.env` lạ có thể đổi nơi gửi key.
  - Model truyền qua `--model`, đè lên `PDF_TRANSLATE_MODEL` trong file env. Tắt soát thì truyền `--no-review`. `PDF_TRANSLATE_REVIEW_MODEL` và `PDF_TRANSLATE_GLOSSARY_MODEL` trong file env vẫn có hiệu lực nếu người dùng tự đặt; Settings hiện chúng ở dạng chỉ đọc để người dùng biết.
  - Chưa chọn file env, hoặc file thiếu key của nhà cung cấp ứng với model: hiện thông báo ngay trong Settings, trước khi dịch.
- **Chọn lõi:**
  - `core_locator` kiểm thêm `assist --help` và báo rõ đã chọn lõi nào.
  - Khi chạy từ /Applications mà repo vẫn có mặt, lõi `uv run` của repo được ưu tiên hơn bản cài trên PATH. Một bản cũ đã cài sẽ thiếu `assist` và `--rebuild`.
- **Che key trong log:** lõi lọc mọi giá trị `*_API_KEY` khỏi `run.log`, stderr và các sự kiện `error`, vì lỗi 401 hay 402 của nhà cung cấp có thể chứa một phần key.
- **Script cài đặt:** build bản release rồi chép bundle vào `/Applications/PDF Translate.app`.

## Files

- Create:
  - `app/src/ui/SettingsDialog.tsx`
  - `app/scripts/install-local.sh`
- Modify:
  - `app/src-tauri/src/translate.rs`: `build_command` dọn môi trường, luôn truyền `--env-file`, thêm `--model`; `TranslateOptions` thêm trường `model`.
  - `app/src-tauri/src/core_locator.rs`: kiểm `assist`, thứ tự ưu tiên lõi.
  - `app/src-tauri/src/translate_integration_tests.rs`: struct literal `TranslateOptions`.
  - `app/src/translate/client.ts`: kiểu `TranslateOptions`.
  - `app/src/state/controller.ts`: truyền model khi `startTranslate`.
  - `app/src/state/settings.ts`: thêm `model` vào `KEYS`.
  - `app/src/state/store.ts`: `Settings` thêm `model`.
  - `app/src/App.tsx`: gắn `SettingsDialog`.
  - `app/src/ui/Toolbar.tsx`
  - `app/src/ui/TranslateOptions.tsx`: chuyển phần chọn file env sang Cài đặt.
  - `app/src/ui/shortcuts.ts`
  - `src/pdf_translate/config.py` hoặc `src/pdf_translate/cli.py`: bộ lọc che key.
  - `README.md`, `app/README.md`: cài vào /Applications, Cài đặt, dòng lệnh mà app chạy.

## Steps

1. `translate.rs`: dọn môi trường, luôn truyền `--env-file`, thêm `--model`. Viết code `.env(` bằng Write tool, vì hook chặn heredoc có chuỗi đó.
2. `core_locator.rs`: kiểm `assist --help`, thứ tự ưu tiên lõi. Test với một lõi giả trên PATH thiếu `assist`.
3. Thêm bộ lọc che key vào lõi. Test bằng key giả cùng một lỗi giả có chứa key.
4. `SettingsDialog.tsx` cùng state. Kiểm file env có key cho model đã chọn hay không bằng một lệnh Rust: lệnh chỉ trả có hay không, không trả giá trị.
5. `install-local.sh`: chạy `npm run tauri build`, ghép đường dẫn bundle ngay trong script (hook chặn chữ `target/` trong lệnh Bash), xóa bản cũ trong /Applications rồi chép bản mới.
6. Kiểm bằng tay: mở app từ Finder, chọn file env, dịch 2 trang BERT với model thật.

## Verification

- `cargo test` (cả `translate_integration_tests`, chạy theo hướng dẫn trong README) và `npm test`.
- Dịch với một key sai: `run.log`, stderr và sự kiện `error` không chứa key.
- Đặt một `.env` có `OPENROUTER_API_BASE=http://127.0.0.1:9` cạnh PDF và một `.env` khác ở gốc repo, rồi dịch từ app: request vẫn đi tới OpenRouter thật, và model dùng là model trong Cài đặt.
- Mở `/Applications/PDF Translate.app` từ Finder, dịch được `--pages 1-2` của BERT, và `result.json` ghi đúng model đã chọn.

## Risk Assessment

- App trong /Applications cần repo còn ở chỗ cũ, vì đường dẫn được biên dịch sẵn. Màn hình lỗi hiện có của `core_locator` đã báo trường hợp này; README ghi rõ.
- Key nằm trong file env dạng chữ thường, giống hiện nay. Nếu sau này muốn chuyển sang Keychain thì chỉ cần sửa `translate.rs`, vì lõi đã nhận key qua biến môi trường.

<!-- Updated: Red Team 2026-11-21 - dọn môi trường và --env-file, kiểm assist khi chọn lõi, che key trong log, đủ danh sách nơi dùng TranslateOptions -->
<!-- Updated: Validation 2026-11-21 - một model cho dịch và soát -->
<!-- Updated: 2026-11-21 - người dùng bỏ Keychain; key vẫn ở file env đã chọn, bỏ keychain.rs và ô nhập key -->
