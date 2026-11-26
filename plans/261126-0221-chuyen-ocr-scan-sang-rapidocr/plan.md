---
title: "Chuyển đường PDF scan sang RapidOCR"
description: "Thay Tesseract bằng plugin RapidOCR (PP-OCRv6 small) trong OCRmyPDF ở đường PDF scan + BabelDOC, có xoay thẳng và sắp thứ tự đọc, rồi bỏ yêu cầu cài Tesseract."
status: completed
priority: P1
effort: "10h"
branch: main
tags: [refactor, ocr, backend]
blockedBy: []
blocks: []
created: 2026-11-26
---

# Chuyển đường PDF scan sang RapidOCR

## Overview

Thay Tesseract bằng plugin RapidOCR (PP-OCRv6 small) trong OCRmyPDF ở đường PDF scan + BabelDOC, có xoay thẳng và sắp thứ tự đọc, rồi bỏ yêu cầu cài Tesseract.

Bằng chứng nằm ở `plans/reports/eval-261125-2133-duong-scan-rapidocr.md` và mã thử `spike/ocr-scan/`. Trên bộ thử 12 trang, RapidOCR qua plugin đưa được 97,0% chữ vào bản dịch, Tesseract + deskew được 94,7%, và số đoạn ngang nhau (279 so với 274). Trên 4 trang scan thật: 97,7% so với 95,4%. Gói cài nhẹ đi khoảng 40–70 MB (Tesseract và các thư viện đi kèm), đổi lấy khoảng 31 MB model.

OCRmyPDF được giữ: nó vẫn lo tách trang, xoay thẳng, dựng lớp chữ và ghép vào PDF. Chỉ engine đọc chữ được thay.

## Goals

| # | Goal | Priority |
|---|------|----------|
| 1 | Đường scan dùng RapidOCR, chạy được trên máy không cài Tesseract | P1 |
| 2 | Bản dịch scan không xấu đi ở bất kỳ nhóm trang nào so với Tesseract + deskew | P1 |
| 3 | Có bài kiểm khoá chữ nghiêng, thứ tự đọc hai cột và việc không cần Tesseract | P1 |
| 4 | Tài liệu không còn bảo cài Tesseract | P2 |

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Đưa plugin RapidOCR vào lõi](./phase-01-start.md) | Completed |
| 2 | [Kiểm thử tự động](./phase-02-kiem-thu-tu-dong.md) | Completed |
| 3 | [Đo chất lượng trước khi bỏ Tesseract](./phase-03-do-chat-luong-truoc-khi-bo-tesseract.md) | Completed |
| 4 | [Tài liệu và dọn dẹp](./phase-04-tai-lieu-va-don-dep.md) | Completed |

## Không làm trong plan này

- **Thay Apple Vision** ở đường trang ảnh, và ở bước nhận ra trang scan dày chữ trên macOS. Đó là việc của bản Linux.
- **Đóng gói model vào app.** Plan này để model tự tải lần đầu, như model của BabelDOC; việc đóng gói thuộc plan đóng gói.
- **Xoay trang 90° (`--rotate-pages`)** và **ngôn ngữ nguồn khác tiếng Anh.** Đường Tesseract hiện tại cũng chưa làm hai việc này.
- **Sửa độ lệch tô sáng chéo** do ảnh đã xoay thẳng (tối đa khoảng 5 pt ở trang nghiêng 1°). Lệch này đã có từ khi thêm deskew.

## Success Criteria

- [x] `PATH` không có Tesseract mà `pdf-translate translate` vẫn dịch xong PDF scan.
- [x] `spike/ocr-scan/scan-ab.py gate tess-deskew prod` đạt ở mọi nhóm: bảng, ba cột, công thức, nghiêng nhiều, scan thật.
- [x] `tests/ocr-rapid-check.py`, `tests/toc-page-check.py`, `tests/progress-json-smoke.py --scan` và bản thường đều đạt.
- [x] Tìm `tesseract` trong README, `src/`, `app/` và `tests/` không còn chỗ nào bảo người dùng cài nó.

## Rủi ro chính

- **Plugin dựa vào chi tiết bên trong của OCRmyPDF 17**, cụ thể là việc tắt `check_options` của plugin Tesseract. Giảm rủi ro bằng cách chặn bản `<18`, và bài kiểm chạy không có Tesseract.
- **Lần dịch scan đầu tiên cần mạng** để tải model.
- **OCR chậm hơn khoảng 1,5 lần** so với Tesseract + deskew trên cùng số luồng.

## Validation Log

### Session 1 — 2026-11-26

**Đối chiếu với nguồn** (đã kiểm khi lập plan):
- Đường scan hiện tại là `ocr.py` gọi `ocrmypdf -l eng --skip-text --deskew`, có `text_on_top`.
- `ocr_lang` đi từ `cli.py` vào `pipeline.py:39`. App không truyền tuỳ chọn này.
- RapidOCR 3.10 không phụ thuộc `onnxruntime`. Model tự tải vào `rapidocr/models/` ở lần đầu dùng.
- OCRmyPDF bản đang khoá là 17.10.0.
- Kết quả: đạt 4/4, không có chỗ sai.

**Quyết định của anh:**
1. Model lưu trong cache của app (`~/.cache/pdf-translate/rapidocr`), đặt qua `Global.model_root_dir`. → Phase 1, bước 3.
2. Bỏ hẳn Tesseract, không giữ đường dự phòng. → Phase 1 và Phase 4.
3. Giữ `--ocr-lang`, chỉ nhận `eng`; ngôn ngữ khác thì báo lỗi rõ ràng. → Phase 1.
4. Duyệt trước chi phí dịch thử bằng LLM thật, tối đa 0,20 USD, dừng khi vượt. → Phase 3, bước 5.

**Rà toàn plan:** link giữa các phase đúng; phụ thuộc 1 → 2 → 3 → 4; mục tiêu nào cũng có tiêu chí kiểm. Đề xuất: làm được.

<!-- slug: chuyen-ocr-scan-sang-rapidocr -->
