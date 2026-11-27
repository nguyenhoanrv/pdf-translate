---
phase: 4
title: "OCR, trang ảnh và trang mục lục tiếng Nhật"
status: completed
priority: P1
effort: "2d"
dependencies: [2]
---

# Phase 4: OCR, trang ảnh và trang mục lục tiếng Nhật

## Goal

Bản scan tiếng Nhật được OCR giữ đúng chữ Nhật (không chèn dấu cách giữa chữ, không tách chữ Latin), trang ảnh dựng lại không vỡ và có lớp chữ ẩn đọc được, trang 目次 được nhận và vẽ lại như trang Contents; đường tiếng Anh giữ nguyên.

## Files to Create / Modify

- Modify: `src/pdf_translate/rapid_engine.py` (`raw_lines` 101-120: tham số `lang` mặc định `"en"`; gom "từ" theo hệ chữ)
- Modify: `src/pdf_translate/ocr_rapid.py` (37, 120-121, 155: ngôn ngữ từ `-l` của OCRmyPDF)
- Modify: `src/pdf_translate/ocr.py` (62-63: nhận `jpn`)
- Modify: `src/pdf_translate/imagepage/__init__.py:66` (truyền `languages` từ bảng của `source_lang.py`), `imagepage/rapid.py` (25-34: đổi `languages` thành chế độ của `raw_lines`)
- Modify: `src/pdf_translate/imagepage/vision.py` (`write_text_layer_pdf`, font ở 285)
- Modify: `src/pdf_translate/imagepage/layout.py` (137-140 `_sub_line`, 147-160 tách theo khoảng hở, 512-521 `_join`, 724 đếm từ)
- Modify: `src/pdf_translate/tocpage/detect.py` (`TITLE_RE` 27, `NUMBER_RE`/`PAGE_RE` 24-26, `LEADER_RE` 34, nối ô 97 và 231)
- Modify: `tests/ocr-rapid-check.py`, `tests/imagepage-layout-check.py`, `tests/imagepage-rapid-check.py` (90, 95), `tests/imagepage-vision-check.py`, `tests/toc-page-check.py`

## Tasks & Steps

- [x] Dùng `cjk.py` (phase 2) ở mọi chỗ nối và nhận chữ dưới đây; không viết định nghĩa hay hàm nối mới.
- [x] `rapid_engine.raw_lines(image, engine, lang="en")`: `en` giữ bộ lọc CJK như hiện nay; `ja` bỏ bộ lọc và gom các khung một ký tự RapidOCR trả về thành "từ" theo hệ chữ: chuỗi Latin hay số liền nhau thành một từ (khung là hợp khung các ký tự), chuỗi CJK thành một từ; để OCRmyPDF không ra "A P I". Bốn chỗ gọi: `ocr_rapid.py:37`, `imagepage/rapid.py:31`, `tests/imagepage-rapid-check.py:90,95`.
- [x] `ocr_rapid.py` đọc ngôn ngữ từ `languages(options)` (120-121) thay cho `language="eng"` cứng (155) và truyền vào `raw_lines`; `ocr.py` nhận `eng` và `jpn`, ngôn ngữ khác vẫn báo lỗi. Truy đường `-l jpn` từ `ocr_pdf` tới `raw_lines` bằng một test.
- [x] Trang ảnh: `read_page` đã có tham số `languages` (`vision.py:268`); `imagepage/__init__.py:66` truyền theo bảng (`ja` → `("ja-JP", "en-US")`, Vision trên máy này có `ja-JP`). `layout.py` nối dòng và từ bằng `join_cjk`; nhãn "label" đếm theo số ký tự khi không có dấu cách.
- [x] <!-- Red team: lớp chữ ẩn không có font Nhật -->`write_text_layer_pdf` dùng font có chữ CJK đã đóng gói (GoNotoKurrent hoặc SourceHanSansCN trong tài nguyên BabelDOC) khi `ja`, vì `NotoSans-Regular` không có kana, kanji và chữ Nhật thành NUL; lượt 0 đọc lớp chữ này.
- [x] Trang mục lục: `TITLE_RE` thêm 目次, 図目次, 表目次, "目 次"; số mục 第N章, 第N節, N.N; số trang và số mục chuẩn hóa NFKC (trang 5 của sách hướng dẫn có "４.５ ４章 まとめ ... 26"); chấm dẫn gồm `…`, `‥`, `・` lặp; nối ô bằng `join_cjk`.
- [x] Giữ model PP-OCRv6 small (từ điển có kana và 6010/6355 kanji JIS); nếu độ đúng dưới ngưỡng thì báo người dùng và thử model medium (+76,6 MB) trước khi đổi.

## Verification

- `uv run python tests/ocr-rapid-check.py`: `jpn` được nhận, ngôn ngữ khác vẫn bị từ chối; `raw_lines` với `en` vẫn bỏ dòng CJK; với `ja` một dòng "APIの設計" ra từ "API" và "の設計", không còn khung một ký tự cho chữ Latin; `-l jpn` tới được `raw_lines`.
- <!-- Red team: số đo OCR bị chấm dẫn chi phối -->Raster trang 1–10 của `samples/ja/digital-guidebook.pdf` thành `samples/ja/digital-guidebook-scan.pdf` (PyMuPDF, 200 dpi), OCR, rồi:
  - độ đúng ký tự chỉ tính trên chữ CJK, chữ và số (sau NFKC, bỏ khoảng trắng và chấm dẫn) ở trang thân 7–10: ≥ 95%;
  - trang 目次 4–6 chấm theo mục: tên mục và số trang khớp lớp chữ gốc.
- `tests/imagepage-vision-check.py` thêm ca đọc lại: lớp chữ ẩn của "APIの設計と機械学習" trả về đúng chuỗi.
- `tests/toc-page-check.py` thêm ca 目次 từ dòng trích ra file `tests/fixtures/ja/digital-guidebook-toc.json` (phase này tạo; trang 4–6 của sách hướng dẫn, có trường `source` và `license` PDL1.0): nhận đủ mục và số trang; ca chạy trên PDF thật in "skip" khi thiếu mẫu.
- `tests/imagepage-*-check.py` và `tests/toc-page-check.py` hiện có vẫn qua (đường `en`).

## Risk Assessment

- Vision `ja-JP` và RapidOCR cho kết quả khác nhau: test chạy cả hai khi có Vision, như `imagepage-vision-check.py` hiện nay.
- Gom từ theo hệ chữ làm lệch khung chữ trên trang ảnh: tín hiệu là chữ dựng lại lệch so với ảnh trong ca kiểm layout; khi đó giữ khung từng ký tự cho phần CJK và chỉ gom phần Latin.
- OCRmyPDF chèn hay bỏ dấu cách giữa từ Latin và từ CJK sau khi gom: kiểm lớp chữ của bản scan mẫu; nếu sai thì gom cả dòng CJK+Latin thành một từ.
