---
title: "Plan bản Linux, đóng gói lõi, sửa lệch tô sáng, tăng tốc OCR"
date: 2026-11-26
summary: Plan bốn phase nối tiếp RapidOCR ở đường scan
---

# Plan bản Linux, đóng gói lõi, sửa lệch tô sáng, tăng tốc OCR

## What happened
Lập plan bốn phase sau khi RapidOCR vào lõi (566ea57): tăng tốc OCR, sửa lệch tô sáng trang scan nghiêng, backend RapidOCR cho trang ảnh để lõi chạy trên Linux, và gói lõi Python cùng model OCR vào app macOS.

## Decision
Người dùng chọn gói cả lõi Python vào app (không chỉ model), và Linux chỉ là lõi dòng lệnh. Ngoài phạm vi: app Tauri Linux, ký/notarize, bản Intel. Phase 4 mở đầu bằng các bước thử ẩn số (Python di động, cắt gói, model BabelDOC tự tải) trước khi viết script build.

## Next steps
Làm phase 1 và 2 trước (độc lập về file), phase 3 sau phase 1, phase 4 cuối. Mục tiêu tăng tốc: bộ thử 12 trang từ 29,8 xuống ≤ 22,5 giây.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
