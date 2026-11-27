---
phase: 7
title: "Bước dịch chữ trong hình ở lõi"
status: done
priority: P2
effort: "1.5d"
dependencies: [4, 6]
---

# Phase 7: Bước dịch chữ trong hình ở lõi

## Goal

Sau khi BabelDOC (và bước mục lục) xong, pipeline tìm các hình bitmap có chữ trong trang thường, dịch nhãn qua lớp tiếng Việt hiện có rồi vẽ lại lên hình trong PDF mono và song ngữ. Bước này bật sẵn và tắt được bằng `--no-figure-labels`; lỗi ở bước này không làm mất bản dịch đã có.

## Files to Create / Modify

- Create: `src/pdf_translate/imagepage/figures.py` (tìm hình theo ngưỡng của phase 6, dựng `PageScan` cho vùng hình, điều phối OCR, dịch, vẽ)
- Modify: `src/pdf_translate/imagepage/__init__.py` (xuất hàm mới, cập nhật docstring đầu module)
- Modify: `src/pdf_translate/pipeline.py` (bước `_figure_step` gọi ngay sau `_toc_step` ở dòng 800 và trong `_overlay_step` cho trang có chữ ở dòng 563; ghi `result["figures"]`, `timing["figures_s"]`, `map_rows["figure"]`)
- Modify: `src/pdf_translate/cli.py` (cờ `--no-figure-labels` cạnh `--no-toc` ở dòng 120 và phần khai báo đối số; dòng usage ở đầu tệp)
- Modify: `TranslateOptions` trong `pipeline.py` (trường `figure_labels: bool = True`)
- Create: `tests/figure-labels-check.py` (PDF tự dựng, dùng `tests/stub-llm.py`, không gọi LLM thật)
- Modify: `README.md` hoặc tài liệu lệnh đang mô tả `--no-toc` (thêm dòng cho cờ mới)

## Tasks & Steps

1. `figures.py`: `find_figures(pdf, pages, counts)` trả về danh sách (trang, khung, xref) theo luật của phase 6; bỏ trang chỉ có ảnh và trang xoay, giống `image_only_pages`.
2. `figure_scan(pdf, page, box, xref)` dựng `PageScan` cho vùng hình như đã thử ở phase 6.
3. `translate_figures(...)`: dùng lại `read_page`/`recognize`, `layout.analyze`, `PageTranslator` (bảng thuật ngữ, nháp, soát, chốt chặn, bộ nhớ đệm riêng `figures-cache`) và `OverlayWriter(src=pdf gốc, base=mono của BabelDOC)` để vẽ rồi xuất lại mono và song ngữ. Mọi lời gọi PyMuPDF và pdfium ở luồng chính như `translate_and_render`.
4. Trả báo cáo: số hình tìm thấy, số hình vẽ lại, cảnh báo của `_Placer`, khối không dịch được, và hàng cho bản đồ đoạn theo đúng khuôn `report["blocks"]` của `translate_and_render`, để app đọc tô sáng chéo được nhãn trong hình.
5. `pipeline.py`: `_figure_step` bọc `try/except` như `_toc_step` (ghi `result["figures"] = {"error": ...}` khi lỗi); không phát sự kiện stage mới (hợp đồng giai đoạn của app là ocr, glossary, translate); chỉ chạy khi `opts.figure_labels` và `ocr_available()`.
6. Kiểm đường `--rebuild` (`_rebuild`, `pipeline.py:307`) và `--append` (`book.py`): nếu hai đường này dựng lại PDF từ BabelDOC thì bước hình cũng phải chạy lại, dùng bộ nhớ đệm để không gọi LLM lần nữa. Ghi rõ đường nào đã kiểm.
7. `tests/figure-labels-check.py`: dựng PDF có một trang chữ kèm một ảnh PNG có nhãn ("Encoder", "Decoder", "Softmax", "0.5"), một ảnh chụp không chữ và một trang chỉ có ảnh. Kiểm: chỉ ảnh có nhãn được nhận; với stub LLM, PDF mono có chữ dịch nằm trong khung ảnh; trang chỉ có ảnh không bị đụng; `--no-figure-labels` không đổi PDF; lỗi giả lập trong bước hình vẫn giữ PDF mono của BabelDOC.
8. Chạy lại các test liên quan: `tests/toc-page-check.py`, `tests/imagepage-render-check.py`, `tests/imagepage-translate-check.py`, `tests/rebuild-check.py`, `tests/append-check.py`, `tests/progress-json-smoke.py`.

## Verification

- `uv run python tests/figure-labels-check.py` qua.
- Các test ở bước 8 qua như trước.

## Risks

- Bước mới thêm thời gian OCR cho mọi tài liệu có hình. Ghi `timing["figures_s"]`; nếu một bài 15 trang thêm quá 30 giây thì báo trong report của phase 8.
- Cả `imagepage` lẫn bước mới đều dùng `system_prompt(...)` và `image-page-vi.txt`; luật mới của phase 4 và 5 tự áp vào nhãn, nên phase 7 phải chạy sau phase 4.
