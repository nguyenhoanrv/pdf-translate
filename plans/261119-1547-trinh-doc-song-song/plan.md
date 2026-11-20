---
title: "Trình đọc PDF song song gốc/dịch (Tauri 2 + PDF.js)"
description: "Ứng dụng macOS mở một PDF tiếng Anh, bấm dịch bằng lõi pdf-translate có tiến độ, rồi đọc trang gốc và trang dịch cạnh nhau với cuộn đồng bộ, mục lục, tìm kiếm và mở lại bản đã dịch."
status: completed
priority: P1
effort: 17d
branch: main
tags: [feature, frontend, desktop, tauri, pdfjs]
blockedBy: []
blocks: []
created: 2026-11-19
---

# Trình đọc PDF song song gốc/dịch

## Overview

Ứng dụng macOS mở một PDF tiếng Anh, bấm dịch bằng lõi `pdf-translate` có tiến độ, rồi đọc trang gốc và trang dịch cạnh nhau với cuộn đồng bộ, mục lục, tìm kiếm và mở lại bản đã dịch. Lõi dịch đã xong dưới dạng CLI (`src/pdf_translate/`); plan này chỉ thêm lớp đọc và một thay đổi nhỏ ở lõi để báo tiến độ dạng máy đọc được. Phase 1 là spike có thời hạn để kiểm chứng stack trước khi làm tiếp.

Sự thật về lõi mà thiết kế dựa vào (đã kiểm tra trên `spike/out/`): bản `<tên>.vi.mono.pdf` có **cùng số trang và cùng khổ** với bản gốc, nên trình đọc chỉ cần mở hai PDF và đồng bộ theo chỉ số trang cộng phần lẻ trong trang. Bản `<tên>.vi.dual.pdf` là trang đôi khổ rộng gấp đôi (gốc trái, dịch phải), mở như PDF thường. Cả mono lẫn dual **giữ mục lục** (outline 22 mục của Attention còn nguyên) và giữ lớp chữ để tìm kiếm.

## Quyết định đã chốt (phỏng vấn 2026-11-19)

| Chủ đề | Quyết định | Lý do |
|---|---|---|
| Stack giao diện | Tauri 2 + PDF.js, giao diện React + TypeScript, mã trong `app/` của repo này | Bundle nhỏ, PDF.js có sẵn render, mục lục, tìm kiếm, chọn chữ; mở đường Windows/Linux và dễ nhận contributor hơn SwiftUI/PDFKit. Một repo để app và lõi đổi hợp đồng cùng commit. |
| Tích hợp lõi | App spawn `pdf-translate translate ... --progress-json`, đọc JSONL trên stdout | Ít phụ thuộc nhất, CLI vẫn dùng độc lập, hủy là kill tiến trình. |
| Nguồn tiến độ | `pipeline.py` gọi API `pdf2zh_next.high_level.do_translate_async_stream` thay vì spawn executable | pdf2zh_next chỉ in thanh rich (không thấy khi chạy qua pipe); API phát `progress_update` có phần trăm và tên giai đoạn. pdf2zh_next vẫn chạy BabelDOC trong subprocess riêng. |
| Tính năng v1 | Mở PDF, dịch có tiến độ và hủy, hai khung cuộn đồng bộ, mục lục, tìm kiếm, mở lại bản đã dịch, mở bản dual | Người dùng chọn; màn hình cài đặt key/model **không** thuộc v1, app chỉ cho chọn file `.env`. |
| Phiên bản thư viện | Bản mới nhất lúc bắt đầu spike: Tauri 2.12, pdfjs-dist 6.5, React 19, Vite 8, TypeScript 6, Node 22.13+ | Đã đối chiếu Context7 và registry ngày 2026-11-19 (bảng trong Validation Log). |
| Đóng gói | v1 chỉ chạy từ mã nguồn (`npm run tauri dev`) | Lõi Python (BabelDOC có Rust, ONNX, font tải lúc chạy, Tesseract) chưa đáng đóng gói ở v1. |
| Sửa bản dịch tại chỗ | Không, để v2 | PDF.js không sửa chữ trong PDF; sửa thật là sửa glossary/review rồi dịch lại. v1 chỉ hiển thị glossary đã dùng (chỉ xem). |

## Non-goals

Backend, tài khoản, thanh toán, model cục bộ, DOCX/PPTX, mobile, web, tự viết layout engine (đã chốt trong `plans/reports/advise-261119-1540-pdf-translate-opensource-preview.html`). Thêm cho v1 này: màn hình nhập key, sửa tại chỗ, đóng gói `.app`/`.dmg`, tự cập nhật, nhiều job song song.

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Spike: hai PDF cuộn đồng bộ trên Tauri + PDF.js](./phase-01-spike-dong-bo-cuon.md) | Completed |
| 2 | [Lõi: `--progress-json` và tiến độ từ API pdf2zh_next](./phase-02-core-progress-json.md) | Completed |
| 3 | [App: mở PDF, bấm dịch, tiến độ, hủy, mở kết quả](./phase-03-app-shell-translate.md) | Completed |
| 4 | [Trình đọc: mục lục, tìm kiếm, zoom, chế độ dual](./phase-04-reader-features.md) | Completed |
| 5 | [Mở lại bản đã dịch và danh sách gần đây](./phase-05-recents-reopen.md) | Completed |
| 6 | [Tài liệu và hoàn thiện](./phase-06-docs-polish.md) | Completed |

Phase 1 là cổng: chỉ sang phase 3 khi spike đạt tiêu chí. Phase 2 (Python) và phase 1 (TypeScript/Rust) không đụng file nhau nên có thể làm song song, nhưng phase 3 cần cả hai.

## Hợp đồng app ↔ lõi (ổn định qua các phase)

Lệnh: `pdf-translate translate <pdf> --progress-json [--out DIR] [--env-file F] [--pages ...] [--no-review] [--ignore-cache]`. Khi có `--progress-json`, stdout chỉ chứa JSON mỗi dòng một sự kiện, log người đọc chuyển sang stderr. Sự kiện: `stage` (ocr | glossary | translate), `progress` (stage, percent, current, total), `done` (kèm nội dung `result.json`), `error` (message, log_path). Mã thoát khác 0 khi lỗi. Hợp đồng này cố định để v2 có thể đổi cách tìm lõi (sidecar đóng gói) mà không đổi app.

## Success Criteria

- [x] Spike đạt mọi tiêu chí trong phase 1, có ghi nhận số đo (thời gian mở, bộ nhớ, độ lệch cuộn). *Một phần: mọi số đo đã ghi trong `plans/reports/spike-261120-tauri-pdfjs-sync-scroll.md`; bộ nhớ sau ba lượt cuộn tài liệu 320 trang là 0,6 đến 0,8 GB (nhỉnh hơn mốc 600 MB, không tăng đều) và chưa thử cuộn bằng trackpad vật lý. Người dùng đã chấp nhận mức bộ nhớ này cho v1 (2026-11-20); nếu sau này thấy nặng thì giảm kích thước canvas.*
- [x] Từ app, dịch `samples/bert/bert.pdf` trang 1-2 qua máy chủ LLM giả lập `tests/stub-llm.py`: thanh tiến độ chạy, kết quả mở tự động hai khung.
- [x] Mở `samples/attention/attention-is-all-you-need.pdf` cùng bản mono: mục lục 22 mục nhảy đúng cả hai khung, tìm "chú ý" trong khung dịch có kết quả và tô sáng. *Kiểm trong ứng dụng thật: mục lục nhảy đúng cả hai khung, "chú ý" ra 76 kết quả có tô sáng.*
- [x] Mở lại một bản đã dịch từ danh sách gần đây không gọi LLM.
- [x] Hủy giữa chừng không để lại tiến trình `pdf2zh_next` mồ côi. *Kiểm trong ứng dụng thật ở cả giai đoạn thuật ngữ lẫn giai đoạn dịch, và bằng test Rust và Python.*
- [x] README có mục chạy trình đọc từ mã nguồn; người mới clone làm theo được. *Clone sạch làm theo README qua trong 98 giây trên máy đã có toolchain; chưa có người khác làm.*

## Rủi ro chính

Xem từng phase; tóm tắt: (1) WKWebView với worker PDF.js và range request qua asset protocol, (2) vòng lặp phản hồi khi đồng bộ cuộn, (3) API `ConfigManager`/`SettingsModel` của pdf2zh_next không ổn định giữa các bản, (4) app mở từ Finder không có PATH của shell nên không thấy `pdf-translate`, `uv`, `tesseract`, (5) bộ nhớ với PDF 300 trang.

<!-- slug: trinh-doc-song-song -->

## Validation Log

### Phiên phỏng vấn 1 (2026-11-19, 8 câu, trả lời từng câu)

| Câu hỏi | Trả lời | Áp vào |
|---|---|---|
| Stack giao diện? | Tauri 2 + PDF.js | Phase 1, 3, 4 |
| Gọi lõi thế nào? | Subprocess CLI + JSONL trên stdout | Hợp đồng app ↔ lõi, phase 2, 3 |
| Tính năng v1 ngoài ba thứ bắt buộc? | Mục lục, tìm kiếm, mở lại bản đã dịch; không có màn hình cài đặt key/model | Phase 4, 5; app chỉ chọn file `.env` |
| Đóng gói macOS? | Chỉ chạy từ mã nguồn ở v1 | Non-goals, phase 6 |
| Sửa bản dịch tại chỗ? | Không, để v2 | Non-goals; tab Thuật ngữ chỉ xem (phase 4) |
| Nguồn tiến độ? | Gọi API Python `do_translate_async_stream` trong tiến trình | Phase 2 (kèm phương án dự phòng) |
| Frontend trong Tauri? | React + TypeScript | Phase 1 scaffold `react-ts` |
| Mã app đặt đâu? | `app/` trong repo này | Mọi đường dẫn trong các phase |

### Kiểm chứng thư viện (Context7 API, registry npm/PyPI/crates.io, mã nguồn gói; 2026-11-19)

| Thư viện | Bản mới nhất | Điều đã xác nhận |
|---|---|---|
| Tauri (`tauri` crate, `@tauri-apps/cli`, `@tauri-apps/api`) | 2.12.7 / 2.12.6 / 2.12.5 | `Emitter::emit`; asset protocol trả 206 cho Range; `dragDropEnabled` mặc định bật; `onDragDropEvent` có `paths` |
| create-tauri-app | 4.7.5 | cờ `-t/--template react-ts`, `-m/--manager npm`, `-y/--yes`; template sinh React ^19.1, Vite ^8, TypeScript ~6.0 |
| plugin fs / dialog / store | 2.7.1 / 2.8.4 / 2.5.1 | tên quyền `fs:allow-read-file`, `fs:scope`, `dialog:allow-open`, `store:allow-load/get/set/save`; `Store.load()` |
| pdfjs-dist | 6.5.438 (không phải 5.x như bản nháp đầu) | export `PDFViewer`, `EventBus`, `PDFLinkService`, `PDFFindController`, `GenericL10n` từ `web/pdf_viewer.mjs`; worker `build/pdf.worker.min.mjs`; `getOutline`, `getDestination`, `getPageIndex`; sự kiện `find`, `updatefindmatchescount`, `pagechanging`, `scalechanging`, `updateviewarea`; yêu cầu Node 22.13+ |
| tokio | 1.54.1 | `Command::process_group`, `kill_on_drop` |
| pdf2zh-next / babeldoc | 2.10.2 / 0.7.1 | trùng bản đang cài; `do_translate_async_stream` và `ConfigManager().initialize_config()` đọc từ mã nguồn bản này |
| fix-path-env | không có trên crates.io | chỉ là dependency git; plan tự ghép PATH |

Kiểm chứng đã làm trước khi viết plan: mono cùng số trang và khổ với gốc, dual là trang đôi khổ rộng, outline được giữ ở mono và dual (pypdfium2 trên `spike/out/`); pdf2zh_next không in tiến độ qua pipe, API phát `progress_update` (đọc mã nguồn pdf2zh_next 2.10.2 và BabelDOC 0.7.1 trong `.venv`). Máy chưa có Rust và pnpm, có Node 24 và Xcode.
