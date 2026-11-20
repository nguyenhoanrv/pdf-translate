---
phase: 6
title: "Tài liệu và hoàn thiện"
status: completed
priority: P2
effort: "1d"
dependencies: [4, 5]
---

# Phase 6: Tài liệu và hoàn thiện

## Goal

Người mới clone repo làm theo README chạy được trình đọc từ mã nguồn; thông điệp lỗi và trạng thái trong app đều bằng tiếng Việt đầy đủ câu; repo ghi rõ giấy phép cho phần app.

## Files to Create / Modify

- Modify: `README.md`: mục "Trình đọc song song (chạy từ mã nguồn)": yêu cầu (Node 22.13 trở lên vì pdfjs-dist 6 đòi hỏi, Rust mới nhất qua `rustup`, Xcode Command Line Tools qua `xcode-select --install`, lõi cài bằng `uv tool install` hoặc chạy trong repo), lệnh `cd app && npm install && npm run tauri dev`, cách chọn file `.env`, hạn chế đã biết (chưa đóng gói, chưa sửa tại chỗ, tìm kiếm chữ Việt chênh do ngắt từ), và cập nhật mục Trạng thái.
- Create: `app/README.md` ngắn: cấu trúc thư mục `src/pdf`, `src/translate`, `src/ui`, `src-tauri/src`, và hợp đồng JSONL trỏ về README gốc.
- Modify: `app/src-tauri/tauri.conf.json`: tên app "PDF Translate", identifier, cửa sổ mặc định 1400×900, icon tạm từ bộ icon mặc định của Tauri (không thiết kế icon ở v1).
- Modify: `LICENSE`/`pyproject.toml`: xác nhận AGPL-3.0 áp cho cả `app/` (ghi trong `app/package.json` trường `license`).
- Modify: `.gitignore`: `app/node_modules`, `app/src-tauri/target`, `app/dist`.

## Tasks & Steps

- [x] Rà mọi chuỗi giao diện: tiếng Việt, câu đầy đủ, không viết tắt kỹ thuật ở nơi người dùng thường thấy.
- [x] Chạy `npm run tauri build` một lần để chắc cấu hình build không lỗi (sản phẩm `.app` không phân phối, không ký, không công bố).
- [x] Viết README theo thứ tự người mới làm; nhờ một người khác (hoặc một phiên mới của agent) làm theo từ clone sạch và ghi lại chỗ vướng.
- [x] Cập nhật `plan.md` trạng thái phase, đóng plan bằng `ak plan`.

## Verification

- Clone sạch vào thư mục tạm, làm theo README: app mở và dịch được bằng stub LLM trong vòng 30 phút kể cả cài toolchain.
- `npm run tauri build` thoát 0.
- `grep -rn "TODO\|FIXME" app/src app/src-tauri/src` rỗng hoặc mỗi mục có issue tương ứng.

## Risk & Rollback

- `tauri build` đòi ký mã: cấu hình ký ad-hoc hoặc tắt ký trong `tauri.conf.json`; không mua chứng chỉ ở v1.

## Ghi chú thực hiện (2026-11-20)

- Xong: README gốc có mục "Trình đọc song song (chạy từ mã nguồn)" và cập nhật Trạng thái; `app/README.md` mô tả cấu trúc và hợp đồng; `tauri.conf.json` (tên, cửa sổ 1400×900, chỉ bundle `.app`), giấy phép AGPL-3.0-or-later ghi ở `package.json` và `Cargo.toml`; `.gitignore`; `npm run tauri build` thoát 0 (ra `PDF Translate.app` 5,4 MiB, không ký); không còn TODO/FIXME trong `app/src` và `app/src-tauri/src`.
- Đã làm lần hai: clone sạch repo vào thư mục tạm và làm theo README (`uv sync`, `npm install`, kiểm kiểu, `npm test`, `tauri build`) thì tất cả qua trong 98 giây trên máy đã có sẵn Rust, Node, uv và cache (chưa tính thời gian cài toolchain từ đầu, và chưa phải người khác làm); thêm file `LICENSE` AGPL-3.0 chuẩn.
