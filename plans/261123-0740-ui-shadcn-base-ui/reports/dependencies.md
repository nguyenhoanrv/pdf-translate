# Gói mới (quy tắc 7)

Mọi lần cài: `npm audit`, `npm audit signatures`, đọc diff lockfile, kiểm script cài đặt (`npm install-scripts ls`: chỉ `fsevents`, có sẵn từ trước và không thuộc gói mới). Ngày phát hành lấy từ `npm view <gói> time`.

| Gói | Bản | Ngày phát hành | Loại | Lý do | Ghi chú |
|---|---|---|---|---|---|
| typescript | 7.0.2 | 2026-07-08 | dev | Yêu cầu dùng bản mới nhất | thay 6.0.3 |
| tailwindcss, @tailwindcss/vite | 4.3.5 | 2026-11-06 | runtime (build) | Nền Tailwind v4 | Có binary `@tailwindcss/oxide-*` theo nền tảng; không có script cài đặt |
| react-hook-form | 7.92.0 | 2026-11-11 | runtime | Form (quy tắc 10) | |
| @hookform/resolvers | 7.0.8 | 2026-11-20 | runtime | `zodResolver` | **Dưới 7 ngày: anh đã duyệt dùng bản mới nhất (2026-11-23)** |
| shadcn (CLI) | 4.23.0 (ghim chính xác) | 2026-10-27 | **dev** | `shadcn/tailwind.css` (import lúc build) và CLI `add` | `init` ghi vào `dependencies`; chuyển sang `devDependencies` vì CSS chỉ cần lúc build, nhờ đó kéo theo ~150 gói của CLI (dotenvx, MCP SDK, ts-morph...) ra khỏi bản chạy. |
| @base-ui/react | 1.9.0 | 2026-10-09 | runtime | Nền component | |
| @shadcn/react | 0.3.1 | 2026-08-31 | runtime | Message Scroller | |
| cn | 0.5.2 | 2026-11-02 | runtime | Hàm `cn()` của registry `base-nova` | Do shadcn duy trì (repo `shadcn-ui/cn`), thay `clsx` + `tailwind-merge` của plan. Là mặc định của CLI nên giữ. |
| class-variance-authority | 0.7.1 | 2024-11-26 | runtime | Biến thể component | |
| lucide-react | 1.78.0 | 2026-11-23 | runtime | Icon | **Dưới 7 ngày: anh đã duyệt (2026-11-23)** |
| react-resizable-panels | 4.24.1 | 2026-11-18 | runtime | `shadcn resizable` | **Dưới 7 ngày: anh đã duyệt (2026-11-23)**; thêm bởi `shadcn add` |
| tw-animate-css | 1.4.0 | 2025-09-24 | runtime (build) | Hoạt ảnh của component | |
| @fontsource-variable/geist | 5.3.0 | 2026-07-19 | runtime | Font của preset Nova, đi qua gói npm nên không vi phạm CSP (`font-src 'self' data: blob:`) | |
| zod | 4.6.7 | 2026-10-12 | runtime | Peer của resolvers; dùng ở phase 3 | |
| papaparse | 5.7.1 | 2026-11-11 | runtime | Thay parser CSV tự viết | Không có script cài đặt; ghim `delimiter: ","` vì mặc định Papa đoán dấu phân tách |
| @types/papaparse | 5.5.2 | 2025-12-13 | dev | Kiểu | |
| react-markdown | 10.1.0 | 2025-03-07 | runtime | Thay parser markdown tự viết | Không script cài đặt |
| remark-gfm | 4.0.1 | 2025-02-10 | runtime | Bảng, gạch ngang, autolink | |
| remark-breaks | 4.0.0 | 2023-09-22 | runtime | Giữ xuống dòng đơn (ngoại lệ phạm vi đã được anh duyệt) | |

## Kết quả audit

- `npm audit --omit=dev`: 0 lỗ hổng.
- `npm audit` (cả dev): 4 mức moderate, **chỉ nằm trong CLI shadcn** (`minimatch` DoS qua `ts-morph`). CLI không chạy trong WebView, không được đóng gói; `npm audit fix --force` sẽ hạ shadcn về 1.0.0, nên không áp dụng.
- `npm audit signatures`: toàn bộ gói có chữ ký registry hợp lệ.

## Component do CLI sinh (`src/components/ui/`)

Đã đọc: button, dialog, popover, tabs, alert, collapsible, field, input-group, progress, scroll-area, tooltip, checkbox, radio-group, resizable, message-scroller, message, bubble; các file còn lại (badge, empty, spinner, table, textarea, input, label, button-group, separator) là thành phần trình bày thuần. Quét toàn bộ thư mục không có `fetch`, `eval`, `XMLHttpRequest`, `localStorage`, `innerHTML` hay URL ngoài.

- Sửa tay duy nhất: bỏ `import * as React` thừa trong `scroll-area.tsx` (TypeScript báo `noUnusedLocals`).
- `popover.tsx`: `PopoverContent` **không** chuyển `anchor`, `collisionPadding` xuống `Positioner` (cần ở phase 8; `initialFocus` đi qua `...props` xuống `Popup`). Không chạy `shadcn add popover --overwrite` sau khi sửa.
- `dialog.tsx`: `DialogOverlay` không nhận `className` từ `DialogContent` (cần `pt-ui` cho Backdrop ở phase 9).
- Không cần polyfill happy-dom: thử `Dialog`, `Popover`, `Tabs`, `Checkbox`, form RHF với `handleSubmit`, `Resizable`, `MessageScroller`, `Tooltip`, `Progress`, `ScrollArea` đều chạy được. Vì vậy **không thêm** `src/test/setup.ts` (thêm khi thật sự thiếu).

## CodeMirror 6 cho ô sửa bản dịch (2026-11-23)

Lý do: ô "Bản dịch (thô)" cần hiện thẻ và placeholder (`<b>`, `{v1}`, `<style id='2'>`) thành chip nhưng giữ chuỗi thô bên dưới; `Textarea` không tô được từng đoạn chữ. Dùng trực tiếp, không qua `@uiw/react-codemirror`.

| Gói | Bản | Ngày phát hành | Ghi chú |
|---|---|---|---|
| `@codemirror/state` | 6.7.6 | 2026-09-22 | trực tiếp |
| `@codemirror/view` | 6.43.15 | 2026-10-19 | trực tiếp |
| `@codemirror/commands` | 6.11.1 | 2026-09-15 | trực tiếp |
| `@codemirror/language` | 6.13.1 | 2026-10-07 | kéo theo bởi `commands` |
| `@codemirror/streamparser` | 6.0.0 | 2026-10-07 | kéo theo |
| `@lezer/common` | 1.5.6 | 2026-11-20 | kéo theo, **3 ngày tuổi**: đã hỏi anh, anh chọn chấp nhận |
| `@lezer/highlight` | 1.2.5 | 2026-09-28 | kéo theo |
| `@lezer/lr` | 1.4.12 | 2026-10-30 | kéo theo |
| `@marijn/find-cluster-break` | 1.0.4 | 2026-08-21 | kéo theo |
| `crelt` | 1.0.7 | 2026-06-27 | kéo theo |
| `style-mod` | 4.1.5 | 2026-11-17 | kéo theo, **6 ngày tuổi**: đã hỏi anh, anh chọn chấp nhận |
| `w3c-keyname` | 2.2.8 | 2023-06-07 | kéo theo |

Kiểm: `npm audit --omit=dev` 0 lỗ hổng; `npm audit signatures` không gói nào sai chữ ký; diff lockfile chỉ có 12 mục trên, đều từ `registry.npmjs.org`; `npm install-scripts ls` vẫn chỉ `fsevents` (có sẵn từ trước). Lưu ý CSP: `style-mod` chèn thẻ `<style>` lúc chạy; `style-src 'unsafe-inline'` đã có sẵn vì PDF.js cũng làm vậy, không đổi CSP.
