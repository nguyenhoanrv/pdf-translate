---
title: "Phase 1: Đưa plugin RapidOCR vào lõi"
status: completed
priority: P1
effort: "3h"
dependencies: []
---

# Phase 1: Đưa plugin RapidOCR vào lõi

## Goal

`ocr_pdf` gọi OCRmyPDF với plugin RapidOCR (PP-OCRv6 small) thay cho Tesseract. Máy không cài Tesseract vẫn OCR được PDF scan.

## Bối cảnh

- Mã gốc: `spike/ocr-scan/ocrmypdf_rapid.py`, đã chạy được và có số đo trong `plans/reports/eval-261125-2133-duong-scan-rapidocr.md`.
- Đường hiện tại: `src/pdf_translate/ocr.py::ocr_pdf` gọi `ocrmypdf -l eng --skip-text --deskew`, rồi `text_on_top` đảo lớp chữ lên trên ảnh. Plugin dùng cùng bộ dựng lớp chữ fpdf2 của OCRmyPDF, nên `text_on_top` giữ nguyên.
- RapidOCR tự tải model (khoảng 31 MB) vào thư mục `models/` của gói ở lần dùng đầu tiên, và không tự kéo `onnxruntime` về (BabelDOC đang kéo về hộ).

## Files to Create / Modify

- Create: `src/pdf_translate/ocr_rapid.py`, plugin OCRmyPDF chuyển từ spike sang.
- Modify: `src/pdf_translate/ocr.py`, thêm `--plugin pdf_translate.ocr_rapid` vào lệnh, sửa thông báo lỗi và docstring.
- Modify: `src/pdf_translate/pipeline.py`, câu mô tả giai đoạn `ocr` ("OCR PDF scan (RapidOCR)").
- Modify: `src/pdf_translate/cli.py`: `--ocr-lang` vẫn giữ nhưng chỉ nhận `eng`, giá trị khác báo lỗi "OCR chỉ hỗ trợ tiếng Anh (nguồn của app)". Help đổi thành "ngôn ngữ của chữ trên bản scan (chỉ eng)".
<!-- Updated: Validation Session 1 - --ocr-lang giữ, chỉ nhận eng -->
<!-- Updated: Validation Session 1 - bỏ hẳn Tesseract, không có cờ dự phòng -->

Lưu ý: không giữ Tesseract làm đường dự phòng. Không thêm `--ocr-engine` hay nhánh nào gọi Tesseract.
- Modify: `pyproject.toml` và `uv.lock`: thêm `rapidocr>=3.10,<3.11` và khai báo rõ `onnxruntime`, `regex`; chặn `ocrmypdf>=17,<18`, vì plugin dựa vào chi tiết bên trong của bản 17.

## Tasks & Steps

1. Chuyển plugin sang `src/pdf_translate/ocr_rapid.py`, giữ đủ các phần đã kiểm trong spike:
   - engine riêng cho mỗi luồng (`threading.local`), và engine chỉ dò dùng riêng cho `get_deskew`, vì RapidOCR nhớ cờ `use_rec` giữa các lời gọi;
   - `Global.use_cls: False` và giữ `Det.unclip_ratio` mặc định;
   - bỏ dòng chữ CJK bằng `regex` `\p{Script=…}`;
   - `reading_order` dùng XY-cut, cắt ở khoảng trống rộng nhất;
   - `get_deskew` lấy trung vị góc cạnh trên của các khung dòng dài;
   - trong hook `initialize`, thay `check_options` của plugin Tesseract có sẵn bằng hàm rỗng;
   - `generate_ocr` trả cây `OcrElement`.
2. Số luồng: đặt `intra_op_num_threads` của ONNX là 1 và để OCRmyPDF chạy song song theo trang (`--jobs` mặc định). Tài liệu plugin của OCRmyPDF yêu cầu engine không tự thêm song song. Đo lại thời gian trên bộ thử 12 trang.
3. Nơi lưu model: đặt `Global.model_root_dir` thành `~/.cache/pdf-translate/rapidocr` (theo Validation Session 1), để model không nằm trong thư mục gói, nơi có thể là chỉ đọc khi đã đóng gói app. Ghi log một dòng khi đang tải model lần đầu. Không có mạng thì báo lỗi rõ ràng: cần tải model lần đầu.
4. Sửa `ocr.py`: thêm `--plugin pdf_translate.ocr_rapid`. Thông báo khi thiếu `ocrmypdf` không còn nhắc `brew install tesseract`. Docstring ghi plugin và lý do chọn (dẫn tới báo cáo).
5. Sửa `pyproject.toml`, rồi chạy `uv lock` và `uv sync`.
6. Chạy pipeline thật với LLM giả trên `spike/out/ocr-scan/{real-scan,synth-scan}.pdf`, Tesseract bị giấu khỏi PATH. So với số của spike (`plugin-deskew` sau khi có thứ tự đọc).

## Verification

- `PATH` không có Tesseract mà `uv run pdf-translate ocr samples/scan/attention-scanned.pdf <out>` vẫn chạy xong.
- Chấm bằng `spike/ocr-scan/scan-ab.py score`: phủ chữ của bộ thử ≥ 96,5% (spike 97,0%), của scan thật ≥ 97,2% (spike 97,7%). Số đoạn trong `paragraphs.json` của bộ thử ≤ 300 (spike 279, Tesseract + deskew 274).
- `result.json` có `timing.ocr_s` để so thời gian với spike (33 giây trên 12 trang, 2 luồng).

## Risks

- **Mẹo `check_options` hỏng khi nâng OCRmyPDF.** Giảm rủi ro bằng cách chặn bản `<18`, và bài kiểm ở phase 2 chạy không có Tesseract nên sẽ báo ngay khi hỏng.
- **Lần dịch scan đầu tiên cần mạng để tải model.** BabelDOC đã như vậy với model bố cục của nó.
- **Chậm hơn Tesseract khoảng 1,5–3 lần** (33 so với 23 giây trên 12 trang có deskew).

## Todo

- [x] Tạo `ocr_rapid.py` từ spike
- [x] Số luồng ONNX = 1, đo thời gian
- [x] Thư mục model trong cache, log tải lần đầu, lỗi khi không có mạng
- [x] Sửa `ocr.py`, `pipeline.py`, `cli.py`
- [x] Sửa `pyproject.toml`, `uv lock`
- [x] Chạy pipeline với LLM giả, không có Tesseract, đạt các ngưỡng trên
