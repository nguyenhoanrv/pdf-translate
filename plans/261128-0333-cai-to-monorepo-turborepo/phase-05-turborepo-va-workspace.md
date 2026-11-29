---
phase: 5
title: "Turborepo và workspace"
status: completed
priority: P1
effort: "1d"
dependencies: [4]
---

# Phase 5: Turborepo và workspace

## Goal

Một lệnh `npx turbo run lint typecheck test` chạy được test và kiểm của cả ba thứ (pytest, vitest, cargo test) theo đúng thứ tự phụ thuộc, ở máy và ở CI. Job đóng file cài đặt không cài thêm công cụ nào ngoài những gì desktop cần.

## Quyết định

- Dùng npm workspaces (`apps/*`, `packages/*`) với một `package-lock.json` ở gốc.
- Python và Rust **không** dùng `futureFlags.experimentalPythonWorkspaces` hay `experimentalCargoWorkspaces` của Turborepo 2.11, vì đó là tính năng experimental. Mỗi package có `package.json` riêng, với script bọc lệnh `uv` hoặc `cargo`.
- Không bật remote cache. Đặt `TURBO_TELEMETRY_DISABLED=1` trong CI và ghi cách tắt ở máy vào `docs/development.md`.
- Mã sinh từ contracts (phase 6) **được commit**. `test`, `typecheck` và `build` không phụ thuộc task `gen`, nên job nào cũng không cần đủ ba công cụ sinh mã. Riêng `gen --check` chạy ở job desktop của CI, nơi có đủ uv, cargo và node.

<!-- Red Team: không chạy gen trong mọi task, build.yml chỉ cài desktop, giữ chép CMap của pdfjs, tắt telemetry -->

## Files to Create / Modify

- Create: `package.json` ở gốc: `private`, `workspaces`, `packageManager` theo phiên bản npm hiện tại, và devDependency `turbo` ghim phiên bản chính xác.
- Create: `turbo.json`
- Create: `packages/core/package.json`: `name: "@pdf-translate/core"`, `private`. Scripts: `test` là `uv run pytest -m "not samples and not macos"`, `test:full` là `uv run pytest`. `lint` và `typecheck` thêm ở phase 8.
- Modify: `apps/desktop/package.json`: đổi `name` thành `"@pdf-translate/desktop"`, thêm `typecheck: "tsc --noEmit"`, và đặt `test: "vitest run && cargo test --manifest-path src-tauri/Cargo.toml"` để Done means "turbo run test gồm cargo test" đúng.
- Modify: `apps/desktop/vite.config.ts:16-18`: lấy thư mục `pdfjs-dist` bằng `createRequire(import.meta.url).resolve("pdfjs-dist/package.json")`, vì npm workspaces dồn gói lên `node_modules` ở gốc. Không đặt `silent: true`, vì thiếu CMap thì PDF tiếng Nhật mất chữ.
- Move: `apps/desktop/package-lock.json` → `package-lock.json` ở gốc.
- Modify: `.github/workflows/ci.yml`:
  - Job `desktop` gọi `npx turbo run typecheck test --filter=@pdf-translate/desktop`.
  - Job `core` gọi `npx turbo run test --filter=@pdf-translate/core` (cần thêm `setup-node`).
- Modify: `build.yml`: chỉ cài những gì desktop cần, bằng `npm ci --workspace @pdf-translate/desktop`. Không cài devDependency của package khác (công cụ sinh mã, turbo). Kiểm `tauri build` vẫn chạy.
- Modify: `.gitignore`: thêm `.turbo/`.

## turbo.json (định hướng)

```jsonc
{
  "$schema": "https://turborepo.dev/schema.json",
  "tasks": {
    "build":     { "outputs": ["dist/**"] },
    "typecheck": {},
    "lint":      {},
    "test":      { "cache": false },
    "@pdf-translate/desktop#test": { "dependsOn": ["build"], "cache": false },  // cargo test cần dist
    "gen":       { "cache": false }                                            // phase 6; ghi vào package khác nên không cache
  }
}
```

## Tasks & Steps

1. Dời lock lên gốc rồi chạy `npm install` ở gốc. So `npm ls --all --workspace @pdf-translate/desktop` trước và sau: phiên bản phải giống hệt. Gói nào bị nâng thì sửa lock về đúng phiên bản cũ.
2. Viết `turbo.json` và các `package.json`. Sửa `vite.config.ts`.
3. Chạy `npx turbo run lint typecheck test` ở máy. Sửa `ci.yml` và `build.yml`.

## Verification

- `npx turbo run lint typecheck test` xanh ở gốc, và log cho thấy pytest, vitest và cargo test đều chạy.
- `npm run build` trong `apps/desktop` xong, và `apps/desktop/dist/pdfjs/cmaps/` có file `.bcmap`.
- `npm ls` của desktop không đổi phiên bản. `ci.yml` xanh. Golden khớp.
- Chạy các bước của `build.yml` ở máy (`npm ci --workspace @pdf-translate/desktop`, rồi `npm run tauri build -- --bundles dmg` trong `apps/desktop`): ra `.dmg`, và `node_modules` không có `turbo` hay công cụ sinh mã.

## Kết quả (2026-11-29)

Commit `161a002` (workspaces, turbo, lock, vite, README) và `5ce6480` (`ci.yml`, `build.yml`).

Khác với định hướng ở trên, theo thực tế sau phase 4b:
- `test` của `@pdf-translate/core` là `uv run python ../../tools/run-test-shards.py` (bố cục dev, cả bộ gồm `samples` và `macos`). `test:ci` là bố cục `ci` và nhận `-- --shard <tên>`. `test:full` là `uv run --directory ../.. pytest` (tuần tự, ở gốc repo, đủ 141 test cả `tools/build-core/checks`).
- `turbo.json` có thêm `@pdf-translate/core#test` phụ thuộc `@pdf-translate/desktop#test`. Đây là ràng buộc thứ tự, không phải phụ thuộc thật: hai lần chạy song song đều hỏng, vitest quá hạn 5 giây khi 6 shard của lõi cùng chạy (4 rồi 1 test của `translate-dialog.test.tsx`, chạy riêng thì đạt). Vì thế chỉ chạy lõi thì dùng `--filter=@pdf-translate/core --only`. `test:ci` không có ràng buộc này.
- `envMode: "loose"`: chế độ strict lọc biến môi trường mà test cần (`UV_*`, `CARGO_HOME`, `PYTHONUTF8`, `TZ`...), và không task test nào được cache.
- `TURBO_TELEMETRY_DISABLED=1` đã có trong `ci.yml` từ phase 3. Chưa có `docs/`, nên cách chạy turbo và cách tắt telemetry nằm ở mục "Phát triển" của README; phase 9 dời sang `docs/development.md`.
- Chưa có task `gen` (phase 6 thêm). Chưa gói nào có script `lint`, nên turbo bỏ qua task này.
- Mỗi job shard của core gọi turbo: `npm ci --workspace @pdf-translate/core --include-workspace-root` (3 gói: turbo cùng binary của nền, trong 1-2 giây), rồi `npx turbo run test:ci ... -- --shard <tên> -- -v --durations=20`. Job này không dùng cache npm, để cache chung khóa với job desktop không bị lưu thiếu gói.
- `build.yml` build giao diện trước `npm test`, vì `npm test` của desktop giờ gồm cả `cargo test`.
- `install-local.sh` kiểm `node_modules` ở gốc repo.

| Mục kiểm | Kết quả |
|---|---|
| `npm ls --all --workspace @pdf-translate/desktop` | Cây giống hệt trước khi dời (1 033 mục, cùng độ sâu và phiên bản). Lock: 563 mục cũ không đổi phiên bản hay integrity, chỉ thêm 11 mục (workspace, `turbo` và 6 binary theo nền) |
| `npx turbo run lint typecheck test` ở máy | Xanh ở lần thứ ba (lần có ràng buộc thứ tự): 4/4 task, typecheck đạt, vitest 768/768, `cargo test` 119 đạt và 16 ignored, 6/6 shard đạt với 1 805/1 805 lượt kiểm. Mất 20 phút 50 giây, nhưng máy bị chiếm nặng (load 15-36 trên 10 lõi: một tài khoản khác đăng nhập và agent phase 4b đang chạy pytest), shard dài nhất mất 1 195 giây so với 624-652 giây lúc máy yên ở phase 4b. **Chưa đo lúc máy yên**: ước tính khoảng 12-13 phút (desktop khoảng 1-2 phút, rồi shard khoảng 11 phút) |
| `npm run build`, CMap | `dist/pdfjs/cmaps` có 169 file, trong đó 168 `.bcmap`. `standard_fonts` 16, `wasm` 15, `iccs` 2, bằng trước khi dời. `pdfjs-dist` resolve về `node_modules` ở gốc |
| Diễn tập `build.yml` ở máy | `npm ci --workspace @pdf-translate/desktop` cài 485 gói, không có `turbo` (npm mặc định không cài gốc khi có `--workspace`); so với cài đủ thì chỉ thiếu `turbo`, binary của nó và liên kết `@pdf-translate/core`. Sau đó `npm run build`, `npm test` (vitest 768/768, `cargo test` 119 đạt) và `npm run tauri build -- --bundles dmg` ra `PDF Translate_0.1.0_aarch64.dmg` (306 MiB). Chưa chạy `build.yml` trên Actions (để phase 10) |
| Golden `baseline-darwin` | "golden: 17 cases match baseline-darwin", thoát 0, 4 phút 30 giây |
| `ci.yml` | Xanh ở [46177428774](https://github.com/nguyenhoanrv/pdf-translate/actions/runs/46177428774) (`5ce6480`). `desktop` 3 phút 51 giây (typecheck, build, vitest 767 đạt và 1 skip, `cargo test` 119 đạt). `core (edits)` 9 phút 3 giây, `core (rest)` 6 phút 41 giây, `core (ledger)` 5 phút 36 giây, `core (rebuild)` 5 phút 2 giây, `core (golden)` 3 phút 45 giây ("golden: 11 cases match baseline-linux", chặn dữ liệu cá nhân đạt trên 429 file), `shards` 5 giây. Bốn job pytest cộng lại 1 120/1 120 lượt kiểm trên 24 file, bằng mốc |
