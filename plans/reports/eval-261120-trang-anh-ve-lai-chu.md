# Đo đường vẽ lại trang ảnh so với đường cũ

Ngày 2026-11-20. Đường mới (Apple Vision đọc chữ, dịch từng khối, vẽ lại chữ với màu, font và cỡ lấy từ ảnh) thắng đường cũ (Tesseract + BabelDOC) ở cả 9 trang slide và thua ở 3 trong 4 trang scan sách. Vì vậy `--image-mode auto` dùng đường mới cho slide và ảnh, còn trang tài liệu dày chữ nhỏ (scan sách, bài báo) vẫn đi đường cũ.

## Bộ mẫu

| Bộ | Trang | Kiểu |
|---|---|---|
| `opus` | 3 | Slide Opus 5.5: nền sáng, thẻ trắng, nút màu, chữ serif, bảng, biểu đồ cột |
| `dark` | 3 | Tự dựng: nền tối, chữ màu, khối mã đơn cách, số liệu lớn, bảng trên nền tối |
| `grad` | 3 | Tự dựng: nền gradient, thẻ kính mờ, biểu đồ cột, bảng trong suốt đè lên nền có vân như ảnh chụp |
| `scan` | 4 | `samples/scan/attention-scanned.pdf` (bản scan Attention Is All You Need, hai cột, công thức, sơ đồ) |

Hai bộ tự dựng do `tests/make-slide-samples.py` sinh (HTML chụp bằng Chrome ở 2x, nén JPEG 90, ghép thành PDF một ảnh phủ kín mỗi trang); chữ nguồn chép tay nằm ở `tests/fixtures/slides-*.txt`. Vision đọc đúng 99,75% (opus), 99,31% (dark), 100% (grad) số từ.

## Chấm mù theo trang

Mỗi trang: ảnh gốc, ảnh A, ảnh B (thứ tự xáo ngẫu nhiên, seed 7). Một subagent Claude không biết khóa chấm bốn tiêu chí 1 đến 5 (bố cục, giữ style, đúng nghĩa, dễ đọc) rồi chọn bên thắng. Dữ liệu và khóa: `assets-261120-trang-anh-eval/key.json`, `answers.json`; ảnh gốc | cũ | mới từng trang: `assets-261120-trang-anh-eval/<bộ>-p<n>.jpg`. Công cụ: `eval/blind-image-pages.py`.

| Bộ | Mới thắng | Cũ thắng | Hòa |
|---|---|---|---|
| opus | 3 | 0 | 0 |
| dark | 3 | 0 | 0 |
| grad | 3 | 0 | 0 |
| scan | 1 | 3 | 0 |

Điểm tổng (4 tiêu chí, tối đa 20) trên các trang slide: mới 14 đến 20, cũ 6 đến 11. Lỗi người chấm nêu cho đường cũ: ô trắng đục che nền, chữ serif đen thay font gốc, chữ Anh còn sót, bảng và biểu đồ dịch nửa vời, nút bị mất. Với scan: đường mới thua ở trang 1 (nửa trái phần tóm tắt còn tiếng Anh, chú thích tràn lề), trang 3 (nhãn sơ đồ quá cỡ đè nhau, đoạn Encoder còn tiếng Anh) và trang 4 (chữ đè nhau, công thức bị lặp, ký tự căn bậc hai thành ô vuông vì font Noto không có glyph đó); thắng ở trang 2.

## Luật chốt và quyết định

Luật định sẵn (plan): slide và ảnh dùng đường mới nếu thắng ở mọi trang của bộ Opus và không thua quá 1 trang ở mỗi bộ thêm; sách scan chỉ chuyển sang đường mới nếu thắng hoặc hòa trên Attention scan.

- Slide và ảnh: đạt (9/9). `auto` dùng đường mới.
- Sách scan: không đạt (1 thắng, 3 thua). `auto` để tài liệu dày chữ nhỏ đi đường cũ. Nhận dạng trong `imagepage/vision.py::is_document_page`: từ 20 dòng trở lên và chiều cao dòng trung vị dưới 2% chiều cao trang (4 trang scan: 1,2 đến 1,5%; 9 trang slide: 2,7 đến 5%). Từ một nửa số trang ảnh trở lên là trang tài liệu thì cả tài liệu đi đường cũ; `--image-mode overlay` vẫn ép đường mới.

Hạn chế của ngưỡng này: đo trên 13 trang. Slide chữ rất nhỏ và dày (nhiều hơn 20 dòng cỡ dưới 2% chiều cao trang) sẽ bị xếp nhầm là trang tài liệu và đi đường cũ; chiều ngược lại (scan chữ to, ít dòng) đi đường mới.

## Thời gian và tiền (model mặc định deepseek-chat, QPS 8, có soát, gồm lượt 0)

| Bộ (số trang) | Mới: thời gian, USD | Cũ: thời gian, USD | Chi phí mới / cũ |
|---|---|---|---|
| opus (3) | 74 s, 0,0128 | 67 s, 0,0182 | 0,70 |
| dark (3) | 48 s, 0,0083 | 46 s, 0,0148 | 0,56 |
| grad (3) | 42 s, 0,0084 | 46 s, 0,0109 | 0,77 |
| scan (4) | 180 s, 0,0289 | 148 s, 0,0455 | 0,64 |

Đường mới rẻ hơn đường cũ (tiêu chí ≤ 1,2 lần đạt) vì chỉ gửi đúng khối chữ cần dịch, không gửi các dòng rác do Tesseract đọc sai. Thời gian ngang nhau; trong đó Vision mất 1 đến 3 s cho cả bộ, vẽ lại 1 đến 6 s. Lượt 0 chiếm gần nửa thời gian (17 đến 27 s với 3 trang) ở cả hai đường.

Tổng chi phí thử nghiệm của cả plan khoảng 0,17 USD (8 lượt dịch so sánh 0,148 USD, cộng các lượt thử ở phase 1 và 3), dưới trần 0,5 USD.

## Lỗi còn lại

- Chữ nghiêng (trích dẫn trong nút, câu mẫu) được vẽ lại thẳng đứng: chỉ có Noto Sans và Serif đậm/thường.
- Ký tự ngoài font Noto (căn bậc hai, một số ký hiệu toán) thành ô vuông; khối không có chữ cái được giữ nguyên ảnh nên chỉ gặp khi lẫn trong khối có chữ.
- Khi bản dịch dài hơn nhiều so với chỗ trống (nhãn chú giải sát nhau), chữ thu nhỏ tới 70% nên cỡ chữ giữa các nhãn cạnh nhau không đều. Cảnh báo ghi vào `layout_warnings` của `result.json`.
- Bộ `dark` trang 2: nhãn dưới số liệu lớn chạm vào số vì chính ảnh gốc xếp sát (2 cảnh báo `overlap_kept_text`).
- Chữ trong sơ đồ kỹ thuật của trang tài liệu: đường vẽ lại dịch cả nhãn trong sơ đồ và làm lộn xộn (scan trang 3, 4). Trang tài liệu đã đi đường cũ nên không bị; slide có biểu đồ thì nhãn biểu đồ là nội dung cần dịch.
- Độ đậm giữa "vừa" và "đậm" (nét dày 0,12 đến 0,13 em) có thể bị nhận sai; ngưỡng đo trên 13 trang.

## Chưa làm

- Người dùng đã duyệt ảnh so sánh và đóng plan (2026-11-20).
- Chưa thử trên ảnh chụp thật (chỉ có nền tự dựng giả ảnh) và trang xoay.
