# Kiểm chứng bằng mắt và CSP

## Cách kiểm

GUI Tauri thật không điều khiển ổn định được bằng computer-use (hộp thoại chọn file của macOS không nhận phím, khung nền không nhận chuột). Thay vào đó dùng **một trang thử cục bộ không đưa vào git**: `app/harness.html` + `app/harness-data/` (bản sao `Opus` gốc, `mono`, `dual`, `result.json`, `paragraphs.json`). Trang giả lập các lệnh Tauri bằng `@tauri-apps/api/mocks`, rồi nạp `src/main.tsx` thật; chạy bằng `npx vite --port 1420` và mở `http://localhost:1420/harness.html` trong trình duyệt tích hợp. Hộp thoại chọn file giả trả `/h/Opus.pdf`, bấm "Mở PDF…" trên thanh công cụ là vào được chế độ hai khung.

Giới hạn: trình duyệt là Chromium, không phải WKWebView của Tauri; không có CSP của Tauri; không có sự kiện chuột/focus của cửa sổ native.

## Phase 2 (2026-11-23)

- Hai khung PDF (gốc và bản dịch) dựng đúng, cuộn thẳng hàng, chữ trên trang không bị preflight làm lệch.
- Theme: bật `prefers-color-scheme: dark` thì `<html>` có class `dark` ngay không cần nạp lại, nền `oklch(0.145 0 0)`.
- Phát hiện: `pdf_viewer.css` khai báo `:root { color-scheme: light dark }` ngoài layer nên thắng `index.css`; đã tăng độ đặc hiệu (`:root:not(.dark)` / `:root.dark`), `getComputedStyle(html).colorScheme` nay là `dark` khi tối.
- Hệ quả đã dự kiến của quy tắc 8: màn Thư viện không còn `position: absolute` nên bị khung PDF che, bấm "Mở" trong thư viện không ăn cho tới phase 5.
- CSP: **chưa kiểm trong WKWebView**. Kiểm tĩnh: bundle không tạo thẻ `<style>` lúc chạy, font Geist đi qua gói npm thành file `.woff2` cùng gốc (`font-src 'self'`). Cần kiểm lại ở phase 11 bằng bản build debug.
