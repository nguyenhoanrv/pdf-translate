---
phase: 6
title: "Đo chất lượng và chốt mặc định"
status: completed
priority: P1
effort: "1d"
dependencies: [5]
---

# Phase 6: Đo chất lượng và chốt mặc định

## Goal

Chứng minh đường mới tốt hơn đường cũ trên nhiều kiểu trang ảnh hơn bộ slide mẫu, rồi chốt `--image-mode auto` áp cho những loại tài liệu nào.

## Files to Create / Modify

- Create: `plans/reports/eval-<ngày>-trang-anh-ve-lai-chu.md` cùng ảnh so sánh
- Create: `tests/make-slide-samples.py` (dựng 2 bộ slide mẫu thành PDF chỉ có ảnh)
- Modify: `README.md` (Trạng thái, số đo), `src/pdf_translate/pipeline.py` (mặc định cuối cùng)

## Tasks & Steps

1. **Bộ mẫu**: bộ slide mẫu 3 trang, `samples/scan/attention-scanned.pdf` (5 trang đầu), và ít nhất 2 bộ slide tự dựng khác kiểu: một bộ nền tối có chữ màu, một bộ nền gradient hoặc ảnh chụp có bảng và biểu đồ. Dựng bằng HTML, chụp từng slide thành ảnh PNG 2x rồi ghép thành PDF chỉ có ảnh (`tests/make-slide-samples.py`, đầu ra trong `samples/slides/`); chữ nguồn của các slide tự dựng là bản chép tay sẵn có, dùng luôn cho kiểm tra phase 1. <!-- Updated: Validation Session 1 - mẫu thêm do em tự dựng -->
   **Trần chi phí**: toàn bộ thử nghiệm của plan (dịch thử và chấm mù) không quá 0,5 USD; theo dõi bằng `cost_usd` trong `result.json` và ghi tổng vào report. <!-- Updated: Validation Session 1 - ngân sách 0,5 USD -->
2. **Chấm mù theo trang**: ảnh trang của đường cũ và đường mới, xáo thứ tự, một subagent Claude không xem khóa chấm theo bố cục, giữ style, đúng nghĩa, dễ đọc (như các vòng chấm trước). Ảnh và khóa lưu lại để người dùng chấm lại.
3. **Luật chốt định sẵn**: slide và ảnh dùng đường mới nếu thắng ở mọi trang của bộ slide mẫu và không thua quá 1 trang ở mỗi bộ thêm. Sách scan chỉ chuyển sang đường mới nếu thắng hoặc hòa trên Attention scan; thua thì `auto` để sách scan đi đường cũ.
4. Đo thời gian và tiền theo trang của hai đường; ghi vào report và README.
5. Báo cáo các lỗi còn lại kèm ảnh; lỗi gộp khối mới thấy thì thêm vào fixture của phase 2.

## Verification

- Report có bảng thắng thua theo trang, thời gian và USD, và quyết định mặc định với lý do.
- Người dùng duyệt ảnh so sánh của bộ slide mẫu trước khi đóng plan.
