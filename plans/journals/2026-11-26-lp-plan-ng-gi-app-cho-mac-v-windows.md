---
title: Lập plan đóng gói app cho Mac và Windows
date: 2026-11-26
summary: "Plan 6 phase: dmg chip Apple + NSIS Windows qua GitHub Actions private; Mac Intel gác lại"
---

# Lập plan đóng gói app cho Mac và Windows

## What happened
Lập plan `plans/261126-1629-dong-goi-app-mac-windows/`. Kiểm wheel cho mọi gói của uv.lock: Windows x64 đủ (trừ pyobjc chỉ macOS, audioop-lts chỉ py3.13); Mac Intel thiếu onnxruntime 1.32 (cuối 1.23.2), pikepdf 10.18 (cuối 10.13), cryptography 50 (cuối 46.0.3), opencv 5.1 chỉ macOS 15+. Lỗi trong lúc kiểm: `uv pip compile -o /dev/null` bị chặn trên macOS nên lần đầu báo thiếu mọi gói; phải ghi ra file thật.

## Decision
Chỉ macOS chip Apple và Windows x64; Mac Intel gác lại. Repo private `pdf-translate`, artifact gửi tay. Bài kiểm lõi và script dựng lõi viết lại bằng Python để chạy trên Windows; lệnh khởi chạy lõi viết bằng Python; Rust dùng process-wrap và same-file.

## Next steps
`/ak-cook` plan; phase 5 cần xác nhận trước khi tạo repo và đẩy mã.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
