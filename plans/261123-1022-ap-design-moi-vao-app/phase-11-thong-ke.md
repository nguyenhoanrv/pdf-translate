---
phase: 11
title: "Thống kê"
status: completed
priority: P2
effort: "6h"
dependencies: [3, 4]
---

# Phase 11: Thống kê

## Mục tiêu

Màn Thống kê theo prototype, số liệu thật từ sổ lần chạy `runs.jsonl` qua `list_run_stats` và `run-stats.ts` (phase 2, 3).

## File

- Tạo: `app/src/stats/stats-screen.tsx`, `cost-by-month-chart.tsx`, `cost-by-stage-chart.tsx`, `model-compare.tsx`.

## Yêu cầu

1. Đầu màn: "← Thư viện", tiêu đề, `toggle-group` 3 tháng / 6 tháng / Tất cả.
2. Bốn ô (`font-mono`): tổng chi phí trong khoảng (gồm cả lần chạy lỗi và bị hủy), số trang đã dịch và số bài, chi phí mỗi trang trung bình, tháng tốn nhiều nhất. Có một câu gợi ý tính từ số (ví dụ tháng này so với trung bình).
3. Chi phí theo tháng: biểu đồ cột (`chart`, Recharts), nhãn giá trị trên cột cao nhất và tháng hiện tại, tooltip khi rê hoặc Tab, "Xem bảng số" (`collapsible` + `table`).
4. Chi phí theo lượt: rút thuật ngữ, dịch nháp, soát, theo `usage` của từng lần chạy.
5. So sánh model: mỗi model một hàng với chi phí mỗi trang, thời gian mỗi trang, tỉ lệ đoạn lượt soát phải sửa (`changed_items / reviewed_items`); đánh dấu "thấp nhất" ở từng cột; thấp hơn là tốt hơn. Ở ≤760px tên model lên trên thanh. Không dùng logo nhà cung cấp lấy từ chuỗi model.
6. Trống: chưa có lần chạy nào thì `empty` kèm Mở PDF; dữ liệu ít hơn khoảng đã chọn thì ghi rõ "mới có N tháng".
7. Bài không có `runs.jsonl`: một dòng "N bài không đủ số liệu".
8. `ChartConfig` dùng khóa chỉ số (`m0`, `m1`…), tên model chỉ làm nhãn React. Không đưa chuỗi đọc từ file vào khóa, vì `chart.tsx` ghép khóa vào thẻ `<style>`.
9. Biểu đồ đọc được ở chủ đề tối; màu theo `--chart-*` (không tím).

## Test

Render màn với fixture `runs.jsonl`: đúng số ô; đổi khoảng thời gian đổi số; bài đã dựng lại không làm mất tiền tháng trước; model có ký tự lạ trong tên không làm hỏng `<style>`.

## Nghiệm thu

Với các bài dịch sau phase 2 trên máy, số trên màn khớp tổng cộng tay từ các `runs.jsonl`, kể cả một bài đã dựng lại và một lần chạy bị hủy.
