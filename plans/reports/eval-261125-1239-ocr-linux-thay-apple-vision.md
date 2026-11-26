# OCR trên Linux thay Apple Vision ở đường vẽ lại trang ảnh

Ngày 2026-11-25. Mục đích: biết bản chạy trên Linux (web, Docker tự host) có giữ được chất lượng trang ảnh như bản macOS không. Trang ảnh tổng hợp: https://claude.ai/artifact/Kw9XsChrB15r8FoFwKqtay (riêng tư).

## Kết luận

Dùng **RapidOCR 3.10 (ONNX Runtime, model PP-OCRv6)** thay Apple Vision trên Linux. Có ba chỉnh bắt buộc:
- Tắt bộ phân loại góc (`Global.use_cls: False`), vì nó lật 180° các dòng dài và mảnh thành chữ rác.
- Nới khung từ thêm 0,16 chiều cao dòng về hai phía, không lấn sang từ kế bên. Khung từ của PP-OCR hụt ở mép trái, nên phần vẽ lại sót vệt chữ gốc.
- Lọc dòng chữ CJK khi tài liệu nguồn là tiếng Anh (có lúc đọc một biểu tượng thành "品").

Bản small là lựa chọn mặc định hợp lý. Bản medium đọc tốt hơn một chút nhưng chậm khoảng 6 lần.

| OCR | Slide tự sinh (80) | Slide cũ (9) | Trang bài báo (12) | Scan thật (4) | Khung dòng khớp | Giây/ảnh, Linux 4 luồng | RAM đỉnh |
|---|---|---|---|---|---|---|---|
| Apple Vision (macOS, mốc) | 95,0 | 99,6 | 94,4 | 85,6 | 96,2 | 0,26 (Mac) | 0,3 GB |
| RapidOCR v6 small, đã chỉnh | 94,7 | 99,7 | 97,6 | 97,4 | 92,5 | 0,73 | 0,9 GB |
| RapidOCR v6 medium, đã chỉnh | 95,2 | 99,9 | 98,5 | 98,7 | 92,6 | 4,41 | 1,7 GB |
| PaddleOCR 3.7 PP-OCRv6 medium | 94,4 | 99,9 | 97,9 | 98,1 | 96,1 | 20,2 | 3,9–9 GB |
| OnnxTR DBNet + PARSeq | 91,8 | 97,8 | 96,2 | 96,8 | 85,7 | 3,92 | 3,1 GB |
| Tesseract 5 (psm 11) | 76,4 | 96,7 | 95,0 | 95,3 | 73,8 | 0,51 | 0,1 GB |
| EasyOCR 1.7.2 | 77,0 | 88,0 | 83,1 | 91,6 | 87,7 | 20,1 | 5,4 GB |
| Unlimited-OCR 2 (CPU, 6 ảnh) | ≈95 | ≈93 | ≈97 | – | khối, không có dòng | 105–704 | 7,3 GB |

Các cột là phần trăm số từ đúng (túi từ, không kể thứ tự). Riêng trên slide nền ảnh chụp, Tesseract chỉ đạt 41,7%.

Bài thử đầu-cuối chạy 3 bộ slide (9 trang) qua toàn pipeline với LLM giả. LLM giả trả lại chữ OCR đọc được, nên chữ vẽ lại chính là chữ OCR đọc ra. Số cảnh báo bố cục: Vision 6, RapidOCR small 9, medium 10. Phần lớn cảnh báo chung cho cả ba (nhãn dưới số liệu lớn ở bộ nền tối). Phần thêm của RapidOCR đến từ cách tách dòng khác Vision.

## Cập nhật: chỉnh bộ dò (cùng ngày, buổi chiều)

Phân tích lỗi trên 80 slide cho thấy RapidOCR đọc ký tự chuẩn hơn Vision (46 lỗi so với 142) nhưng hay dính hai từ (113 lần so với 22, chủ yếu quanh "·", chữ in hoa giãn cách, sau dấu chấm) và tách dòng kém hơn. Thử cấu hình trên 40 slide đầu, kiểm trên 40 slide sau cùng slide cũ, trang bài báo và scan:

- **Cấu hình chốt**: `Global.use_cls: False`, `Det.unclip_ratio: 1.8` (khung dò rộng giúp đọc đúng hơn), rồi thu khung dòng về phần mực chữ (OpenCV `findNonZero` + `boundingRect` sau Otsu), nới khung từ 0,16 chiều cao dòng, bỏ dòng có chữ Hán, kana, Hangul (thư viện `regex`, `\p{Script=…}`).
- Trên phần giữ riêng (40 slide): từ đúng 95,9% (mặc định 95,2%, Vision 95,6%), khung dòng khớp 97,2% (93,8%, Vision 95,7%). Trên cả 80 slide: 95,4% và 96,9% (Vision 95,0% và 96,2%). Trên Linux 4 luồng: trung vị 1,08 giây/ảnh (bản chưa chỉnh 0,73).
- Dịch thử 9 trang (LLM giả): 7 cảnh báo bố cục so với 6 của Vision; chênh duy nhất là ô "4.2 km" bị xuống dòng.
- Đã thử và bỏ: dựng lại khoảng trắng theo điểm ảnh (chèn nhầm, độ chính xác từ 97 xuống 88%), hạ ngưỡng dò (lúc tốt lúc xấu), chỉ thu chiều dọc (cùng số cảnh báo nhưng tách dòng kém hơn).

Ảnh hưởng theo loại trang:

| Loại | Trước (từ đúng / khung dòng) | Sau |
|---|---|---|
| Slide nền sáng | 96,9 / 90,4 | 97,6 / 100 |
| Slide nền tối | 94,1 / 92,5 | 94,6 / 96,4 |
| Slide gradient | 90,2 / 84,1 | 93,1 / 95,1 |
| Slide pastel | 95,3 / 96,1 | 96,5 / 97,4 |
| Slide nền ảnh chụp | 94,0 / 93,8 (dò ra chữ 97,4) | 94,0 / 95,0 (dò ra chữ 94,6) |
| Trang bài báo | 97,6, lỗi ký tự 8,4 | 97,5, lỗi ký tự 9,2 |
| Slide cũ, scan thật | 99,7, 97,4 | không đổi |

Hai chỗ xấu đi, cần xử lý khi đưa vào sản phẩm:
- Nền ảnh chụp: Otsu có khi coi vân ảnh là mực nên thu khung dòng sai chỗ. Nên dùng lại `imagepage/layout.py::_ink` (đo mực theo màu nền) thay cho Otsu, thay vì thêm một cách đo mực thứ hai.
- Trang tài liệu dày chữ: khung dò 1,8 làm dòng kề lấn nhau, lỗi ký tự tăng nhẹ. Chế độ `auto` đưa loại trang này sang BabelDOC nên hiện không ảnh hưởng; nếu dùng RapidOCR cho đường scan thì giữ `unclip_ratio` mặc định ở đó.

## Cập nhật: chốt chặn hồi quy và bản chỉnh cuối

Để sửa chỗ này không làm hỏng chỗ khác, `score.py --gate BASE:CAND` so hai cấu hình theo **từng nhóm ảnh** (từng loại nền slide, trang bài báo, slide cũ, scan), không theo trung bình chung. Một chỉ số của một nhóm xấu đi quá 1 điểm (từ đúng, độ chính xác, lỗi ký tự, dò ra chữ, khung dòng khớp, dòng gộp sai) thì không đạt, mã thoát 1.

- Bản thu khung bằng Otsu ở trên **không đạt**: "dò ra chữ" tụt ở nền ảnh chụp (97,4 → 94,6) và gradient (100 → 97,8).
- Thu khung bằng hàm đo mực của phần vẽ lại (`layout._ring` + `layout._ink`), cả hai chiều: vẫn không đạt (nền ảnh 95,7). Chữ mờ gần màu nền không thành mực nên thu ngang cắt mất từ.
- **Bản chốt**: đo mực bằng `layout._ink` và chỉ thu **chiều dọc**, giữ bề ngang của bộ dò. Qua chốt chặn ở mọi nhóm. Khung dòng khớp tốt lên ở mọi loại nền (nền ảnh 93,8 → 96,3, nền sáng 90,4 → 98,7, gradient 84,2 → 92,7). Dịch thử 9 trang: 7 cảnh báo (Vision 6).

So với Vision, bản chốt (cấu hình `RAPID_SHRINK=ink-v`, `Det.unclip_ratio` 1,8): slide tự sinh 95,3% từ đúng và 96,7% khung dòng (Vision 95,0 và 96,2), trang bài báo 97,5% (94,4), scan thật 98,1% (85,6). **Còn thua ở slide nền ảnh chụp**: 94,0% từ đúng, 96,3% khung dòng, 96,8% dò ra chữ (Vision 95,5, 99,2, 99,9). Điểm yếu này có từ trước khi chỉnh.

## Bộ mẫu và cách đo

Mã đo nằm ở `spike/ocr-linux/`; dữ liệu đầu ra ở `spike/out/ocr-linux/` (không commit).

- `make-corpus.py`: tạo 80 slide HTML ngẫu nhiên (seed 20261125) theo 5 loại nền (sáng, tối, gradient, pastel, ảnh chụp lấy từ hình nền macOS), 12 bố cục, nhiều phông và cỡ chữ. Mỗi slide được Chrome in ra PDF, render ở 1334–2668 px, rồi làm xấu ảnh (JPEG chất lượng 55–95, làm mờ, phóng từ ảnh nhỏ). Đáp án lấy từ lớp chữ của PDF đó, nên có khung của từng từ. Bộ còn có 12 trang BERT và Attention (bản sạch 200 dpi, hoặc giả scan 150 dpi có nhiễu và nghiêng ±1,2°), 9 slide của lần đo 20/11, và 4 trang Attention scan thật.
- Đáp án đã được sửa ba lỗi: chữ giãn cách bị tách thành từng ký tự, chữ có bóng bị ghi hai lần, và tiêu đề dài đè lên phần thân. Dấu đầu dòng và ký hiệu bị bỏ khỏi phần chấm.
- `run-engine.py`: chạy mọi OCR và trả kết quả về cùng một dạng với `imagepage/vision.py::recognize`. `score.py`: chấm điểm. `translate-with-ocr.py` cùng `e2e.sh`: chạy pipeline với OCR thay thế. `make-gallery.py`: dựng ảnh cho trang tổng hợp.
- Linux: Docker `python:3.12-slim` trên arm64 (OrbStack, 4 CPU). Độ đúng của các OCR nặng được đo khi chạy trên Mac, cùng trọng số. Trên 14 ảnh chạy ở cả hai nơi, chữ của RapidOCR, PaddleOCR và OnnxTR giống hệt nhau; EasyOCR lệch nhẹ.

## Vì sao loại các OCR còn lại

- **PaddleOCR gốc**: đọc đúng ngang RapidOCR medium (cùng model) và tách dòng tốt hơn (96,1%), nhưng chậm khoảng 20 giây/ảnh, nạp model mất 130 giây, RAM 4–9 GB.
- **PP-OCRv5 server (qua RapidOCR)**: bộ dò tách từng từ và làm rơi từ ngắn ("a"). Chỉ đạt 71,7% trên slide.
- **Unlimited-OCR 2**: chữ đọc tốt, nhưng mỗi trang mất 2–12 phút trên CPU, RAM 7 GB. Nó chỉ trả khung theo khối (cả một bảng thành một khối HTML), nên không vẽ lại tại chỗ được. Bản chính thức cần GPU.
- **Tesseract**: tốt trên trang tài liệu nhưng kém trên slide có nền màu hoặc ảnh.
- **EasyOCR**: kém hơn và chậm.

## Chưa làm

- Chưa thử ảnh chụp bằng điện thoại thật và trang xoay.
- Chưa chạy bản dịch thật với LLM (OpenRouter đang lỗi, nên dùng LLM giả).
- Chưa thử RapidOCR thay Tesseract ở đường scan + BabelDOC. Theo số đo thì nó đọc tốt hơn (97,4–98,7% so với 95,3%), nhưng chưa chạy đầu-cuối.
- Khung dòng còn kém Vision (92,5% so với 96,2%). Có thể chỉnh tham số bộ dò (`unclip_ratio`, `box_thresh`) hoặc gộp dòng sau OCR; chưa thử.
- Số đo tốc độ trên Linux có thể bị nhiễu bởi một container khác (không phải của phiên này) chạy cùng lúc.
