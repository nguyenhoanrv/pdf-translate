---
title: "Dịch trang chỉ có ảnh bằng Apple Vision và tự vẽ chữ"
description: "Trang PDF chỉ có ảnh (slide xuất ảnh, ảnh chụp, có thể cả sách scan) được đọc bằng Apple Vision rồi vẽ lại chữ dịch với màu nền, màu chữ, font và cỡ chữ lấy từ chính ảnh, thay cho ô trắng chữ đen của BabelDOC."
status: completed
priority: P1
effort: 8d
branch: main
tags: [feature, backend, experimental]
blockedBy: []
blocks: []
created: 2026-11-20
---

# Dịch trang chỉ có ảnh bằng Apple Vision và tự vẽ chữ

## Overview

Trang PDF chỉ có ảnh (slide xuất ảnh, ảnh chụp, có thể cả sách scan) được đọc bằng Apple Vision rồi vẽ lại chữ dịch với màu nền, màu chữ, font và cỡ chữ lấy từ chính ảnh, thay cho ô trắng chữ đen của BabelDOC. Người dùng yêu cầu chất lượng tốt nhất (2026-11-20), nên mỗi chỗ phải chọn đều nghiêng về chất lượng hơn là ít mã.

Nguồn gốc: chẩn đoán `plans/reports/debug-261120-1431-slide-anh-layout-xau.md`. Spike ở `plans/reports/assets-261120-slide-anh/spike/` đã cho thấy Vision đọc gần đúng hết 3 slide mẫu, và cách xóa chữ rồi vẽ lại giữ được thẻ màu, màu chữ, icon, chữ tiếng Việt vừa khung.

Sự thật đã kiểm khi lập plan:

- Pipeline coi PDF là scan khi 80% số trang có dưới 50 ký tự (`ocr.is_scanned`), rồi chạy OCRmyPDF + Tesseract và bật `--auto-enable-ocr-workaround` (chữ đen, nền trắng). Quyết định theo cả tài liệu, không theo trang.
- `ProxyState.handle` (`review.py`) nhận một request kiểu OpenAI và tự chạy nháp, soát, chốt chặn số và placeholder; nhận dạng request bằng `BATCH_MARKER = "## Here is the input:"`. Đường mới gọi thẳng hàm này trong tiến trình, không qua HTTP.
- `extract_glossary` đọc chữ từ PDF (`raw_page_texts`), nên một PDF có lớp chữ ẩn do Vision tạo là đủ để dùng lại lượt 0 nguyên vẹn.
- `numpy`, `opencv-python-headless` 5.1 và `pymupdf` 1.28 đã có trong môi trường nhưng chỉ là phụ thuộc gián tiếp qua BabelDOC; Vision cần thêm `pyobjc-framework-Vision` (chỉ macOS).
- Font Noto Sans và Noto Serif (Regular, Bold; 2,2 MB) chỉ có trong cache BabelDOC tự tải (`~/.cache/babeldoc/fonts`).
- App đọc sự kiện `stage` với ba giá trị `ocr | glossary | translate` và mở `<tên>.vi.mono.pdf` (cùng số trang, cùng khổ với bản gốc) và `<tên>.vi.dual.pdf` (trang đôi chiều ngang).

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Đọc chữ bằng Apple Vision](./phase-01-doc-chu-bang-apple-vision.md) | Completed |
| 2 | [Gộp khối và nhận dạng kiểu chữ](./phase-02-gop-khoi-va-nhan-dang-kieu-chu.md) | Completed |
| 3 | [Dịch khối qua lượt 0 và lượt soát](./phase-03-dich-khoi-qua-luot-0-va-luot-soat.md) | Completed |
| 4 | [Vẽ lại trang và xuất PDF](./phase-04-ve-lai-trang-va-xuat-pdf.md) | Completed |
| 5 | [Nối vào pipeline và CLI](./phase-05-noi-vao-pipeline-va-cli.md) | Completed |
| 6 | [Đo chất lượng và chốt mặc định](./phase-06-do-chat-luong-va-chot-mac-dinh.md) | Completed |

Thứ tự là bắt buộc, mỗi phase dùng đầu ra của phase trước. Sáu phase vì mỗi bước (đọc, gộp, dịch, vẽ, nối, đo) có cách kiểm riêng và hỏng theo cách riêng; gộp lại thì không biết lỗi nằm ở bước nào.

## Thiết kế chung

Mã mới nằm trong `src/pdf_translate/imagepage/` (`vision.py`, `layout.py`, `translate.py`, `render.py`, `__init__.py`), khoảng 600 đến 900 dòng. Luồng một trang: ảnh trang → dòng Vision (chữ, khung, độ tin) → khối (đoạn, nút, ô bảng) kèm kiểu chữ → bản dịch từng khối → ảnh đã xóa chữ + chữ dịch vẽ lại thành lớp chữ thật. PDF có lớp chữ vẫn đi qua BabelDOC như cũ; tài liệu trộn được tách theo trang. Ngoài macOS, hoặc khi người dùng chọn `--image-mode babeldoc`, đường cũ (Tesseract + BabelDOC) giữ nguyên.

## Tiêu chí chấp nhận

1. Trên bộ slide mẫu, Vision đọc đúng ít nhất 98% số từ so với bản chép tay (phase 1).
2. Bản dịch không còn ô trắng nào; mọi khối có chữ thường đều được dịch, trừ tên riêng và từ giữ nguyên theo luật dịch (phase 3, 4).
3. Không khối nào tràn khỏi vật chứa của nó (thẻ, nút, ô bảng, mép trang) hay đè lên khối khác; cỡ chữ không nhỏ hơn 70% cỡ gốc; kiểm bằng mã sau khi vẽ (phase 4).
4. Chấm mù trên bộ slide mẫu: bản mới thắng bản hiện tại ở mọi trang, và người dùng duyệt ảnh so sánh (phase 6).
5. Hợp đồng với app không đổi: cùng tên file, cùng số trang và khổ trang, lớp chữ tìm kiếm được, cùng ba giá trị `stage`; `tests/progress-json-smoke.py` vẫn đạt (phase 5).
6. Bài báo có lớp chữ (BERT) vẫn đi đường BabelDOC và cho cùng kết quả; sách scan chỉ chuyển sang đường mới nếu thắng chấm mù trên `samples/scan` (phase 6).
7. Chi phí LLM cho bộ slide mẫu không vượt 1,2 lần đường hiện tại (0,0147 USD cho 3 trang).

## Validation Log

### Session 1 (2026-11-20)

Đã kiểm lại khi lập plan: `is_scanned` theo cả tài liệu; `BATCH_MARKER` và `ProxyState.handle` như mô tả; numpy, OpenCV, PyMuPDF có sẵn qua BabelDOC; font Noto chỉ có trong cache BabelDOC; app chỉ biết ba giá trị `stage`. Không có khẳng định nào sai.

1. Mẫu thêm cho phase 6: em tự dựng (slide HTML xuất thành PDF ảnh), không chờ file thật.
2. Sách scan: chỉ chuyển sang đường mới nếu thắng hoặc hòa trên Attention scan trong chấm mù.
3. Font: đóng gói Noto Sans và Noto Serif (Regular, Bold, OFL) vào package data.
4. Trần chi phí thử nghiệm cả plan: 0,5 USD.

## Ngoài phạm vi

- Không sửa BabelDOC, không đụng đường dịch PDF có lớp chữ.
- Không làm OCR ngoài macOS ngoài Tesseract hiện có; không đóng gói app.
- Lỗi phụ đã thấy khi chẩn đoán (chạy với `-- --debug` thì pipeline báo lỗi vì tên file có `.debug`) không nằm trong plan này.

## Kết quả thực hiện (2026-11-20)

Sáu phase đã làm xong và đạt các tiêu chí 1 đến 7 trên bộ mẫu; người dùng đã duyệt ảnh so sánh (`plans/reports/assets-261120-trang-anh-eval/`) và đóng plan ngày 2026-11-20. Báo cáo đo: `plans/reports/eval-261120-trang-anh-ve-lai-chu.md`.

- Quyết định lệch với plan: `auto` không áp cho sách scan (đường mới thắng 1/4 trang Attention scan); nhận dạng bằng `is_document_page` (từ 20 dòng, chiều cao dòng trung vị dưới 2% chiều cao trang).
- Mono giữ dung lượng 1,2 lần bản gốc (ảnh gốc giữ nguyên byte, chỗ xóa là mảng PNG nhỏ); bản song ngữ chứa cả bản gốc nên nặng gấp khoảng 2 lần, tiêu chí 1,5 lần chỉ áp cho mono.
- Chưa làm: mở mono trong app (`npm run tauri dev`), trang xoay (bị loại khỏi đường mới), chữ nghiêng, ảnh chụp thật.
