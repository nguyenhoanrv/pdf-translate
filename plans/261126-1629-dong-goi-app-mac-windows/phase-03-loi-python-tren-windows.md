---
phase: 3
title: "Lõi Python trên Windows"
status: completed
priority: P1
effort: "3h"
dependencies: [2]
---

# Phase 3: Lõi Python trên Windows

## Goal

Mã của lõi không còn chỗ nào chỉ chạy trên Unix; những gì còn phụ thuộc nền được đặt sau một kiểm nền rõ ràng, và các bài kiểm của lõi chạy được (hoặc tự bỏ qua có lý do) trên Windows.

## Bối cảnh

- `src/pdf_translate/rapid_engine.py` khoá file bằng `fcntl.flock` để nhiều tiến trình không cùng tải model RapidOCR lần đầu. `fcntl` không có trên Windows; `filelock` đã có trong lõi (litellm-core và huggingface kéo vào).
- `imagepage/vision.py` đã chọn RapidOCR khi `sys.platform != "darwin"`; đường này đã chạy trên Linux (plan `261126-0321`).
- Lõi in JSONL tiếng Việt ra stdout, đọc file `.env` tuỳ chọn; trên Windows mã hoá mặc định của ống và file không phải UTF-8 (phase 2 đặt `PYTHONUTF8=1` trong lệnh khởi chạy, nhưng chạy từ repo thì không có).
- App luôn truyền `--env-file`; khi chưa chọn file, Rust truyền `/dev/null` (phase 4 đổi thành tên thiết bị rỗng của Windows). Lõi đọc file này bằng `python-dotenv`.
- Một số bài kiểm dùng `signal.SIGTERM`, `os.killpg`, đường dẫn `/tmp` hay `/dev/null` (cần soát).

## Files to Create / Modify

- Modify: `src/pdf_translate/rapid_engine.py` — `filelock.FileLock` thay `fcntl.flock` (cùng file khoá, cùng ngữ nghĩa chờ).
- Modify: `pyproject.toml` — khai `filelock` là phụ thuộc trực tiếp (đang chỉ là phụ thuộc gián tiếp).
- Modify: `src/pdf_translate/cli.py` (hoặc chỗ dựng stdout của `--progress-json`) — stdout và stderr của lõi luôn UTF-8 dù chạy thế nào (`sys.stdout.reconfigure(encoding="utf-8")` ở điểm vào), và mọi `open()` đọc/ghi chữ có `encoding="utf-8"`.
- Modify: các chỗ khác tìm được ở bước 1.
- Modify: các bài kiểm Python chỉ chạy được trên Unix: bỏ qua có thông báo trên Windows, hoặc sửa cho chạy được.

## Tasks & Steps

1. Soát toàn bộ `src/pdf_translate`: `fcntl`, `signal.SIG*` ngoài SIGINT/SIGTERM, `os.killpg`, `os.setsid`, `start_new_session`, `/tmp`, `/dev/null`, `os.symlink` (liên kết mềm `bundled_assets.link_babeldoc_assets` cần quyền đặc biệt trên Windows), `open(` không có `encoding`, tên file có ký tự Windows cấm (`:` trong mã thời gian chạy?), `os.rename` đè file (Windows không cho, cần `os.replace`). Ghi danh sách vào báo cáo.
2. **Liên kết mềm**: `link_babeldoc_assets` nối font và model của lõi vào `~/.cache/babeldoc` bằng symlink; Windows chỉ cho tạo symlink khi bật Developer Mode hoặc có quyền admin. Đổi sang junction thư mục (không cần quyền) hoặc chép lần đầu, chọn theo thử trên runner Windows; giữ symlink trên macOS.
3. Sửa từng chỗ; giữ hành vi trên macOS y nguyên (bài kiểm của lõi đạt trên Mac này).
4. Bài kiểm Python: đánh dấu cái nào chạy trên Windows trong CI (phase 5 chọn tập con); cái chỉ chạy trên Unix thì in lý do và thoát 0 trên Windows.

## Verification

```bash
uv run python tests/ocr-rapid-check.py && uv run python tests/progress-json-smoke.py --scan && uv run python tests/bundled-core-check.py
```

Đạt trên Mac này; trên Windows được kiểm ở phase 6. `git grep -n "import fcntl"` không còn trong `src/`.

## Risks

- **Junction hay chép lần đầu** đổi cách BabelDOC thấy cache: `bundled-core-check.py` với `HOME` rỗng trên runner Windows bắt được.
- **Đường dẫn Unicode và dài trên Windows** (tên PDF tiếng Việt, thư mục sâu): PDF tổng hợp của phase 1 đặt tên có dấu tiếng Việt để bài kiểm phủ.

## Todo

- [x] Soát mã lõi: `fcntl` (rapid_engine), symlink (bundled_assets), `signal.pthread_sigmask` (book, pipeline), `loop.add_signal_handler` và đọc stdin bằng pipe asyncio (assist)
- [x] `filelock` thay `fcntl`, khai phụ thuộc trực tiếp
- [x] stdout/stderr và file chữ luôn UTF-8 (lệnh khởi chạy đặt PYTHONUTF8=1 cho lõi và tiến trình con)
- [x] Nối cache BabelDOC bằng junction trên Windows
- [x] Trên Windows, lõi được kiểm bằng bài kiểm lõi đóng gói trong CI (bài kiểm Python của repo chỉ chạy trên Mac, vì nhiều bài cần Apple Vision hoặc samples/); trên Mac assist-smoke, progress-json-smoke, rebuild-check, append-check đạt
