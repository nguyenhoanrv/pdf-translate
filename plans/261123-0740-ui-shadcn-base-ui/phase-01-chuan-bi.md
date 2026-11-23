---
title: "Phase 1: Chuẩn bị và nâng phiên bản"
status: done
priority: P1
effort: 2h
dependencies: []
---

# Phase 1: Chuẩn bị và nâng phiên bản

## Mục tiêu

Có nhánh riêng, một đường cơ sở kiểm thử để so sánh, và TypeScript 7 chạy sạch trước khi động đến UI.

## Tài liệu đã đọc (Context7)

- TypeScript 7.0.2: gói `typescript@7.0.2` có lệnh `tsc` (bin `tsc`), nên script `tsc && vite build` giữ nguyên. Các tùy chọn đã bị gỡ ở 7 (ví dụ `preserveValueImports`, `importsNotUsedAsValues`, `moduleResolution=node10`, `outFile`) sẽ báo lỗi TS5102 hoặc TS5107; cấu hình hiện tại ([tsconfig.json](../../app/tsconfig.json), [tsconfig.node.json](../../app/tsconfig.node.json)) dùng `moduleResolution: "bundler"` và không dùng tùy chọn nào trong số đó.
- `npm outdated` lúc lập plan chỉ báo `typescript 6.0.3 → 7.0.2`; các gói còn lại đã mới nhất theo dải `^`.

## File

- Sửa: `app/package.json`, `app/package-lock.json`; có thể `app/tsconfig.json`.
- Tạo: `plans/261123-0740-ui-shadcn-base-ui/reports/baseline.md`.

## Các bước

1. Từ `main`: `git switch -c feat/ui-shadcn-base-ui`. Không đưa `.claude/`, `r.pdf`, `r2.pdf`, `r3.pdf` vào commit.
2. `cd app && npm ci`, rồi ghi vào `reports/baseline.md`: số file test, số test qua, thời gian `npm test` và `npm run build`, kích thước `dist/`.
3. Nâng TypeScript: `npm view typescript version`, rồi `npm i -D typescript@latest`.
4. `npx tsc --noEmit`. Nếu lỗi do cấu hình đã gỡ, sửa cấu hình. Nếu lỗi do kiểu của một gói bên thứ ba, **dừng và hỏi anh** (không tự hạ về 6).
5. `npm outdated` phải rỗng.
6. Chạy `npm audit` và `npm audit signatures` và ghi kết quả vào `reports/baseline.md` để các lần cài sau so sánh (quy tắc 7). Tạo `reports/dependencies.md` và `reports/test-changes.md` (tiêu đề và cột, chưa có dòng).
7. Commit: `chore(app): nâng typescript lên 7`.

## Kiểm chứng

```bash
cd app && npm test && npm run build && npx tsc --noEmit && npm outdated
```

`npm test` có cùng số test qua như baseline; `npm outdated` không in gì.

## Rủi ro và hoàn tác

- Rủi ro: TypeScript 7 khác bản 6 ở hành vi suy luận. Hoàn tác: `git revert` commit này.

## Todo

- [ ] Nhánh `feat/ui-shadcn-base-ui`
- [ ] `reports/baseline.md`
- [ ] TypeScript 7.0.2, `tsc --noEmit` sạch
- [ ] `npm outdated` rỗng

## Tiêu chí hoàn thành

Test và build qua như baseline trên TypeScript 7; một commit riêng.
