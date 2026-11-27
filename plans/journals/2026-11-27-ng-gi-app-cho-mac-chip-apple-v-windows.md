---
title: Đóng gói app cho Mac chip Apple và Windows
date: 2026-11-27
summary: dmg ad-hoc và NSIS dựng xanh trên GitHub Actions; lõi qua mọi đường trên cả hai runner
---

# Đóng gói app cho Mac chip Apple và Windows

## What happened
Làm plan plans/261126-1629-dong-goi-app-mac-windows: build-core.py và launch.py thay shell, bài kiểm lõi bằng Python, lõi Python và app Rust/giao diện chạy được trên Windows, repo private nguyenhoanrv/pdf-translate, workflow build hai nền. Run 45934023248 xanh trên cả hai nền.

## Bài học
- runpy trong cùng tiến trình làm Python ghi .pyc vào bundle trước khi kịp đặt thư mục bytecode; launch.py chạy với -B rồi exec sang python -m.
- Windows không có SIGTERM: app đóng stdin (`--cancel-on-stdin-eof`) để lõi dừng êm; Job Object phải có số thế hệ vì Windows dùng lại pid.
- Chỉ ký file chạy chính (linker-signed) thì macOS coi app tải về là "bị hỏng"; `signingIdentity: "-"` ký cả bundle.
- CI Windows cần PYTHONUTF8 (console cp1252), `-I` bỏ qua PYTHONUTF8 nên driver cần `-X utf8`; test giao diện phụ thuộc múi giờ.
- wheel onnxruntime/opencv cho Windows không kèm msvcp140.dll: lõi kèm DLL từ VC Redist.

## Next steps
Người nhận thử bản Windows trên máy thật (máy sạch, không có VC++ redist) và bấm Vẫn mở trên Mac; quyết định có tag v0.1.0 không.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
