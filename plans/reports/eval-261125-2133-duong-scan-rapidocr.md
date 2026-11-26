# Đường PDF scan: thay Tesseract bằng RapidOCR

Ngày 2026-11-25. Mục đích: thử hai cách đưa RapidOCR vào đường scan + BabelDOC, thay cho OCRmyPDF + Tesseract hiện tại (`src/pdf_translate/ocr.py`). Trang so sánh: https://claude.ai/artifact/4RYUKWgmfN1ypB9Xtug6Pv (riêng tư).

## Kết luận

**Nên dùng plugin OCRmyPDF chạy RapidOCR, bật `--deskew`.** Không cần Tesseract nữa, và ghi lớp chữ bằng chính bộ dựng của OCRmyPDF. Đọc đúng nhất và giữ được đoạn văn ngang Tesseract. Cách thứ hai, tự ghi lớp chữ bằng PyMuPDF, kém hơn và phải viết thêm mã. Loại.

Bài thử tìm ra một **lỗi có sẵn ở đường hiện tại**. Trang scan nghiêng dù chỉ 0,3–1° thì Tesseract ghi lớp chữ nghiêng theo, và BabelDOC bỏ qua chữ nghiêng. Kết quả: 5/8 trang giả scan ra bản "dịch" còn nguyên tiếng Anh. Bản scan Attention dùng để thử trước đây thẳng nên lỗi không lộ ra. Thêm `--deskew` vào lệnh OCRmyPDF là sửa được ngay, kể cả khi vẫn giữ Tesseract.

## Kết quả

Dịch bằng LLM giả (`tests/stub-llm.py`, trả "[VI] " cộng chữ nguồn), nên chữ còn lại trong bản mono chính là chữ BabelDOC nhận được từ lớp OCR. "Phủ chữ" là phần trăm số từ của đáp án có mặt trong bản mono. "Số đoạn" là số đoạn trong `paragraphs.json`: càng gần Tesseract + deskew thì đoạn văn càng ít bị cắt vụn.

| Cách OCR | Scan thật, 4 trang: phủ chữ / số đoạn | Bộ thử, 12 trang: phủ chữ / số đoạn | Riêng 8 trang giả scan | Thời gian OCR, 12 trang |
|---|---|---|---|---|
| Tesseract (hiện tại) | 95,0 / 78 | 50,7 / 138 | 28,5 | 11 giây |
| Tesseract + `--deskew` | 95,4 / 79 | 94,7 / 274 | 94,4 | 23 giây |
| **RapidOCR plugin + `--deskew` + thứ tự đọc** | **97,7 / 87** | **97,0 / 279** | **97,5** | 33 giây |
| RapidOCR plugin + `--deskew`, chưa sắp thứ tự | 97,7 / 92 | 97,3 / 709 | 97,5 | 33 giây |
| RapidOCR + PyMuPDF (chưa sắp thứ tự) | 97,6 / 103 | 94,4 / 792 | 93,2 | 55 giây |

Bộ thử gồm 12 trang BERT và Attention, render từ PDF gốc: 4 trang ảnh sạch 200 dpi và 8 trang giả scan 150 dpi, có nhiễu và nghiêng ±0,2–1,2°. Đáp án lấy từ lớp chữ của PDF gốc. Bản scan thật là 4 trang Attention (`samples/scan/attention-scanned.pdf`). Máy: Mac, 2 luồng OCRmyPDF, 2 luồng ONNX, chạy `nice`.

## Ba chỉnh cần có cho plugin

1. **Không cần chương trình `tesseract`.** Plugin Tesseract có sẵn của OCRmyPDF 17 luôn kiểm tra chương trình `tesseract` lúc khởi động, kể cả khi dùng engine khác. Không chặn cả plugin đó được (`set_blocked`), vì lõi OCRmyPDF vẫn đọc `options.tesseract` mà plugin này đăng ký. Plugin RapidOCR thay riêng hàm `check_options` của nó bằng hàm rỗng trong hook `initialize`. Hook này được tài liệu OCRmyPDF dành cho việc chặn plugin khác, nhưng thay một hàm lẻ thì vẫn dựa vào chi tiết bên trong của pluggy, nên phải kiểm lại mỗi khi nâng OCRmyPDF.
2. **Tự tính độ nghiêng** cho `--deskew` (`get_deskew`): lấy trung vị góc cạnh trên của các khung dòng dài mà bộ dò RapidOCR tìm được. Trang nghiêng 0,9°: phủ chữ từ 92,0 lên 98–99%.
3. **Sắp thứ tự đọc.** RapidOCR trả các dòng theo trục y của cả trang, nên trang hai cột ra thứ tự trái-phải-trái-phải. BabelDOC dựng đoạn theo thứ tự chữ trong PDF, nên mỗi dòng thành một đoạn: trang BERT hai cột ra 80–100 đoạn thay vì khoảng 11. Thêm XY-cut (cắt ở khoảng trống rộng nhất, ngang hoặc dọc) thì đưa về 11–13 đoạn. Phép đo phủ chữ không bắt được lỗi này; phải nhìn ảnh và đếm đoạn mới thấy.

Ngoài ra còn hai điểm kỹ thuật. Mỗi luồng làm việc cần một engine RapidOCR riêng, và bước dò độ nghiêng dùng một engine riêng nữa, vì RapidOCR nhớ cờ `use_rec` của lời gọi trước. Giữ `Det.unclip_ratio` mặc định, không dùng 1,8 như ở slide.

## Vì sao loại cách PyMuPDF

Cách này cùng OCR với plugin nhưng phủ chữ thấp hơn trên trang nghiêng: 71,6% so với 92,4%. Lỗi nằm ở `imagepage/vision.py::write_text_layer_pdf`, hàm vốn làm cho slide. Nó đặt cỡ chữ tối thiểu bằng 0,6 lần chiều cao khung dòng, nên dòng nghiêng (khung cao hơn) có chữ tràn ra ngoài mép trang, và phần tràn bị cắt (20 đoạn trên một trang). Sửa được, nhưng sẽ là tự làm lại việc mà bộ dựng fpdf2 của OCRmyPDF đã làm: đặt từng từ, co giãn ngang, chữ không có trong font. Cách này lại còn chậm hơn.

## Ảnh hưởng tới gói cài

Bỏ được Tesseract và các thư viện đi kèm (leptonica, libtiff, libarchive…), khoảng 40–70 MB. Thêm gói `rapidocr` với model PP-OCRv6 small (khoảng 31 MB). `onnxruntime` thì app đã có sẵn vì BabelDOC dùng nó. OCRmyPDF vẫn giữ.

## Chưa làm, hoặc còn hở

- Chưa dịch bằng LLM thật, nên chưa đo chất lượng câu dịch, chỉ đo chữ và đoạn đưa vào BabelDOC.
- Hình vẽ có chữ (trang Attention 3): RapidOCR đọc cả nhãn trong hình nên ra nhiều đoạn hơn (36 so với 21). BabelDOC dịch luôn các nhãn này, nhìn hơi rối nhưng không mất chữ.
- Cỡ chữ của lớp RapidOCR lớn hơn và dao động hơn Tesseract (trung vị 9,4 so với 8,4 pt). Bản dịch vì thế có chữ to hơn, có đoạn to hơn đoạn bên cạnh.
- Dòng chữ dọc ở lề trang arXiv bị đọc thành mảnh vụn. Tesseract cũng không đọc tốt dòng này.
- Mới thử bố cục một và hai cột. Chưa thử trang có bảng, trang ba cột, trang xoay 90° (`--rotate-pages` cần `get_orientation`, plugin đang trả 0), và ảnh chụp bằng điện thoại.
- Ở chế độ `auto`, app vẫn dùng Apple Vision để phát hiện trang scan dày chữ trước khi sang đường này. Trên Linux phải thay bước đó.

## Mã

`spike/ocr-scan/`:
- `ocrmypdf_rapid.py`: plugin.
- `scan-ab.py`: dựng bộ thử, chạy các cách OCR, chạy pipeline với cách OCR thay thế, chấm điểm.
- `run-ocr.sh`, `run-e2e.sh`, `make-gallery.py`.

Kết quả nằm ở `spike/out/ocr-scan/` (không commit). Mã sản phẩm chưa đổi.
