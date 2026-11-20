---
phase: 2
title: "Lõi: --progress-json và tiến độ từ API pdf2zh_next"
status: completed
priority: P1
effort: "2d"
dependencies: []
---

# Phase 2: Lõi: `--progress-json` và tiến độ từ API pdf2zh_next

## Goal

Lệnh `pdf-translate translate --progress-json` in mỗi sự kiện tiến độ thành một dòng JSON trên stdout với phần trăm thật của giai đoạn dịch, log người đọc chuyển sang stderr, hủy bằng tín hiệu không để lại tiến trình con.

## Context

- `src/pdf_translate/pipeline.py` hiện spawn executable `pdf2zh_next` qua `run_logged`, in stdout ra màn hình và `run.log`. pdf2zh_next vẽ tiến độ bằng thanh rich nên khi chạy qua pipe không có dòng tiến độ nào (đã kiểm tra `spike/out/attention-is-all-you-need/run.log`).
- `pdf2zh_next.high_level.do_translate_async_stream(settings, file)` là async generator phát sự kiện dict của BabelDOC: `progress_update` (có `stage`, `stage_progress`, `stage_current`, `stage_total`, `overall_progress`, `part_index`, `total_parts`), `finish` (có `translate_result` với `mono_pdf_path`, `dual_pdf_path`, `total_seconds`), `error`. CLI của pdf2zh_next dựng `SettingsModel` bằng `ConfigManager().initialize_config()` đọc `sys.argv`.
- `extract_glossary` trong `glossary.py` đã nhận `log=` và biết số khối; `ocr_pdf` chưa có hook tiến độ.
- Máy chủ giả lập `tests/stub-llm.py` cho phép chạy cả pipeline không tốn API (xem README mục Phát triển).

## Files to Create / Modify

- Create: `src/pdf_translate/events.py`: lớp `Progress` nhỏ với `stage(name, message)`, `progress(stage, percent, current, total)`, `done(result)`, `error(message, log_path)`; chế độ JSONL ghi stdout và flush từng dòng, chế độ thường in log người đọc như hiện nay.
- Modify: `src/pdf_translate/pipeline.py`: thay `run_logged` + executable bằng gọi `do_translate_async_stream`; dựng settings pdf2zh_next bằng `ConfigManager` từ danh sách tham số đang có (giữ nguyên các cờ hiện dùng: openaicompatible, term, glossaries, custom system prompt, pages, dual/mono, ignore-cache, extra_args); ghi log pdf2zh_next vào `run.log` qua `logging` handler thay vì bắt stdout.
- Modify: `src/pdf_translate/glossary.py`: thêm callback `progress=` gọi sau mỗi khối rút thuật ngữ (current/total khối).
- Modify: `src/pdf_translate/cli.py`: cờ `--progress-json` cho `translate`; khi bật, `log` đi stderr, stdout chỉ JSONL; bắt `SIGTERM` và `KeyboardInterrupt` để hủy generator, đóng proxy, thoát mã 130.
- Modify: `result.json` thêm `version` (của pdf-translate), `status` (`ok` | `cancelled` | `error`), `pages` (chuỗi `--pages` nếu có) để app mở lại biết bản dịch có đủ trang không.
- Create: `tests/progress-json-smoke.py`: chạy `pdf-translate translate samples/scan/attention-scanned.pdf --pages 1-2 --progress-json` qua stub LLM, kiểm tra mọi dòng stdout là JSON, có ít nhất một `progress` với `stage == "translate"` và percent tăng, kết thúc bằng `done` có `outputs` tồn tại.
- Modify: `README.md` mục Dùng (một dòng về `--progress-json`) và mục Phát triển (lệnh chạy smoke test).

## Tasks & Steps

- [x] Thăm dò trong một script tạm (scratchpad) cách dựng settings không qua `sys.argv`: thử `ConfigManager().initialize_config()` sau khi tạm gán `sys.argv`, hoặc dựng `SettingsModel` trực tiếp từ `pdf2zh_next.config.model`. Chọn cách ít phụ thuộc chi tiết nội bộ nhất và ghi lý do vào docstring.
- [x] Viết `events.py` và nối vào `pipeline.translate` qua tham số `progress` (mặc định in như cũ).
- [x] Chuyển bước dịch sang `asyncio.run(...)` quanh `do_translate_async_stream`; ánh xạ `progress_update` → `progress(stage="translate", percent=overall_progress, ...)`, `finish` → đường dẫn mono/dual, `error` → `RuntimeError` như hiện nay.
- [x] Thêm tiến độ cho lượt 0 theo khối; OCR chỉ phát `stage`.
- [x] Xử lý hủy: `SIGTERM` → hủy task asyncio, pdf2zh_next tự dừng subprocess BabelDOC; kiểm tra bằng `pgrep -f babeldoc` sau khi hủy.
- [x] Viết smoke test và chạy; so sánh PDF ra với lần chạy executable cũ (cùng số trang, cùng outline) để chắc không đổi hành vi dịch.
- [x] Siết phiên bản `pdf2zh-next` trong `pyproject.toml` về `>=2.10.2,<2.11` nếu API `ConfigManager` được dùng trực tiếp, kèm chú thích lý do.

## Verification

- `uv run python tests/progress-json-smoke.py` thoát 0 (cần `tests/stub-llm.py` chạy ở cổng 9911).
- `uv run pdf-translate translate samples/bert/bert.pdf --pages 1 --progress-json ... | head -3` cho ba dòng JSON hợp lệ, không lẫn log.
- Chạy không có `--progress-json`: màn hình và `run.log` vẫn có log người đọc như trước; `eval/review-seeded.py` vẫn chạy được.
- Gửi `SIGTERM` giữa giai đoạn dịch: tiến trình thoát trong 10 giây, `pgrep -f babeldoc` rỗng, `result.json` có `status: cancelled`.

## Risk & Rollback

- `ConfigManager` đổi API ở bản pdf2zh_next sau: đã siết phiên bản; khi nâng cấp phải chạy lại smoke test.
- Nếu không dựng được settings qua API trong một ngày: phương án dự phòng là giữ spawn executable, phát `stage` và số request proxy đã xử lý (`ProxyState.stats`) làm tiến độ không xác định; app vẫn hoạt động với hợp đồng JSONL như cũ, chỉ thiếu phần trăm. Ghi lựa chọn vào `plan.md`.
