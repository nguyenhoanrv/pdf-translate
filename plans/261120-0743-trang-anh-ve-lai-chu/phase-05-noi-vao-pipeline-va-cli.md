---
phase: 5
title: "Nối vào pipeline và CLI"
status: completed
priority: P1
effort: "1d"
dependencies: [4]
---

# Phase 5: Nối vào pipeline và CLI

## Goal

`pdf-translate translate` tự đưa trang chỉ có ảnh sang đường mới, trang có chữ sang BabelDOC, tài liệu trộn được ghép lại theo trang, mà app và các lệnh hiện có không phải đổi.

## Files to Create / Modify

- Modify: `src/pdf_translate/pipeline.py`, `src/pdf_translate/cli.py`, `src/pdf_translate/imagepage/__init__.py`
- Modify: `tests/progress-json-smoke.py` (thêm một trường hợp PDF ảnh với stub LLM)
- Modify: `README.md` (mục Pipeline, Dùng, Trạng thái), `docs/` nếu có tài liệu CLI

## Tasks & Steps

1. Cờ mới `--image-mode {auto,overlay,babeldoc}` (mặc định `auto`). `auto`: dùng đường mới cho trang chỉ có ảnh khi `vision_available()`, ngược lại đường cũ. Phase 6 quyết định `auto` có áp cho sách scan không.
2. Định tuyến theo trang: trang ảnh đi `imagepage`; trang có chữ đi BabelDOC với `--pages` chỉ gồm các trang đó. Tài liệu toàn trang có chữ đi đúng đường cũ, không bước thêm nào.
3. Ghép: mono và dual lấy trang theo thứ tự gốc từ hai nguồn. `--pages` của người dùng áp cho cả hai đường.
4. Lượt 0 chạy một lần trên PDF có lớp chữ ẩn (phase 1) để có ngữ cảnh cả tài liệu; cả hai đường dùng chung bảng thuật ngữ.
5. Sự kiện: giữ `ocr` cho bước Vision, `glossary`, `translate` cho dịch và vẽ (tiến độ theo số trang). Không thêm giá trị `stage` mới để app không phải đổi.
6. `result.json` thêm `image_pages`, `image_mode`, `layout_warnings`, thời gian `vision_s`, `render_s`; giữ mọi trường cũ.
7. Hủy bằng SIGTERM giữa chừng: dừng ở ranh giới trang, ghi `status: cancelled` như đường cũ.

## Verification

- `uv run python tests/progress-json-smoke.py` đạt cả trường hợp cũ và trường hợp PDF ảnh.
- `uv run pdf-translate translate samples/slides/opus-effort-levels.pdf` cho mono và dual mới; `--image-mode babeldoc` cho lại đúng kết quả cũ.
- Tài liệu trộn tự dựng (2 trang BERT + 1 slide) cho mono 3 trang, trang 1 và 2 giống bản BabelDOC của BERT, trang 3 là bản vẽ lại.
- `uv run pdf-translate translate samples/bert/bert.pdf --pages 1-2` không gọi Vision (log và `result.json` không có `image_pages`).
