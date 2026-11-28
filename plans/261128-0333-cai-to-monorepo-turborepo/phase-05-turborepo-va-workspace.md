---
phase: 5
title: "Turborepo và workspace"
status: pending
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
