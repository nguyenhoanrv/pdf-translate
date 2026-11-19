# Đánh giá Unlimited-OCR cho bước OCR PDF scan của pdf-translate

Ngày: 2026-11-19. Phạm vi: chỉ đọc tài liệu, không cài và không chạy mô hình.

## Kết luận

Chọn hướng (a): chưa dùng Unlimited-OCR, giữ OCRmyPDF + Tesseract cho PDF scan. Có hai lý do chính.

- Thứ nhất, thứ BabelDOC cần là một lớp chữ ẩn có tọa độ. Tài liệu chính thức của mô hình chỉ mô tả đầu ra theo trang (markdown), còn API đám mây của Baidu chỉ trả tọa độ theo khối (block), không có dòng, từ hay ký tự.
- Thứ hai, mô hình không chạy được trên Mac theo cách đã được xác minh. Bản chính thức cần GPU NVIDIA, còn bản lượng tử hóa cho Mac chỉ có từ cộng đồng và chưa được kiểm chứng cho phiên bản 2.

Hướng (b) chỉ đáng thử khi có PDF scan khó mà OCRmyPDF làm hỏng thật. Điều kiện kỹ thuật để thử nằm ở mục "Điều kiện nếu muốn thử hướng (b)".

## 1. Đầu ra của mô hình và khả năng lấy tọa độ

- README và model card chính thức chỉ nêu một prompt duy nhất là "Multi page parsing", mỗi trang là một dấu `<PAGE>` trong chuỗi đầu ra. Việc đổi sang markdown do script `utils/process_unlimitedOCR2.py` làm. README không nhắc bounding box, layout JSON, grounding hay position token ([README](https://github.com/baidu/Unlimited-OCR), [model card](https://huggingface.co/baidu/Unlimited-OCR-2)).
- Cả hai bài báo không nói rõ định dạng suy luận. Bài đầu ([2606.23050](https://arxiv.org/abs/2606.23050)) cho biết mô hình xây trên DeepSeek-OCR, và dữ liệu huấn luyện dùng tọa độ chuẩn hóa 0–1000 ghép với nội dung khối. Đó là dấu hiệu nên kế thừa chế độ grounding, nhưng bài báo không xác nhận cách nó xuất hiện khi suy luận ([bản HTML](https://arxiv.org/html/2606.23050)). Bài thứ hai ([2610.39308](https://arxiv.org/abs/2610.39308)) mô tả chú thích có bounding box, loại khối và phân cấp, cũng không nói đầu ra.
- Một bài đánh giá của bên thứ ba cho biết đầu ra thô có thẻ `<|ref|>` và `<|det|>` kiểu DeepSeek-OCR. Họ phải đặt `skip_special_tokens: False` (nếu không thì chuỗi rỗng), và tài liệu dài dễ lặp token `<|det|>` nếu thiếu n-gram logits processor ([aireiter](https://aireiter.com/blog/unlimited-ocr-baidu-api-review)). Một trang GGUF cộng đồng mô tả tiền tố `<|grounding|>` cho ra `<|det|>văn bản [x1, y1, x2, y2]<|/det|>`, nhưng trang đó không nói rõ là bản v1 hay v2 ([sahilchachra](https://huggingface.co/sahilchachra/Unlimited-OCR-GGUF)).
- API Baidu Cloud trả hai thứ: markdown và JSON có cấu trúc. Mỗi `layouts` có `position` dạng `[x, y, w, h]`, `polygon` bốn đỉnh, `type` (title, text, table, equation, header, footer...). Bảng có thêm ô (cell) kèm vị trí. Tài liệu chỉ mô tả mức khối, không có mức dòng, từ hay ký tự ([tài liệu Baidu Cloud](https://cloud.baidu.com/doc/OCR/s/fmr1p39gb)).
- Tọa độ grounding của họ DeepSeek-OCR không ổn định: một thử nghiệm độc lập ghi nhận hộp bị lệch hoặc dịch chuyển giữa các lần chạy. Đó là thử nghiệm với DeepSeek-OCR gốc, không phải Unlimited-OCR ([Pulse](https://runpulse.com/blog/putting-deepseek-ocr-to-the-test)).

Trả lời câu hỏi chính: có đường kỹ thuật để dựng lớp chữ ẩn, nhưng chỉ ở mức khối. Cách làm (suy luận của tôi, chưa thử): phân tích `<|det|>` hoặc JSON, đổi tọa độ về kích thước trang, rồi chèn chữ vô hình (render mode 3) co giãn vừa khối bằng pikepdf hoặc PyMuPDF. Khác với hOCR của Tesseract vốn có hộp theo từng từ, ở đây vị trí từng ký tự bên trong khối sẽ là tọa độ tổng hợp. Điều đó có thể làm BabelDOC tách dòng và đặt chữ dịch lệch so với ảnh gốc. Chưa có nguồn nào cho biết BabelDOC chịu được điều này.

## 2. Chạy ở đâu

Kích thước và phần cứng:
- Bài báo v1 nói 3B tham số tổng, 500M tham số kích hoạt mỗi token (MoE, 3B-A0.5B) ([2606.23050](https://arxiv.org/html/2606.23050)). Model card ghi 3B, định dạng BF16 safetensors. Một trang tổng hợp ghi 3,3B và 1,1B kích hoạt, nên số liệu chưa thống nhất ([llmrun](https://llmrun.dev/model/baidu-unlimited-ocr-2)). Theo aireiter, tệp BF16 nặng 6,673 GB.
- README chỉ ghi đã thử trên NVIDIA A800-80GB và không nêu VRAM tối thiểu. Các đường chạy chính thức: Transformers (cần `trust_remote_code`), SGLang (bản wheel tùy biến, được khuyến nghị để phục vụ), vLLM (từ 2026/06/28) và Docker Model Runner. Không thấy hướng dẫn cho Mac, MLX hay CPU trong README và model card.
- Một người dùng cộng đồng chạy SGLang trên RTX 4070 Ti Super 16 GB, dùng khoảng 12 GB (aireiter, chỉ là một báo cáo lẻ).

Chạy trên Mac:
- Có nhiều bản cộng đồng. Với v1: MLX 4-bit và 8-bit ([sahilchachra](https://huggingface.co/sahilchachra/unlimited-ocr-4bit-mlx)), MLX 6-bit ([majentik](https://huggingface.co/majentik/Unlimited-OCR-MLX-6bit)), và các bản GGUF cần llama.cpp có PR hỗ trợ DeepSeek-OCR chưa vào nhánh chính. Số PR trên trang đó còn mâu thuẫn (#17400 và pull/24975).
- Với v2: chỉ một trang tổng hợp liệt kê GGUF và MLX, ví dụ Q4_K_M khoảng 2,2 GB và ước tính 71 token/giây trên Mac 8 GB. Các số này là ước tính của trang đó, tôi không xác nhận được kho nào trên HuggingFace ([llmrun](https://llmrun.dev/model/baidu-unlimited-ocr-2)).
- Vì vậy chưa có bằng chứng rằng bản lượng tử hóa trên Mac giữ được chất lượng, cho ra tọa độ đúng, hay xử lý ổn nhiều trang.

API đám mây Baidu:
- README ghi API có từ 2026/11/16. Đây là REST bất đồng bộ: nộp tác vụ rồi truy vấn `task_id`, có giới hạn 2 QPS mỗi endpoint. Xác thực bằng access_token từ API Key và Secret Key. Không tương thích OpenAI.
- Giới hạn đầu vào: PDF tối đa 500 trang, tối đa 100 MB nếu dùng `file_url`; liên kết kết quả hết hạn sau 30 ngày.
- Hạn mức miễn phí: người dùng mới sau khi hoàn tất chứng thực được 2.000 trang mỗi tháng. Bảng giá trả phí tôi không tìm thấy (trang tổng quan OCR chỉ dẫn sang trang giá riêng).
- Mở cho người ngoài Trung Quốc hay không thì chưa xác minh. Tài liệu và console đều là tiếng Trung, và chưa rõ có yêu cầu định danh theo giấy tờ Trung Quốc không.
- Có bài viết khẳng định chưa có endpoint chính thức của Baidu (aireiter). Bài này nhiều khả năng viết trước ngày 2026/11/16 nên mâu thuẫn với README. Tôi tin README và tài liệu Baidu hơn.

HuggingFace Space: có Space chính thức "Unlimited OCR Works 2 Studio" chạy trên ZeroGPU ([Space](https://huggingface.co/spaces/baidu/Unlimited-OCR-2)). Tôi không mở được giao diện nên không biết giới hạn trang, hàng đợi hay định dạng xuất. Tải tài liệu lên Space công khai cũng có vấn đề riêng tư với PDF cá nhân.

## 3. So với Tesseract

- Cả hai bài báo đều không đưa Tesseract hay PaddleOCR vào bảng so sánh. PaddleOCR chỉ xuất hiện như nguồn nhãn giả (pseudo-label) cho dữ liệu huấn luyện ([2610.39308](https://arxiv.org/html/2610.39308)). Vì vậy không có số liệu đối đầu trực tiếp từ nhà phát hành.
- Số liệu OmniDocBench do Baidu tự công bố: v1 đạt 93,23 (v1.5) và 93,92 (v1.6), so với DeepSeek-OCR 87,01 và DeepSeek-OCR 2 89,17 trên v1.5. Bản 2 đạt 94,02 trên v1.6, nhưng TeleOCR (96,91) và OvisOCR2 (96,47) cao hơn, và bài báo không tự nhận dẫn đầu ở bảng này. Bảng chính của bài (MPDocBench 84,59; MarathonDocBench 77,06) nhắm vào tài liệu dài, không phải một bài báo học thuật scan hai cột.
- Các số này đo bằng pipeline mô hình sinh markdown (công thức LaTeX, bảng HTML). Lợi thế về công thức và bảng không chuyển thẳng sang lớp chữ ẩn mà BabelDOC cần, vì lớp đó chỉ là chữ đặt theo vị trí. Đây là suy luận của tôi.
- So sánh trực tiếp với Tesseract chỉ có một bài đo nhỏ bằng tiếng Trung, tự chạy, không công bố tập dữ liệu: DeepSeek-OCR giữ cột và công thức tốt hơn, Tesseract mất bố cục ([CSDN](https://deepseek.csdn.net/6a1cdfb1662f9a54cb788b5f.html), tôi chỉ đọc qua kết quả tìm kiếm). Coi là giai thoại.
- Rủi ro đáng kể cho dịch thuật: báo cáo của người dùng ghi nhận mô hình tự dịch từ nước ngoài sang tiếng Anh, "sửa" tên viết tay thành cách viết xác suất cao hơn (aireiter, hai giai thoại), cùng với việc bỏ sót hoặc bịa chữ và kết quả không xác định giữa các lần chạy ở DeepSeek-OCR gốc ([Pulse](https://runpulse.com/blog/putting-deepseek-ocr-to-the-test)). Tesseract có thể sai ký tự, nhưng không "diễn giải" nội dung. Với pipeline dịch, chữ bịa im lặng nguy hiểm hơn chữ sai ký tự.
- Bài v1 tự nêu hạn chế: lỗi ở chữ nhỏ khi nhập nhiều trang do chế độ Base 1024×1024. Bài v2 nêu dữ liệu huấn luyện ít đa dạng.

## 4. Giấy phép

Câu trả lời ngắn: tương thích. README và model card ghi MIT. MIT là giấy phép cho phép, nên mã hoặc trọng số MIT có thể được kết hợp vào dự án AGPL-3.0 (hướng ngược lại thì không). Dự án cũng không cần đóng gói mô hình nếu chỉ gọi nó như một công cụ ngoài hoặc qua API. Điều kiện của API Baidu Cloud là điều khoản dịch vụ riêng, không nằm trong giấy phép MIT. Giấy phép của mô hình nền DeepSeek-OCR tôi chưa kiểm tra.

## Điều kiện nếu muốn thử hướng (b)

Chỉ làm khi gặp PDF scan mà OCRmyPDF cho kết quả hỏng rõ rệt (sai cột, mất công thức tới mức làm hỏng bản dịch). Thứ tự thử đề xuất, chi phí thấp:
1. Dùng 2.000 trang miễn phí của API Baidu trên 5–10 trang khó của chính người dùng, nếu tạo được tài khoản. Đây là phép thử rẻ nhất vì không cần GPU.
2. Kiểm tra JSON `layouts` có đủ chi tiết để dựng lớp chữ ẩn không. Hiện tài liệu chỉ nói mức khối, nên cần đánh giá xem BabelDOC có chịu được chữ phân bố theo khối không.
3. Chỉ khi hai bước trên đạt mới nên viết bộ chuyển `layouts` → PDF có lớp chữ ẩn, tương tự `spike/ocr-text-on-top.py`.
4. Chấp nhận rằng nội dung tài liệu được gửi lên máy chủ của Baidu, và đối chiếu mẫu để phát hiện chữ bịa trước khi dịch.

Nếu thật sự cần cải thiện OCR scan nhưng vẫn giữ lớp chữ có tọa độ dòng hoặc từ, hướng đáng cân nhắc hơn là một engine OCR cho hộp theo dòng hoặc từ, nên đây là hướng (c) cần một báo cáo riêng, tôi chưa nghiên cứu.

## Chưa xác minh được

- Định dạng đầu ra thật sự khi suy luận của Unlimited-OCR-2 (có grounding hay không, hệ tọa độ nào) vì README và model card không mô tả, và tôi không chạy mô hình.
- Số tham số chính xác (3B hay 3,3B) và VRAM tối thiểu thực tế.
- Việc các kho GGUF và MLX của v2 có thật, đã được kiểm chứng và chạy được trên Apple Silicon.
- Giá trả phí của API Baidu, việc người ngoài Trung Quốc đăng ký được và có cần định danh theo giấy tờ Trung Quốc không, và API có hỗ trợ tiếng Anh ổn định không (tài liệu không liệt kê ngôn ngữ).
- Giới hạn và hành vi thực tế của HuggingFace Space.
- Số liệu so sánh trực tiếp với Tesseract hoặc PaddleOCR trên tài liệu học thuật scan. Bài đo CSDN chỉ đọc qua tóm tắt tìm kiếm, chưa mở nguyên văn.
- Giấy phép của mô hình nền DeepSeek-OCR và điều khoản dùng dữ liệu của Baidu Cloud.
- Mức BabelDOC chịu được lớp chữ có tọa độ ký tự tổng hợp (cần thử nghiệm thật).
