---
phase: 10
title: "Dọn gốc và nghiệm thu"
status: pending
priority: P1
effort: "0.5d"
dependencies: [9]
---

# Phase 10: Dọn gốc và nghiệm thu

## Goal

Gốc repo chỉ còn những thứ của sản phẩm. Mọi mục Success Criteria của plan được kiểm bằng lệnh, và nhánh sẵn sàng merge vào `main`.

## Files to Delete / Modify

- Trước khi xóa `design/`, chuyển `design/redesign-report.md` vào `plans/reports/`. Đây là bản ghi quyết định thiết kế, không được mất.
- `apps/desktop/src/pdf/reader-logic.test.ts:63` đang đọc `spike/out/...`. Trước khi xóa `spike/`, chuyển test đó sang `samples/` (có marker tương đương `skipIf` khi thiếu file) hoặc sang fixture, để test không âm thầm bị skip mãi.
- `git rm -r spike/ design/`. Lịch sử git vẫn giữ hai thư mục này.
- Các file chưa track: `r.pdf`, `r2.pdf`, `r3.pdf`, `apps/desktop/harness.html`, `apps/desktop/harness-data/`. **Hỏi anh trước**, rồi chuyển vào Thùng rác của macOS (khôi phục được), không dùng `rm`.
- `tools/eval/outputs/*.json` còn trỏ tới `spike/out/...`. Đây là bản ghi đo cũ: giữ nguyên, và ghi một dòng giải thích vào `tools/eval/README.md`.
- Sửa đường dẫn cũ trong memory của dự án (`pdf-translate-bundle-size-plan`, `tooling-hooks-and-gui-testing`, `pdf-translate-distribution-plan` …).

## Tasks & Steps

1. Dọn như mục trên.
2. Chạy cổng nghiệm thu theo thứ tự:
   1. `git ls-tree --name-only HEAD` chỉ còn `apps`, `packages`, `tools`, `docs`, `plans`, `.github` và các file cấu hình: `package.json`, `package-lock.json`, `turbo.json`, `pyproject.toml`, `uv.lock`, `.gitignore`, `.env.example`, `LICENSE`, `README.md`.
   2. Clone sạch vào thư mục tạm, rồi `npm ci && uv sync && npx turbo run lint typecheck test`: xanh.
   3. Ở máy dev, `uv run pytest -q` (có đủ `samples/`, chạy trên macOS): xanh, và lượt kiểm của từng script không ít hơn mốc ở phase 1.
   4. `uv run python tools/golden/golden.py compare tools/golden/baseline-darwin`: khớp ở mọi ca (dịch, dựng lại, dựng lại không đổi, dịch thêm).
   5. `npm run gen -- --check` trong `packages/contracts` thoát 0, và `uv run python tools/check-no-personal-data.py` thoát 0.
   6. `uv run python tools/build-core/build-core.py`, rồi `tools/build-core/checks/bundled-core-check.py --trace`: qua.
   7. `npm run tauri build -- --bundles dmg` ở máy ra `.dmg`. Mở app đã đóng gói rồi kiểm:
      - dịch fixture `text.pdf` qua stub;
      - mở một bản dịch cũ trong `samples/`, thêm một highlight, đóng và mở lại vẫn còn highlight đó;
      - một PDF tiếng Nhật hiển thị đủ chữ (CMap đã được chép);
      - app dùng lõi đóng gói, không dùng lõi trong repo.
   8. Chạy `build.yml` bằng tay trên nhánh (phải đẩy nhánh, **hỏi anh trước**): ra cả `.dmg` và `.exe`.
3. Ghi report nghiệm thu `reports/acceptance.md`: kết quả từng lệnh, thời gian CI, lượt kiểm, những gì chưa kiểm được.
4. Mở PR vào `main` (**hỏi anh trước**). Mô tả theo từng phase, kèm report nghiệm thu.

## Verification

Cả 8 bước ở mục 2 đều qua và đều được ghi trong `reports/acceptance.md`.
