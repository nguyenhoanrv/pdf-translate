# Spike: dịch PDF Anh→Việt bằng pdf2zh_next (BabelDOC) qua OpenRouter

Ngày: 2026-11-19. Máy: macOS 26.6 (arm64), pdf2zh_next 2.10.2, BabelDOC 0.7.1, OCRmyPDF 17.14.2, Tesseract 5.5.2. Model: `deepseek/deepseek-chat` qua OpenRouter, QPS 4.

## Kết luận

Xây trên BabelDOC là đúng hướng. Phần giữ layout (hình, công thức, 2 cột, trích dẫn, mục lục) chạy tốt trên cả ba loại PDF mà không phải viết dòng code layout nào. Hai vấn đề lớn còn lại đều nằm ở phía mình kiểm soát được:

1. Tiếng Việt bị ngắt giữa từ ("Các t | hí nghiệm") ở nhiều đoạn. Nguyên nhân không phải thiếu hỗ trợ tiếng Việt mà là bản dịch dài hơn khung gốc; khi co chữ và nới khung đều không vừa, BabelDOC rơi xuống chế độ ngắt từng ký tự. Giảm độ dài bản dịch ở lớp prompt sẽ giảm lỗi; sửa triệt để cần một thay đổi nhỏ ở Rust upstream.
2. PDF scan sau OCRmyPDF ra "bản dịch" trống vì lớp chữ nằm dưới ảnh. Script 40 dòng đảo lớp chữ lên trên ảnh đã giải quyết, chữ Việt hiện đúng chỗ.

Chất lượng tiếng Việt của DeepSeek ở mức đọc được nhưng chưa "tốt hơn hẳn": sai thuật ngữ kinh điển, dịch cả tên bài báo, tên riêng bị dính. Đây đúng là chỗ để đầu tư lớp tiếng Việt như đã khuyên.

## Cách chạy

Script trong thư mục `spike/`: `run.sh` gọi pdf2zh_next với nhóm tham số OpenAI-compatible, key đọc từ `spike/.env`; `make-scan-sample.py` tạo bản scan từ PDF chữ; `ocr-text-on-top.py` đảo lớp chữ OCR lên trên ảnh; `render-compare.py` ghép trang gốc cạnh trang dịch; `extract-text.py` trích text để soát. Ảnh so sánh nằm ở `spike/out/compare/`.

## Kết quả theo file

| File | Loại | Trang | Thời gian | Kết quả |
|---|---|---|---|---|
| attention-is-all-you-need.pdf (arXiv 1706.03762) | chữ thật, 1 cột, công thức | 15 | 230 s | PDF mono + song ngữ + glossary 374 dòng |
| bert.pdf (arXiv 1810.04805) | chữ thật, 2 cột ACL | 16 | 435 s | PDF mono + song ngữ + glossary 664 dòng |
| attention-scanned-ocr.pdf (4 trang rasterize 200 dpi + OCRmyPDF) | scan | 4 | 93 s | lần đầu bị từ chối "Scanned PDF detected"; bật `--auto-enable-ocr-workaround` thì chạy nhưng chữ dịch vô hình; sau khi đảo lớp chữ lên trên ảnh thì hiện đúng |

Tốc độ: 15 đến 27 giây mỗi trang ở QPS 4, nghĩa là paper 10 trang mất 2,5 đến 4,5 phút. Mục tiêu "dưới 3 phút ở chế độ Nhanh" cần tăng QPS hoặc model nhanh hơn. Lượng text nguồn: Attention 40k ký tự, BERT 65k ký tự, tức khoảng 10k và 16k token vào, chưa kể prompt và glossary; với giá DeepSeek trên OpenRouter, mỗi paper tốn cỡ vài cent. Số chính xác xem trong dashboard OpenRouter.

Hai lỗi `AttributeError: 'NoneType' object has no attribute 'strip'` xuất hiện trong log Attention (model trả nội dung rỗng ở hai lần gọi). Pipeline vẫn hoàn thành; tìm trong bản dịch không thấy đoạn thân bài nào còn nguyên tiếng Anh, chỉ có phần tham khảo được giữ nguyên như thiết kế.

## Layout

Đúng như mong đợi: hình giữ nguyên, công thức rời và công thức trong dòng giữ nguyên, bố cục 2 cột giữ nguyên, trích dẫn vẫn là link, chữ trong hình cũng được dịch (BERT hình 1 và 2). Lỗi thấy được:

- Khối tác giả bị dính và co nhỏ: "AidanN.Gomez* †Đại học Toronto", "Kristina ToutanovaGoogleAI Ngôn ngữ{". BabelDOC đã ghi đây là known issue.
- Footnote nhiều mục bị gộp thành một khối (BERT trang 3).
- Heading mục bị co nhỏ hơn thân bài (Attention 3.1, 3.4) vì tiếng Việt dài hơn.
- Một số đoạn cuối trang bị co xuống cỡ chữ rất nhỏ để nhét vừa.
- Chữ trong hình đôi chỗ đè nhau ("Mô hình ngôn ngữ mặt nạ" đè "Mask LM").
- Watermark arXiv dọc bị vỡ thành từng ký tự trong text layer, nhìn thì vẫn bình thường.

## Tiếng Việt

### Ngắt giữa từ

Thấy ở hầu hết đoạn dài: "Các t | hí nghiệm", "hà | m", "tự c | hú ý", "nửa t | rái". Ngắt xảy ra cả trước chữ ASCII nên không liên quan dấu. Đã đọc `rust/p2_stages/src/stages/typesetting.rs` của BabelDOC v0.7.1:

- Regex ký tự "trong từ" (`LINE_BREAK_PATTERN`, dòng 262) đã bao gồm đủ các dải Unicode của chữ Việt có dấu.
- Hàm `optimal` nhận cờ `english`; hai điểm gọi (dòng 1507, 1544) luôn truyền `true`, tức là bảo vệ từ bật mặc định cho mọi ngôn ngữ không phải CJK.
- Vòng co giãn (dòng 1377 đến 1463) giảm scale từng 5% tới 60% rồi 10%, dưới 70% thì thử nới khung xuống dưới rồi sang phải. Khi mọi cách thất bại, dòng 1464 gọi lại với `english = false`, tức ngắt theo từng ký tự như tiếng Trung.

Tiếng Việt dài hơn tiếng Anh khoảng một phần ba nên nhánh dự phòng này bị kích hoạt thường xuyên. Hai hướng sửa, nên làm cả hai:

1. Ở lớp tiếng Việt: yêu cầu model dịch cô đọng, giữ độ dài gần bản gốc; đây là thứ ta kiểm soát ngay.
2. Upstream: khi rơi xuống nhánh dự phòng, ngắt tại khoảng trắng gần nhất thay vì tại ký tự; là một PR nhỏ ở Rust, kèm PDF tái hiện.

### Chất lượng dịch (DeepSeek, prompt mặc định của BabelDOC)

- Tên bài báo bị dịch: "Attention Is All You Need" thành "Tất Cả Chỉ Cần Sự Tập Trung" (lần khác "Sự Chú Ý Là Tất Cả Bạn Cần"). Tên bài, tên mô hình cần giữ nguyên.
- Sai thuật ngữ kinh điển: "recurrent" thành "hồi quy" (đúng là hồi tiếp), "Transformers" trong tiêu đề BERT thành "Biến đổi", "ensembles" thành "mô hình hợp nhất".
- Thuật ngữ tốt: "cơ chế chú ý", "bộ mã hóa / giải mã", "kết nối dư", "chuẩn hóa lớp", "tự chú ý", "tích chập", "tinh chỉnh".
- Mất khoảng trắng quanh đoạn chữ có định dạng: "viết tắt củaBiểu diễn Encoder Hai chiều từTransformer".
- Quirk của model: "kiến trúc GIỮ NGUYÊN" viết hoa toàn bộ, "Thị giác máy tính" viết hoa giữa câu.
- Glossary tự rút của BabelDOC có ích và giữ được RNN, NIPS, tensor2tensor, Google Brain; có thể dùng làm nền cho glossary tiếng Việt tuyển chọn.

## PDF scan

OCRmyPDF (cả renderer sandwich lẫn hocr) đặt XObject chữ OCR *trước* ảnh trong content stream, tức là chữ nằm dưới ảnh. BabelDOC dịch chữ trong XObject đó và bật OCR workaround (ô trắng, chữ đen), nhưng:

- Mặc định, bước clean của BabelDOC bỏ luôn lời gọi XObject, trang chỉ còn ảnh.
- Với `--enhance-compatibility` (bỏ clean), lời gọi được giữ nhưng chữ vẫn nằm dưới ảnh.

`spike/ocr-text-on-top.py` (pikepdf) đảo nhóm `q ... /OCR Do ... Q` ra sau nhóm vẽ ảnh. Chạy lại với `--auto-enable-ocr-workaround --enhance-compatibility` thì chữ Việt hiện trên ảnh với ô trắng che chữ gốc. Chữ bị co nhỏ hơn bản gốc và mang lỗi OCR ("Ļion", "BⱢEU") vì Tesseract nhầm chữ L; bản scan mẫu còn sạch hơn sách scan thật nên kết quả thực tế sẽ xấu hơn.

## Việc tiếp theo

- Giữ `pdf2zh_next` làm engine; pipeline scan là OCRmyPDF, đảo lớp chữ, rồi pdf2zh_next với hai cờ trên.
- Viết lớp tiếng Việt (proxy OpenAI-compatible) với ba luật đầu: giữ nguyên tên bài, tên mô hình, từ viết tắt; glossary thuật ngữ kinh điển (recurrent, ensemble, Transformer, embedding); dịch cô đọng gần độ dài gốc.
- Dựng bộ chấm mù 10 đoạn cạnh Monica trước khi tinh chỉnh prompt.
- Mở issue kèm PDF tái hiện trên BabelDOC cho nhánh ngắt ký tự, và cho việc clean bỏ XObject chữ.
- Tăng QPS hoặc thử model nhanh hơn để đạt mục tiêu dưới 3 phút cho 10 trang.

## Câu hỏi chưa giải quyết

- Chi phí thật mỗi paper trên OpenRouter (cần xem dashboard).
- Hai lần model trả nội dung rỗng có lặp lại với model khác không.
- Với sách scan thật (nghiêng, nhiễu), OCRmyPDF `--deskew --clean` có đủ không.
- Ngưỡng co chữ nào là chấp nhận được với người đọc; hiện BabelDOC co tới dưới 60% trước khi nới khung.

## Cập nhật 17:10: nối lớp tiếng Việt v1 bằng cờ, chưa cần proxy

Chạy lại Attention với `--custom-system-prompt` (eval/prompts/pdf-system-vi.txt) và `--glossaries eval/glossary/ai-vi.csv`, `--ignore-cache`, auto-extract vẫn bật. Kết quả so với baseline trên cùng bài:

| Chỉ số | Baseline | v1 bằng cờ |
|---|---|---|
| "hồi quy" / "hồi tiếp" | 19 / 0 | 2 / 22 |
| Tiêu đề bài giữ nguyên | không | có |
| Ngắt giữa âm tiết (ước lượng bằng heuristic mảnh cuối dòng không có nguyên âm) | 19 | 7 |
| Ký tự bản dịch | 39.068 | 37.839 |

Cơ chế: đọc mã Rust cho thấy khi auto-extract bật, lượt dịch chỉ dùng glossary tự rút; CSV của mình đi vào lượt rút làm "Reference Glossaries" và được bảng tự rút kế thừa (recurrent → hồi tiếp, state-of-the-art → tốt nhất hiện nay, tiêu đề giữ nguyên). Lỗi mới: "attention" đứng một mình lúc dịch lúc không ("cơ chế attention" 2 lần, "attention đa đầu") vì luật 3 cho giữ tiếng Anh quá rộng; đã siết luật và thêm các cụm attention vào CSV, chưa chạy lại. Chỗ ngắt giữa từ giảm nhờ bản dịch ngắn hơn 3%, nhưng vẫn còn vì nguyên nhân gốc là font thay thế rộng hơn.

Bộ chấm mù vòng 1 (eval/, 10 đoạn, em chấm): lớp tiếng Việt v1 thắng 9/10 prompt mặc định; mục thua do v1 làm rơi dấu chú thích, đã sửa luật độ dài.

Kết luận của lượt này: không cần proxy cho glossary và luật; proxy để dành cho ngữ cảnh toàn tài liệu, lượt soát và đổi provider. Việc đáng làm tiếp là "lượt 0" tự rút và soát glossary (xem ghi chú về cơ chế rút thuật ngữ của BabelDOC: gộp phân biệt hoa thường, hòa phiếu chọn theo bảng chữ cái, cùng model quyết bản dịch trong khối 600 token, không có vòng soát).

## Cập nhật 17:35: lượt 0 (vilayer/extract-glossary.py) chạy được trên BERT

Script đọc PDF theo trang, chia khối 600 token như BabelDOC, tóm tắt tài liệu và đoán ngành (1 lần gọi), rút thuật ngữ từng khối với bảng ngành làm tham chiếu, gộp không phân biệt hoa thường và số nhiều, bỏ mục không xuất hiện trong văn bản, bảng ngành thắng khi xung đột, rồi cho LLM soát theo luật và ghi CSV cho `--glossaries` với `--no-auto-extract-glossary`.

| Lần chạy trên BERT | Cặp thô | Sau gộp | Soát | CSV | Token vào / ra | Lỗi chính |
|---|---|---|---|---|---|---|
| v1 (luật soát rộng) | 911 | 657 | 36 sửa, 5 bỏ | 687 dòng | 60.8k / 44.6k | giữ tiếng Anh cả cụm danh từ thường ("input embedding", "NLP tasks") và tiêu đề cột bảng ("System", "Dev", "Test", "Human") |
| v2 (siết luật, chốt chặn sửa Việt→Anh, cấm rút tiêu đề bảng) | 762 | 545 | 14 sửa, 25 bỏ, 1 từ chối | 556 dòng | 59.5k / 37.7k | 0 cụm chữ thường bị ép tiếng Anh; vài sửa chưa chuẩn ("nhận dạng thực thể được đặt tên") |

Dịch BERT với glossary v1 (auto-extract tắt): "nhiệm vụ" 49 → 3 (tác vụ 90), "Biến đổi" trong tiêu đề 4 → 0, "tốt nhất hiện nay" 0 → 6, thời gian 435 s → 239 s vì bỏ được bước rút thuật ngữ của BabelDOC; lỗi của glossary v1 lọt thẳng vào bản dịch ("System" giữ tiếng Anh 10 lần), chứng tỏ glossary được áp dụng trực tiếp. Chi phí của lượt 0 (khoảng 60k token vào, 40k ra, 10 phút ở QPS 4) ngang với lượt dịch; cần tối ưu (model nhanh hơn cho bước rút, nhiều worker hơn) trước khi dùng cho chế độ Nhanh.

Dịch BERT lần cuối với glossary v2 (212 s): "System" bị ép tiếng Anh 10 → 0, "input embedding" 2 → 0 (thành "embedding đầu vào"), "tác vụ" 91 so với "nhiệm vụ" 7, "lớp" 28 so với "tầng" 1, "tốt nhất hiện nay" 7, tiêu đề giữ "Transformer". Ngắt giữa âm tiết không đổi (42 → 46 theo heuristic) vì nguyên nhân là font, không phải glossary.

Một lệnh cho cả pipeline: `vilayer/translate-pdf.sh <file.pdf> [--core csv] [--glossary csv]`.

## Cập nhật 17:45: chấm mù vòng 2 trên bản PDF thật

Lệnh `import-pdf` của eval/blind-eval.py lấy bản dịch của từng đoạn bằng khung chữ nhật: tìm đoạn gốc trong trang nguồn, lấy hộp bao của các ký tự, trích chữ trong cùng hộp ở trang dịch (layout được giữ nên vị trí trùng). Cả 10 đoạn khớp được. Hai hệ thống: PDF baseline (prompt mặc định, auto-extract) và PDF lớp tiếng Việt (Attention: cờ v1; BERT: glossary v2 qua lượt 0). Em chấm, không mở key.

Kết quả: lớp tiếng Việt thắng 7/10, baseline 3/10 (vòng 1 trên API thuần là 9/10). Khoảng cách hẹp lại vì trên PDF cả hai bên cùng chịu lỗi layout (ngắt giữa từ, mất khoảng trắng quanh placeholder), và ba mục thua có nguyên nhân cụ thể: một mục glossary chồng nhau ("attention head" cộng "self-attention" cho ra "số đầu chú ý tự chú ý", đã thêm mục "self-attention heads" vào bảng ngành), một mục bản Attention còn dùng prompt cũ chưa siết ("cơ chế attention"), một mục gần ngang nhau. Mục thắng rõ nhất vẫn là thuật ngữ và tên riêng: baseline dịch "Generative Pre-trained Transformer" thành "Biến đổi Tiền huấn luyện Sinh", lớp tiếng Việt giữ nguyên.

## Cập nhật 17:50: Attention qua pipeline một lệnh, chấm mù vòng 3

`vilayer/translate-pdf.sh` trên Attention: lượt 0 rút 402 cặp từ 26 khối, gộp còn 296, soát 14 sửa 15 bỏ, 39k token vào 19k ra; dịch 203 s. Bản mới: "cơ chế attention" 3 → 0, "hồi tiếp" 20 so với "hồi quy" 2, tiêu đề giữ nguyên, "tốt nhất hiện nay" 11, "đỉnh cao" và "tiên tiến" về 0. Lỗi mới: model viết "tác vụ dịch máu" (máy → máu) trong tóm tắt, một lỗi nghĩa do model, không do glossary; đây là lý do cần lượt soát bản dịch ở chế độ Chất lượng cao.

Vòng 3 (PDF baseline với PDF lớp tiếng Việt v2 cho cả hai bài): lớp tiếng Việt thắng 6/10. Ba mục thua: "dịch máu" ở tóm tắt Attention, lỗi lặp "đầu chú ý tự chú ý" ở BERT (bảng ngành đã vá nhưng BERT chưa chạy lại), và một mục gần ngang nhau. Kết luận sau ba vòng: lớp tiếng Việt thắng chắc ở thuật ngữ và tên riêng, còn mất điểm ở lỗi model lẻ tẻ và lỗi layout chung của BabelDOC; hai thứ này cần lượt soát bản dịch và sửa font/ngắt dòng ở upstream, không phải thêm glossary.

## Cập nhật 18:15: proxy có lượt soát bản dịch (vilayer/proxy.py)

Proxy OpenAI-compatible bằng http.server chuẩn, cổng 8765, chuyển tiếp request của BabelDOC lên OpenRouter lấy nháp rồi cho một lượt biên tập viên soát. Phát hiện quan trọng: BabelDOC 0.7 dịch chủ yếu ở chế độ "LLM-only", mỗi request là mảng JSON nhiều đoạn (`## Here is the input:`), mẫu một đoạn chỉ là đường dự phòng cho mảnh ngắn; lần đầu proxy chỉ soát được 30/82 request vì chỉ nhận diện mẫu một đoạn. Sau khi thêm soát theo mảng (kiểm tra id, placeholder và tỷ lệ độ dài từng đoạn, hỏng thì giữ nháp): 93/94 request được soát, 16 đoạn đổi, 2 bị từ chối đúng (biên tập viên chèn câu "Bản nháp đã đúng, giữ nguyên" vào đầu ra, chốt độ dài bắt được). Thời gian dịch 205 s, gần bằng không soát vì hai lần gọi nằm trong cùng nhịp QPS.

Chất lượng sửa: tốt ở nhất quán ("tầng" → "lớp", "regularization" → "điều chuẩn"), nhưng biên tập viên cũng áp luật "giữ tiếng Anh" quá tay: đổi tiêu đề mục "Biến thể Mô hình" về "Model Variations", và ngược lại dịch tên bài trong phần tham khảo sang tiếng Việt. Lượt soát cần luật rõ hơn cho tiêu đề mục và phần tham khảo trước khi bật mặc định. Lỗi "dịch máu" không tái hiện ở lần dịch này nên chưa chứng minh được lượt soát bắt lỗi nghĩa; cần bộ test có lỗi gieo sẵn.

## Cập nhật 21:50: siết luật soát, bài test gieo lỗi, và hai lỗi hạ tầng

Bài test gieo lỗi (eval/review-seeded.py): lấy 10 đoạn dịch đúng, gieo lỗi số, lỗi chữ đổi nghĩa ("hai chiều" → "một chiều"), bỏ câu cuối, cộng 10 đoạn sạch để đo sửa tay. Ba vòng chỉnh:

| Phiên bản luật soát | Số | Chữ | Bỏ sót câu | Đoạn sạch bị sửa tay |
|---|---|---|---|---|
| Luật ban đầu, chốt so với nháp | 0/9 | 4/6 | 2/7 | 6/10 |
| Chốt so với nguồn, thêm "thiếu câu thì dịch bù" | 9/9 | 5/6 | 6/7 (dịch bù) | 6/10 |
| Bỏ quyền sửa văn phong, chỉ sửa lỗi nghĩa, số, thuật ngữ, thiếu/thừa câu | 9/9 | 5/6 | 6/7 | 2/10 |

Bài học: chốt chặn ban đầu so bản soát với bản nháp, mà nháp chứa chính lỗi cần sửa, nên mọi sửa số đều bị từ chối; chốt phải so với đoạn nguồn (số và placeholder khớp nguồn, độ dài so với nguồn). Bỏ quyền sửa văn phong giảm sửa tay từ 6/10 xuống 2/10 mà không giảm tỷ lệ bắt lỗi.

Lần chạy đầy đủ với luật đã siết: tiêu đề mục được trả về tiếng Việt ("Model Variations" → "Biến thể mô hình"), 2 đoạn đổi, 1 từ chối đúng. Hai lỗi hạ tầng lộ ra: (1) lần chạy mất 2846 s vì proxy dùng HTTP/1.0 của http.server, client OpenAI trong BabelDOC giữ kết nối nên gặp "server disconnected", retry 8 lần và chờ timeout; bật `protocol_version = "HTTP/1.1"` thì lần thử 4 trang chạy 135 s với 0 lỗi kết nối. (2) Phần tham khảo bị dịch ngay từ bản nháp ở mọi cấu hình, kể cả baseline (38/40 dòng), điều tôi ghi sai ở phần đầu báo cáo; luật trong prompt dịch chỉ giữ được tên bài, "and" vẫn thành "và", nên proxy thêm đường tắt tất định: đoạn nguồn có dạng "[số] Tên tác giả, ... năm" được trả nguyên văn, không gọi LLM. Đường tắt mới viết, đã kiểm tra bằng mẫu, chưa chạy lại cả bài.

## Cập nhật 22:15: chạy xác nhận cả bài qua proxy, đường tắt tham khảo không kích hoạt

Cả bài Attention qua proxy với HTTP/1.1: 279 s, 0 lỗi kết nối, 95 request trong đó 92 được soát, 5 đoạn đổi, 3 bị từ chối đúng. Thời gian và kết nối đã về mức bình thường (trước là 2846 s với 8 lần retry).

Đường tắt tham khảo gần như không chạy: chỉ 1 request đi đường tắt, 24/38 mục tham khảo vẫn bị dịch (bản siết prompt trước đó còn 21/38, bản gốc 38/38; đo bằng `spike/check-refs.py`). Nguyên nhân tìm thấy trong cache dịch của BabelDOC (`~/.cache/pdf2zh_next/cache.v1.db`, bảng `_translationcache` lưu nguyên văn prompt): BabelDOC thay số thứ tự "[1]" bằng placeholder `{v1}`, gộp 3–4 mục vào một đoạn, chèn thẻ `<style id='2'>` quanh tên tạp chí, và mục bị cắt ngang cột thành mảnh không có tên tác giả; BERT lại dùng kiểu tác giả-năm không có số. Regex cũ `^[số] Tên,` không khớp dạng nào trong số đó.

Bộ nhận dạng mới trong `vilayer/proxy.py` làm việc trên nội dung sau khi bỏ thẻ và placeholder: (a) mở đầu bằng danh sách tác giả "Tên Họ, Tên Họ, and Tên Họ." có hoặc không có năm ngay sau, hoặc (b) có dấu hiệu nơi xuất bản (arXiv, CoRR, "In Proceedings", "pages 12–34", "9(8):1735") kèm năm và không quá một từ thân bài (we, our, which, is...). Đo trên 575 đoạn nguồn trong cache của cả Attention và BERT: bắt 34/34 mục tham khảo, 0 đoạn thân bài bị bắt nhầm. Proxy thêm `--dump` ghi mọi request (nguồn, nháp, kết quả) để lần sau gỡ lỗi không phải đoán.

Chưa chạy lại được để xác nhận trên PDF: tài khoản OpenRouter hết tín dụng giữa chừng (lỗi 402, "can only afford 657 tokens"). Còn treo sau khi nạp: dịch lại trang 10–12 của Attention qua proxy để xác nhận 0 mục tham khảo bị dịch, rồi BERT với bảng ngành đã vá.

## Cập nhật 22:30: git init và gói thành CLI `pdf-translate`

Thư mục đã thành git repo (commit đầu là trạng thái spike). Ba lớp script (`spike/run.sh` → `vilayer/translate-pdf.sh` → proxy chạy tay) được gói thành package Python `src/pdf_translate/` với một lệnh `pdf-translate translate file.pdf`: tự phát hiện PDF scan và OCR (lớp chữ đưa lên trên ảnh), lượt 0 rút và soát bảng thuật ngữ, bật proxy soát trong tiến trình, gọi pdf2zh_next (là dependency của package, cùng ocrmypdf), xuất PDF mono và song ngữ, ghi `result.json`. LLM gọi qua LiteLLM nên model viết dạng `openrouter/deepseek/deepseek-chat`, `anthropic/...`, `gemini/...`; proxy vừa là bộ chuyển đổi nhà cung cấp cho BabelDOC vừa là chỗ đặt lượt soát. Bảng ngành và prompt hệ thống chuyển vào package (`data/ai-vi.csv`, `prompts/system-vi.txt`); `vilayer/` bị xóa; `eval/` đổi sang dùng package. Tài liệu dùng ở `docs/cli.md`.

Kiểm tra không tốn API bằng máy chủ LLM giả lập (`tests/stub-llm.py`): PDF scan mẫu 2 trang chạy trọn pipeline trong 49 s (21 s khi có sẵn bảng thuật ngữ), 13 request qua proxy, 11 được soát, chữ dịch hiện trên trang (27 đoạn ở trang 1). Chưa chạy với LLM thật vì OpenRouter vẫn hết tín dụng; hai lần xác nhận còn treo (tham khảo trang 10–12, BERT) nay chạy bằng lệnh mới.
