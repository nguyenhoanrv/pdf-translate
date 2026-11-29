---
phase: 10
title: "Dọn gốc và nghiệm thu"
status: in-progress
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

## Kết quả (2026-11-29)

Chi tiết từng lệnh, thời gian, lượt kiểm và bảng Success Criteria nằm trong [reports/acceptance.md](reports/acceptance.md). Commit: `bc5aef3` (chuyển báo cáo thiết kế, đường dẫn của test Attention, `tools/eval/README.md`), `6920c24` (`git rm -r spike/ design/`).

- [x] `design/redesign-report.md` chuyển sang `plans/reports/design-261123-redesign-report.md`.
- [x] Test Attention đọc `samples/cost-runs/base-att/...`: chạy thật ở máy dev, skip ở clone và CI.
- [x] `git rm -r spike/ design/`.
- [x] Thêm `tools/eval/README.md`, ghi về các đường dẫn `spike/out` trong `outputs/*.json`.
- [x] Sửa đường dẫn cũ trong memory của dự án: `pdf-translate-bundle-size-plan`, `MEMORY.md`, cộng bảng đổi đường dẫn trong `tooling-hooks-and-gui-testing`.
- [x] Cổng 1: `git ls-tree` chỉ còn đúng các mục được phép.
- [x] Cổng 2: clone sạch, `npm ci && uv sync && npx turbo run lint typecheck test` xanh (8 phút 57 giây).
- [x] Cổng 3: `run-test-shards.py` xanh, 151 test, 1 977/1 977 lượt, 573 giây.
- [x] Cổng 4: golden "17 cases match baseline-darwin".
- [x] Cổng 5: `gen -- --check`, `check-no-personal-data.py`, `check-doc-links.py` đều thoát 0.
- [x] Cổng 6: `build-core.py` và `bundled-core-check.py --trace` qua.
- [x] Cổng 7, phần dựng: ra `.dmg` 306 MiB, ký ad-hoc, không notarize. Phần kiểm không cần GUI: bundle có lõi và CMap; `cargo test --release` qua.
- [ ] Cổng 7, phần GUI: **chưa kiểm: GUI.** Phiên không có công cụ lái GUI.
- [ ] Cổng 8, `build.yml` chạy tay: chờ anh duyệt.
- [ ] Chuyển file chưa track vào Thùng rác: chờ anh duyệt.
- [ ] Mở PR vào `main`: chờ anh duyệt.
- [ ] Chạy thật bằng model rẻ (từ phase 7): chờ anh duyệt.

Lệnh cho bốn việc chờ duyệt nằm ở mục "Chờ anh duyệt" của `reports/acceptance.md`.
