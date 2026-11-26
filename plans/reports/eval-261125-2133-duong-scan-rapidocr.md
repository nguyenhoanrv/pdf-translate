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

- Chưa dịch bằng LLM thật, nên chưa đo chất lượng câu dịch, chỉ đo chữ và đoạn đưa vào BabelDOC. (Đã dịch thử sau khi đưa vào lõi, xem mục cuối.)
- Hình vẽ có chữ (trang Attention 3): RapidOCR đọc cả nhãn trong hình nên ra nhiều đoạn hơn (36 so với 21). BabelDOC dịch luôn các nhãn này, nhìn hơi rối nhưng không mất chữ.
- Cỡ chữ của lớp RapidOCR lớn hơn và dao động hơn Tesseract (trung vị 9,4 so với 8,4 pt). Bản dịch vì thế có chữ to hơn, có đoạn to hơn đoạn bên cạnh.
- Dòng chữ dọc ở lề trang arXiv bị đọc thành mảnh vụn. Tesseract cũng không đọc tốt dòng này.
- Mới thử bố cục một và hai cột. Chưa thử trang xoay 90° (`--rotate-pages` cần `get_orientation`, plugin đang trả 0), và ảnh chụp bằng điện thoại. (Bảng, ba cột, công thức và nghiêng 2° đã thử sau khi đưa vào lõi, xem mục cuối.)
- Ở chế độ `auto`, app vẫn dùng Apple Vision để phát hiện trang scan dày chữ trước khi sang đường này. Trên Linux phải thay bước đó.

## Mã

`spike/ocr-scan/`:
- `ocrmypdf_rapid.py`: plugin; đã chuyển vào `src/pdf_translate/ocr_rapid.py` ngày 2026-11-26 và bản trong spike đã xoá.
- `scan-ab.py`: dựng bộ thử, chạy các cách OCR, chạy pipeline với cách OCR thay thế, chấm điểm.
- `run-ocr.sh`, `run-e2e.sh`, `make-gallery.py`.

Kết quả nằm ở `spike/out/ocr-scan/` (không commit).

## Sau khi đưa vào lõi (2026-11-26)

Plugin chạy trong `src/pdf_translate/ocr_rapid.py`, `ocr_pdf` gọi `ocrmypdf --plugin pdf_translate.ocr_rapid -l eng --skip-text --deskew`. Mọi số dưới đây đo bằng đường thật của pipeline (biến thể `prod`), có Tesseract bị giấu khỏi `PATH`, so với mốc `tess-deskew` (Tesseract + deskew, đường trước đây). LLM giả như trên.

### Cùng ngưỡng với spike

| | Spike | Trong lõi |
|---|---|---|
| Phủ chữ, bộ thử 12 trang | 97,0% | 97,0% |
| Phủ chữ, scan thật 4 trang | 97,7% | 97,7% |
| Số đoạn, bộ thử | 279 | 280 |
| Thời gian OCR, bộ thử (2 luồng) | 33 giây | 29,8 giây |

Số luồng ONNX của mỗi engine là 1, OCRmyPDF chạy song song theo trang. OCR vẫn chậm hơn Tesseract + deskew: 29,8 so với 23,4 giây (bộ thử), 12,4 so với 6,1 (scan thật), 32,0 so với 13,8 (nhóm thêm).

### Theo nhóm trang (`scan-ab.py gate tess-deskew prod`)

Có thêm bộ `extra-scan` (14 trang giả scan 150 dpi, đáp án lấy từ lớp chữ của PDF gốc): bảng (Table 1 của Attention, các trang bảng của BERT), ba cột (dựng bằng `pymupdf.Story`), công thức dày (Attention tr.3–5) và nghiêng ±2°.

| Nhóm | Trang | Phủ chữ mốc | Phủ chữ lõi | Chênh | Đoạn dài mốc | Đoạn dài lõi | Trung vị theo trang |
|---|---|---|---|---|---|---|---|
| Ba cột | 2 | 96,9% | 98,8% | +1,9 | 24 | 24 | +0% |
| Bảng | 5 | 92,5% | 98,0% | +5,5 | 74 | 77 | +0% |
| Công thức | 3 | 92,1% | 93,8% | +1,8 | 27 | 29 | +0% |
| Giả scan nghiêng nhẹ | 8 | 94,4% | 97,2% | +2,8 | 100 | 101 | +0% |
| Nghiêng 2° | 4 | 94,9% | 98,3% | +3,4 | 51 | 50 | +0% |
| Scan thật | 4 | 95,4% | 97,7% | +2,2 | 34 | 37 | +0% |
| Ảnh sạch | 4 | 95,2% | 96,5% | +1,3 | 34 | 40 | +6% |

Đạt ở mọi nhóm. Hai điều chỉnh cách đếm đoạn, đều làm sau khi gate đầu tiên báo không đạt và đã tìm nguyên nhân (không phải sửa plugin):
- Chỉ đếm đoạn từ 4 từ trở lên. Nhóm công thức lúc đầu ra +61% đoạn (44 so với 71), toàn bộ phần chênh là nhãn trong hình (Add & Norm, Scale, Linear…) mà RapidOCR đọc còn Tesseract bỏ qua; số đoạn dài ở các trang đó bằng nhau (6 và 6, 9 và 9).
- So bằng trung vị tỉ lệ theo từng trang, không bằng tổng. Nhóm ảnh sạch lúc đầu ra +18% vì trang 1 của Attention: Tesseract bỏ sót phần lớn bảy khối tác giả (7 đoạn dài, RapidOCR ra 13 đoạn). Ba trang kia là 6 so với 7, 9 so với 8, 12 so với 12.

Phủ chữ đã đạt ở mọi nhóm từ lần chạy đầu, không điều chỉnh gì. Chạy `gate prod tess-deskew` (đảo mốc) cho kết quả không đạt ở cả bảy nhóm, nên chốt chặn có phân biệt được.

Trong bảng số liệu của BERT (Table 1), cả hai bên đều đọc sai nhiều số trong ô (ảnh 150 dpi, chữ nhỏ); lõi không tệ hơn mốc ở nhóm bảng (98,0% so với 92,5% chữ vào bản dịch).

### Dịch thử bằng LLM thật

Dịch 6 trang (4 trang scan thật của Attention, trang 2 và trang 4 của BERT giả scan hai cột nghiêng 0,8° và 0°) bằng `openrouter/deepseek/deepseek-chat`, bỏ lượt soát (`--no-review`), mỗi biến thể một lần. Chi phí 0,0318 USD (lõi) và 0,0289 USD (mốc), tổng 0,061 USD, dưới mức đã duyệt 0,20 USD. Cả hai đều xong với `status: ok`.

- Số đoạn: 129 (lõi), 121 (mốc). Chênh do khối tác giả và nhãn hình như trên.
- Hai trang BERT hai cột: số đoạn dài 12 và 12 (lõi) so với 11 và 12 (mốc). Các đoạn không kết thúc bằng dấu câu đều là chỗ cuối cột hoặc cuối trang, đoạn văn đi tiếp sang cột sau, và là cùng chỗ ở cả hai bên. Không thấy đoạn bị cắt ngang câu thêm ở lõi.
- Trang 1 Attention: lõi có 9 đoạn dài còn nguyên tiếng Anh, mốc có 4. Đó là các dòng tác giả và địa chỉ thư (tên riêng, email) mà lõi đọc ra còn mốc bỏ sót, nên không dịch là đúng.
- Thời gian OCR của 6 trang: 18,1 giây (lõi), 8,8 giây (mốc).

### Còn hở

- Lỗi ô số trong bảng ảnh 150 dpi chưa được thử với scan thật có bảng; bộ thử chỉ có bảng giả scan.
- Chưa thử trang ba cột thật; ba cột ở đây do `pymupdf.Story` dựng.
- Lần dịch scan đầu tiên cần mạng để tải model (khoảng 31 MB) vào `~/.cache/pdf-translate/rapidocr`.

## Tăng tốc OCR (261126)

Đổi một tham số: `Rec.rec_batch_num` từ 6 (mặc định) xuống 1 trong `src/pdf_translate/ocr_rapid.py`. Cùng model, cùng chữ; chỉ bỏ phần đệm các dòng cùng lượt tới dòng rộng nhất.

Số đo (`spike/ocr-scan/bench-engine.py`, 3 trang 1240×1754, 257 dòng, thời gian CPU một luồng):

| Cấu hình | Dò | Đọc đủ | Ký tự |
|---|---|---|---|
| nền (batch 6) | 1,6–2,3 s | 18–23 s | 11553 |
| rec_batch_num = 1 | 1,9 s | 8,5 s | 11556 |
| rec_batch_num = 2 | 1,9 s | 22 s | 11556 |
| `arena`, `det_max1280` | — | 17,7–17,8 s | — |
| `det_max1024` | 0,6 s | 15,3 s, mất 6 dòng | 11550 |
| rec model `tiny` + batch 1 | 1,8 s | 3,4 s | 11554 (3 dòng ít hơn) |

Việc đọc chữ chiếm khoảng 90% thời gian engine; bước dò chỉ khoảng 8%, nên không đáng giảm cỡ ảnh dò (mất dòng).

Trên 12 trang giả scan, chạy cả OCRmyPDF, xen kẽ hai cấu hình trong cùng một lúc (máy đang bận nên giây tuyệt đối cao hơn lần đo trước, chỉ so tỷ lệ):

| Số luồng | batch 6 | batch 1 | Giảm |
|---|---|---|---|
| `--jobs 2` | 73,6 và 82,8 s | 44,8 và 44,2 s | 40% |
| `--jobs 6` | 45,4 và 49,9 s | 32,9 và 31,5 s | 33% |

Đạt mục tiêu giảm từ 25% trở lên. Chốt chặn `scan-ab.py gate tess-deskew prod` chạy lại trên mã mới: đạt cả 7 nhóm (phủ chữ 93,9–99,0%, hơn mốc 1,1–5,6 điểm; đoạn dài chênh −2% đến +18% theo tổng, trung vị trang tối đa +6%). Các bài kiểm `ocr-rapid-check`, `toc-page-check`, `progress-json-smoke --scan` đạt.

Không làm: model rec `tiny` (nhanh thêm khoảng 2,5 lần nhưng đổi model nên cần chạy lại chốt chặn và đánh giá chữ; để dành nếu cần nhanh hơn nữa), `--optimize 0` (chỉ khoảng 5%, nằm trong nhiễu), `--no-use-threads` (không nhanh hơn: 33,6 s so với 34,4 s ở 4 luồng).

Giây tuyệt đối không so được với con số 29,8 s ở đầu kế hoạch: máy đo lần này bận hơn (OrbStack dùng nhiều CPU), cùng cấu hình cũ chạy 74–83 s thay vì 30 s. Con số đáng tin là tỷ lệ xen kẽ ở trên.
