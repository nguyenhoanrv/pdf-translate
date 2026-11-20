---
phase: 2
title: "Gộp khối và nhận dạng kiểu chữ"
status: completed
priority: P1
effort: "2d"
dependencies: [1]
---

# Phase 2: Gộp khối và nhận dạng kiểu chữ

## Goal

Biến các dòng Vision thành khối dịch đúng đơn vị nghĩa (một đoạn, một nút, một ô bảng, một nhãn) và biết kiểu của mỗi khối: vật chứa, màu nền, màu chữ, họ font, độ đậm, cỡ chữ, căn lề.

## Files to Create / Modify

- Create: `src/pdf_translate/imagepage/layout.py`
- Create: `tests/imagepage-layout-check.py`, `tests/fixtures/slides-opus-effort-blocks.json` (cách gộp đúng của 3 slide, viết tay)

## Tasks & Steps

1. **Vật chứa**: với mỗi dòng, loang từ viền khung dòng ra ngoài theo màu nền (OpenCV flood fill trên ảnh đã làm mờ nhẹ, dung sai màu nhỏ) để tìm vùng phẳng chứa nó: thẻ, nút, ô bảng hoặc nền trang. Hai dòng chỉ được gộp khi cùng vật chứa. Đây là chỗ spike sai (gộp chữ của hai thẻ cạnh nhau, gộp các hàng bảng).
2. **Kiểu chữ từng dòng**: màu nền (trung vị vòng điểm ảnh quanh khung), màu chữ (trung vị điểm ảnh khác xa nền), chiều cao chữ hoa và chữ thường từ khung từ. Họ font và độ đậm chọn bằng cách vẽ thử chính chữ đó bằng 4 font (Noto Sans và Noto Serif, Regular và Bold) cùng cỡ, so tương quan với ảnh gốc của dòng, lấy font khớp nhất. Cách này bắt được tiêu đề serif và tiêu đề thẻ in đậm mà spike làm mất.
3. **Gộp dòng thành khối** khi cùng vật chứa, cùng kiểu chữ (font, độ đậm, màu, cỡ lệch dưới 15%), thẳng lề trái hoặc giữa, và khoảng cách dọc dưới 0,9 lần chiều cao dòng. Một dòng có khoảng trống lớn giữa các từ (Vision gộp hai cột) được tách trước khi gộp.
4. **Căn lề** của khối (trái, giữa, phải) từ vị trí các dòng trong vật chứa; nút và ô ngắn căn giữa thì vẽ lại căn giữa.
5. **Khối không dịch**: chỉ có số, ký hiệu, đơn vị hoặc kiểu "~7x", "64 to 87%" vẫn gửi đi dịch (vì "to" cần dịch) nhưng khối không có chữ cái nào thì giữ nguyên ảnh gốc, không xóa không vẽ.
6. Thứ tự đọc: theo vật chứa rồi theo dòng, để lượt dịch thấy ngữ cảnh đúng thứ tự.

## Verification

- `uv run python tests/imagepage-layout-check.py` so khối của 3 slide với fixture: đúng ranh giới khối ở mọi khối; kiểu font và độ đậm đúng ở ít nhất 90% khối (tiêu đề slide là serif, tiêu đề thẻ là Bold).
- Ảnh gỡ lỗi vẽ khung khối, vật chứa và nhãn kiểu chữ, ghi vào thư mục đầu ra khi bật biến `PDF_TRANSLATE_DEBUG_IMAGEPAGE=1`; xem bằng mắt cả 3 trang.

## Risks

- Bộ quy tắc gộp khớp quá mức với 3 slide mẫu: phase 6 thử trên bộ mẫu rộng hơn; thêm mẫu vào fixture khi gặp lỗi mới.
- Nền gradient hoặc ảnh chụp làm flood fill thất bại: khi vùng loang quá nhỏ hoặc không đóng, coi vật chứa là cả trang và dựa vào quy tắc gộp theo khoảng cách.
