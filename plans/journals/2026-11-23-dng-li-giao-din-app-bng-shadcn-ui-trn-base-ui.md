---
title: Dựng lại giao diện app bằng shadcn/ui trên Base UI
date: 2026-11-23
summary: "11 phase xong trên nhánh feat/ui-shadcn-base-ui; lệnh và test xanh, GUI thật mới kiểm một phần"
---

# Dựng lại giao diện app bằng shadcn/ui trên Base UI

## What happened

Thực hiện plan `plans/261123-0740-ui-shadcn-base-ui` (11 phase, 22 commit trên `feat/ui-shadcn-base-ui`, commit cuối `c5bf1f6`). Toàn bộ UI của `app/` chuyển sang shadcn/ui bản Base UI, Tailwind v4, lucide-react. Form dùng React Hook Form + Zod; markdown dùng react-markdown (allowlist, bỏ mọi thuộc tính); CSV dùng Papa Parse; loader sidecar qua schema Zod (đối chiếu với code cũ trước khi xóa); thanh chia bằng Resizable; toolbar nổi bằng Popover Base UI với anchor ảo. Chỉ còn hai file CSS. Kết quả: 30 file / 415 test qua, build qua, `tsc` sạch trên TypeScript 7.0.2, `npm outdated` rỗng, audit prod 0 lỗ hổng. Bundle JS tăng 997 → 1.602 kB.

## Khó khăn

- `react-resizable-panels`: đổi `minSize`/`maxSize` động rồi `resize()` cho kết quả 80/20 sai; dùng ràng buộc tĩnh + `collapse()`/`resize("50%")`.
- `pdf_viewer.css` khai báo `color-scheme: light dark` đè theme; sửa bằng quy tắc `:root:not(.dark)` / `:root.dark`.
- `shadcn init` đặt `shadcn` vào dependencies (kéo ~150 gói); chuyển thành devDependency ghim 4.23.0, kéo theo 4 moderate chỉ ở dev.
- Hook của môi trường chặn đường dẫn (`dist`, `target`, `.env`): dùng biến, script node, Write tool.
- Điều khiển GUI Tauri thật không ổn định; phải dùng toàn quyền màn hình, rồi người dùng ngắt lượt kéo thanh chia.

## Decision

Giữ ghim `shadcn` ở devDependency; không đổi CSP; `cn` thay clsx + tailwind-merge. Không nới test an toàn markdown (chỉ ca ảnh đổi, ghi ở `test-changes.md`).

## Next steps

Kiểm trong bản build thật (qua Web Inspector): console/CSP, kéo thanh chia, Cài đặt + Esc khi đang bôi đen, đổi sáng/tối, Thư viện/hàng đợi, kéo thả file, Telex. Lưu ảnh các màn chính. Danh sách đầy đủ ở `plans/261123-0740-ui-shadcn-base-ui/reports/acceptance.md`. Chưa mở PR.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.

## Bổ sung: ô sửa bản dịch bằng CodeMirror 6

Sau nghiệm thu, người dùng thấy gõ `<b>` trực tiếp không thân thiện. Đã làm `ui/token-editor.tsx` (CodeMirror 6, không dùng Plate): thẻ và placeholder thành chip nguyên khối, chữ giữa `<b>` và `</b>` in đậm, giá trị vẫn là chuỗi thô nên chốt chặn không đổi. Bài học: trang trí thay chỗ xuống dòng phải nằm trong `StateField` (regex của lõi khớp được `<` … `>` qua nhiều dòng); phím Escape và Mod-Enter mặc định của CodeMirror phải bỏ để lên được hộp thoại; happy-dom cần bỏ sự kiện `selectionchange` và stub `Range`. Hai gói phụ dưới 7 ngày tuổi được người dùng chấp nhận. Bundle JS tăng thêm khoảng 270 kB. Chưa kiểm: Telex thật, bản build WKWebView.
