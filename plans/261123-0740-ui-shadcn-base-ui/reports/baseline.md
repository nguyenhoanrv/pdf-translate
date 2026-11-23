# Đường cơ sở (2026-11-23, trước khi đổi UI)

| Mục | Giá trị |
|---|---|
| Node / npm | v24.22.1 / 11.19.1 |
| `npm test` (TypeScript 6.0.3) | 28 file, 402 test qua, khoảng 2 giây |
| `npm run build` | qua; `index-*.js` 997 kB (gzip 303 kB), `index-*.css` 245 kB (gzip 45 kB), `pdf.worker` 1.272 kB |
| `npm audit` | 0 lỗ hổng |
| `npm audit signatures` | 39 gói có chứng thực |

## Sau khi nâng TypeScript 7.0.2 (phát hành 2026-07-08)

- `npx tsc --noEmit`: sạch, không đổi cấu hình.
- `npm test`: 28 file, 402 test qua. `npm run build`: qua.
- `npm outdated`: rỗng.
