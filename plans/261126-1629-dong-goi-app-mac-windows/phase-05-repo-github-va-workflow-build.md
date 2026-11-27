---
phase: 5
title: "Repo GitHub và workflow build"
status: in-progress
priority: P1
effort: "3h"
dependencies: [1, 2, 3, 4]
---

# Phase 5: Repo GitHub và workflow build

## Goal

Repo private `pdf-translate` trên GitHub (tạo khi người dùng xác nhận) và một workflow dựng, kiểm và đóng file cài cho hai nền: macOS chip Apple và Windows x64.

## Bối cảnh

- Repo chưa có remote, chưa có `.github/`. `gh` đã đăng nhập.
- `.gitignore` đã bỏ `samples/`, `.env`, `app/src-tauri/resources/core` (trừ `.gitkeep`), `app/.build-cache`. Ngoài git còn `r*.pdf`, `app/harness*`, `.claude/`: không đưa lên.
- Lõi nén khoảng 293 MB mỗi nền; repo private có hạn mức lưu trữ artifact (500 MB miễn phí) và tính phút macOS gấp 10 lần, nên artifact chỉ giữ 7 ngày.

## Files to Create / Modify

- Create: `.github/workflows/build.yml` — chạy khi đẩy tag `v*` và khi bấm tay (`workflow_dispatch`); ma trận `macos-15` (chip Apple) và `windows-latest`.
- Modify: `README.md` — mục Phát hành (cách đẩy tag để có file cài).

## Tasks & Steps

1. **Trước khi đẩy**: quét bí mật toàn bộ lịch sử git (`gitleaks detect` hoặc tương đương) và soát các file lớn trong lịch sử; báo người dùng kết quả. Không đẩy nếu thấy bí mật.
2. **Tạo repo** private `pdf-translate` bằng `gh repo create` (tài khoản đang đăng nhập), đặt remote `origin`, đẩy `main`. Đây là thao tác đưa mã lên dịch vụ ngoài: xin xác nhận ngay trước khi chạy, nêu tên repo và chế độ private.
3. **Workflow**, mỗi nền:
   - lấy mã; cài uv (`astral-sh/setup-uv`), Node 22, Rust stable; cache uv, npm, cargo và `app/.build-cache` theo `uv.lock`;
   - `uv run python app/scripts/build-core.py`;
   - `uv run python tests/bundled-core-check.py --trace` (PDF tổng hợp của phase 1);
   - `cd app/src-tauri && cargo test`; `cd app && npm ci && npm test`;
   - `npm run tauri build -- --bundles dmg` (macOS) hoặc `--bundles nsis` (Windows);
   - đưa file cài lên artifact (giữ 7 ngày). Repo private nên người quen không tải được từ GitHub: người dùng tải artifact rồi tự gửi.
   Bước kiểm lỗi thì dừng nền đó, không đóng file cài.
4. Đặt `timeout-minutes` cho từng job; ghi thời gian chạy của lần đầu để ước phút tiêu tốn.

## Verification

Bấm chạy tay một lần: hai job chạy hết các bước (lỗi theo nền được xử lý ở phase 6). Không có bí mật trong lịch sử đã đẩy.

## Risks

- **Phút chạy**: repo private tính phút macOS gấp 10 và Windows gấp 2 trong hạn mức 2.000 phút miễn phí mỗi tháng; một lần chạy có thể tốn vài trăm phút. Chỉ chạy khi đẩy tag hoặc bấm tay, không chạy mỗi lần đẩy; cache uv, cargo, npm và `app/.build-cache` để rút ngắn.
- **Cache `app/.build-cache` lớn** (model, font): cache theo `uv.lock` và danh sách font; lần đầu tải từ mạng của runner.

## Todo

- [x] Quét bí mật trong lịch sử (1.704 blob): chỉ key giả của test và tên biến trong file mẫu
- [ ] Xin xác nhận, tạo repo private `pdf-translate`, đẩy `main`
- [x] `.github/workflows/build.yml`: hai nền, kiểm trước khi đóng file cài, artifact
- [x] Mục cài từ file cài và dựng file cài trong README
