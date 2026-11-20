# PDF Translate: trình đọc song song

Ứng dụng macOS (Tauri 2, PDF.js, React, TypeScript) cho `pdf-translate`. Cách cài và chạy nằm ở mục "Trình đọc song song" của [README gốc](../README.md). Giấy phép AGPL-3.0-or-later như phần còn lại của repo.

## Cấu trúc

| Thư mục | Nội dung |
|---|---|
| `src/pdf/` | `viewer.ts` bọc PDF.js; `sync-scroll.ts` đồng bộ cuộn theo (trang, phần lẻ trang); `reader.ts` điều phối hai khung, zoom chung, nhảy trang; `outline.ts`, `search.ts`, `glossary-csv.ts` |
| `src/translate/` | `client.ts`: nơi duy nhất định nghĩa hợp đồng với lõi (kiểu sự kiện JSONL, lệnh Rust, tên kênh sự kiện) |
| `src/state/` | `store.ts` (reducer, có test), `controller.ts` (luồng mở, dịch, hủy, gần đây), `settings.ts` (lưu bằng plugin store) |
| `src/ui/` | Các thành phần giao diện: thanh công cụ, tiến độ, nhật ký, tùy chọn dịch, thanh bên, màn hình đầu, phím tắt |
| `src-tauri/src/` | `core_locator.rs` tìm lõi; `translate.rs` chạy lõi như tiến trình con trong process group riêng; `recents.rs` dò bản dịch có sẵn và danh sách gần đây |

## Hợp đồng với lõi

App chạy `pdf-translate translate <pdf> --progress-json [--env-file F] [--pages P] [--no-review] [--ignore-cache]` và đọc JSON mỗi dòng trên stdout: `stage`, `progress`, `done`, `error`. Mô tả đầy đủ ở README gốc và `src/pdf_translate/events.py`. Rust chuyển sự kiện cho giao diện qua ba kênh `translate://event`, `translate://stderr`, `translate://exit`.

## Lệnh

```bash
npm install
npm run tauri dev      # chạy thử
npm test               # kiểm thử logic giao diện
npm run tauri build    # tạo .app không ký để thử, không phân phối
```
