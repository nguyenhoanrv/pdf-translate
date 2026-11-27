---
phase: 2
title: "Script dựng lõi đa nền"
status: completed
priority: P1
effort: "4h"
dependencies: [1]
---

# Phase 2: Script dựng lõi đa nền

## Goal

Một script Python dựng lõi tự chứa trên macOS chip Apple và Windows x64 (bố cục để ngỏ cho macOS Intel sau này), với một lệnh khởi chạy viết bằng Python dùng chung cho mọi nền; trên Mac này kết quả tương đương lõi hiện tại.

## Bối cảnh

- `app/scripts/build-core.sh` (bash) chặn mọi nền khác macOS arm64, dựa vào `strip`, `codesign`, `find`, `grep`, đường dẫn Python kiểu Unix (`python/bin/python3`, `python/lib/python3.12`).
- Lệnh khởi chạy hiện là shell script `core/bin/pdf-translate`: đặt `PYTHONPATH`, `PYTHONNOUSERSITE`, `PYTHONPYCACHEPREFIX` (hoặc `PYTHONDONTWRITEBYTECODE`), `PDF_TRANSLATE_RAPIDOCR_MODELS`, `PDF_TRANSLATE_BABELDOC_ASSETS` rồi `exec python -m pdf_translate.cli`. Windows không chạy được shell script.
- Tiến trình con của lõi (`multiprocessing` spawn của pdf2zh_next, `python -m ocrmypdf`) thừa hưởng biến môi trường, và spawn import lại module chính theo `__spec__.name` (`pdf_translate.cli`), nên lệnh khởi chạy phải đặt biến môi trường chứ không chỉ sửa `sys.path`.
- python-build-standalone trên Windows: `python.exe` ở gốc, thư viện chuẩn ở `Lib/`, extension ở `DLLs/`, Tk ở `tcl/` và `DLLs/_tkinter.pyd`.
- Trên Windows, stdout nối ống của Python mặc định không phải UTF-8: JSONL tiếng Việt của `--progress-json` sẽ lỗi mã hoá. Cần `PYTHONUTF8=1` cho lõi và mọi tiến trình con.

## Files to Create / Modify

- Create: `app/scripts/build-core.py` — thay `build-core.sh`, chạy bằng `uv run python app/scripts/build-core.py [thư mục ra]`; giữ nguyên các bước và lý do (cắt gói, cắt phần thừa, core-shims, model và font, bỏ bytecode, in kích thước); `strip` và ký ad-hoc chỉ trên macOS.
- Create: `app/scripts/core-launch.py` — được chép thành `core/launch.py`: đặt biến môi trường như shell script hiện tại cộng `PYTHONUTF8=1`, thư mục bytecode theo nền (macOS `~/Library/Caches/pdf-translate/pycache`, Windows `%LOCALAPPDATA%\pdf-translate\pycache`), rồi `runpy.run_module("pdf_translate.cli", run_name="__main__", alter_sys=True)`. Chạy bằng `python -s core/launch.py <lệnh>`.
- Create (do script sinh): `core/bin/pdf-translate` (macOS, sh gọi `launch.py`) và `core/bin/pdf-translate.cmd` (Windows) cho người dùng dòng lệnh; app không dựa vào chúng.
- Modify: `app/scripts/install-local.sh` — gọi script mới.
- Delete: `app/scripts/build-core.sh`.
- Modify: `tests/bundled-core-paths.py` — lệnh chạy lõi là `[python của lõi, "-s", core/launch.py]` trên mọi nền.

## Tasks & Steps

1. **Thử trước** (ghi kết quả vào báo cáo): chạy `python -s launch.py translate ...` của lõi hiện tại trên Mac này (chép `launch.py` vào lõi đang có): tiến trình con spawn của pdf2zh_next tìm được `pdf_translate.cli`; `babeldoc_fonts` vẫn cắt được bảng font ở tiến trình con; `python -m ocrmypdf` chạy được. Nếu `runpy` với `alter_sys=True` không đủ cho spawn, đặt `multiprocessing.set_executable`/`sys.argv[0]` theo cách tài liệu `multiprocessing` cho phép, hoặc giữ `-m pdf_translate.cli` và để `launch.py` chỉ đặt môi trường rồi `subprocess`/`os.execv` sang `python -m pdf_translate.cli` (Windows không có `exec` thật: chọn cách giữ mã thoát và tín hiệu dừng).
2. **Script dựng**: tìm Python di động của uv theo nền (`cpython-3.12.*-{macos-aarch64,windows-x86_64}-none`; thêm `macos-x86_64` khi làm bản Intel); một bảng đường dẫn thư viện chuẩn theo bố cục (Unix `python/lib/python3.12`, Windows `python/Lib`) để mọi bước cắt dùng chung; dùng `shutil`, `pathlib`, `subprocess` thay cho `find`/`grep`/`cp`. Giữ `--link-mode copy`, danh sách cắt `PRUNE_PACKAGES`, cách chép font theo `KEEP_FONTS`, chép `core-shims`, xoá bytecode sau bước tải model.
3. **Theo nền**: macOS: `strip -x` rồi `codesign --force --sign -` và `codesign --verify` từng `.so`/`.dylib` cùng file chạy Python, như cũ. Windows: không strip, không ký; cắt `tcl/`, `DLLs/_tkinter.pyd`, `tcl*.dll`, `tk*.dll`, `Lib/idlelib`, `Lib/ensurepip`, `Lib/tkinter`, `Lib/turtledemo`, `Scripts/`; `.dll`/`.pyd` cũng là thư viện nhị phân trong báo cáo kích thước.
4. **Trên Mac này**: dựng lõi bằng script mới, chạy `uv run python tests/bundled-core-check.py --trace`; so kích thước và danh sách file với lõi do `build-core.sh` dựng (chênh lệch chỉ được là `launch.py` và lệnh khởi chạy); `install-local.sh` vẫn cài được app chạy.
5. Cập nhật ghi chú đầu script, README và `app/README.md` (lệnh dựng lõi mới, lệnh khởi chạy).

## Verification

```bash
uv run python app/scripts/build-core.py
uv run python tests/bundled-core-check.py --trace
```

Mọi đường `ok`; lõi trong khoảng 674 MB ±5%, nén khoảng 293 MB; danh sách gói không được nạp như cũ; không còn `build-core.sh`.

## Risks

- **Spawn không tìm được module chính khi chạy qua `launch.py`**: bước 1 thử trước; có hai đường lui ở bước 1.
- **Hai lệnh khởi chạy lệch nhau** (sh/cmd so với `launch.py`): cả hai chỉ gọi `launch.py`, không đặt biến môi trường riêng.

## Todo

- [x] Thử `launch.py`: `runpy` trong cùng tiến trình ghi `.pyc` vào lõi (Python nạp module lúc khởi động trước khi kịp đặt thư mục bytecode), nên chọn đường lui: `python -B -s launch.py` đặt môi trường rồi `execv` (Windows: tiến trình con) sang `python -s -m pdf_translate.cli`; spawn, cắt font, `python -m ocrmypdf` đều đạt, lõi không có `.pyc`
- [x] `app/scripts/build-core.py` thay `build-core.sh`, bảng đường dẫn theo bố cục Python; danh sách file trùng khớp lõi cũ
- [x] Phần riêng macOS (strip, ký) và Windows (cắt Tk, Scripts, include, libs)
- [x] `core-launch.py` với `PYTHONUTF8=1` và thư mục bytecode theo nền; `bin/pdf-translate` hoặc `.cmd` (theo nền dựng) chỉ gọi nó
- [x] Đạt bài kiểm trên Mac này, kích thước như cũ; `install-local.sh` và tài liệu cập nhật
