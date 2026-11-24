---
title: Lập plan áp bản redesign vào app
date: 2026-11-23
summary: "Plan 13 phase đưa prototype design/ vào app shadcn, kèm ba chỗ lõi phải bổ sung dữ liệu"
---

# Lập plan áp bản redesign vào app

## Chuyện gì đã xảy ra

Lập plan `plans/261123-1022-ap-design-moi-vao-app/` (13 phase, khoảng 102 giờ) để đưa prototype HTML trong `design/` vào app Tauri đang dùng shadcn/ui trên Base UI. Hợp đồng brainstorm nằm ở `plans/reports/brainstorm-261123-1715-ap-design-moi-vao-app.md`.

Khi đối chiếu prototype với code thì thấy lõi thiếu dữ liệu cho ba chỗ của design:
- Sự kiện `progress` chỉ có phần trăm, không có tiền đã tốn giữa chừng.
- `review.jsonl` không cho biết một chỗ sửa thuộc đoạn nào. Lõi đã có `source_key` trong `review.py`, chỉ chưa ghi ra.
- `result.json` không có tên bài, nên thẻ thư viện không hiện được tên tiếng Việt.

Phase 2 bổ sung cả ba chỗ trong lõi.

## Hai chỗ suy đoán sai, sửa lúc kiểm định

- Bản nháp plan giao việc tô màu highlight khi xuất cho `export_notes.rs`. Thực tế Rust chỉ gọi `pdf-translate annotate`, còn việc vẽ chú thích do `annotate.py` của lõi làm bằng PyMuPDF. Đã chuyển việc này sang phase 2 và liệt kê đủ những chỗ đọc `notes.json`.
- Có dòng `changed` trong `review.jsonl` mà `final` là tiếng Anh. Lúc đầu tưởng lượt soát lỗi, nhưng `review.py:255` cố ý giữ nguyên văn tài liệu tham khảo. Hộp thoại các chỗ lượt soát đã sửa phải hiện lý do này.

## Quyết định

- Style chỉ viết bằng Tailwind và dùng tối đa component shadcn.
- Xóa `app/src/ui/` rồi dựng lại; bỏ mọi nhánh tương thích phiên bản cũ vì app chưa phát hành.
- Danh sách "Cần kiểm tra" chỉ dùng dữ liệu đang có, không làm cảnh báo bố cục.

## Bước tiếp

Chạy `/ak-cook` cho plan này, bắt đầu từ phase 1 trên nhánh `feat/redesign-app`.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
