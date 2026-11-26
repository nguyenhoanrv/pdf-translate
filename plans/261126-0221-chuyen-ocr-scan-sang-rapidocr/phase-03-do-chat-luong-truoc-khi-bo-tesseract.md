---
title: "Phase 3: Đo chất lượng trước khi bỏ Tesseract"
status: completed
priority: P1
effort: "3h"
dependencies: [1, 2]
---

# Phase 3: Đo chất lượng trước khi bỏ Tesseract

## Goal

Chứng minh RapidOCR không làm xấu bản dịch ở những loại trang spike chưa thử: bảng, trang ba cột, công thức dày, sách scan nhiều trang. Có chốt chặn theo từng nhóm trang, như `score.py --gate` của lần đo OCR trước.

## Files to Create / Modify

- Modify: `spike/ocr-scan/scan-ab.py`:
  - lệnh `corpus` thêm các nhóm mới;
  - lệnh `gate BASE CAND` so theo nhóm: phủ chữ và số đoạn;
  - đọc plugin từ `src/pdf_translate/ocr_rapid.py` thay cho bản copy trong spike.
- Modify: `spike/ocr-scan/run-e2e.sh`, thêm biến thể `prod` (pipeline thật, không vá).

## Tasks & Steps

1. Thêm nhóm trang vào bộ thử, mỗi nhóm có đáp án lấy từ lớp chữ của PDF gốc:
   - **Bảng:** các trang bảng kết quả của BERT và Attention (Bảng 1, Bảng 2), giả scan 150 dpi.
   - **Ba cột:** tự dựng bằng `pymupdf.Story` với bố cục ba cột, giả scan.
   - **Công thức dày:** trang 3–5 của Attention.
   - **Nghiêng nhiều:** ±2°, để xem deskew còn đỡ được không.
2. Chạy hai biến thể trên toàn bộ thử bằng LLM giả, mỗi biến thể theo từng nhóm:
   - `tess-deskew`: mốc, là đường hiện tại;
   - `prod`: RapidOCR trong lõi.
3. Chốt chặn `gate`: một nhóm thua mốc quá 1 điểm phủ chữ, hoặc có số đoạn nhiều hơn mốc quá 15%, là không đạt. Không đạt thì tìm nguyên nhân và sửa trong `ocr_rapid.py` (thứ tự đọc, deskew), chạy lại cả bộ, không chỉ nhóm hỏng.
4. Dựng lại trang ảnh so sánh (`make-gallery.py`) với các nhóm mới, cập nhật artifact https://claude.ai/artifact/4RYUKWgmfN1ypB9Xtug6Pv.
5. Dịch thử bằng LLM thật trên 4 trang scan thật cùng 2 trang BERT hai cột, mỗi biến thể một lần. **Chi phí đã được duyệt trước, tối đa 0,20 USD** (Validation Session 1): theo dõi `cost_usd` trong `result.json` sau lượt đầu, và dừng không chạy lượt thứ hai nếu tổng có thể vượt mức.
<!-- Updated: Validation Session 1 - duyệt trước tối đa 0,20 USD --> So vài đoạn dịch của hai bên xem đoạn có bị cắt ngang câu không.

## Verification

- `scan-ab.py gate` thoát mã 0 trên mọi nhóm.
- Trang ảnh so sánh có đủ các nhóm mới.
- Báo cáo cập nhật `plans/reports/eval-261125-2133-duong-scan-rapidocr.md` (thêm mục kết quả sau khi đưa vào lõi), có số theo từng nhóm và kết luận của lần dịch thật.

## Risks

- **Trang bảng:** XY-cut có thể tách ô bảng thành từng dòng khác với Tesseract. BabelDOC tự nhận bảng bằng model bố cục, nên phải đo, không đoán.
- **Ba cột hẹp:** rãnh giữa các cột hẹp có thể nhỏ hơn khoảng cách giữa các dòng.

## Todo

- [x] Thêm bốn nhóm trang vào bộ thử
- [x] Lệnh `gate` theo nhóm
- [x] Chạy `tess-deskew` và `prod`, gate đạt
- [x] Cập nhật trang ảnh so sánh
- [x] Dịch thật (sau khi anh duyệt chi phí), ghi kết luận vào báo cáo

## Kết quả

Gate đạt ở cả bảy nhóm (số liệu trong `plans/reports/eval-261125-2133-duong-scan-rapidocr.md`, mục cuối). Số đoạn được đếm khác với lúc lập plan: chỉ đoạn từ 4 từ, trung vị tỉ lệ theo trang, vì tổng thô bị nhãn hình và khối tác giả mà RapidOCR đọc còn Tesseract bỏ sót làm lệch (lý do và số ở báo cáo). Dịch thật tốn 0,061 USD trên 0,20 USD đã duyệt.
