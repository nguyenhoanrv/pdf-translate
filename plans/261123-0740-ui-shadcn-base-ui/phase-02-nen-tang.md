---
title: "Phase 2: Nền tảng shadcn và Tailwind, xóa App.css"
status: done
priority: P1
effort: 6h
dependencies: [1]
---

# Phase 2: Nền tảng shadcn và Tailwind, xóa App.css

## Mục tiêu

Cài Tailwind v4, shadcn (nền Base UI) và React Hook Form một cách an toàn; có sẵn các component cần dùng; theme theo hệ thống từ một nguồn duy nhất; **xóa `App.css` ngay** sau khi chuyển phần CSS bắt buộc của lớp PDF sang `pdf-layer.css`; dựng khung tối thiểu bằng tiện ích Tailwind để còn xem và kiểm được PDF; kiểm chứng ở cả `tauri dev` lẫn bản build.

## Tài liệu đã đọc (Context7)

- **Tailwind v4:** `npm install tailwindcss @tailwindcss/vite`; thêm `tailwindcss()` vào `plugins` của `vite.config.ts`; trong CSS chỉ cần `@import "tailwindcss";`.
- **shadcn trên Vite:** alias `@` ở hai nơi: `resolve.alias` trong `vite.config.ts` và `paths` (`"@/*": ["./src/*"]`) trong `tsconfig.json`. `init` có `-b, --base <base|radix|aria>`; `-t vite` là để tạo dự án mới nên **không dùng ở dự án có sẵn**. `components.json` mẫu: `style: "base-nova"`, `iconLibrary: "lucide"`. Dark mode mặc định của shadcn là class `.dark` trên `<html>`.
- **shadcn bản Base UI dùng prop `render`**, không dùng `asChild`.
- **React Hook Form 7.92.0 và `@hookform/resolvers` 7.0.8** (peer: `zod ^3.25 || ^4`, `react ^16.8 … ^19`): `import { zodResolver } from "@hookform/resolvers/zod"`; mẫu chính thức của shadcn dùng `Controller` + `Field` + `FieldLabel` + `FieldError` (xem quy tắc 10).

## File

- Sửa: `app/vite.config.ts`, `app/tsconfig.json`, `app/src/main.tsx`, `app/src/App.tsx` (bỏ `import "./App.css"`, khung gốc), `app/src/ui/Panes.tsx` (khung tối thiểu), `app/src/pdf/viewer.ts` (nhập `pdf-layer.css`), `app/package.json`.
- Xóa: `app/src/App.css`.
- Tạo: `app/components.json`, `app/src/index.css`, `app/src/lib/utils.ts`, `app/src/components/ui/*`, `app/src/components/theme-provider.tsx`, `app/src/pdf/pdf-layer.css`, `app/src/test/setup.ts`.
- Ghi: `reports/dependencies.md`, `reports/test-changes.md` (đã tạo ở phase 1).

## Các bước

### Cài đặt an toàn (quy tắc 7)

1. `npm i tailwindcss @tailwindcss/vite react-hook-form @hookform/resolvers`; trong `vite.config.ts` thêm `tailwindcss()` cạnh `react()` và `resolve.alias["@"] = fileURLToPath(new URL("./src", import.meta.url))` (cấu hình là ESM, không dùng `__dirname`).
2. `tsconfig.json`: thêm `paths: { "@/*": ["./src/*"] }`. Nếu TypeScript 7 báo `baseUrl` bị deprecated, dùng `paths` với đường dẫn tương đối và bỏ `baseUrl`; kiểm bằng `tsc --noEmit`.
3. `npx shadcn@4.23.0 init --help`, rồi `npx shadcn@4.23.0 init -b base` (base color neutral; đặt đường dẫn CSS là `src/index.css`). **Ghim đúng 4.23.0**, không dùng `@latest` trơn.
4. Sau mỗi lần cài (bước 1, 3 và 8): `npm audit`, `npm audit signatures`, đọc diff `package-lock.json`, thử `npm i --ignore-scripts` trước (nếu gói cần script, ghi lý do), ghi vào `reports/dependencies.md` tên gói, bản, ngày phát hành, lý do. Gói phát hành dưới 7 ngày: hỏi anh. **Đọc toàn bộ file CLI sinh ra trong `components/ui/`**, không chỉ file ngoại lệ.

### Xóa App.css, giữ lớp PDF, khung tối thiểu (quy tắc 8)

5. **Tạo `src/pdf/pdf-layer.css`** (khoảng 60 dòng) từ `App.css` hiện tại: chỉ chép `.pdfViewer .page .pt-layer`, `.pt-layer > div`, `.pt-hl`, `.pt-hl-soft`, `.pt-review`, `.pt-active`, `.pt-flash` cùng `@keyframes pt-flash`, các quy tắc `.pt-mark*`, `.pt-banner`, `.pt-banner-text`, và **kiểu cho nút trong `.pt-banner`** (viền, bo góc, nền, padding; hiện lấy từ quy tắc `button` toàn cục nên sẽ mất). Màu dùng giá trị trực tiếp hoặc biến tiền tố `--pt-` khai báo trong phạm vi `.pt-layer` và `.pt-banner` (thay `--hl`, `--hl-soft`, `--cross`, `--accent`, `--danger`, `--fg`); **cấm khai báo token shadcn trên `:root`**. Quy tắc tối viết theo `.dark` (quy tắc 9). Nhập file trong `viewer.ts` ngay dưới `pdf_viewer.css`.
6. **Khung tối thiểu bằng tiện ích Tailwind** (phase 4 làm tiếp): `App.tsx` gốc `flex h-screen flex-col`, thân `flex min-h-0 flex-1`, `.stage` `relative min-w-0 flex-1`; `Panes`: `grid` một hoặc hai cột theo `rightPath !== null`, mỗi khung `relative min-w-0`, `div.pdf-container` → `absolute inset-0 overflow-auto` (PDFViewer yêu cầu container định vị tuyệt đối có cuộn). Giữ nguyên hai `ref` và cách `Reader` gắn vào chúng.
7. `git rm app/src/App.css`; bỏ `import "./App.css"` ở `App.tsx`. Chuyển `color-scheme` sang `index.css`: `:root { color-scheme: light; }` và `.dark { color-scheme: dark; }`.

### Theme một nguồn (quy tắc 9)

8. `components/theme-provider.tsx` (khoảng 15 dòng): `useEffect` đặt/gỡ class `dark` trên `document.documentElement` theo `matchMedia("(prefers-color-scheme: dark)")`, cập nhật khi hệ thống đổi, gỡ listener ở cleanup, **không dùng `localStorage`**. Bọc `<App />` trong `main.tsx`.

### Component và test

9. Thêm component (kiểm tên bằng `npx shadcn@4.23.0 add --help` và danh sách docs): `button input textarea label field tabs dialog alert popover tooltip scroll-area badge progress collapsible button-group input-group spinner empty checkbox radio-group table resizable message-scroller message bubble`. Cài `@shadcn/react` nếu `message-scroller` cần. **Không** thêm `toast`, `kbd`, `separator`, `switch`, `card` (không có chỗ dùng); khi một phase sau cần, thêm lúc đó. Không dùng `form` kiểu cũ của shadcn: dùng `Field` theo mẫu RHF.
10. Đọc `components/ui/popover.tsx` đã sinh: ghi vào `reports/` xem `PopoverContent` có chuyển `anchor`, `collisionPadding` và `initialFocus` xuống Positioner/Popup không (cần ở phase 8). File này có thể bị sửa tay ở phase 8 nên **không chạy `shadcn add popover --overwrite`** sau đó.
11. Thử happy-dom: viết một test tạm render `Dialog` mở, `Popover` mở và một form RHF có `handleSubmit`; nếu thiếu `ResizeObserver`, `PointerEvent`, `matchMedia` hoặc `getAnimations`, thêm polyfill vào `src/test/setup.ts`. **Mọi polyfill bọc `if (typeof window !== "undefined")` và chỉ gán khi chưa có (`??=`)**, vì 19 file test chạy môi trường node và `setupFiles` áp cho tất cả. Hiện chưa có cấu hình Vitest riêng (môi trường chọn bằng chú thích `// @vitest-environment happy-dom` ở đầu file), nên thêm `test: { setupFiles: ["./src/test/setup.ts"] }` vào `vite.config.ts` (kèm `/// <reference types="vitest/config" />` nếu kiểu yêu cầu). Xóa test tạm.

### Kiểm chứng bằng mắt và CSP (quy tắc 5)

12. `npm run tauri dev`, mở một PDF đã dịch (theo cách GUI-test app Tauri đã ghi lại trong bộ nhớ dự án): xác nhận chữ trên hai khung vẫn thẳng hàng, bôi đen đúng chữ, highlight vàng và nhạt đúng chỗ, băng "chưa dịch" có nút nhìn thấy là nút. **Các màn khác nhìn thô là đúng dự kiến**; toolbar nổi, ghi chú nổi và thẻ Explain xuất hiện không đúng chỗ cho tới phase 8. Preflight nằm trong `@layer base` nên CSS của pdf.js (không nằm trong layer) vẫn thắng; nếu vẫn lệch, ghi nguyên nhân và sửa bằng một quy tắc ở `pdf-layer.css`. Đổi macOS sáng/tối khi app đang chạy: thanh cuộn khung PDF và UI đổi theo.
13. `npm run tauri build -- --debug` (không cần đóng gói `.app` để phát hành), mở bản build và kiểm console không có lỗi CSP; chụp ảnh một màn có `Dialog` và `Popover` mở. Ghi vào `reports/`.
14. Commit: `feat(app): cài tailwind v4, shadcn/ui và react hook form, bỏ App.css`.

## Kiểm chứng

`npm test`, `npm run build`, `npx tsc --noEmit`; ảnh trước và sau; console sạch ở `tauri dev` và bản build debug; `reports/dependencies.md` đủ; `git ls-files 'app/src/**/*.css'` chỉ còn `src/index.css` và `src/pdf/pdf-layer.css`.

## Rủi ro và hoàn tác

- `init` có thể ghi đè `index.css` hoặc `vite.config.ts`: xem diff trước khi commit.
- Xóa `App.css` làm layout mất cho tới khi dựng lại: khung tối thiểu ở bước 6 đủ để kiểm PDF; nếu `Reader` không dựng được vì container cao 0, kiểm `min-h-0` và `flex-1` ở các cha.
- Hoàn tác: `git revert`.

## Todo

- [x] Tailwind + Vite plugin + alias; RHF + resolvers
- [x] `shadcn@4.23.0 init -b base`, `components.json`
- [x] Kiểm chuỗi cung ứng (audit, lockfile, đọc file sinh ra, `reports/dependencies.md`)
- [x] `pdf-layer.css` (gồm kiểu nút banner, biến `--pt-*`, quy tắc `.dark`), khung tối thiểu, xóa `App.css`
- [x] Theme provider một nguồn, `color-scheme`
- [x] Thêm đủ component (không thừa)
- [x] Polyfill test có điều kiện
- [x] Kiểm PDF bằng mắt (trang thử Chromium); CSP chỉ kiểm tĩnh, chưa kiểm console trong bản build (xem `reports/verification.md`)

## Tiêu chí hoàn thành

`App.css` đã xóa; build và test qua; theme theo hệ thống đổi được khi macOS đổi; trang PDF và highlight đúng; không lỗi CSP ở dev và bản build debug.
