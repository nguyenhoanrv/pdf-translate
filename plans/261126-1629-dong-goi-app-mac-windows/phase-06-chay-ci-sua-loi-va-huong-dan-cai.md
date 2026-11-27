---
phase: 6
title: "Chạy CI, sửa lỗi theo nền, hướng dẫn cài"
status: completed
priority: P1
effort: "6h"
dependencies: [5]
---

# Phase 6: Chạy CI, sửa lỗi theo nền, hướng dẫn cài

## Goal

Hai job của workflow xanh, hai file cài tải về được, bản macOS đã thử cài trên Mac này như máy người nhận, và người nhận có hướng dẫn cài cho nền của họ.

## Bối cảnh

- Windows chưa từng chạy lõi hay app; lỗi đầu tiên sẽ lộ ở đây. Mỗi lần chạy lại tốn phút CI, nên sửa theo lô: đọc hết log của cả hai job rồi mới sửa.
- App không ký: macOS chặn app tải từ mạng ở lần mở đầu (System Settings → Privacy & Security → Open Anyway); Windows SmartScreen hiện "Windows protected your PC" (More info → Run anyway).

## Files to Create / Modify

- Modify: những file lỗi do CI lộ ra (thuộc phạm vi phase 1-6).
- Modify: `README.md` — mục "Cài cho người dùng": tải file nào cho máy nào (bản macOS chỉ cho Mac chip Apple: Apple menu → About This Mac, mục Chip), các bước mở app không ký trên từng nền, chỗ đặt file cấu hình và key, lần dịch đầu chậm hơn, gỡ cài.
- Create: báo cáo `plans/reports/eval-<ngày>-dong-goi-app-mac-windows.md`.

## Tasks & Steps

1. Chạy workflow; đọc log hai job; sửa theo lô; chạy lại tới khi xanh.
2. Tải hai file cài về Mac này. Bản macOS: gắn thuộc tính quarantine như file tải từ mạng (`xattr -w com.apple.quarantine …`), mở DMG, cài, đi qua bước Open Anyway, dịch một PDF bằng LLM giả qua giao diện.
3. Bản Windows: kết quả kiểm trên runner (bài kiểm lõi, `cargo test`) là bằng chứng duy nhất; ghi rõ giao diện Windows chưa ai thử, và nhờ một người nhận thử theo một danh sách ngắn (mở app, chọn file cấu hình, dịch một trang, mở lại bản dịch, Dừng giữa chừng).
4. Viết mục cài trong README; viết báo cáo (kích thước từng file cài, thời gian mỗi job, phút CI đã tốn, những gì chưa kiểm).
5. Đẩy tag `v0.1.0` cho lần build sẽ gửi đi; báo người dùng chỗ tải hai artifact.

## Verification

Workflow xanh ở cả hai nền trên cùng một commit; hai file cài có trong artifact; bản macOS cài từ DMG có quarantine và dịch được qua giao diện.

## Risks

- **Lỗi chỉ có trên Windows mà bài kiểm không phủ** (giao diện, hộp thoại file, đường dẫn mạng): danh sách thử ngắn cho người nhận, báo cáo ghi rõ.

## Todo

- [x] Hai job xanh trên cùng một commit (run 45934023248); sửa trên đường: tag setup-uv, PYTHONUTF8 cho Windows, chờ LLM giả lâu hơn, test giao diện theo giờ Việt Nam, ký ad-hoc cả bundle
- [~] Bản macOS: DMG từ CI có chữ ký ad-hoc hợp lệ, Gatekeeper `rejected` (không phải "bị hỏng"), app khởi động, lõi trong app qua mọi đường; chưa bấm Vẫn mở và dịch qua giao diện (cần người)
- [x] Bản Windows: bằng chứng từ runner (lõi 10 đường, cargo test 91, npm test 738); danh sách thử trong báo cáo
- [~] README mục cài cho người dùng; báo cáo. Chưa tag `v0.1.0` (tag chạy lại cả workflow, tốn phút CI; để người dùng quyết)
