---
phase: 1
title: "Bài kiểm lõi đóng gói sạch và bản ghi module"
status: pending
priority: P1
effort: "3h"
dependencies: []
---

# Phase 1: Bài kiểm lõi đóng gói sạch và bản ghi module

## Goal

Có một lệnh chạy mọi đường của lõi đóng gói trong môi trường sạch, chặn mạng, đo kích thước, và (khi bật) ghi lại mọi module được nạp ở mọi tiến trình; chạy trên lõi hiện tại để lấy số nền.

## Bối cảnh

- `spike/ocr-scan/run-bundled-core.sh` đã chạy ba đường `translate` (PDF có chữ, scan `--ocr force`, slide) với LLM giả `tests/stub-llm.py`, `HOME` rỗng và proxy trỏ vào cổng đóng. Chưa có `glossary`, `ocr`, `annotate`, `assist`, `check`, chưa đo kích thước, chưa ghi module.
- Bản ghi module dùng trong báo cáo brainstorm: một `sitecustomize.py` đặt trước `site-packages` trên `PYTHONPATH`, ghi `sys.modules` lúc thoát vào một file theo pid. Tiến trình con (BabelDOC chạy qua `multiprocessing`, `python -m ocrmypdf`) thừa hưởng `PYTHONPATH` nên cũng được ghi.
- Lệnh khởi chạy `bin/pdf-translate` tự đặt `PYTHONPATH`, nên chế độ ghi module phải gọi thẳng `python/bin/python3 -m pdf_translate.cli` với cùng các biến như lệnh khởi chạy. Chế độ thường vẫn đi qua `bin/pdf-translate` để kiểm luôn lệnh khởi chạy.
- Phase 4 có thể thêm `sitecustomize.py` vào lõi (đường dự phòng); nếu vậy, `sitecustomize.py` của bài kiểm phải gọi tiếp bản của lõi thay vì che mất nó.

## Files to Create / Modify

- Create: `tests/bundled-core-check.sh` — chạy các đường trên lõi đóng gói; tham số `CORE=` (mặc định `app/src-tauri/resources/core`), `TRACE=1` bật ghi module, in kích thước thô và nén gzip.
- Create: `tests/bundled-trace/sitecustomize.py` — ghi `sys.modules` (tên và `__file__`) của tiến trình vào thư mục trong `IMPORT_TRACE_OUT`.
- Create: `tests/bundled-unused-report.py` — đọc các file ghi module, in các gói cấp cao nhất trong `site-packages` không được nạp ở đường nào, kèm kích thước, xếp giảm dần.
- Create: báo cáo `plans/reports/eval-<ngày>-giam-kich-thuoc-loi-dong-goi.md` — số nền, và mỗi phase sau thêm một dòng.

## Tasks & Steps

1. Viết `tests/bundled-core-check.sh` từ `spike/ocr-scan/run-bundled-core.sh`, giữ cách chặn mạng và `HOME` rỗng. Các đường, mỗi đường in một dòng `ok`/`LỖI` kèm thời gian:
   - `translate --help` có `--progress-json`;
   - `translate` `samples/bert/bert.pdf --pages 1`, `samples/scan/attention-scanned.pdf --pages 1 --ocr force`, `samples/slides/dark-deck.pdf --pages 1-2`, mỗi lần kiểm `result.json` có `status` thành công và số đoạn > 0;
   - `glossary` trên `samples/bert/bert.pdf --pages 1`;
   - `ocr` trên một PDF scan một trang (lệnh `ocr` không có `--pages`: tách trang 1 của `samples/scan/attention-scanned.pdf` ra thư mục tạm bằng python của lõi và `pikepdf`);
   - `annotate` trên bản dịch của lần `translate` đầu, với một `notes.json` nhỏ dựng theo định dạng trong `tests/annotate-check.py`;
   - `assist --stdio` với một yêu cầu Explain và một yêu cầu chat theo định dạng trong `tests/assist-smoke.py`, chờ `done` rồi đóng stdin;
   - `check --env-file` với một file env tạm chứa key giả, `PDF_TRANSLATE_MODEL=openai/stub` và `PDF_TRANSLATE_API_BASE` trỏ vào LLM giả (như `tests/check-command-check.py`), kiểm dòng JSON in ra có `"ok": true`.
   Thoát khác 0 nếu có đường lỗi.
2. In kích thước: `du -sm` của lõi và số MB của `tar | gzip -6`.
3. `TRACE=1`: gọi thẳng `python/bin/python3 -m pdf_translate.cli` với `PYTHONPATH=tests/bundled-trace:$CORE/site-packages` và các biến của lệnh khởi chạy (đọc từ `bin/pdf-translate`, không chép tay hai nơi nếu tránh được), đặt `IMPORT_TRACE_OUT`; xong thì chạy `tests/bundled-unused-report.py`.
4. Chạy cả hai chế độ trên lõi hiện tại (dựng lại bằng `app/scripts/build-core.sh` nếu lõi trong máy cũ hơn HEAD). Ghi vào báo cáo: kích thước thô và nén, thời gian từng đường, danh sách gói không được nạp với kích thước.

## Verification

```bash
zsh tests/bundled-core-check.sh
TRACE=1 zsh tests/bundled-core-check.sh
```

Lần đầu: mọi đường `ok`, in khoảng 1.344 MB thô và 573 MB nén. Lần hai: có báo cáo gói không được nạp, trong đó phải thấy `tokenizers`, `huggingface_hub`, `hf_xet` (như bản ghi của báo cáo brainstorm); nếu `assist`, `annotate`, `glossary` hay `check` nạp thêm gói nào trong danh sách đó thì ghi rõ vào báo cáo.

## Risks

- `assist` chạy thường trực: bài kiểm phải có thời hạn (ví dụ 60 giây) để không treo khi lõi lỗi.
- Cổng của LLM giả trùng với tiến trình khác: dùng cổng riêng cho bài này, dừng LLM giả khi thoát kể cả khi lỗi (`trap`).

## Todo

- [x] `tests/bundled-core-check.sh` đủ các đường, chặn mạng, có thời hạn và `trap`
- [x] `tests/bundled-trace/sitecustomize.py` và `tests/bundled-unused-report.py`
- [x] Số nền ghi vào báo cáo
