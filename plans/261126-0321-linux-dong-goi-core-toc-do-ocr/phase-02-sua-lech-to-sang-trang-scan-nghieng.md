---
title: "Phase 2: Sửa lệch tô sáng trang scan nghiêng"
status: done
priority: P1
effort: "4h"
dependencies: []
---

# Phase 2: Sửa lệch tô sáng trang scan nghiêng

## Goal

Ô của đoạn (`src_box` trong `paragraphs.json`) khớp với chữ trên PDF gốc nghiêng mà app hiển thị bên trái: lệch ≤ 1 pt ở trang nghiêng 1° (hiện tối đa khoảng 5 pt).

## Bối cảnh

- `ocr_pdf` chạy OCRmyPDF với `--deskew`: ảnh trang được xoay thẳng (Pillow `rotate(góc)` quanh tâm ảnh, giữ nguyên kích thước) rồi mới OCR. File ra (`<tên>.ocr.pdf`) có ảnh đã thẳng.
- BabelDOC dịch file `.ocr.pdf`, nên `parmap.py` chuẩn hoá `src_box` theo khung trang đã xoay thẳng. App thì mở **PDF gốc của người dùng** ở khung trái, ảnh vẫn nghiêng. Một điểm cách tâm trang 400 pt lệch khoảng 400 × sin 1° ≈ 7 pt; đoạn thường cách tâm ít hơn nên đo được tối đa khoảng 5 pt.
- Bên phải (bản dịch dựng trên ảnh đã thẳng) không lệch: `dst_boxes` giữ nguyên. Chỉ `src_box` cần đổi về khung ảnh gốc.
- Góc xoay của từng trang hiện không được lưu ở đâu: nó là giá trị trả về của `RapidOcrEngine.get_deskew`, rồi OCRmyPDF dùng và bỏ.
- Phải xác nhận trước khi sửa: khung trái của app thật sự là PDF gốc chứ không phải `.ocr.pdf` (xem bước 1).

## Files to Create / Modify

- Modify: `src/pdf_translate/ocr_rapid.py` (ghi góc từng trang ra file ghi chú)
- Modify: `src/pdf_translate/ocr.py` (đặt đường dẫn file ghi chú cho tiến trình con, đọc góc về)
- Modify: `src/pdf_translate/pipeline.py` (chuyển các góc cho bước dựng bản đồ đoạn)
- Modify: `src/pdf_translate/parmap.py` (xoay `src_box` ngược về khung ảnh gốc)
- Create: `tests/deskew-box-check.py`

## Tasks & Steps

1. **Xác nhận và đo.** Đọc `app/src` để chắc khung trái là PDF gốc (`result.json` không đưa `.ocr.pdf` cho khung trái). Dựng PDF scan nghiêng 1° (như `tests/ocr-rapid-check.py`), chạy pipeline với LLM giả, rồi so `src_box` với vị trí chữ thật trên PDF gốc (từ ảnh gốc hoặc từ đáp án đã biết). Ghi số lệch đo được làm mốc.
2. **Lấy góc từng trang.** Tìm cách biết số trang trong `get_deskew(input_file, options)`: thử tên file ảnh OCRmyPDF đưa vào (có số trang không?) trên OCRmyPDF 17.10. Nếu không có, tìm đường khác (ví dụ `options` hay thứ tự gọi) bằng thử nghiệm, không đoán. Ghi `{trang: góc}` vào file JSON do `ocr_pdf` đặt tên qua biến môi trường cho tiến trình con. Một bài kiểm phải bắt được việc tên file đổi khi nâng OCRmyPDF (rủi ro đã ghi ở plan).
3. **Chuyển góc đến bản đồ đoạn.** `ocr_pdf` đọc file ghi chú sau khi OCRmyPDF xong và trả thêm `{trang: góc}`; `pipeline.py` truyền cho bước dựng `paragraphs.json`.
4. **Xoay ngược `src_box`.** Trong `parmap.py`, với trang có góc khác 0, đưa bốn góc của ô (điểm PDF, quanh tâm trang đúng phép xoay của OCRmyPDF/Pillow) về khung ảnh gốc, lấy hộp bao. Kiểm dấu bằng bài kiểm, như đã làm cho `get_deskew`. Trang không có góc (PDF có lớp chữ, trang ảnh đi đường vẽ lại) không đổi.
5. **Bài kiểm `tests/deskew-box-check.py`:** PDF scan nghiêng ±1° và 0 độ; sau khi chạy dựng bản đồ, ô của một đoạn dài nằm trong ≤ 1 pt so với hộp chữ thật trên ảnh gốc; trang không nghiêng không đổi byte nào của `src_box`; `dst_boxes` không đổi.
6. Chạy `tests/progress-json-smoke.py --scan`, `tests/toc-page-check.py` và các bài kiểm bản đồ đoạn có sẵn (`tests/*parmap*`, nếu có) để chắc không vỡ hợp đồng `paragraphs.json`.

## Verification

```bash
uv run python tests/deskew-box-check.py
```

```bash
uv run python tests/progress-json-smoke.py --scan
```

Cả hai đạt; số lệch đo ở bước 1 giảm từ khoảng 5 pt xuống ≤ 1 pt trên trang nghiêng 1°.

## Risks

- **Tên file ảnh trang của OCRmyPDF không ổn định** giữa các bản: chặn bản `<18` đã có, và bài kiểm ở bước 5 báo ngay khi tên đổi.
- **Chồng lệch với mục lục:** `tocpage` đã tự chỉnh theo góc còn lại của khung trang (`frame.angle`); không đổi chỗ đó, chỉ đảm bảo bản đồ `toc` không bị xoay ngược hai lần.
- **Hộp bao của ô đã xoay** rộng hơn chữ một chút (nghiêng 1° thì không đáng kể); chấp nhận.

## Todo

- [x] Xác nhận khung trái là PDF gốc, đo mốc lệch
- [x] Lấy góc từng trang từ plugin
- [x] Xoay ngược `src_box` trong `parmap.py`
- [x] `tests/deskew-box-check.py`
- [x] Các bài kiểm có sẵn vẫn đạt
