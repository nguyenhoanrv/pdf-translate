---
phase: 1
title: "Nền: token, font, component shadcn, chủ đề"
status: pending
priority: P1
effort: "7h"
dependencies: []
---

# Phase 1: Nền: token, font, component shadcn, chủ đề

## Mục tiêu

Đưa hệ thống thiết kế của prototype vào theme shadcn và cài đủ component cần cho các phase sau, chưa đổi màn hình nào.

## File

| Hành động | File | Ghi chú |
|---|---|---|
| Sửa | `app/src/index.css` | Biến theme sáng và tối, font, màu riêng của app |
| Sửa | `app/src/components/ui/button.tsx` | Kích cỡ theo design, biến thể `link` |
| Sửa | `app/src/components/theme-provider.tsx` | Nhận `theme` qua prop, không tự nạp settings |
| Sửa | `app/src/state/settings.ts`, `app/src/state/store.ts` | Thêm khóa `theme` vào schema và kiểu `Settings` |
| Sửa | `app/src/main.tsx`, `app/src/App.tsx` | `ThemeProvider` nằm trong `App`, sau khi settings đã nạp |
| Sửa | `app/src-tauri/tauri.conf.json` | `minWidth: 420`, `minHeight: 560` |
| Sửa | `app/src-tauri/capabilities/default.json` | Bỏ `opener:allow-open-path` không scope (không còn chỗ dùng) |
| Sửa | `app/package.json` | Font, các gói do `shadcn add` kéo theo, ghim đúng phiên bản |
| Tạo | `app/src/components/ui/*.tsx` | Từ `npx shadcn@4.23.0 add` |

## Yêu cầu

1. Đổi biến trong `:root` và `.dark` của `index.css` sang bảng màu mục 7 của báo cáo design: nền `#ffffff`, nền phụ `#f4f4f4`, chữ `#111111`, màu nhấn `--primary` `#1a4be0`; bảng tối lấy từ khối `[data-theme="dark"]` trong `design/styles.css` nhưng đổi màu nhấn theo mục 7. Thêm biến riêng của app vào `@theme inline` để dùng như class Tailwind: `success`, `warning`, bốn màu highlight (`hl-yellow`, `hl-blue`, `hl-red`, `hl-green`), `link-pair`, `desk`, `paper`. `--chart-1..5` theo màu nhấn, không tím.
2. Font: `--font-sans` là Geist, thêm `--font-mono` Geist Mono (`@fontsource-variable/geist-mono`) và `--font-serif` Source Serif 4 (`@fontsource-variable/source-serif-4`). Cả hai gói đã kiểm có bộ chữ tiếng Việt (U+1EA0–1EF9).
3. Thời lượng 150/220/140 ms dùng tiện ích Tailwind (`duration-150`, `duration-200`, `ease-out`, `ease-in`); ghi bảng đối chiếu ngắn trong comment đầu `index.css`. Mọi chuyển động có `motion-reduce:` tương ứng.
4. Nút: kích cỡ mặc định cao 44px (`h-11`), nút icon 44px, giữ `sm` và `icon-sm` 28–32px cho thanh trang và danh sách. Thêm biến thể `link` có gạch chân chạy ra khi rê chuột bằng tiện ích Tailwind (`bg-linear-to-r`, `bg-size-[0%_1px]` → `hover:bg-size-[100%_1px]`). Nút nhích lên khi rê, lún khi bấm như mục 7.
5. Cài component **trước** khi sửa `button.tsx` (CLI sẽ hỏi ghi đè các file `ui` đã sửa): `sonner`, `toggle-group`, `toggle`, `sheet`, `drawer`, `switch`, `card`, `dropdown-menu`, `skeleton`, `kbd`, `chart`. Đã kiểm cả 11 có trong registry `base-nova`. Không cài `sidebar` (thanh bên dùng `tabs` dọc + `tooltip`, phase 7) và không cài `hover-card`.
6. Gói kéo theo: `sonner` của base-nova kéo `next-themes`; sửa `components/ui/sonner.tsx` để nhận chủ đề từ app và gỡ `next-themes`. `chart` ghim `recharts@3.8.0`; giữ bản này hoặc nâng lên bản ổn định mới nhất đã phát hành ít nhất 7 ngày (`npm view recharts time`). Mọi gói mới ghim đúng phiên bản (không `^`), cài bằng `npm install --ignore-scripts`, sau đó `npm audit signatures`. Rà diff mọi file `components/ui/*.tsx` mới trước khi commit.
7. **Lớp `pt-ui`**: `overlay.ts:133` bỏ qua `pointerup` trong `.pt-ui` để bấm vào thành phần nổi không đọc lại vùng chọn PDF. Thêm `pt-ui` vào Positioner và Popup của `popover`, `dropdown-menu`, vào `sheet`, `drawer` và `Toaster`, như `dialog.tsx:32,54` đang làm.
8. Chủ đề: thêm `theme: "system" | "light" | "dark"` (mặc định `system`) vào schema settings và kiểu `Settings`. `ThemeProvider` nhận `theme` qua prop, đặt class `dark` trên `<html>`, chỉ nghe `prefers-color-scheme` khi là `system`. Để chống nháy khi khởi động, ghi bản sao `theme` vào `localStorage` (bọc try/catch) và đọc nó trước lần vẽ đầu.

## Bước làm

1. Tạo nhánh `feat/redesign-app` từ `main`; commit đầu tiên thêm thư mục `design/`. <!-- Updated: Validation Session 1 - commit design/ -->
2. Cài font và component (yêu cầu 2, 5, 6). `npm run build` để chắc component mới biên dịch với Base UI.
3. Sửa `index.css` (yêu cầu 1–3), đặt cạnh prototype ở cùng kích cỡ để so màu.
4. Sửa `button.tsx` (yêu cầu 4); rà `grep -rn 'size="' app/src` để màn cũ còn dùng được.
5. Thêm `pt-ui` (yêu cầu 7), chủ đề (yêu cầu 8), `tauri.conf.json`, capability.
6. Commit: `feat(app): token và component nền theo bản redesign`.

## Test

| Mức | Kịch bản |
|---|---|
| Đơn vị | `sanitizeSettings` nhận `theme` hợp lệ, giá trị lạ về `system` |
| Đơn vị | `ThemeProvider` đặt và bỏ class `dark` theo ba giá trị, và theo `matchMedia` khi là `system` |
| Đơn vị | Thả chuột (`pointerup`) trên popover, dropdown, sheet, drawer, toast không gọi `readSelection` (chuyển ý của `ui/pt-ui.test.tsx:42-62` sang component shadcn) |
| Tay | Đổi chủ đề hệ thống khi đang `system`; chữ mẫu tiếng Việt hiện đúng ở cả ba font; toast theo đúng chủ đề app |

## Nghiệm thu

- `npm test`, `npm run build` qua; `npm audit` không có cảnh báo mức high.
- `find app/src -name "*.css"` chỉ còn `index.css` và `pdf/pdf-layer.css`.
- Màu nền, chữ, màu nhấn khớp mã màu mục 7 (`getComputedStyle`).

## Rủi ro

- Đổi kích cỡ nút mặc định làm các màn cũ chật trong lúc chờ dựng lại; chấp nhận vì các màn này sẽ bị xóa.
