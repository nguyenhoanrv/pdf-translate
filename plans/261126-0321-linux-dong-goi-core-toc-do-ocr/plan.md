---
title: "Bản Linux, đóng gói lõi vào app, sửa lệch tô sáng, tăng tốc OCR"
description: "Bốn việc nối tiếp RapidOCR ở đường scan: tăng tốc OCR, sửa lệch tô sáng trang scan nghiêng, đưa RapidOCR vào đường trang ảnh để lõi chạy trên Linux, và gói lõi Python cùng model OCR vào app macOS."
status: completed
priority: P1
effort: "20h"
branch: main
tags: [ocr, backend, packaging, linux]
blockedBy: []
blocks: []
created: 2026-11-26
---

# Bản Linux, đóng gói lõi vào app, sửa lệch tô sáng, tăng tốc OCR

## Overview

Commit `566ea57` đã đưa RapidOCR vào đường scan + BabelDOC. Plan này làm bốn việc còn lại mà người dùng đã chốt:

1. **Tăng tốc OCR.** RapidOCR đang chậm hơn Tesseract + deskew 1,27 lần ở bộ thử 12 trang (29,8 so với 23,4 giây) và 2,3 lần ở nhóm thêm (32,0 so với 13,8). Giảm thời gian mà không làm `scan-ab.py gate` tụt.
2. **Sửa lệch tô sáng chéo.** Trang scan nghiêng được xoay thẳng trước khi OCR, nên ô của đoạn trong `paragraphs.json` nằm trong khung ảnh đã xoay thẳng, còn ô trên PDF gốc app hiển thị bên trái vẫn nghiêng. Lệch tối đa khoảng 5 pt ở nghiêng 1°.
3. **Bản Linux (lõi dòng lệnh).** Đường trang ảnh (`imagepage/`) dùng RapidOCR khi không có Apple Vision, chế độ `auto` chọn đường đó, và bước nhận ra trang scan dày chữ không còn phụ thuộc Vision.
4. **Đóng gói.** App macOS tự chứa Python và các thư viện của lõi cùng model OCR, không cần `uv`, repo hay mạng cho lần scan đầu.

Bằng chứng nền: `plans/reports/eval-261125-2133-duong-scan-rapidocr.md` (mục cuối) và `plans/reports/eval-261125-1239-ocr-linux-thay-apple-vision.md` (cấu hình RapidOCR cho trang ảnh đã chốt, chốt chặn theo nhóm).

## Goals

| # | Goal | Priority |
|---|------|----------|
| 1 | Thời gian OCR bộ thử 12 trang giảm ít nhất 25% (còn ≤ 22,5 giây) mà `scan-ab.py gate tess-deskew prod` vẫn đạt | P1 |
| 2 | Tô sáng chéo trang scan nghiêng 1° lệch ≤ 1 pt (hiện khoảng 5 pt) | P1 |
| 3 | `pdf-translate translate` dịch được slide ảnh và scan trên máy không có Apple Vision; đường RapidOCR qua chốt chặn so với Vision | P1 |
| 4 | App chạy được trên máy không có `uv`, không có repo, tắt mạng (trừ lời gọi LLM) | P1 |

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Tăng tốc OCR](./phase-01-tang-toc-do-ocr.md) | Done |
| 2 | [Sửa lệch tô sáng trang scan nghiêng](./phase-02-sua-lech-to-sang-trang-scan-nghieng.md) | Done |
| 3 | [Backend RapidOCR cho trang ảnh trên Linux](./phase-03-backend-rapidocr-cho-trang-anh-tren-linux.md) | Done |
| 4 | [Đóng gói lõi Python vào app](./phase-04-dong-goi-loi-python-vao-app.md) | Done (xem báo cáo: chưa kiểm bằng giao diện) |

Phụ thuộc: 1 trước 3 (phase 3 tách engine RapidOCR dùng chung từ `ocr_rapid.py`, file phase 1 đang sửa); 2 độc lập với 1 và 3 về file, làm song song được; 4 làm cuối vì gói luôn kết quả của 1 đến 3.

## Không làm trong plan này

- **App Tauri cho Linux** (build gói `.deb` hay AppImage, đường dẫn và PATH riêng macOS trong `core_locator.rs`). Chỉ lõi dòng lệnh chạy trên Linux.
- **Ký và notarize app, `.dmg`, bản universal (Intel).** Bản gói chỉ chạy trên Mac Apple Silicon như máy build; không ký, như `install-local.sh` hiện nay.
- **Thay Apple Vision trên macOS.** Vision vẫn là mặc định trên Mac; RapidOCR chỉ là đường khác, ép bằng biến môi trường để kiểm.
- **Xoay trang 90°, ngôn ngữ nguồn khác tiếng Anh, Windows.**

## Success Criteria

- [ ] `scan-ab.py gate tess-deskew prod` đạt ở cả bảy nhóm sau khi tăng tốc, và OCR bộ thử ≤ 22,5 giây.
- [ ] Tô sáng chéo trang nghiêng 1° lệch ≤ 1 pt, có bài kiểm khoá.
- [ ] Ép backend RapidOCR trên Mac: slide ảnh và scan dịch xong; chốt chặn `score.py --gate` giữa Vision và RapidOCR đạt ở các nhóm slide, trang bài báo, scan.
- [ ] Chạy trong container Linux (nếu máy có Docker): dịch trang ảnh xong với LLM giả. Không có Docker thì báo cáo ghi rõ chưa kiểm trên Linux thật.
- [ ] App build xong, chạy với `PATH=/usr/bin:/bin`, không có `uv`, tắt mạng: dịch scan mẫu bằng LLM giả cục bộ xong.
- [ ] Kích thước app ghi vào báo cáo; mục tiêu ≤ 700 MB sau khi cắt (môi trường hiện tại 1,2 GB).

## Rủi ro chính

- **Đóng gói lõi** là phần lớn nhất và nhiều ẩn số: Python di động, thư viện nhị phân (onnxruntime, OpenCV, PyMuPDF), model của BabelDOC cũng tự tải ở lần dùng đầu, chữ ký của file nhúng. Phase 4 mở đầu bằng bước thử từng ẩn số trước khi viết script build.
- **Tăng tốc có thể đổi chất lượng.** Mọi chỉnh đều qua `gate`; không đạt thì bỏ chỉnh đó.
- **Plugin dựa vào chi tiết bên trong OCRmyPDF 17** (đã ghim `<18`); phase 2 thêm một chỗ đọc chi tiết bên trong nữa (tên file ảnh trang), cần bài kiểm bắt được khi nâng bản.

<!-- slug: linux-dong-goi-core-toc-do-ocr -->
