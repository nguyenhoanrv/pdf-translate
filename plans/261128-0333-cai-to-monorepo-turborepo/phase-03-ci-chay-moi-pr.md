---
phase: 3
title: "CI chạy ở mọi PR"
status: pending
priority: P1
effort: "1d"
dependencies: [2]
---

# Phase 3: CI chạy ở mọi PR

## Goal

Mọi push và PR chạy test lõi (gồm test đầu-cuối của pipeline trên fixture tổng hợp), golden Linux, test giao diện và test Rust. Nhờ vậy các phase sau (dời thư mục, sinh mã, tách pipeline) đều bị CI kiểm thật.

## Bối cảnh

- `build.yml` chỉ chạy khi đẩy tag hoặc bấm tay, trên macOS và Windows. Repo private nên phút macOS tính gấp 10 và Windows gấp 2. Ubuntu rẻ nhất.
- Lõi được README ghi là chạy trên Linux nhưng **chưa từng chạy trong CI Linux**. Lần chạy đầu ở phase này là lần kiểm điều đó.
- BabelDOC tải font và model (khoảng 500 MB). RapidOCR tải 31 MB vào `~/.cache/pdf-translate/rapidocr`. Cần cache cả hai, khóa theo `uv.lock`. Không cache `~/.cache/pdf2zh_next`, vì đó là cache dịch.
- Test Rust `locate_finds_the_repo_core_via_uv` (`core_locator.rs:462-466`) **không** có `#[ignore]`. Nó chạy `uv run pdf-translate … --help` trong 120 s (`:146`), nên job Rust cần uv và một môi trường đã `uv sync`.

<!-- Red Team: job desktop có uv, golden Linux trong CI, tắt telemetry, chặn dữ liệu cá nhân -->

## Files to Create / Modify

- Create: `.github/workflows/ci.yml`

## Tasks & Steps

1. Viết `ci.yml`:
   - Chạy ở `on: push` (mọi nhánh) và `pull_request`, có `concurrency` hủy lần chạy cũ của cùng ref, `permissions: contents: read`, `env: TURBO_TELEMETRY_DISABLED: 1`.
   - Hai job trên `ubuntu-latest`:
     - **`core`:**
       1. `astral-sh/setup-uv` (cùng phiên bản `build.yml` đang dùng).
       2. `uv sync --frozen`.
       3. Cache model như trên.
       4. `uv run pytest -m "not samples and not macos"`.
       5. `uv run python tools/golden/golden.py compare tools/golden/baseline-linux`.
       6. `uv run python tools/check-no-personal-data.py`.
     - **`desktop`** (giao diện và Rust trong cùng một job, nên có đủ công cụ cho `cargo test` và sau này cho `gen --check`):
       1. Cài uv, rồi `uv sync --frozen`.
       2. `setup-node` 22 với cache npm.
       3. Cài các gói apt mà Tauri 2 cần trên Ubuntu (lấy danh sách từ docs Tauri qua Context7 lúc làm).
       4. `Swatinem/rust-cache`.
       5. `npm ci`, `npm test`, `npm run build`, rồi `cargo test` trong `app/src-tauri`.
2. Ghi `baseline-linux` lần đầu trong chính job `core` (artifact), tải về, đối chiếu với `baseline-darwin` cho các fixture không có trang ảnh, rồi commit. Hai bản phải khớp, trừ khác biệt đã giải thích được và ghi vào report.
3. Đẩy nhánh (**hỏi anh trước lần đẩy đầu tiên**), xem hai job xanh, và ghi thời gian chạy của từng job vào report.
4. Nếu job `core` vượt 15 phút, đánh dấu `slow` cho ca chậm nhất, chỉ chạy nó ở `workflow_dispatch`, và ghi lý do vào report.

## Verification

- Hai job của `ci.yml` xanh trên nhánh `refactor/monorepo-turborepo`.
- Cố ý làm hỏng một assert trong `test_rebuild.py` (commit tạm rồi revert) thì job `core` đỏ. Cách này chứng minh test pipeline thật sự chạy trên CI.
- Log pytest của job `core` có test rebuild, append, runs, redact, progress, parmap ở trạng thái PASSED.

## Risks

- Model BabelDOC tải lần đầu có thể chậm hoặc rớt mạng. Dùng cache và `restore-keys` như `build.yml` đang làm.
- Lõi có lỗi chỉ xuất hiện trên Linux: ghi vào report và mở việc riêng. Chỉ đánh dấu `macos` cho ca đó khi lý do là Vision.
