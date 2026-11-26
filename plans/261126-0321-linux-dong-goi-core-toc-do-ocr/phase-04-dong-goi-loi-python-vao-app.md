---
title: "Phase 4: Đóng gói lõi Python vào app"
status: done
priority: P1
effort: "5h"
dependencies: [1, 2, 3]
---

# Phase 4: Đóng gói lõi Python vào app

## Goal

App macOS (Apple Silicon) chạy được trên máy không có `uv`, không có repo, tắt mạng (trừ lời gọi LLM): lõi Python, thư viện và model OCR nằm trong gói app.

## Bối cảnh

- Hiện app tìm lõi theo thứ tự đường dẫn người dùng đặt → `uv run pdf-translate` trong repo (đường dẫn biên dịch sẵn) → bản cài trên PATH (`core_locator.rs`). `install-local.sh` ghi rõ "đừng dời hay xóa repo sau khi cài".
- Môi trường Python của repo nặng 1,2 GB; phần lớn: `gradio` 187 MB, `litellm` 149, `onnxruntime` 81, `scipy` 73, `cv2` 67, `pymupdf` 59, `pandas` 40, `sklearn` 31, `rapidocr` 31 (gồm model), `onnx` 29. `gradio`, `pandas`, `scipy`, `sklearn` có thể là phụ thuộc kéo theo của `pdf2zh-next` mà lõi không dùng; phải thử cắt, không đoán.
- `ocr.py::ocrmypdf_executable` tìm `ocrmypdf` cạnh `sys.executable` hoặc trên PATH; trong gói chỉ có `python`, nên cần chạy `python -m ocrmypdf`.
- Model RapidOCR hiện tải về `~/.cache/pdf-translate/rapidocr`. BabelDOC cũng tự tải model bố cục và font ở lần dùng đầu (vị trí và cách chặn mạng chưa biết, xem bước 1).
- Tiến trình con của app đã bị xoá khỏi môi trường mọi biến `*_API_KEY`, `PDF_TRANSLATE_*`... (README); app chỉ truyền `PATH` mở rộng. Đường tới model gói phải đi qua cách khác hoặc qua biến được truyền có chủ đích.
- Chỉ Apple Silicon, không ký, như `install-local.sh` hiện nay (ngoài phạm vi: notarize, universal, `.dmg`).

## Files to Create / Modify

- Create: `app/scripts/build-core.sh` — dựng thư mục lõi tự chứa trong `app/src-tauri/resources/core/` (không commit; thêm vào `.gitignore`).
- Modify: `app/src-tauri/tauri.conf.json` — `bundle.resources` trỏ tới `resources/core`.
- Modify: `app/src-tauri/src/core_locator.rs` — `CoreSource::Bundled`, thử đầu tiên; bài kiểm `cargo test` cho thứ tự và cho trường hợp thiếu.
- Modify: `app/src-tauri/src/lib.rs` (hoặc nơi `core_locator` được gọi) — đưa `resource_dir()` vào bộ tìm lõi.
- Modify: `src/pdf_translate/ocr.py` — chạy `python -m ocrmypdf` khi không có tệp `ocrmypdf`.
- Modify: `src/pdf_translate/rapid_engine.py` (từ phase 3) — nhận thư mục model gói sẵn (chỉ đọc) và dùng khi đủ file; không thì tải vào cache như cũ.
- Modify: `app/scripts/install-local.sh` — chạy `build-core.sh` trước khi build, cập nhật lời ghi chú đầu file.
- Modify: `README.md`, `app/README.md` — cách build, kích thước, giới hạn (Apple Silicon, không ký).

## Tasks & Steps

1. **Thử từng ẩn số trước khi viết script** (mỗi thử ghi một dòng kết quả vào báo cáo):
   - Python di động: chép CPython của `uv` (thư mục `~/.local/share/uv/python/cpython-3.12*`, bản python-build-standalone) sang chỗ khác rồi chạy `python -c "import sys; print(sys.prefix)"` — có chạy đúng không khi dời chỗ?
   - Cài thư viện của lõi vào một thư mục `site-packages` riêng bằng `uv pip install --python <python di động> --target ...` từ `pyproject.toml` (bản không editable), rồi chạy `python -m pdf_translate.cli translate --help` từ chỗ mới.
   - Cắt: gỡ `gradio` và các gói kéo theo mà lõi không import, thử `translate --help` và một lần dịch bằng LLM giả; xem `pdf2zh_next` có import `gradio` lúc nạp không.
   - Model BabelDOC: tìm vị trí cache và cách khởi động nóng (cờ `--warmup` hay hàm tương ứng của `pdf2zh_next` hoặc `babeldoc`), và xem có đổi được thư mục cache bằng biến môi trường không. Ghi cách đã chọn: trỏ thẳng vào thư mục trong gói, hay chép vào cache người dùng ở lần chạy đầu.
2. **`build-core.sh`:** dựng `resources/core/` gồm `python/` (bản di động), `site-packages/` đã cắt và gỡ `__pycache__`, thư mục test và gói không dùng, `models/rapidocr/` (hai file onnx), model BabelDOC theo cách chọn ở bước 1, và lệnh khởi chạy `bin/pdf-translate` (shell script gọi `python -m pdf_translate.cli`, đặt `PYTHONPATH` tương đối vị trí của chính nó). Idempotent; in kích thước.
3. **`core_locator.rs`:** thêm `Bundled`, thử đầu tiên khi tìm thấy `resource_dir()/core/bin/pdf-translate`; giữ đường dẫn người dùng đặt cao hơn nữa (để người dùng ghi đè được). `check_core` chạy y như với ứng viên khác. Truyền thêm hai biến cần cho lõi gói (thư mục model OCR, thư mục model BabelDOC nếu chọn cách trỏ thẳng) và thêm vào danh sách biến app giữ lại, vì README nói app xoá `PDF_TRANSLATE_*` khỏi môi trường lõi; chỉ đưa đúng hai biến này, qua `cmd.env` có chủ đích, không mở lỗ cho `*_API_KEY` hay `*_API_BASE`.
4. **`ocr.py` và `rapid_engine.py`:** `python -m ocrmypdf` khi không có tệp; dùng thư mục model gói khi có.
5. **Build và kiểm trên chính gói.** `app/scripts/install-local.sh` (hoặc build rồi chạy từ thư mục bundle), rồi chạy lõi gói với môi trường sạch: `env -i PATH=/usr/bin:/bin ... bin/pdf-translate translate samples/scan/attention-scanned.pdf --ocr force` với LLM giả cục bộ (`tests/stub-llm.py`), và kiểm không có kết nối ra ngoài (ngoài stub) bằng cách tắt mạng của máy hoặc chặn bằng cấu hình của stub; thêm một lần dịch PDF có lớp chữ và một trang ảnh.
6. **Chạy app thật.** Đổi tên (hoặc tạm cất) repo và bản cài `uv tool` khỏi PATH, mở app đã build, dịch một PDF mẫu bằng LLM giả qua hộp Cài đặt có sẵn, xem tiến độ và kết quả như bình thường; dùng cách kiểm GUI đã ghi ở memory dự án (computer-use cần `request_full_control` cho phần gõ chữ) hoặc kiểm bằng `cargo test translate_integration` trỏ vào lõi gói.
7. **Bài kiểm Rust:** `core_locator` ưu tiên `Bundled`, bỏ qua khi thiếu hoặc `check_core` lỗi và chuyển sang ứng viên kế; `cargo test` toàn bộ vẫn đạt.
8. **Báo cáo và tài liệu:** kích thước từng phần của gói và tổng (mục tiêu ≤ 700 MB), thời gian khởi động lõi gói so với `uv run`, các thứ đã cắt, các việc chưa làm (ký, notarize, Intel). Cập nhật README và `app/README.md`; sửa lời ghi chú đầu `install-local.sh`.

## Verification

```bash
env -i PATH=/usr/bin:/bin app/src-tauri/resources/core/bin/pdf-translate translate --help
```

Thoát 0 và nhắc `--progress-json`. Sau đó dịch scan mẫu bằng LLM giả theo bước 5 với môi trường sạch và không mạng; `cd app/src-tauri && cargo test` đạt; mở app đã build, không còn `uv` trên PATH, dịch xong một PDF mẫu.

## Risks

- **Chữ ký của file nhúng:** thư viện nhị phân trong gói (onnxruntime, OpenCV, PyMuPDF...) có thể bị macOS từ chối khi app không ký/không notarize hoặc khi sao chép làm hỏng chữ ký. Thử chạy sau khi tải về từ chỗ khác (quarantine) nếu cần; nếu hỏng, ký ad-hoc lại cả cây bằng `codesign --force --sign -` trong `build-core.sh`.
- **Kích thước:** nếu cắt xong vẫn quá 700 MB, báo cáo ghi số thật và các khối lớn nhất thay vì cắt tiếp bằng cách làm hỏng tính năng.
- **Model BabelDOC không đổi được thư mục:** chuyển sang chép vào cache người dùng ở lần chạy đầu của app (vẫn không cần mạng, nhưng ghi vào đĩa người dùng); ghi quyết định vào báo cáo.
- **Lõi gói và lõi repo lệch phiên bản:** lõi gói được dựng từ repo ở thời điểm build, đứng trước repo trong thứ tự tìm. Người phát triển muốn chạy mã repo phải đặt đường dẫn lõi trong Cài đặt; ghi vào `app/README.md`.
- **Thời gian build tăng** vài phút (cài thư viện); chấp nhận, vì chỉ chạy khi cài.

## Todo

- [x] Thử Python di động, cài `--target`, cắt gói, model BabelDOC
- [x] `build-core.sh`
- [x] `core_locator.rs` ưu tiên `Bundled`, truyền đúng hai biến thư mục model
- [x] `ocr.py` và `rapid_engine.py` dùng `python -m ocrmypdf` và model gói
- [x] Lõi gói chạy với môi trường sạch, không mạng, bằng LLM giả
- [x] App thật chạy không có `uv` và repo
- [x] Bài kiểm Rust, `cargo test` đạt
- [x] Báo cáo kích thước, README, `install-local.sh`
