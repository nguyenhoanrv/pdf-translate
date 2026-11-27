# Spike: chữ trong hình bitmap (phase 6)

Ngày 2026-11-27. Script `spike/figure-labels-spike.py`, ảnh trước/sau trong `spike/out/figure-labels/` (không commit). Không gọi LLM: bản dịch giả là "VI " + chữ gốc, nên chữ dịch dài hơn gốc 3 ký tự.

## Kết luận

Đi tiếp. Mã vẽ của `imagepage/` vẽ đúng lên một vùng hình cắt ra: `PageScan` với `origin` là góc trên trái của khung ảnh và `pt_per_px` theo ảnh render 300 dpi của vùng đó, `render_page` đặt chữ và miếng xóa đúng chỗ trên trang. OCR mất 0,1-0,8 giây mỗi hình.

## Hình được nhận

| Tài liệu | Trang | Khung (pt) | Chữ trong lớp chữ | Khối dịch | Kết quả |
|---|---|---|---|---|---|
| Attention | 3 (Hình 1) | 197,72-415,394 | 0 | 21 | Tốt: chữ vừa ô, xóa sạch chữ gốc |
| Attention | 4 (Hình 2) | 347,83-467,267 | 0 | 8 → 6 sau bộ lọc | Tốt |
| PLOS screen-time | 4 (Hình 1, bản đồ) | 108,445-576,643 | 0 | 1 | Tốt |
| PLOS screen-time | 6 (Hình 2) | 63,361-576,655 | 0 | 6 | Tốt sau bộ lọc chữ dọc |
| PLOS screen-time | 7 (Hình 3, bảng dạng ảnh) | 37,78-576,605 | 0 | 26 | Dùng được, có hạn chế bên dưới |
| PLOS screen-time | 8 (Bảng dạng ảnh) | 180,78-576,584 | 0 | 20 | Dùng được |
| PLOS screen-time | 9 (Hình 5) | 123,273-576,626 | 0 | 19 | Tốt |

Không nhận nhầm: logo PLOS ở mọi trang (cạnh ngắn 24 pt) bị bỏ vì nhỏ; BERT không có ảnh lớn nào (hình của BERT là vector, BabelDOC đã dịch); `samples/slides/opus-effort-levels.pdf` toàn trang chỉ có ảnh, đã đi đường trang ảnh.

## Luật chọn hình và lọc khối (đem sang phase 7)

1. Trang không thuộc `image_only_pages`, không xoay.
2. Ảnh có cạnh ngắn ≥ 80 pt.
3. Lớp chữ trong khung ảnh ≤ 20 ký tự (nhiều hơn là hình có chữ vector BabelDOC đã dịch).
4. Bỏ dòng OCR dọc: chiều cao khung > 1,5 lần chiều rộng (nhãn trục xoay 90°). Trước khi lọc, Hình 2 của PLOS bị vẽ nhãn trục dọc thành chữ ngang khổng lồ phủ cả trang.
5. Khối có dưới 3 chữ cái không dịch: OCR đọc ký hiệu thanh sai số thành "H", "HH", "HO".
6. Cần ít nhất 2 dòng có từ 2 chữ cái trở lên, và ít nhất một khối cần dịch.

## Hạn chế đã thấy

- Bảng dạng ảnh (PLOS trang 7): danh sách dọc "White (reference) / Black / Asian/Pacific / Hispanic / Other" bị `layout._merge` gộp thành một khối rồi dàn lại thành một dòng, lệch khỏi hàng của bảng. Vài nhãn có chữ mũ nhỏ (OCR đọc thành "®") được vẽ to hơn các nhãn khác.
- Nhãn dọc giữ nguyên tiếng Anh.
- Cảnh báo `overflow` nhiều vì bản dịch giả dài hơn; `_Placer` đã thu nhỏ chữ cho vừa.
