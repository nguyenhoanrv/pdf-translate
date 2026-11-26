---
title: "Phase 3: Backend RapidOCR cho trang ảnh trên Linux"
status: done
priority: P1
effort: "7h"
dependencies: [1]
---

# Phase 3: Backend RapidOCR cho trang ảnh trên Linux

## Goal

Lõi dòng lệnh dịch được slide ảnh, ảnh chụp và scan trên máy không có Apple Vision: `--image-mode auto` chọn đường vẽ lại với RapidOCR, và bước nhận ra trang scan dày chữ chạy bằng chính engine đó.

## Bối cảnh

- Điểm nối đã sạch: `imagepage/vision.py::recognize(image, languages)` nhận ảnh BGR và trả `[(chữ, độ tin, khung dòng px, [Word])]`; mọi thứ phía sau (`layout.py`, `render.py`, `translate.py`) chỉ dùng `Line` và `Word`. Chỉ cần một backend thứ hai cho `recognize`.
- Chỗ đang buộc vào Vision: `vision_available()` (dùng ở `imagepage/__init__.py::detect_pages` và `pipeline.py`), câu chữ "Apple Vision" ở log và thông báo giai đoạn, lỗi của `--image-mode overlay`, và ngưỡng `is_document_page` (chiều cao dòng trung vị, 20 dòng) đo trên dòng của Vision.
- Cấu hình RapidOCR cho trang ảnh đã chốt ở `plans/reports/eval-261125-1239-ocr-linux-thay-apple-vision.md`: `use_cls: False`; `Det.unclip_ratio` 1,8; thu khung dòng chiều dọc bằng `layout._ink` (không dùng Otsu, không thu chiều ngang); nới khung từ 0,16 chiều cao dòng về hai phía không lấn từ kề; bỏ dòng CJK. Bản chốt qua chốt chặn theo nhóm. Mã thử nằm ở `spike/ocr-linux/run-engine.py` (engine `rapid`).
- Đường scan (phase trước) dùng cấu hình khác: `unclip_ratio` mặc định và XY-cut. Hai đường chia nhau phần dựng engine (thư mục model, khoá tải, đọc khởi động, lọc CJK) nhưng không chia cấu hình dò.
- Máy này có Docker CLI (`spike/ocr-linux/Dockerfile` đã có môi trường Linux cho đo OCR); chưa biết daemon có chạy.

## Files to Create / Modify

- Create: `src/pdf_translate/rapid_engine.py` — dựng engine dùng chung: thư mục model, khoá file, đọc khởi động, lỗi khi không tải được model; chuyển từ `ocr_rapid.py`.
- Modify: `src/pdf_translate/ocr_rapid.py` — dùng `rapid_engine`, không đổi hành vi (gate và `tests/ocr-rapid-check.py` chứng minh).
- Create: `src/pdf_translate/imagepage/rapid.py` — `recognize` bằng RapidOCR theo cấu hình đã chốt cho trang ảnh.
- Modify: `src/pdf_translate/imagepage/vision.py` — `recognize` chọn backend; `ocr_available()` thay `vision_available()`; biến môi trường `PDF_TRANSLATE_IMAGE_OCR=vision|rapid` để ép (kiểm trên Mac, và chọn RapidOCR dù Mac có Vision).
- Modify: `src/pdf_translate/imagepage/__init__.py`, `src/pdf_translate/pipeline.py`, `src/pdf_translate/cli.py` — thông báo và log theo tên engine thật; `--image-mode overlay` báo lỗi khi không backend nào chạy được.
- Modify: `pyproject.toml` — không đổi dependency (RapidOCR đã là dependency chung; `pyobjc-framework-vision` giữ dấu `sys_platform == 'darwin'`); xác nhận bằng `uv lock` không đổi.
- Create: `tests/imagepage-rapid-check.py`.
- Modify: `README.md` — Linux chạy được ở đường trang ảnh, biến môi trường ép backend.

## Tasks & Steps

1. **Tách engine dùng chung.** Chuyển phần dựng engine, khoá tải, đọc khởi động, thư mục model ra `rapid_engine.py`; `ocr_rapid.py` import lại. Chạy `tests/ocr-rapid-check.py` và `scan-ab.py gate tess-deskew prod` (hoặc hai bài kiểm ngắn, nếu đã chạy gate ở phase 1) để chắc không đổi gì.
2. **Backend `imagepage/rapid.py`.** Cùng chữ ký và kiểu trả như `vision.recognize`. Áp cấu hình đã chốt. Dùng lại `layout._ink` để thu chiều dọc; nếu import vòng giữa `layout.py` và `vision.py`, đặt hàm đo mực ở chỗ cả hai dùng được (không nhân đôi).
3. **Chọn backend.** `ocr_available()` đúng khi có Vision hoặc RapidOCR; mặc định Vision trên Mac, RapidOCR nơi khác; `PDF_TRANSLATE_IMAGE_OCR` ép một trong hai (giá trị lạ báo lỗi). `detect_pages` và `pipeline.py` dùng `ocr_available()`.
4. **Ngưỡng trang dày chữ.** Đo `chiều cao dòng trung vị / chiều cao trang` và số dòng của RapidOCR trên 13 trang mẫu (slide và scan) rồi so với ngưỡng của Vision (0,02 và 20 dòng). Giữ ngưỡng nếu phân tách còn rõ; không thì đặt ngưỡng riêng cho từng backend, ghi số đo vào chú thích và báo cáo.
5. **Chốt chặn so với Vision.** Chạy `spike/ocr-linux/score.py --gate vision:rapid` trên bộ mẫu (cần cập nhật `run-engine.py` để engine `rapid` lấy từ `imagepage/rapid.py` thay vì mã thử, để gate đo đúng mã sản phẩm). Không đạt ở nhóm nào thì sửa `rapid.py`, chạy lại cả bộ.
6. **Đầu-cuối trên Mac, ép RapidOCR.** Dịch 3 bộ slide và 4 trang scan thật bằng LLM giả (`tests/stub-llm.py`) với `PDF_TRANSLATE_IMAGE_OCR=rapid`; so số cảnh báo bố cục với đường Vision (báo cáo Linux ghi 6 so với 7).
7. **Bài kiểm `tests/imagepage-rapid-check.py`:** chọn backend theo biến môi trường và theo nền tảng; `recognize` của RapidOCR trả đúng kiểu, không có dòng CJK, khung dòng nằm trong ảnh, khung từ nằm trong khung dòng nới; ngưỡng dày chữ phân tách slide và scan mẫu.
8. **Trên Linux thật (nếu Docker chạy được).** Dựng container từ `python:3.12-slim-bookworm` cài lõi bằng `uv`, không có Tesseract, chạy `translate` slide ảnh và scan với LLM giả, kèm `tests/imagepage-*-check.py` có thể chạy (bỏ qua các bài cần Vision). Không có Docker thì ghi vào báo cáo rằng chưa kiểm trên Linux thật.
9. **README:** nêu Linux chạy được ở đường trang ảnh và scan, ép backend bằng biến môi trường, và RapidOCR cần mạng một lần để tải model.

## Verification

```bash
PDF_TRANSLATE_IMAGE_OCR=rapid uv run python tests/imagepage-rapid-check.py
```

```bash
PDF_TRANSLATE_IMAGE_OCR=rapid uv run pdf-translate translate samples/slides/<slide>.pdf --image-mode overlay --out /tmp/slide-rapid
```

Cả hai chạy xong; chốt chặn `score.py --gate vision:rapid` đạt; các bài kiểm `imagepage-*` có sẵn vẫn đạt với backend Vision (mặc định trên Mac).

## Risks

- **Chất lượng vẽ lại kém Vision ở nền ảnh chụp:** báo cáo Linux đã ghi hai chỗ xấu đi và cách sửa; bước 5 đo lại trên mã sản phẩm.
- **Phụ thuộc `layout._ink`:** thay đổi ở `layout.py` sau này đổi luôn khung dòng của RapidOCR; bài kiểm bước 7 khoá hành vi.
- **Không có Linux thật để thử** nếu daemon Docker không chạy; khi đó phần "chạy trên Linux" chỉ được suy ra từ chạy ép backend trên Mac, và báo cáo phải nói đúng như vậy.
- **Trang `/Rotate` (90°)** vẫn chưa hỗ trợ ở `image_only_pages`; không đổi.

## Todo

- [x] Tách `rapid_engine.py`, hành vi đường scan không đổi
- [x] `imagepage/rapid.py` theo cấu hình đã chốt
- [x] Chọn backend, biến môi trường ép, thông báo theo tên engine
- [x] Đo và chốt ngưỡng trang dày chữ cho RapidOCR
- [x] Chốt chặn Vision và RapidOCR đạt
- [x] Đầu-cuối trên Mac bằng LLM giả, ép RapidOCR
- [x] `tests/imagepage-rapid-check.py`
- [x] Thử trong container Linux, hoặc ghi rõ chưa thử
- [x] README
