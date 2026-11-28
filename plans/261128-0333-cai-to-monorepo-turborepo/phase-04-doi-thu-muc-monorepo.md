---
phase: 4
title: "Dời thư mục sang monorepo"
status: completed
priority: P1
effort: "1.5d"
dependencies: [3]
---

# Phase 4: Dời thư mục sang monorepo

## Goal

Cây thư mục khớp hình đích (`apps/desktop`, `packages/core`, `tools/`), và mọi lệnh build, test, chạy app vẫn hoạt động như trước.

## Quy tắc commit

<!-- Red Team: .gitignore trước khi dời, đủ nơi gọi, grep bắt cả nối Path, readme của pyproject, repo_root chỉ ở bản debug -->

- **Commit 0** chỉ sửa `.gitignore`:
  - Có cả đường dẫn cũ (`app/...`) lẫn mới (`apps/desktop/...`), để `node_modules`, `target`, `.build-cache` và `resources/core` (khoảng 1 GB) không lúc nào bị lộ thành file chưa ignore giữa hai commit.
  - Đổi `/.env` thành `.env` và `.env.*` không neo, kèm `!.env.example`. Turbo chạy script với cwd là thư mục package, nên người dùng dễ tạo `.env` trong `packages/core/` hoặc `apps/desktop/`.
- **Commit 1** chỉ có `git mv`, không sửa một byte nội dung nào, để `git log --follow` và `git blame` giữ được lịch sử. Build có thể hỏng ở commit này. Không dùng `git add -A` trong lúc dời.
- **Commit 2** sửa đường dẫn và phải làm mọi thứ xanh lại.
- **Commit 3** (riêng): đổi `repo_root()` (xem bên dưới).

## Bảng dời

| Từ | Tới |
|---|---|
| `app/` | `apps/desktop/` |
| `src/`, `tests/`, `pyproject.toml` | `packages/core/src/`, `packages/core/tests/`, `packages/core/pyproject.toml` |
| `app/scripts/build-core.py`, `core-shims/`, `core-launch.py` | `tools/build-core/` |
| `tools/build-core/checks/` (từ phase 2) | giữ nguyên |
| `tests/ssim-shim-check.py` (đã thành `test_ssim_shim.py`) | `tools/build-core/checks/`, vì nó kiểm `core-shims` của lõi đóng gói, không kiểm `packages/core` |
| `eval/` | `tools/eval/` |
| `uv.lock`, `.env.example`, `LICENSE`, `README.md` | giữ ở gốc |

Thư mục `apps/sync/` chưa tạo. Chỗ của nó chỉ được nhắc trong `docs/architecture.md` (phase 9).

## Files to Modify (commit 2)

- Create: `pyproject.toml` ở gốc, là **uv virtual workspace** (`[tool.uv.workspace] members = ["packages/core"]`, không có `[project]`), để `uv.lock` vẫn ở gốc. Reviewer đã thử với uv 0.11.7: `uv run <script>` ở gốc chạy được.
- `packages/core/pyproject.toml`: đổi `readme = "README.md"` thành một `packages/core/README.md` ngắn, vì hatchling báo lỗi khi readme nằm ngoài package. Kiểm cả `license-files`.
- `tools/build-core/build-core.py`:
  - `ROOT` tìm lên tới thư mục có `uv.lock`.
  - `CACHE` thành `apps/desktop/.build-cache`.
  - Sửa đường dẫn `core-shims` và `core-launch.py`.
  - Thư mục ra mặc định thành `apps/desktop/src-tauri/resources/core`.
  - Lệnh cài thành `uv pip install packages/core`, và `uv export` thêm `--package pdf-translate`.
- `apps/desktop/scripts/install-local.sh:42`: `cd` về gốc repo (`$APP_DIR/../..`) và gọi `tools/build-core/build-core.py`.
- `apps/desktop/src-tauri/src/core_locator.rs`:
  - `repo_root()` đi lên ba cấp từ `CARGO_MANIFEST_DIR` và nhận repo bằng `packages/core/pyproject.toml` có `name = "pdf-translate"`.
  - Lệnh repo là `uv run --package pdf-translate pdf-translate` với cwd ở gốc. Kiểm lệnh này chạy được; nếu không thì dùng `--project packages/core`.
  - Sửa test của nó (`:357-363`, `:458-466`) và thông báo ở `:8,421,427`.
- `apps/desktop/src-tauri/src/translate_integration_tests.rs`: đường dẫn stub và `samples/` theo gốc repo mới.
- `apps/desktop/scripts/gen-override-guard-cases.py`, `packages/core/tests/support/paths.py`, các test đọc fixture của app (`pending-changes-cases.json`, `override-guard-cases.json`).
- `apps/desktop/src/pdf/reader-logic.test.ts:63`: đường dẫn `../../../spike/out/...`. Sau khi dời nó trỏ sai, và `describe.skipIf` sẽ âm thầm bỏ qua test. Đổi đường dẫn, rồi kiểm test đó vẫn chạy trên máy có `spike/out` (tới phase 10 khi `spike/` bị xóa thì chuyển sang `samples/` hoặc fixture).
- `tools/build-core/checks/bundled-core-check.py`: `--core` mặc định và thông báo lỗi ở `:89`. `tools/eval/*.py`: `ROOT`, `EVAL`.
- `.github/workflows/build.yml` và `ci.yml`: `working-directory`, đường dẫn artifact, `workspaces: apps/desktop/src-tauri`, đường cache `.build-cache`.
- `.gitignore`: bỏ các dòng `app/...` cũ.
- Mọi comment và README có đường dẫn cũ (`README.md:112,124`, `app/README.md:20,100`, `babeldoc_fonts.py:16` …): sửa đường dẫn ngay. Đổi ngôn ngữ thì để phase 9.

## Commit 3: chỉ dùng lõi trong repo ở bản debug

`repo_root()` dùng `CARGO_MANIFEST_DIR` lúc biên dịch, nên bản release dựng trên máy CI vẫn mang đường dẫn của máy đó. Trên Windows, người dùng thường có thể tạo đúng đường dẫn đó (ví dụ `D:\a\pdf-translate\...`) rồi cài vào một `pyproject.toml` và `.env.example` giả. Khi đó app dùng file mẫu cấu hình giả và chạy `uv run` trong thư mục giả (`core_locator.rs:129-135,217-224`, `onboarding.rs:28-31`). Bản release đã có `.env.example` đi kèm (`build-core.py:179`), nên không cần đường repo.

Sửa: `repo_root()` trả `None` ở bản release (`#[cfg(not(debug_assertions))]`), kèm test. Đây là lỗi có sẵn và là thay đổi hành vi của app, nên ghi rõ trong commit message.

## Tasks & Steps

1. Commit 0, rồi commit 1 theo bảng dời.
2. Commit 2: sửa các file trên, rồi `uv lock` (chỉ phần mô tả workspace được đổi) và `uv sync`.
3. Tìm đường dẫn cũ còn sót bằng hai mẫu, và mọi dòng còn lại phải là đường dẫn mới hợp lệ:
   - `git grep -nE '(^|[^/])(app/(src|scripts|src-tauri)|src/pdf_translate|tests/[a-z_-]+\.py)' -- ':!plans'`
   - `git grep -nE '"(app|src|tests|eval|spike)"\s*/' -- ':!plans'` (bắt kiểu nối `Path`)
4. Commit 3.
5. Chạy lại toàn bộ cổng.

## Verification

- `uv tree` trước và sau giống nhau: không có gói nào đổi phiên bản.
- `uv run pytest -q` (máy dev), `cd apps/desktop && npm test && npm run build`, và `cd apps/desktop/src-tauri && cargo test && cargo test -- --ignored` đều xanh.
- `uv run python tools/build-core/build-core.py`, rồi `uv run python tools/build-core/checks/bundled-core-check.py --trace`, qua.
- `apps/desktop/scripts/install-local.sh` chạy hết.
- `cd apps/desktop && npm run tauri dev` mở app. App tìm thấy lõi kiểu "repo" và dịch được fixture `text.pdf` qua stub (cách kiểm GUI ghi ở memory `tooling-hooks-and-gui-testing`).
- `cargo test --release` có test chứng minh `repo_root()` trả `None`.
- `git status --ignored` không có thư mục lớn nào ở trạng thái chưa ignore. Golden khớp. `ci.yml` xanh.

## Kết quả (2026-11-28)

Chi tiết và bằng chứng nằm ở `reports/monorepo-move.md`. Commit: `5cc3850` (commit 0), `478d657` (commit 1), `783d6e2` (commit 2), `f8e0dc1` (commit 3).

- [x] Commit 0 chỉ sửa `.gitignore`. `git status --ignored` trước và sau giống hệt.
- [x] Commit 1 chỉ có `git mv`: 451 file, tất cả đổi tên 100%.
- [x] Commit 2 sửa đường dẫn theo danh sách ở trên, rồi `uv lock` (chỉ đổi phần mô tả workspace) và `uv sync`. Cấu hình pytest nằm ở `pyproject.toml` gốc. `test_ssim_shim.py` dùng fixture chung qua `support/pytest_plugin.py`.
- [x] Hai mẫu grep chỉ còn đường dẫn mới hợp lệ, cộng `design/redesign-report.md` (để nguyên, phase 10 xóa).
- [x] Commit 3: `repo_root()` trả `None` ở bản release. Có test chạy ở `cargo test --release`, và commit message ghi rõ đây là thay đổi hành vi.
- [x] `uv tree` trước và sau giống hệt.
- [x] pytest: chạy mọi file trừ 4 test chậm, theo chỉ dẫn mới. 130 đạt. Ca hỏng duy nhất là do một bộ test khác đang chạy BabelDOC cùng lúc, và đạt khi chạy lại trên máy rảnh. 4 test chậm chưa chạy lại; phase 4b chạy.
- [x] `npm test`, `npm run build`, `cargo test`, `cargo test -- --ignored --test-threads=1` (16/16), `cargo test --release`.
- [x] `build-core.py` và `bundled-core-check.py --trace` đạt (10 đường, 653 MB).
- [x] `apps/desktop/scripts/install-local.sh` chạy hết và cài app vào `/Applications`.
- [x] Golden `baseline-darwin`: 17 ca khớp.
- [x] `git status --ignored`: không có thư mục lớn nào chưa ignore.
- [x] `ci.yml` (đã sửa đường dẫn, cùng `build.yml`) xanh ở run 46142709088 trên `f8e0dc1`: `core` 19 phút 56 giây, `desktop` 7 phút 15 giây.
- [ ] `npm run tauri dev` (GUI): chưa kiểm. Test Rust `locate_finds_the_repo_core_via_uv` tìm thấy lõi repo ở chỗ mới, và golden dịch `text.pdf` qua stub từ bố cục mới.

## Risks

- `cargo` và `node_modules` lưu đường dẫn tuyệt đối. Nếu build lạ thì xóa `apps/desktop/src-tauri/target` và chạy `npm ci` lại.
