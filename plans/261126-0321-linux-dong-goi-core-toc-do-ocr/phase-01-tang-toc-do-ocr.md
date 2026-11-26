---
title: "Phase 1: Tăng tốc OCR"
status: done
priority: P1
effort: "4h"
dependencies: []
---

# Phase 1: Tăng tốc OCR

## Goal

Giảm thời gian OCR của đường scan ít nhất 25% (bộ thử 12 trang: 29,8 giây xuống còn 22,5 giây hoặc thấp hơn) mà `scan-ab.py gate tess-deskew prod` vẫn đạt ở cả bảy nhóm.

## Bối cảnh

- Số hiện tại (`result.json` → `timing.ocr_s`, 2 luồng OCRmyPDF): bộ thử 29,8 giây, scan thật 12,4, nhóm thêm 32,0. Tesseract + deskew: 23,4, 6,1, 13,8.
- Mỗi trang chạy bộ dò của RapidOCR **hai lần**: một lần ở `get_deskew` (chỉ để lấy góc) rồi một lần ở `generate_ocr` trên ảnh đã xoay thẳng, kèm bộ nhận dạng.
- Mỗi engine chạy ONNX một luồng; số trang song song do OCRmyPDF quyết (`--jobs`, mặc định theo số nhân).
- Chưa đo lần nào xem thời gian nằm ở đâu (dò, nhận dạng, dựng PDF, tối ưu ảnh của OCRmyPDF). Đo trước, chỉnh sau.

## Files to Create / Modify

- Modify: `src/pdf_translate/ocr_rapid.py`
- Modify: `src/pdf_translate/ocr.py` (nếu chỉnh cờ OCRmyPDF)
- Create: `spike/ocr-scan/profile-ocr.py` (đo từng bước trên một trang; chỉ để đo, không vào sản phẩm)

## Tasks & Steps

1. **Đo.** Chạy `profile-ocr.py` trên 3 loại trang (hai cột chữ dày, bảng, nghiêng 2°): giây cho `get_deskew`, dò, nhận dạng, và phần OCRmyPDF còn lại (render, xoay, dựng PDF, tối ưu ảnh). Ghi bảng vào báo cáo. Quyết định các bước dưới theo số đo, không theo phỏng đoán.
2. **Ứng viên, theo thứ tự lợi dự kiến**, mỗi cái đo riêng rồi chạy gate:
   - Thu nhỏ ảnh trước khi dò góc trong `get_deskew` (góc nghiêng không cần độ phân giải đầy đủ), hoặc bỏ lượt dò khi trang đã thẳng rõ ràng.
   - Tăng `Rec.rec_batch_num` và cân lại `Det.limit_side_len`/`Global.max_side_len` cho trang 150–300 dpi.
   - Số luồng ONNX và số `--jobs`: thử `intra_op_num_threads` 1 và 2 với jobs bằng nhân và nhân/2 (RAM đỉnh cũng phải đo).
   - `--optimize 0` hoặc bỏ bước tối ưu ảnh của OCRmyPDF nếu phần đo cho thấy nó đáng kể và kích thước PDF ra không phình quá chấp nhận được.
   - Dùng lại kết quả dò của `get_deskew` cho `generate_ocr` khi góc gần 0 (OCRmyPDF không xoay ảnh nên cùng một ảnh).
3. **Chốt chặn.** Sau mỗi chỉnh: chạy `sh spike/ocr-scan/run-e2e.sh` (bỏ thư mục `prod` cũ để chạy lại) rồi `scan-ab.py gate tess-deskew prod`. Chỉnh nào làm một nhóm không đạt thì bỏ, không nới ngưỡng. Giữ lại các chỉnh qua gate và có lợi thật.
4. Chạy `tests/ocr-rapid-check.py`, `tests/toc-page-check.py` và `tests/progress-json-smoke.py --scan` sau khi chốt.
5. Cập nhật mục "Sau khi đưa vào lõi" của báo cáo `eval-261125-2133-duong-scan-rapidocr.md`: bảng đo từng bước, các chỉnh đã giữ và đã bỏ, thời gian mới.

## Verification

```bash
uv run python spike/ocr-scan/scan-ab.py gate tess-deskew prod
```

Thoát mã 0, và `timing.ocr_s` của `spike/out/ocr-scan/e2e/synth-scan-prod/result.json` ≤ 22,5. Nếu không đạt mức 25% sau khi thử hết ứng viên có lợi, báo cáo ghi số đạt được và các thứ đã thử, không cố ép bằng cách hạ chất lượng.

## Risks

- **Đổi chất lượng ngầm:** hạ độ phân giải dò hay `max_side_len` có thể làm mất dòng chữ nhỏ. Gate theo nhóm và phủ chữ bắt được; xem thêm ảnh so sánh.
- **RAM:** nhiều engine song song, mỗi engine chừng 0,9 GB (đo ở báo cáo Linux). Ghi RAM đỉnh khi đổi số luồng.
- **Nhiễu đo:** máy dùng chung với việc khác; đo mỗi cấu hình ít nhất hai lần và lấy trung vị.

## Todo

- [x] Đo từng bước, ghi bảng
- [x] Thử và chọn các chỉnh qua gate
- [x] Bộ thử ≤ 22,5 giây, gate đạt
- [x] Ba bài kiểm có sẵn đạt
- [x] Cập nhật báo cáo
