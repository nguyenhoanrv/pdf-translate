---
phase: 1
title: "Bài kiểm lõi đa nền"
status: completed
priority: P1
effort: "3h"
dependencies: []
---

# Phase 1: Bài kiểm lõi đa nền

## Goal

Bài kiểm lõi đóng gói chạy được trên macOS và Windows bằng một lệnh Python, với PDF mẫu dựng tổng hợp khi không có `samples/`.

## Bối cảnh

- `tests/bundled-core-check.sh` là zsh, dùng `nc`, `du`, `tar | gzip`, `find`; driver `tests/bundled-core-paths.py` và `tests/bundled-unused-report.py` đã là Python thuần thư viện chuẩn. Windows runner không có zsh hay `nc`.
- Đường dẫn lõi khác nhau theo nền: macOS `core/bin/pdf-translate` và `core/python/bin/python3`; Windows (python-build-standalone) có `python.exe` ở gốc thư mục Python. Phase 2 chốt bố cục; bài kiểm đọc lệnh chạy lõi từ một chỗ duy nhất (xem bước 2).
- Ba PDF đang dùng (`samples/bert/bert.pdf`, `samples/scan/attention-scanned.pdf`, `samples/slides/dark-deck.pdf`) không có trong git và không nên đưa vào (bản quyền bài báo). `tests/make-slide-samples.py` cần Chrome.

## Files to Create / Modify

- Create: `tests/bundled-core-check.py` — thay `tests/bundled-core-check.sh`: bật LLM giả (kiểm cổng trống, dừng đúng tiến trình), gọi driver, đo kích thước (thô, nén gzip), kiểm không có `.pyc`, chế độ ghi module. Chạy bằng python của repo (`uv run python`).
- Create: `tests/make-ci-samples.py` — dựng ba PDF tổng hợp bằng pymupdf: bài báo hai cột nhiều đoạn có tiêu đề, công thức và một câu có ký hiệu; bản scan (raster hoá trang đó rồi chèn làm ảnh, nghiêng nhẹ); slide nền tối chỉ có ảnh.
- Modify: `tests/bundled-core-paths.py` — nhận `--samples <thư mục>`; tìm lệnh chạy lõi theo nền; bỏ mọi chỗ giả định đường dẫn Unix (`/usr/bin:/bin`, `os.devnull` vẫn được vì Python tự đổi thành `nul`).
- Delete: `tests/bundled-core-check.sh` (sau khi bản Python đạt); cập nhật README, `app/README.md`, ghi chú trong `build-core.sh` trỏ tới lệnh mới.

## Tasks & Steps

1. `make-ci-samples.py <thư mục ra>`: ba PDF có tên cố định; chạy được trên mọi nền, không cần mạng hay Chrome. Kiểm bằng chính lõi repo: `translate` mỗi file với LLM giả cho `status=ok` và số đoạn > 0, file scan phải đi đường OCR (`--ocr force`), slide phải đi đường trang ảnh (`result.json` có `image_pages`).
2. Lệnh chạy lõi: một hàm duy nhất trong driver trả về `[chương trình, tham số đầu]` của lõi theo nền (macOS: `bin/pdf-translate`; Windows: lệnh do phase 2 chốt). Chế độ ghi module chèn `tests/bundled-trace` vào `PYTHONPATH` theo cách phase 2 cho phép (lệnh khởi chạy mới đọc thêm một biến môi trường dành cho bài kiểm, hoặc driver tự dựng môi trường như lệnh khởi chạy).
3. Môi trường sạch theo nền: macOS `PATH=/usr/bin:/bin`; Windows `PATH` chỉ gồm `%SystemRoot%\System32` và `%SystemRoot%`, `USERPROFILE`/`HOME`, `APPDATA`, `LOCALAPPDATA` trỏ vào thư mục tạm, `SystemRoot` giữ nguyên (thiếu là Python trên Windows hỏng). Proxy trỏ vào cổng đóng như cũ.
4. `bundled-core-check.py` thay toàn bộ shell: in kích thước thô (tự cộng kích thước file), nén gzip (`tarfile` + `gzip` của thư viện chuẩn), kiểm `.pyc`, gọi báo cáo gói không được nạp khi `--trace`. Tham số `--core`, `--samples` (mặc định `samples/` nếu đủ ba file, không thì dựng bằng `make-ci-samples.py` vào thư mục tạm), `--port`.
5. Chạy trên Mac này: lõi hiện tại với `samples/` thật, rồi với PDF tổng hợp; cả hai đạt. Xoá `bundled-core-check.sh`, sửa mọi chỗ nhắc tới nó (`git grep bundled-core-check.sh`).

## Verification

```bash
uv run python tests/bundled-core-check.py
uv run python tests/bundled-core-check.py --samples "$(mktemp -d)" --trace
```

Mọi đường `ok`, kích thước khớp 674 MB / 293 MB của lần đo trước (sai lệch dưới 1%), lõi không có `.pyc`, danh sách gói không được nạp như cũ.

## Risks

- PDF tổng hợp quá dễ so với PDF thật (BabelDOC nhận bố cục khác): chỉ dùng để kiểm lõi chạy được trên nền, không thay cho đánh giá chất lượng; giữ `samples/` thật làm mặc định khi có.
- Đo nén bằng `tarfile` chậm hơn `tar | gzip`: chấp nhận (chạy một lần mỗi bài kiểm).

## Todo

- [x] `tests/make-ci-samples.py` ba PDF, lõi đóng gói dịch được cả ba theo đúng đường (scan có `ocr`, slide có `image_pages`)
- [x] `tests/bundled-core-check.py` thay shell, chạy được trên macOS và Windows (thêm: đường có chữ chạy `--progress-json`, kiểm JSONL UTF-8 có lời tiếng Việt)
- [x] Driver tìm lệnh chạy lõi và môi trường sạch theo nền; chế độ ghi module qua `tests/bundled-trace-launch.py`
- [x] Đạt trên Mac này với `samples/` thật và với PDF tổng hợp; xoá bản shell, sửa chỗ nhắc tới. Cỡ thô giờ là tổng cỡ file (642 MB) thay cho `du` (674 MB, tính theo khối đĩa); nén 292 MB
