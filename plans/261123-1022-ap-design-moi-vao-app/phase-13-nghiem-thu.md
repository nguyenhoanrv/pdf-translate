---
phase: 13
title: "Nghiệm thu"
status: completed
priority: P1
effort: "8h"
dependencies: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
---

# Phase 13: Nghiệm thu

## Mục tiêu

Chứng minh bảy tiêu chí của hợp đồng bằng bằng chứng, rồi cập nhật tài liệu.

## Việc

1. `npm test`, `npm run build` (trong `app/`), `cargo test` (trong `app/src-tauri`), `uv run pytest` đều qua trên một bản clone sạch (không có `samples/`). `npm audit` không có cảnh báo mức high.
2. Chụp app thật bằng Tauri ở 1400, 900, 760, 420 px, sáng và tối, cho Thư viện, Trình đọc song song và song ngữ, Thống kê, Màn chào, từng hộp thoại và thẻ nổi; chụp prototype cùng kích cỡ. Lưu cặp ảnh trong `plans/261123-1022-ap-design-moi-vao-app/reports/screens/`, ghi khác biệt còn lại và lý do.
3. Bảng kiểm từng dòng của hai bảng trong hợp đồng và từng mục trong `reports/coverage-prototype-to-plan.md`: test nào và lần thao tác nào chứng minh.
4. `reports/test-map.md`: mọi ca test cũ có ca mới thay thế hoặc lý do bỏ.
5. Dịch thật một bài ngắn (báo anh số tiền ước tính trước): hàng đợi qua các bước, tiền tăng dần và khớp `cost_usd` trong `result.json` và `runs.jsonl`; hủy giữa chừng rồi Thử lại, tổng hai lần xấp xỉ một lần chạy trọn.
6. Xuất ghi chú có 4 màu, mở bằng Preview thấy đúng màu.
7. Kiểm bằng lệnh:
   - `find app/src -name "*.css"` chỉ còn `index.css` và `pdf/pdf-layer.css`.
   - `grep -rn "style={{" app/src` chỉ còn giá trị tính lúc chạy (vị trí, kích thước động).
   - `app/src/ui/` không còn tồn tại.
   - `grep -rnE 'lõi cũ|phiên bản cũ|legacy|\?\? "ok"' app/src app/src-tauri/src` rỗng.
   - `grep -rn "next-themes" app/package.json` rỗng.
   - `capabilities/default.json` không có quyền mở đường dẫn tùy ý.
8. Tài liệu: `README.md` gốc (hợp đồng sự kiện, `result.json`, `runs.jsonl`, `review.jsonl`, lệnh `check`; đã sửa ở phase 2, kiểm lại cho khớp code) và `app/README.md` (màn hình, phím tắt, cấu trúc thư mục mới). Không chép chi tiết đã có trong code.
9. Rà soát độc lập bằng một reviewer trước khi gộp vào `main`.
10. Viết báo cáo nghiệm thu `plans/261123-1022-ap-design-moi-vao-app/reports/nghiem-thu.md`.

## Nghiệm thu

Báo cáo có bằng chứng cho đủ 7 tiêu chí; mục nào chưa đạt ghi rõ và báo anh.
