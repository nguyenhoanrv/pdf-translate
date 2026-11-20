---
phase: 3
title: "App: mở PDF, bấm dịch, tiến độ, hủy, mở kết quả"
status: completed
priority: P1
effort: "5d"
dependencies: [1, 2]
---

# Phase 3: App: mở PDF, bấm dịch, tiến độ, hủy, mở kết quả

## Goal

Từ spike thành khung ứng dụng: mở một PDF, bấm Dịch, thấy tiến độ theo giai đoạn và phần trăm, hủy được, và khi xong hai khung gốc/dịch tự mở cuộn đồng bộ.

## Context

- Hợp đồng JSONL ở `plan.md`; lõi gọi qua `pdf-translate translate <pdf> --progress-json --env-file <F> [--pages] [--no-review] [--ignore-cache]`.
- App mở từ Finder không có PATH của shell; khi chạy dev từ repo, lõi là `uv run pdf-translate` tại gốc repo.
- Key và model chỉ đến từ file `.env` (quyết định v1): app nhớ đường dẫn file `.env` người dùng chọn, không có màn hình nhập key.

## Files to Create / Modify

- Create: `app/src-tauri/src/core_locator.rs`: tìm lõi theo thứ tự: đường dẫn người dùng đặt → `~/.local/bin/pdf-translate` → `/opt/homebrew/bin`, `/usr/local/bin`, PATH → chế độ dev: `uv run pdf-translate` với cwd là gốc repo (phát hiện bằng `pyproject.toml` có `name = "pdf-translate"` ở thư mục cha của `app/`). Ghép PATH mở rộng (`~/.local/bin`, `/opt/homebrew/bin`) vào môi trường của tiến trình con để `tesseract`, `uv` được tìm thấy. (Crate `fix-path-env` của tauri-apps chỉ có trên GitHub, không có trên crates.io; tự ghép PATH đơn giản hơn là kéo dependency git.)
- Create: `app/src-tauri/src/translate.rs`: lệnh `start_translate(input, options)` spawn bằng `tokio::process::Command` (có sẵn `process_group`, `kill_on_drop`) trong process group riêng, đọc stdout từng dòng, parse JSON, phát sự kiện Tauri `translate://event` (payload là sự kiện gốc) và `translate://stderr` (dòng log) qua `tauri::Emitter::emit` trên `AppHandle`; lệnh `cancel_translate` gửi SIGTERM cho process group, sau 5 giây SIGKILL; chỉ một job một lúc.
- Modify: `app/src-tauri/src/lib.rs`: đăng ký lệnh, plugin `dialog`, `fs`, `store` (lưu đường dẫn `.env`, đường dẫn lõi).
- Modify: `app/src-tauri/capabilities/default.json`: `dialog:allow-open`, `fs:allow-read-file` + `fs:scope`, `store:default` (các tên đã đối chiếu với reference của plugins-workspace v2); kéo thả dùng `getCurrentWebview().onDragDropEvent` từ `@tauri-apps/api/webview` (payload `type: 'drop'`, `paths`), cửa sổ mặc định đã bật `dragDropEnabled`.
- Create: `app/src/translate/client.ts`: `startTranslate`, `cancelTranslate`, `onTranslateEvent`; kiểu TypeScript cho sự kiện JSONL (một nơi duy nhất định nghĩa hợp đồng).
- Create: `app/src/ui/Toolbar.tsx` (Mở PDF, Dịch, Dừng, trang n/N, zoom), `app/src/ui/ProgressBar.tsx` (giai đoạn + phần trăm + thời gian), `app/src/ui/LogPanel.tsx` (stderr cuộn, mở `run.log` bằng Finder), `app/src/ui/TranslateOptions.tsx` (khoảng trang, bật/tắt soát, dịch lại bỏ cache, chọn file `.env`).
- Create: `app/src/ui/Panes.tsx`: một khung khi chỉ có gốc, hai khung khi có mono; dùng `viewer.ts` và `sync-scroll.ts` từ spike (dọn lại thành module, bỏ mã đo).
- Create: `app/src/state/store.ts`: trạng thái app bằng `useReducer` + context (tài liệu đang mở, job hiện tại, sự kiện cuối, lỗi); không thêm thư viện state.

## Tasks & Steps

- [x] Dọn mã spike thành `app/src/pdf/*`; xóa phần đo và checkbox tắt đồng bộ (giữ hàm tắt để test).
- [x] Viết `core_locator.rs` và lệnh `core_info` trả về đường dẫn tìm thấy và kết quả `pdf-translate --version`; màn hình lỗi rõ ràng khi không thấy lõi, kèm lệnh `uv tool install` để sao chép.
- [x] Viết `translate.rs` với process group và đọc stdout theo dòng; stderr vào kênh riêng.
- [x] Giao diện: mở PDF (dialog hoặc kéo thả vào cửa sổ), hiện một khung; bấm Dịch mở bảng tùy chọn, chạy, thanh tiến độ; nút Dừng.
- [x] Khi `done`: đọc `outputs` trong payload, mở mono vào khung phải, giữ khung trái; hiện nút "Mở bản song ngữ" mở dual trong một khung đơn.
- [x] Khi `error` hoặc mã thoát khác 0: hiện thông điệp, 20 dòng stderr cuối và nút mở `run.log`.
- [x] Thử toàn bộ với stub LLM: `.env` trỏ `PDF_TRANSLATE_MODEL=openai/stub`, `PDF_TRANSLATE_API_BASE=http://127.0.0.1:9911/v1`, `OPENAI_API_KEY=stub`.

## Verification

- Dịch `samples/bert/bert.pdf` trang 1-2 bằng stub LLM từ app: thanh tiến độ hiện giai đoạn `glossary` rồi `translate` với phần trăm tăng; khi xong hai khung mở, cuộn đồng bộ.
- Bấm Dừng giữa giai đoạn dịch: trong 10 giây giao diện về trạng thái sẵn sàng, `pgrep -f "pdf2zh|babeldoc"` rỗng.
- Xóa file `.env` rồi bấm Dịch: app báo lỗi dễ hiểu, không treo, có nút mở log.
- Đổi tên tạm `~/.local/bin/pdf-translate` khi chạy dev: app vẫn tìm được lõi qua `uv run` tại gốc repo; chạy ngoài repo thì báo không thấy lõi kèm hướng dẫn cài.
- Kéo thả một PDF vào cửa sổ mở được tài liệu.

## Risk & Rollback

- Process group và SIGTERM trên macOS: `tokio::process::Command::process_group(0)` có trong tokio 1.54; kiểm tra bằng `pgrep` trong tiêu chí.
- Đường dẫn có dấu tiếng Việt và khoảng trắng: truyền tham số dạng mảng, không ghép chuỗi shell.
- Nếu asset protocol là cách mở PDF (từ spike), scope phải cho phép thư mục `<tên>-vi/` cạnh file gốc.

## Ghi chú thực hiện (2026-11-20)

- Đã kiểm trong ứng dụng thật (bản `.app` build bằng `tauri build`, lõi qua `uv run`, LLM giả lập): mở PDF bằng hộp thoại, bấm Dịch, thấy giai đoạn "Rút và soát bảng thuật ngữ" rồi "Dịch và dựng lại PDF" với phần trăm và thời gian, khi xong hai khung tự mở; lỗi hiện ở banner kèm 20 dòng nhật ký cuối và nút mở nhật ký (đã thấy với trang không hợp lệ và PDF scan bị BabelDOC từ chối). Khoảng trang sai được chặn ngay với thông báo rõ.
- Đã kiểm bằng test: spawn, đọc JSONL, hủy dọn cả process group, thoát mã 130 (`cargo test translate_integration -- --ignored`); reducer chuyển trạng thái cho done, lỗi, hủy, thoát bất ngờ (`npm test`); tìm lõi và PATH mở rộng (`cargo test core_locator`).
- Kiểm bằng tay lần hai (2026-11-20, bản build sau khi sửa lỗi review): bấm Dừng ở giai đoạn rút thuật ngữ và ở giai đoạn dịch đều đưa app về trạng thái sẵn sàng với thông báo "Đã dừng việc dịch", bản dịch cũ vẫn mở, không còn tiến trình lõi hay BabelDOC, `result.json` tốt được giữ và lần hủy ghi vào `last-run.json`; kéo một PDF từ Finder thả vào cửa sổ mở được tài liệu và nhận ra bản dịch có sẵn. **Chưa thử**: xóa file cấu hình rồi bấm Dịch (chỉ có kiểm tra tồn tại file trong mã) và đổi tên lõi đã cài toàn cục (máy này chưa cài toàn cục; đã thử đường `uv run`).
- Khác kế hoạch: mã spike (`app/src/spike/`, `spike.rs`) đã gỡ; thêm vitest cho logic giao diện.
- Review độc lập sau khi làm xong đã tìm ra và đã sửa: hủy ở giai đoạn rút thuật ngữ phải chờ hết các khối LLM; SIGTERM đến hai lần khi chạy qua `uv run`; lần dịch lại bị hủy hoặc lỗi ghi đè `result.json` tốt (nay ghi vào `last-run.json`); mất lệnh dừng giữa lúc tìm lõi và có pid; dòng không phải UTF-8 làm đóng pipe; dò lõi không có thời hạn. Các test tương ứng nằm trong `tests/progress-json-smoke.py` và `cargo test`.
