---
phase: 2
title: "Cắt gọn trong build-core.sh"
status: pending
priority: P1
effort: "3h"
dependencies: [1]
---

# Phase 2: Cắt gọn trong build-core.sh

## Goal

Bớt khoảng 290 MB lõi chỉ bằng các bước build, không đổi mã của lõi: không gói `.pyc`, strip thư viện nhị phân rồi ký lại, bỏ model RapidOCR trùng, bỏ phần thừa của Python di động, onnxruntime và litellm.

## Bối cảnh (đã đo trên bản sao, báo cáo brainstorm)

- `.pyc` 160 MB cạnh 146 MB `.py`. Nạp các module nặng: 2,1 s khi có `.pyc` gói sẵn; 5,2 s ở lần đầu biên dịch vào `PYTHONPYCACHEPREFIX`; 2,1 s từ lần hai. Cache sinh ra khoảng 56 MB. Lệnh khởi chạy hiện đặt `PYTHONDONTWRITEBYTECODE=1` vì bundle app chỉ đọc; app giữ `HOME` khi gọi lõi (`app/src-tauri/src/translate.rs`).
- `strip -x` trên 468 MB `.so`/`.dylib` còn 399 MB. Strip làm hỏng chữ ký: không ký lại thì tiến trình bị giết ngay khi import `cv2`; `codesign --force --sign -` lại thì `onnxruntime`, `cv2`, `pymupdf`, `litellm` nạp bình thường.
- `site-packages/rapidocr/models/PP-OCRv6_{det,rec}_small.onnx` giống hệt (md5) `models/rapidocr/`. RapidOCR chỉ dùng thư mục trong wheel khi không có `Global.model_root_dir` (`rapidocr/utils/download_models.py`); `rapid_engine.get_engine` luôn đặt tham số này.
- Python di động mang pip (12 MB), tkinter, tcl/tk, idlelib, ensurepip. onnxruntime mang `transformers`, `tools`, `quantization` (10 MB). litellm mang giao diện web quản trị `proxy/_experimental/out` (21 MB). Có file `.c`, `.h`, `.pyx`, `.pxd` chỉ cần khi biên dịch.

## Files to Create / Modify

- Modify: `app/scripts/build-core.sh` — bỏ bước `compileall`; xoá mọi `__pycache__` sau khi cài; xoá các phần thừa ở trên; strip rồi ký ad-hoc mọi file Mach-O; lệnh khởi chạy dùng `PYTHONPYCACHEPREFIX`; cập nhật lời ghi chú đầu file.

## Tasks & Steps

1. **Bytecode.** Bỏ dòng `compileall`. Sau bước cài và cắt, xoá mọi thư mục `__pycache__` trong `site-packages` và `python/lib` (bản Python của uv có sẵn một ít). Trong lệnh khởi chạy, thay `PYTHONDONTWRITEBYTECODE=1` bằng `PYTHONPYCACHEPREFIX="$HOME/Library/Caches/pdf-translate/pycache"` khi `HOME` có giá trị và thư mục tạo được; không thì giữ `PYTHONDONTWRITEBYTECODE=1`. Tiến trình con (`python -m ocrmypdf`, tiến trình `multiprocessing` của pdf2zh_next) thừa hưởng biến này.
2. **Model trùng.** Xoá `site-packages/rapidocr/models/*.onnx`. Kiểm `rapid_engine.model_dir()` trả về `models/rapidocr` của lõi khi có `PDF_TRANSLATE_RAPIDOCR_MODELS`, và đường scan cùng đường trang ảnh (RapidOCR ép bằng `PDF_TRANSLATE_IMAGE_OCR=rapid`) vẫn chạy.
3. **Phần thừa.** Xoá: `python/lib/python3.12/site-packages/pip*`, `python/lib/python3.12/{idlelib,ensurepip,tkinter,turtledemo}`, `python/lib/{tcl9.0,tk9.0}` cùng các thư mục tcl/tk khác nếu có, `python/lib/python3.12/lib-dynload/_tkinter*`; `site-packages/onnxruntime/{transformers,tools,quantization}`; `site-packages/litellm/proxy/_experimental/out`; mọi `*.c`, `*.h`, `*.pyx`, `*.pxd` trong `site-packages`. Trước khi xoá `python/lib/python3.12/config-3.12-*` hay thư mục nào chưa có trong danh sách này, đo và kiểm không có đường nào cần.
4. **Strip và ký.** Duyệt mọi file `*.so`, `*.dylib` và `python/bin/python3.12`: `strip -x`, rồi `codesign --force --sign -`. Kiểm từng file bằng `codesign --verify`; một file lỗi thì build thất bại, không bỏ qua im lặng. Bước này đặt sau mọi bước xoá và trước bước in kích thước.
5. Chạy `app/scripts/build-core.sh`, rồi bài kiểm phase 1. Đo thêm: lần chạy đầu và lần hai của `translate --help` và của đường dịch PDF có chữ, với thư mục cache `pycache` rỗng. Ghi kích thước và thời gian vào báo cáo.

## Verification

```bash
app/scripts/build-core.sh
zsh tests/bundled-core-check.sh
```

Mọi đường `ok`; kích thước thô khoảng 1.050 MB (giảm khoảng 290 MB so với số nền); lần chạy đầu của đường dịch PDF có chữ chậm hơn lần hai không quá 5 giây; lần hai không chậm hơn số nền quá 10%.

## Risks

- **Một thư viện đọc file `.h` hay `.pyx` lúc chạy** (ví dụ để biên dịch lúc chạy): bài kiểm phase 1 sẽ lộ ra; khi đó giữ đúng thư mục của gói đó.
- **Người dùng không có quyền ghi `~/Library/Caches`**: lệnh khởi chạy quay về `PYTHONDONTWRITEBYTECODE=1`, chạy được nhưng mỗi lần chậm thêm khoảng 3 giây.
- **Cache `.pyc` cũ khi app được thay bản mới**: Python so thời gian sửa và kích thước của file nguồn trong header `.pyc`, nên tự biên dịch lại; không cần dọn.

## Todo

- [x] Bỏ `compileall`, xoá `__pycache__`, lệnh khởi chạy dùng `PYTHONPYCACHEPREFIX` có đường lui
- [x] Xoá model RapidOCR trùng, kiểm đường scan và trang ảnh
- [x] Xoá phần thừa của Python, onnxruntime, litellm, file nguồn C
- [x] Strip, ký ad-hoc, `codesign --verify` từng file
- [x] Bài kiểm phase 1 đạt; kích thước và thời gian lần đầu, lần hai vào báo cáo
