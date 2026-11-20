---
phase: 3
title: "Chỉnh cấu hình: QPS, luồng, model lượt 0"
status: completed
priority: P1
effort: "4h"
dependencies: [2]
---

# Phase 3: Chỉnh cấu hình: QPS, luồng, model lượt 0

## Goal

Tìm cấu hình rẻ và nhanh nhất mà không đổi thuật toán: QPS, số luồng lượt 0, và model rẻ hơn cho lượt 0, mỗi thứ đo riêng trên BERT trọn bài.

## Bối cảnh

- `Settings.qps` mặc định 4, đọc từ `PDF_TRANSLATE_QPS`; QPS được truyền cho cả lượt 0 và pdf2zh_next (`--qps`).
- `Settings.workers` mặc định 4 nhưng không có biến môi trường hay cờ dòng lệnh để đổi.
- `PDF_TRANSLATE_GLOSSARY_MODEL` và `--glossary-model` đã có.

## Files to Create / Modify

- Modify: `src/pdf_translate/config.py` (đọc `PDF_TRANSLATE_WORKERS`)
- Modify: `src/pdf_translate/cli.py` (cờ `--workers`)
- Modify: report của plan (phần Phase 3)
- Mặc định mới **chưa** đổi ở phase này; phase 6 chốt.

## Tasks & Steps

- [ ] Thêm `PDF_TRANSLATE_WORKERS` và `--workers` theo đúng mẫu của `--qps`.
- [ ] Thử QPS trên BERT trọn bài: 8 rồi 16 (giữ workers 4). Ghi phút, USD, số lỗi 429 trong `run.log`. Dừng tăng khi gặp 429 lặp lại hoặc thời gian không giảm nữa.
- [ ] Với QPS tốt nhất, thử workers 8 rồi 16 cho lượt 0; chỉ đo `timing.glossary_s` bằng `uv run pdf-translate glossary samples/bert/bert.pdf ...` để khỏi tốn lượt dịch.
- [ ] Thử một hoặc hai model rẻ, nhanh cho lượt 0 qua `--glossary-model` (chọn bằng giá trên trang model của OpenRouter tại thời điểm chạy; ghi tên model và giá vào report). Chỉ chạy `pdf-translate glossary` trên BERT và Attention (không dịch), so CSV với CSV gốc ở phase 2: số mục, số mục khác bản dịch, và đọc tay các mục khác.
- [ ] Model lượt 0 nào làm CSV tệ hơn rõ (sai thuật ngữ ngành, giữ tiếng Anh thường từ) thì loại ngay; model còn lại phải qua chấm mù trên bản dịch trọn bài.
- [ ] Với tổ hợp tốt nhất, chạy trọn BERT và Attention `--pages 1-5,10-12` <!-- Updated: Validation Session 1 - trần 1 USD -->, `import-pdf --system pdf-cost-config`, `render --round <N> --systems pdf-cost-baseline,pdf-cost-config`, chấm bằng subagent không xem khóa, `score`.

## Verification

- Bảng trong report có một hàng cho mỗi cấu hình đã thử.
- Chấm mù `pdf-cost-config` so với `pdf-cost-baseline` không thua; tham khảo Attention trang 10-12 vẫn 0 mục bị dịch.
- Test gieo lỗi không cần chạy lại (không đổi model soát hay logic soát).

## Risk Assessment

- QPS cao làm OpenRouter trả 429 và `llm.py` chờ thử lại, có thể chậm hơn: tín hiệu là số lỗi trong `run.log` và thời gian tăng; phản ứng là quay về QPS thấp hơn.
- Model rẻ cho lượt 0 dở thì cả bản dịch dở vì bảng thuật ngữ áp thẳng: phản ứng là giữ model mặc định cho lượt 0 và ghi lý do.

## Ghi chú

- Hoàn tất 2026-11-20 theo ngân sách rút gọn (Validation Session 3): đo bằng `glossary` và BERT trang 1-3 với `--glossary`, không dịch trọn bài ở từng cấu hình. Kết quả trong report, mục Phase 3.
- Phát hiện: số request dịch song song của pdf2zh_next bằng QPS; lượt 0 chậm do các đợt soát bảng tuần tự, không do số luồng.
- Mặc định mới QPS 8, workers 8. Không thử model rẻ cho lượt 0 (lượt 0 chỉ 12-19% tiền). Cổng chấm mù chạy một lần ở phase 6.
