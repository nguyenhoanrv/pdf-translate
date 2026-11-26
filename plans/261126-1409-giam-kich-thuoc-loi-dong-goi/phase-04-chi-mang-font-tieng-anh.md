---
phase: 4
title: "Chỉ mang font tiếng Anh của BabelDOC"
status: pending
priority: P1
effort: "3h"
dependencies: [3]
---

# Phase 4: Chỉ mang font tiếng Anh của BabelDOC

## Goal

BabelDOC chỉ biết tới và chỉ cần 10 font của họ tiếng Anh (Noto Sans, Noto Serif và GoNotoKurrent), để lõi bỏ được 220 MB font Trung, Nhật, Hàn mà lần dịch vẫn chạy khi không có mạng.

## Bối cảnh (đọc mã BabelDOC đang khoá)

- `babeldoc/assets/embedding_assets_metadata.py`: `get_font_family("vi")` rơi vào nhánh mặc định `EN_FONT_FAMILY` (script: NotoSans/NotoSerif Italic và BoldItalic; normal: NotoSerif/NotoSans Regular và Bold; fallback: GoNotoKurrent Regular và Bold; base: NotoSans-Regular). Nhưng ngay lúc import, `__add_fallback_to_font_family()` nối font của mọi ngôn ngữ vào danh sách của nhau, nên họ EN mang cả font CJK.
- `FontMapper` (`format/pdf/document_il/utils/fontmap.py`) mở từng font trong các danh sách đó bằng `assets.get_font_and_metadata`, hàm này tải về khi file thiếu hoặc sai sha3 và `exit(1)` khi không tải được.
- `warmup()` (gọi từ `pdf2zh_next/main.py` và `babeldoc/format/pdf/high_level.py::download_font_assets`) duyệt mọi tên trong `EMBEDDING_FONT_METADATA`, thiếu một font là tải lại cả bộ.
- `babeldoc/assets/assets.py` import `EMBEDDING_FONT_METADATA` theo tên, nên phải xoá phần tử của chính dict đó (và của chính các list trong `ALL_FONT_FAMILY`), không gán dict mới.
- pdf2zh_next chạy BabelDOC trong tiến trình con `multiprocessing` (`pdf2zh_next/high_level.py::_translate_in_subprocess`); trên macOS mặc định là spawn, tiến trình con import lại module chính `pdf_translate.cli` dưới tên `__mp_main__` (chạy phần cấp cao nhất của module, không chạy `main()`).
- `bundled_assets.link_babeldoc_assets` nối `models/babeldoc/fonts` của lõi vào `~/.cache/babeldoc/fonts` bằng liên kết mềm.

## Files to Create / Modify

- Create: `src/pdf_translate/babeldoc_fonts.py` — danh sách 10 tên font giữ lại; hàm cắt bảng font của BabelDOC tại chỗ; một import hook nhỏ (finder trên `sys.meta_path`) gọi hàm cắt ngay sau khi `babeldoc.assets.embedding_assets_metadata` được nạp, để mọi tiến trình đã nạp `pdf_translate` đều có bảng đã cắt mà lệnh không dùng BabelDOC (`assist`, `check`) không phải nạp BabelDOC.
- Modify: `src/pdf_translate/__init__.py` (hoặc `cli.py` ở cấp cao nhất, chọn theo bước 1) — cài hook.
- Modify: `app/scripts/build-core.sh` — chỉ chép vào `models/babeldoc/fonts` các font trong danh sách giữ lại (lấy danh sách từ `pdf_translate.babeldoc_fonts`, không chép tay); bỏ qua font CJK còn trong `.build-cache/home` của các lần build cũ.
- Create: `tests/babeldoc-fonts-check.py`.

## Tasks & Steps

1. **Kiểm tiến trình con trước.** Thêm tạm một dòng ghi pid và cờ "đã cắt" vào hàm cắt, chạy dịch một trang, xác nhận tiến trình con của pdf2zh_next cũng ghi. Nếu tiến trình con không import `pdf_translate`, dùng đường dự phòng: `build-core.sh` ghi một `sitecustomize.py` vào `site-packages` của lõi để cài cùng hook (khi đó cập nhật `tests/bundled-trace/sitecustomize.py` để gọi tiếp bản của lõi). Ghi kết quả vào báo cáo, rồi bỏ dòng tạm.
2. **Hàm cắt.** Giữ đúng 10 tên: `NotoSans-{Regular,Bold,Italic,BoldItalic}.ttf`, `NotoSerif-{Regular,Bold,Italic,BoldItalic}.ttf`, `GoNotoKurrent-{Regular,Bold}.ttf`. Xoá mọi khoá khác khỏi `EMBEDDING_FONT_METADATA`; với mỗi họ trong `ALL_FONT_FAMILY` và mỗi loại (`normal`, `script`, `fallback`, `base`), lọc tại chỗ chỉ còn tên giữ lại. Nếu một trong 10 tên không có trong bảng (BabelDOC đổi tên font khi nâng bản), báo lỗi rõ ràng chứ không cắt im lặng. Hàm chạy nhiều lần không sao. Áp cho cả lõi đóng gói và chạy từ repo, để hai cách chạy dựng PDF giống nhau. Ghi chú trong module: khi mở ngôn ngữ nguồn khác tiếng Anh (ví dụ Nhật→Việt), thêm font của họ đó (`JP_FONT_FAMILY`, khoảng 30 MB) vào danh sách giữ lại; `build-core.sh` tự chép theo danh sách.
<!-- Updated: Validation Session 1 - cách thêm lại font khi mở ngôn ngữ nguồn mới -->

3. **`build-core.sh`.** Bước warmup trong script đã import `pdf_translate` trước, nên chỉ tải 10 font; bước chép lọc theo danh sách giữ lại.
4. **`tests/babeldoc-fonts-check.py`.** Sau khi import `pdf_translate` rồi `babeldoc.assets.assets`: bảng metadata đúng 10 tên; mọi danh sách trong `ALL_FONT_FAMILY` chỉ chứa tên giữ lại; `get_font_family("vi")` có đủ bốn loại không rỗng. Mở `NotoSans-Regular`, `NotoSerif-Regular` và bản Bold bằng `pymupdf.Font` từ cache BabelDOC: có glyph cho mọi chữ tiếng Việt dựng sẵn (bảng chữ hoa, chữ thường có dấu, `đ`, `Đ`). Dựng bằng `pymupdf` một PDF tiếng Anh một trang có một câu chứa vài chữ Hán (font dựng sẵn `china-s` của pymupdf), dịch bằng LLM giả: lần dịch xong, không đòi tải font.
5. Dựng lại lõi, chạy bài kiểm phase 1 với `HOME` rỗng và chặn mạng (BabelDOC không được thấy font CJK nào). Ghi kích thước vào báo cáo; ghi đánh đổi: chữ Hán, Kana, Hangul trong đoạn được dựng lại không còn font dự phòng.

## Verification

```bash
uv run python tests/babeldoc-fonts-check.py
uv run python tests/progress-json-smoke.py
app/scripts/build-core.sh && zsh tests/bundled-core-check.sh
```

Đều đạt; `models/babeldoc/fonts` của lõi còn 10 file (khoảng 34 MB); lõi nhẹ hơn cuối phase 3 khoảng 220 MB.

## Risks

- **Hook không bắt được vì `embedding_assets_metadata` đã được nạp trước khi cài hook**: hàm cài hook kiểm `sys.modules` và cắt ngay nếu module đã có.
- **pdf2zh_next đổi cách chạy tiến trình con** khi nâng bản: bài kiểm phase 1 (chặn mạng, không có font CJK) sẽ thất bại ngay, không lọt ra người dùng.
- **Chất lượng dựng chữ tiếng Việt đổi**: không đổi vì `get_font_family("vi")` vốn dùng họ EN cho chữ thường; chỉ font dự phòng CJK mất. `tests/progress-json-smoke.py` và bài kiểm trang mục lục (`tests/toc-page-check.py`) chạy lại để chắc.

## Todo

- [x] Xác nhận tiến trình con nhận bản cắt (hoặc dùng `sitecustomize.py` dự phòng)
- [x] `babeldoc_fonts.py` và hook; báo lỗi khi tên font đổi
- [x] `build-core.sh` chỉ chép 10 font
- [x] `tests/babeldoc-fonts-check.py`: bảng, glyph tiếng Việt, trang có chữ Hán
- [x] Bài kiểm phase 1 đạt với `HOME` rỗng, chặn mạng; số đo và đánh đổi vào báo cáo
