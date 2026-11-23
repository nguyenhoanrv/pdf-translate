---
title: "Phase 10: Rà soát CSS cuối"
status: done
priority: P2
effort: 1h
dependencies: [4, 5, 6, 7, 8, 9]
---

# Phase 10: Rà soát CSS cuối

## Mục tiêu

`App.css` đã bị xóa ở phase 2 và `pdf-layer.css` đã có từ đó. Phase này rà soát lần cuối khi mọi màn đã được dựng lại: không còn class cũ nào, `pdf-layer.css` đủ và không đè token shadcn, chế độ tối dùng được.

## Tài liệu đã đọc

- [overlay.ts](../../app/src/pdf/overlay.ts) tạo DOM bằng lệnh với các lớp `pt-layer`, `pt-hl`, `pt-hl-soft`, `pt-review`, `pt-active`, `pt-flash`, `pt-mark`, `pt-mark-*`, `pt-banner`, `pt-banner-text`, `pt-ui`; các lớp này không thể là component shadcn.
- Nút trong `.pt-banner` (`overlay.ts:328-336`) cần kiểu riêng trong `pdf-layer.css` (đã làm ở phase 2).

## File

- Sửa (nếu cần): `app/src/pdf/pdf-layer.css`, `app/src/index.css`.
- Không có file xóa (đã xóa ở phase 2).

## Các bước

1. Đối chiếu danh sách class `pt-*` do `grep -n "pt-" app/src/pdf/overlay.ts` với `pdf-layer.css`: mỗi class được tạo ra phải có quy tắc (nếu cần), và `pdf-layer.css` không còn quy tắc cho class không dùng.
2. Tìm class cũ còn sót trong `app/src` (chuỗi `className`, test): dùng lệnh `git show main:app/src/App.css | grep -oE '^\.[a-zA-Z0-9_-]+' | sort -u`, rồi `grep -rn` từng tên; mỗi class còn xuất hiện (ngoài `pt-*`) phải bị thay bằng tiện ích Tailwind hoặc component.
3. Kiểm `pdf-layer.css` không khai báo token shadcn nào trên `:root` (`--accent`, `--background`, `--foreground`, `--border`…); biến chỉ có tiền tố `--pt-`.
4. Kiểm chế độ tối: highlight vàng và nhạt, vùng "đang hover", băng "chưa dịch" đọc được (quy tắc `.dark`). Chỉ để dùng được, không tối ưu thiết kế.
5. Nếu có thay đổi, commit: `refactor(app): rà soát css cuối`. Nếu không có gì thay đổi, ghi kết quả vào `reports/` và không tạo commit.

## Kiểm chứng

```bash
cd app && git ls-files 'src/**/*.css' && wc -l src/index.css src/pdf/pdf-layer.css
npm test && npm run build
```

Chỉ còn `src/index.css` (token shadcn) và `src/pdf/pdf-layer.css`. Trong app: highlight vàng ở khung gốc, highlight nhạt cả đoạn ở khung dịch, vùng "đang hover" xanh, nháy khi nhảy tới, băng "chưa dịch" và nút "Dịch" trong băng còn nhìn thấy là nút, cả sáng và tối; token shadcn (nút ghost hover, `bg-accent`) vẫn là màu mặc định.

## Rủi ro và hoàn tác

Rủi ro thấp: chỉ rà soát. Hoàn tác bằng `git revert`.

## Todo

- [ ] Đối chiếu class `pt-*`
- [ ] Không còn class cũ ngoài `pt-*`
- [ ] Không token shadcn nào bị đè
- [ ] Kiểm sáng/tối

## Tiêu chí hoàn thành

Chỉ có hai file CSS; mọi hiệu ứng trên trang PDF còn nguyên; không token shadcn nào bị `pdf-layer.css` đè.
