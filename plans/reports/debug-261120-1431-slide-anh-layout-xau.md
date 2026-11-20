# Chẩn đoán: bản dịch `Opus-5.5-Effort-Levels.pdf` vỡ bố cục và mất style

Ngày 2026-11-20. Lệnh: `pdf-translate translate Opus-5.5-Effort-Levels.pdf` (model mặc định, có soát), 47 giây, 0,0147 USD. Ảnh so sánh gốc (trái) và bản dịch (phải): `assets-261120-slide-anh/trang-{1,2,3}.png`.

## Kết luận

PDF này không có chữ. Mỗi trang là đúng một ảnh raster 2667×1500 (slide 16:9 xuất thành ảnh), không font, không đường vẽ (`pymupdf`: `fonts=[]`, `drawings=0`, `text=0` ở cả 3 trang). Vì vậy pipeline coi nó là PDF scan: chạy Tesseract qua OCRmyPDF rồi bật chế độ OCR workaround của BabelDOC (`--auto-enable-ocr-workaround`, log: "Detected 3 scanned pages ... Turning on OCR workaround"). Chế độ đó được thiết kế cho trang sách scan chữ đen nền trắng, và theo chính mô tả của pdf2zh_next nó "Force translated text to be black and add white background". Gần như mọi lỗi nhìn thấy đều đi ra từ ba nguyên nhân dưới đây, không phải từ prompt hay lượt soát.

## Lỗi và nguyên nhân đã kiểm chứng

| Lỗi nhìn thấy | Nguyên nhân | Bằng chứng |
|---|---|---|
| Mỗi đoạn dịch là một ô trắng chữ đen, font Noto Serif; mất màu chữ, chữ đậm, font sans; ô trắng đè lên thẻ màu cam "~7x", ô trắng trống che icon biểu đồ ở trang 2 | OCR workaround của BabelDOC: chữ dịch luôn đen trên nền trắng, font mặc định | Log BabelDOC; mô tả cờ `--ocr-workaround` trong `pdf2zh_next --help` |
| Chữ gốc lòi ra dưới chữ dịch ("Readte st file", "ourcefile", "Runtests") | Khung chữ Tesseract hẹp hoặc lệch so với chữ trên thẻ màu, ô trắng không che hết ảnh gốc | Khung xanh trong bản debug trang 1 nhỏ hơn chữ gốc |
| Chữ OCR sai rồi được dịch hoặc giữ nguyên: "~7x" thành "met x", "●●● High effort" thành "@@@ Higheffort", "Readtestfile", và dòng rác "WC eh Pelee TeIntS:" ở trang 3 | Tesseract đọc kém chữ lớn kiểu serif, chữ trên nền màu và chữ sát nhau | Lớp chữ trong `*.ocr.pdf` chứa đúng các chuỗi sai này |
| Biểu đồ trang 2 (Hardware, ML, Science...) không được dịch | Mô hình bố cục gắn nhãn `figure` cho cả vùng biểu đồ, và BabelDOC không xử lý dòng nằm trong figure/table | Bản debug (`-- --debug`) vẽ nhãn figure quanh vùng biểu đồ; OCR vẫn đọc đúng các nhãn này |
| Bảng trang 3 dịch nửa vời ("Subagents, simple or high-volum", "medium", "high" lỗ chỗ) | Vùng bảng có nhãn `table`; chữ trong bảng chỉ được dịch khi bật `--translate-table-text` (thử nghiệm), phần còn lại do các dòng lẻ | Nhãn table trong bản debug |
| Hàng nút "low / medium / high / xhigh / max" thành "thấp \| trung bình" tràn xuống, các nút khác bị ô trắng che | Tesseract gộp "low \| medium" thành một dòng, BabelDOC dịch thành một đoạn và dàn trong khung của nút đầu | Lớp chữ OCR: "low \| medium high xhigh max ..." trên cùng một dòng |

Hai chỗ chưa rõ nguyên nhân: tiêu đề thẻ "Model is how capable. Effort is" và "Wrong answer? Ask why" (nhãn `title`) được BabelDOC vẽ lại nhưng vẫn là tiếng Anh, và "~400" bị nhận là công thức nên giữ nguyên. Cache BabelDOC không có các chuỗi này nên có thể chúng không được gửi đi dịch; cần chạy lại với `pdf-translate proxy --dump` để chắc.

## Hướng sửa

Lỗi nằm ở loại đầu vào. Slide xuất thành ảnh có nền màu, thẻ, biểu đồ, bảng, nên con đường "OCR + ô trắng chữ đen" sẽ không bao giờ cho kết quả đẹp, dù chỉnh prompt hay thuật ngữ.

1. **Ghi nhận giới hạn và cảnh báo** (rẻ nhất). Phát hiện "mỗi trang là một ảnh phủ kín trang" và in cảnh báo rằng bản dịch sẽ mất màu, font và vỡ bố cục; ghi vào mục Trạng thái của README. Không cải thiện chất lượng.
2. **Chỉnh cờ cho PDF ảnh** (nhỏ). Bật `--translate-table-text` và hạ `--figure-table-protection-threshold` khi đi đường OCR để dịch được bảng và nhãn biểu đồ. Vẫn còn ô trắng chữ đen; có thể làm biểu đồ rối hơn.
3. **Thay Tesseract bằng OCR tốt hơn** (vừa). Apple Vision trên macOS đọc slide tốt hơn Tesseract nhiều (chữ lớn, nền màu, khoảng trắng giữa từ). Sửa được "met x", "Readtestfile", dòng rác và phần nào khung chữ lệch, nhưng không sửa được màu và font.
4. **Tự dựng lớp phủ cho trang ảnh** (lớn). Với mỗi dòng OCR: lấy màu nền quanh khung để tô thay cho trắng, lấy màu chữ chủ đạo trong khung, dùng font sans, cỡ chữ theo chiều cao dòng. Đây chính là việc "tự viết engine bố cục" mà dự án đã ghi là ngoài phạm vi, nên cần bạn quyết định có mở lại không.

Ghi chú phụ: chạy với `-- --debug` thì pipeline báo "pdf2zh_next không tạo được PDF" (mã 1) dù BabelDOC đã tạo `*.ocr.debug.vi.mono.pdf`, vì pipeline không nhận ra tên file có đuôi `.debug`.

## Khuyến nghị sau thử nghiệm (2026-11-20 14:38)

Chọn hướng 3 + 4: một đường riêng cho trang chỉ có ảnh, gồm OCR bằng Apple Vision và tự vẽ lớp chữ dịch, bỏ qua BabelDOC cho các trang này. PDF có lớp chữ vẫn đi qua BabelDOC như cũ.

Hai thử nghiệm nhỏ (mã trong `assets-261120-slide-anh/spike/`) cho thấy hướng này khả thi:

- **Apple Vision đọc gần như đúng hết** cả 3 slide: "~7x", "Read test file", "High effort", mọi nhãn biểu đồ, mọi ô bảng, và mỗi nút hay thẻ là một dòng riêng. Đây đúng là những chỗ Tesseract đọc sai hoặc gộp dòng.
- **Xóa chữ cũ rồi vẽ chữ mới với màu lấy mẫu** (tô màu nền phẳng, hoặc inpaint bằng OpenCV khi nền không phẳng; màu chữ lấy từ điểm ảnh của chính dòng đó; font Noto Sans có sẵn trong cache BabelDOC) giữ được thẻ màu, màu chữ trên các nút, icon, và chữ tiếng Việt dài hơn vẫn vừa khung. Kết quả còn để lại lớp chữ thật, tìm kiếm được. So sánh với bản hiện tại: `assets-261120-slide-anh/spike-hien-tai-vs-overlay.png`.

Lỗi còn thấy trong bản thử đều do cách gộp dòng thành đoạn còn thô, chưa phải giới hạn của hướng đi: dòng của hai thẻ cạnh nhau bị gộp, các dòng trong bảng bị gộp, tiêu đề thẻ mất chữ đậm khi gộp chung với thân thẻ, chữ có thể tràn khỏi mép thẻ, và chưa phân biệt font serif của tiêu đề slide.

Vì sao chọn hướng này:

- Chỉ hướng 4 sửa được màu, font và các ô trắng, tức đúng điều anh phàn nàn. Hướng 3 là điều kiện cần cho hướng 4, vì khung chữ của Tesseract quá lệch để tô và vẽ lại cho đẹp.
- Việc này nhỏ hơn "tự viết engine bố cục": chỉ là vẽ đè từng khối chữ lên ảnh có sẵn, không dàn trang. Ước khoảng 300 đến 500 dòng Python.
- Lượt 0, bảng thuật ngữ và lượt soát vẫn dùng lại được: các khối chữ đi qua cùng LLM, cùng bảng thuật ngữ và cùng prompt soát.

Cái giá phải trả:

- Apple Vision chỉ chạy trên macOS (qua `pyobjc`, ví dụ gói `ocrmac`). Trên hệ khác vẫn dùng Tesseract, chất lượng như hiện nay.
- Mở lại quyết định "không tự viết engine bố cục" cho riêng trang ảnh.
- Cần thêm OpenCV (đã có sẵn trong môi trường qua BabelDOC) và một bộ test bố cục bằng ảnh chụp.
- Sách scan đen trắng có nên chuyển sang đường mới hay không thì để sau, khi đã đo trên mẫu scan sẵn có.

## Câu hỏi còn mở

- Slide hoặc PDF dạng ảnh có nằm trong phạm vi v1 không, hay chỉ PDF có lớp chữ và sách scan đen trắng?
- Nếu có, chấp nhận mức nào: chỉ cảnh báo (1), dịch đủ chữ nhưng vẫn ô trắng (2+3), hay giữ màu và font (4)?
