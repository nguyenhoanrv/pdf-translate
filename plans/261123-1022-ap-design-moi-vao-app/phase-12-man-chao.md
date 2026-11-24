---
phase: 12
title: "Màn chào"
status: completed
priority: P2
effort: "6h"
dependencies: [4, 10]
---

# Phase 12: Màn chào

## Mục tiêu

Màn chào ba bước theo prototype, tự hiện khi thiếu file cấu hình, key hoặc lõi, mở lại được từ Cài đặt.

## File

- Tạo: `app/src/onboarding/onboarding-screen.tsx`, `step-pick-env.tsx`, `step-check.tsx`, `step-trial.tsx`.
- Sửa: `app/src/state/controller.ts` (quyết định hiện màn chào sau khi kiểm `envCheck` và lõi).
- Dùng lệnh đã có từ phase 3: `copy_env_template`, `check_connection`. Không sửa `capabilities/default.json`, không gọi mạng từ Rust.

## Yêu cầu

1. **Bước 1, Chọn file cấu hình**: giải thích ngắn `.env` chứa key và model, ứng dụng không lưu key; "Chọn file .env…"; "Tạo từ file mẫu" mở hộp lưu file (mặc định `~/.config/pdf-translate/.env`) rồi gọi `copy_env_template` (sao chép mẫu, quyền `0600`, mở bản sao bằng trình sửa chữ). Không bao giờ mở hay chọn chính `.env.example` của repo (file này nằm trong git).
2. **Bước 2, Kiểm tra cấu hình và kết nối**: dòng "File cấu hình" và "Key" từ `check_env_file`; dòng "Lõi dịch" từ `core_info` (thiếu thì có nút chọn đường dẫn lõi); dòng "Model phản hồi sau X giây" từ `check_connection` (gọi thật một yêu cầu rẻ qua lõi, lỗi đã che key). Mỗi dòng có trạng thái đang kiểm, đạt, lỗi kèm cách sửa. Tiếp tục chỉ bật khi cả ba đạt.
3. **Bước 3, Dịch thử một trang**: chọn một PDF; hiện tên model và ước tính tiền của trang 1 từ `estimate.ts` (khi chưa có lịch sử thì ghi "ước tính thô"); khi lõi báo không biết giá model thì ghi rõ "không biết giá model này". Bấm "Dịch thử" mới chạy, qua hàng đợi thật; xong thì mở bài.
4. "Bỏ qua, cấu hình sau" ở mọi bước; thanh bước bằng `progress` có nhãn; Quay lại / Tiếp tục với nhãn theo bước.
5. Tự hiện khi khởi động mà `envCheck` báo không có file hoặc không có key, hoặc không tìm thấy lõi. Đã bỏ qua trong phiên thì không hiện lại tới lần mở app sau.

## Test

Điều kiện tự hiện (bốn trường hợp); chuyển bước, Tiếp tục bị khóa khi một dòng chưa đạt, Bỏ qua; bước 3 không chạy khi chưa bấm "Dịch thử"; "Tạo từ file mẫu" không truyền đường dẫn mẫu từ webview.

## Nghiệm thu

Đổi tạm tên `.env` (nhớ đổi lại) rồi mở app thật: màn chào hiện; tạo file từ mẫu ra chỗ khác, chọn lại file thật, ba dòng kiểm tra đạt, dịch thử một trang (báo anh số tiền ước tính trước).
