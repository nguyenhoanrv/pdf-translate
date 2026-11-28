# pdf-translate

Dịch PDF Anh→Việt và Nhật→Việt giữ nguyên bố cục (hai cột, công thức, hình, bảng), chạy trên máy của bạn với API key LLM của bạn. Lõi dịch và giữ bố cục là [pdf2zh_next](https://github.com/PDFMathTranslate/PDFMathTranslate-next) (BabelDOC). Phần riêng của dự án là lớp tiếng Việt: bảng thuật ngữ rút và soát trước khi dịch, một lượt soát bản dịch, và đường riêng cho trang chỉ có ảnh (slide xuất ảnh, ảnh chụp, scan) trên macOS: Apple Vision đọc chữ rồi chữ dịch được vẽ lại với màu nền, màu chữ, font và cỡ chữ lấy từ chính ảnh.

## Cài đặt

Cần Python 3.12 hoặc 3.13 và [uv](https://docs.astral.sh/uv/). Chạy trên macOS và Linux (lõi dòng lệnh; trình đọc song song chỉ có bản macOS). Trang chỉ có ảnh dùng Apple Vision trên macOS (đi kèm, không cần cài thêm) và RapidOCR ở nơi khác; PDF scan luôn được OCR bằng RapidOCR (không cần cài Tesseract hay chương trình nào khác). Lần đầu dùng RapidOCR tải model OCR khoảng 31 MB vào `~/.cache/pdf-translate/rapidocr`, nên cần mạng một lần. Biến `PDF_TRANSLATE_IMAGE_OCR=vision|rapid` ép engine đọc trang ảnh (để thử RapidOCR ngay trên Mac).

```bash
uv tool install --from /đường/dẫn/pdf-translate pdf-translate
```

Hoặc chạy trong thư mục mã nguồn bằng `uv run pdf-translate ...`.

## Cấu hình

Chép `.env.example` thành `.env` trong thư mục bạn chạy lệnh, điền key của nhà cung cấp và chọn model. Model viết theo cú pháp LiteLLM, ví dụ `openrouter/deepseek/deepseek-chat`, `anthropic/claude-sonnet-4-5`, `gemini/gemini-2.5-pro`. Máy chủ OpenAI-compatible tự chọn (Ollama, LM Studio) dùng `openai/<tên model>` cộng `PDF_TRANSLATE_API_BASE`. Lượt soát và lượt 0 có thể dùng model khác với model dịch (`PDF_TRANSLATE_REVIEW_MODEL`, `PDF_TRANSLATE_GLOSSARY_MODEL`): lượt 0 tốn token ngang lượt dịch nên hợp với model rẻ. Mọi biến đều có thể ghi đè bằng tham số dòng lệnh (`--model`, `--review-model`, `--glossary-model`, `--api-base`, `--qps`, `--workers`, `--env-file`). `PDF_TRANSLATE_QPS` (mặc định 8) vừa giới hạn số request mỗi giây vừa quyết định số request dịch chạy song song; gặp lỗi 429 từ nhà cung cấp thì hạ xuống 4. `PDF_TRANSLATE_WORKERS` (mặc định 16) là số luồng của lượt 0 và số trang mục lục được dịch cùng lúc. Với model OpenRouter, mỗi lời gọi xin nhà cung cấp nhanh nhất của model đó (`PDF_TRANSLATE_PROVIDER_SORT`, mặc định `throughput`; `latency`, `price`, hoặc `default` để OpenRouter tự chia như trước); lỗi 429 được thử lại tới 6 lần trong khoảng một phút.

## Dùng

```bash
pdf-translate translate bai-bao.pdf
```

Kết quả nằm trong `bai-bao-vi/`: `bai-bao.vi.mono.pdf` (chỉ tiếng Việt), `bai-bao.vi.dual.pdf` (song ngữ, trang gốc cạnh trang dịch), `bai-bao.glossary.csv` và `.report.json` (bảng thuật ngữ đã dùng và lý do), `review.jsonl` (nhật ký lượt soát, xem dưới), `runs.jsonl` (sổ lần chạy, xem dưới), `run.log`, `result.json` (phiên bản, `status` là `ok`/`cancelled`/`error`, trang đã dịch, thời gian từng giai đoạn, token và tiền (USD) từng lượt, thống kê). `result.json` còn có `source_lang` (`en` hoặc `ja`: ngôn ngữ nguồn lõi đã dùng, tự nhận hay chọn tay; thiếu ở bản cũ, khi đó là `en`), `run_id` (lần chạy tạo ra nó), `run_ids` (các lần chạy còn góp vào bản dịch hiện tại: dịch thường đặt lại, dịch thêm và dựng lại nối thêm; dùng để lọc `review.jsonl`), `title` và `title_vi` (tên bài: các đoạn BabelDOC gắn nhãn `title` liền nhau đầu tiên trên trang 1 và bản dịch của chính chúng; không có thì `title` là tên trong metadata PDF nếu khác tên file và `title_vi` là `null`; không có nữa thì cả hai `null`; không gọi LLM thêm). `proxy_stats` đếm `reviewed` và `rejected` theo request (lô), `changed`, `reviewed_items`, `changed_items` theo đoạn, và `resume` là số đoạn lấy lại từ phần dở dang. Khi có trang chỉ có ảnh: `image_mode`, `image_pages` (số trang từ 1), `layout_warnings` (chữ dịch phải thu nhỏ quá 70%, ra ngoài khung hoặc đè khối khác), `image_unchanged` (khối còn nguyên tiếng Anh, thường là tên riêng) và thời gian `vision_s`, `render_s`; thư mục đầu ra có thêm `<tên>.vision.pdf` (PDF gốc cộng lớp chữ ẩn Vision đọc, dùng cho lượt 0 và để gỡ lỗi) và `imagepage-cache.json` (bản dịch từng trang, dịch lại sau khi chỉnh cách vẽ không gọi LLM). Đặt `PDF_TRANSLATE_DEBUG_IMAGEPAGE=1` để ghi ảnh gỡ lỗi bố cục vào `imagepage-debug/`. Số tiền lấy từ giá nhà cung cấp trả về trong từng lần gọi; với nhà cung cấp không báo giá và LiteLLM không có bảng giá thì ghi `null`.

- **`runs.jsonl`**: mỗi lần dịch, dịch thêm hay dựng lại ghi đúng một dòng lúc kết thúc, kể cả khi lỗi hoặc bị hủy; file chỉ được ghi nối, không bao giờ bị xóa hay viết lại (`result.json` bị ghi đè mỗi lần dựng lại hay dịch thêm, và lần lỗi không để lại tiền ở đó). Lần chạy bị từ chối ngay ở bước kiểm đầu vào (dựng lại khi chưa có bản dịch, dịch thêm trang đã dịch) không ghi. Mỗi dòng: `run_id`, `source_lang` (`en` hoặc `ja`; dòng cũ không có khóa là `en`), `kind` (`translate`, `append`, `rebuild`), `status` (`ok`, `error`, `cancelled`), `started_at`, `finished_at`, `model`, `review_model` (`null` khi tắt soát), `pages` (các trang của lần chạy, ví dụ `"3-4"`), `page_count`, `chars` (số ký tự lớp chữ của các trang đó), `usage` theo lượt `glossary`, `draft`, `review` (`prompt_tokens`, `completion_tokens`, `calls`, `cost_usd`), `cost_usd` (`null` khi có lượt không biết giá), `timing` (`ocr_s`, `glossary_s`, `translate_s`, `map_s` luôn có, `null` khi bước đó không chạy, cùng các bước đo được khác), `reviewed_items`, `changed_items`. Định nghĩa ở `packages/core/src/pdf_translate/runs.py`.
- **`review.jsonl`**: mỗi dòng một sự kiện của lượt soát, mọi dòng có `run_id`. `status` là `changed` (bản soát hoặc bản nguyên văn mục tham khảo được dùng: `source_key`, `draft`, `final`, có `reason` khi là mục tham khảo giữ nguyên văn), `rejected` (bản soát bị chốt chặn từ chối, nháp được dùng: `source_key`, `reason`, `draft`, `edited`) hoặc `items` (kết quả từng đoạn của một lô). `source_key` nối dòng với đoạn trong `paragraphs.json`. Dịch thường xóa file ở đầu lần chạy; dịch thêm và dựng lại (cả bản hay theo trang) nối dòng mới vào log cũ, nên app lọc theo `run_ids` của `result.json` để chỉ thấy dòng của bản đang mở.
- **Dịch tiếp sau lỗi hoặc hủy**: trong lúc chạy, các đoạn đã dịch xong (sau soát và chốt chặn), tóm tắt và các khối thuật ngữ đã rút xong của lượt 0 được ghi dần vào `.resume.json` trong thư mục kết quả, kèm dấu vân tay của lần chạy (sha256 của PDF, trang, bảng ngành hoặc bảng `--glossary`, bảng thuật ngữ của cuốn sách, `glossary-user.csv`, ba model, lượt soát, phiên bản). Lần chạy lỗi hoặc bị hủy giữ file này; lần chạy sau cùng dấu vân tay (kể cả khi có chỗ sửa tay và khi dịch thêm theo chương) lấy các đoạn và khối đó thay vì gọi LLM. Khác dấu vân tay hoặc `--ignore-cache` ("Dịch lại từ đầu") thì file bị bỏ; lần chạy xong thì file bị xóa.

Ngoài các file trên, thư mục kết quả có các file phục vụ đọc tương tác (trình đọc dùng chúng; lệnh dòng lệnh không cần):

| File | Ai ghi | Nội dung |
|---|---|---|
| `paragraphs.json` | lõi | bản đồ đoạn: mỗi đoạn có `id`, `page`, `kind` (`body`, `toc`, `image`), `layout_label` (nhãn bố cục của BabelDOC như `title`, `text`; `null` với đoạn mục lục, trang ảnh hay khi BabelDOC không gắn nhãn), `src_box` và `dst_boxes` (0..1, gốc trên trái; `src_box` nằm trên PDF gốc mà app hiển thị, kể cả scan nghiêng được xoay thẳng khi OCR, còn `dst_boxes` nằm trên bản dịch), `src_text`, `dst_text`, `source_key` và `src_raw`, `dst_raw` (chữ proxy nhận và bản dịch thô, còn placeholder `{vN}` và thẻ `<style>`). `result.json` có thêm `paragraph_map` và `paragraph_count`; lỗi dựng bản đồ chỉ là cảnh báo (`paragraph_map_error`) |
| `translations.json` | lõi (proxy) | bộ nhớ dịch: chữ nguồn proxy nhận (khóa `source_key`) → bản dịch cuối sau soát, kèm model đã dịch. Ghi vào file tạm trong lúc chạy và chỉ thay `translations.json` khi lần chạy thành công, nên hủy hay hỏng giữa chừng không làm mất bộ nhớ cũ |
| `overrides.json` | app | các đoạn người dùng sửa tay: `{"version": 1, "items": {id đoạn: {"source_key", "src_text", "translation"}}}`. Áp ở mọi lần chạy (có chỗ sửa thì cache của BabelDOC, vốn không thấy chỗ sửa, bị bỏ qua và bộ nhớ dịch cùng model thay vào đó; đổi model thì các đoạn khác được dịch lại bằng model mới); placeholder và số phải giữ đúng như chữ nguồn, không thì bị từ chối kèm lý do (`override_rejected` trong `result.json`). Khóa theo chữ nguồn, nên các đoạn có chữ nguồn giống hệt nhau (chú thích hay chân trang lặp) cùng đổi theo |
| `glossary-user.csv` | app | thuật ngữ người dùng sửa (`source,target,tgt_lng`), gộp đè lên bảng của lượt 0 ở mọi lần chạy thành `<tên>.glossary.effective.csv` |
| `notes.json`, `chat.json` | app | highlight, ghi chú và lịch sử chat; không nằm trong PDF nên dựng lại không làm mất. `notes.json` là phiên bản 2: mỗi highlight có `color` bắt buộc (`yellow`, `blue`, `red`, `green`) |

Bản đồ đoạn do một lượt chạy phụ của BabelDOC ở chế độ debug tạo ra (debug làm PDF bị vẽ thêm khung gỡ lỗi nên không dùng làm kết quả). Lượt phụ lấy mọi câu trả lời từ bộ nhớ dịch nên không gọi LLM, và thêm khoảng nửa thời gian của lượt BabelDOC thường (BERT 16 trang: khoảng 20 đến 50 s) cùng khoảng 1 GB ghi tạm vào `~/.cache/babeldoc/working/` (tự xóa khi xong). Chi tiết đo ở `plans/reports/spike-261121-ban-do-doan-va-dung-lai.md`.

## Sách dài, dịch từng phần

Dịch cả một cuốn sách vài trăm trang một lần tốn khoảng 8 USD và nhiều giờ; thường chỉ cần đọc vài chương. `translate --append` dịch thêm một số trang vào cùng một bản dịch của cả cuốn:

```bash
pdf-translate translate sach.pdf --out sach-vi --pages 21-42            # chương 1 (lần đầu: dịch thường với dải trang)
pdf-translate translate sach.pdf --out sach-vi --pages 43-62 --append   # thêm chương 2 vào cùng bản dịch
```

Mỗi lần thêm chạy pipeline hiện có trên các trang mới trong một thư mục tạm cạnh `--out`, ghép các trang đó vào PDF mono và song ngữ của cả cuốn (thay nội dung trang tại chỗ, nên mục lục PDF không đổi; rồi gộp font để file không phình thêm theo số lần ghép), gộp bản đồ đoạn, bộ nhớ dịch và bảng thuật ngữ, rồi đổi chỗ nguyên tử. Hỏng hay bị hủy giữa chừng thì mọi file cũ còn nguyên (lần hỏng ghi vào `last-run.json`).

- **Trang mới là đúng các trang chưa dịch** trong `--pages`: trang đã dịch không bị dịch lại, kể cả trang ranh giới giữa hai phần. Đoạn vắt qua mép giữa hai phần được dịch thành hai đoạn riêng ở hai bên mép. Cùng một trang xếp chữ khác chút khi dịch cùng một tập trang khác (BabelDOC chọn cỡ chữ theo thống kê của cả tập trang), nên chữ của lần thêm không giống từng dòng với lần dịch liền; trang không bị dịch lại thì giữ nguyên từng byte nội dung.
- **Chỉ trang mới gọi LLM.** Bộ nhớ dịch cũ được nạp hết nên chữ trùng (tiêu đề chạy, chân trang) dùng lại bản đã có. Bảng thuật ngữ lớn dần: thuật ngữ trang mới được rút rồi gộp, hàng đã có giữ nguyên bản dịch. Chỗ sửa đoạn và sửa thuật ngữ đang chờ dựng lại vẫn chờ (`glossary-user.applied.json` không đổi); chúng áp cho trang mới ngay.
- **Kiểm trước khi chạy**: `--out` phải có bản dịch tốt kèm `translations.json` và `paragraphs.json` (bản dịch làm trước khi có hai file đó thì bị từ chối, kèm lời nhắn dịch lại), PDF phải đúng cuốn sách đó (cùng đường dẫn, số trang và `source_sha256`), `paragraphs.json` và `result.json` phải cùng `book_rev`, và còn ít nhất một trang mới. Thư mục tạm `.<out>.append-*` hay `.<out>.rebuild-*` còn sót lại từ lần bị tắt cứng được dọn khi bắt đầu.
- **`result.json`** của cuốn sách: `pages` là chuỗi chuẩn hóa của mọi trang đã dịch (`"21-62"`, `null` là cả cuốn), `segments` là các phần `{pages, model, finished_at, translate_s, setup_s, glossary_usd, translate_usd}` (USD là `null` khi nhà cung cấp không báo giá; app dùng chúng để ước tính), `source_sha256`, `book_rev` (tăng một mỗi lần commit, cũng nằm trong `paragraphs.json`) và `appended` (các trang của lần thêm vừa xong). Bản dịch cũ không có `segments` được coi là một phần duy nhất. `translations.json` ghi model của lần thêm mới nhất.
- Giới hạn: app hay máy bị tắt cứng (SIGKILL) đúng lúc lõi đang đổi chỗ file có thể để lại các file khác lần commit; `book_rev` cho phép phát hiện (lần dịch thêm báo lỗi, app hiện cảnh báo) nhưng không tự sửa, hãy Dựng lại. PDF scan dùng OCR cho cả tài liệu ở mỗi lần thêm. Pipeline hiện không giữ link của PDF gốc (sẵn có, không do ghép).

### Nguồn tiếng Nhật

Lõi dịch được cả PDF kỹ thuật tiếng Nhật **chữ ngang** ra tiếng Việt (không hỗ trợ chữ dọc, manga, furigana trình bày lại, và nguồn tiếng Trung hay ngôn ngữ khác). Không cần chọn gì: `--source-lang auto` (mặc định) nhận ngôn ngữ từ chữ của PDF bằng tỉ lệ kana và kanji (kana ≥ 5% và kana + kanji ≥ 20% số chữ là tiếng Nhật; dưới 200 chữ thì không đủ căn cứ). Bản scan được OCR nhanh vài trang đầu để nhận; không đủ chữ thì lõi dừng và yêu cầu chọn `--source-lang en` hoặc `ja`. Ngôn ngữ được ghi vào `result.json` (`source_lang`), `translations.json` và `runs.jsonl`; dựng lại và dịch thêm luôn dùng ngôn ngữ của bản dịch đã có (truyền cờ khác bản cũ thì báo lỗi), bản cũ không có khóa là tiếng Anh.

Luật dịch cho nguồn Nhật (prompt `packages/core/src/pdf_translate/prompts/system-vi.ja.txt`): tên người viết theo romaji có trong tài liệu (không có thì Hepburn, lần đầu kèm chữ gốc trong ngoặc); tên công ty, sản phẩm dùng dạng Latin chính thức; thuật ngữ katakana và kanji dịch sang thuật ngữ Việt thông dụng, lần đầu kèm gốc tiếng Anh trong ngoặc; mục tham khảo giữ nguyên văn; tiêu đề ngắn như 概要, はじめに được dịch. Bảng ngành Nhật→Việt là `packages/core/src/pdf_translate/data/ai-vi.ja.csv`. Chỗ BabelDOC chèn một dấu cách ở mỗi chỗ xuống dòng, kể cả giữa hai chữ Nhật, được xử lý trong proxy: chữ gửi cho LLM đã bỏ dấu cách lạc giữa hai chữ CJK và thuật ngữ vắt dòng được thêm vào mục glossary của request (khóa bộ nhớ dịch, `review.jsonl` và `paragraphs.json` vẫn theo chữ BabelDOC gửi). Lượt soát so độ dài bản sửa với bản nháp (không với nguồn: bản Việt dài gấp 1,8 đến 2,4 lần chữ Nhật). OCR bản scan tiếng Nhật dùng cùng RapidOCR PP-OCRv6 (`--source-lang ja` hay tự nhận): trang thân ở 200 dpi đọc đúng khoảng 99% ký tự; trang mục lục 目次 cần ảnh 300 dpi (ở 200 dpi chấm dẫn và số trang bị đọc sót).

Tùy chọn hay dùng:

| Tham số | Ý nghĩa |
|---|---|
| `--no-review` | Tắt lượt soát (cả soát bảng thuật ngữ lẫn soát bản dịch): nhanh và rẻ hơn khoảng một nửa |
| `--glossary file.csv` | Dùng bảng thuật ngữ có sẵn, bỏ qua lượt 0 |
| `--core file.csv` | Bảng ngành làm tham chiếu cho lượt 0 (mặc định bảng AI/NLP đi kèm trong `packages/core/src/pdf_translate/data/ai-vi.csv`) |
| `--pages 1-3,7` | Chỉ dịch một số trang (cú pháp `1,3,5-8`, `5-` tới hết, `-3` từ trang 1); lượt 0 cũng chỉ rút thuật ngữ từ các trang đó. Số trang ngoài tài liệu bị bỏ; `--pages` rỗng là cả tài liệu, riêng `--append` thì bị từ chối. Dịch thường vào thư mục đã có bản dịch nhiều phần phải phủ mọi trang đã dịch, không thì báo lỗi và gợi ý `--append` (để không biến các phần còn lại về tiếng Anh) |
| `--append` | Dịch thêm các trang của `--pages` chưa dịch vào bản dịch của cuốn sách đã có trong `--out` (cần cả hai). Chỉ trang mới gọi LLM; bản dịch, bản đồ đoạn, bộ nhớ dịch, highlight, ghi chú và chỗ sửa của phần cũ giữ nguyên, kể cả chỗ sửa thuật ngữ đang chờ dựng lại. Xem mục "Sách dài, dịch từng phần". Không đi cùng `--rebuild` hay `--ignore-cache` |
| `--image-mode auto\|overlay\|babeldoc` | Cách xử lý trang chỉ có ảnh. `auto` (mặc định): Apple Vision (macOS) hoặc RapidOCR (nơi khác) đọc chữ rồi vẽ lại chữ dịch lên ảnh với màu, font, cỡ lấy từ ảnh. `overlay`: luôn vẽ lại, báo lỗi nếu máy không có engine nào. `babeldoc`: OCR RapidOCR rồi BabelDOC (ô trắng chữ đen, mất màu và font) |
| `--ocr force` / `--ocr skip` | Ép đường OCR RapidOCR + BabelDOC cho cả tài liệu (`force`) hoặc bỏ qua phát hiện scan của đường đó (`skip`) |
| `--source-lang auto\|en\|ja` | Ngôn ngữ của tài liệu (mặc định `auto`: nhận từ chữ của PDF, bản scan thì OCR nhanh vài trang đầu; không đủ căn cứ ở bản scan thì báo lỗi và yêu cầu chọn). Mã OCR đi theo ngôn ngữ nguồn. Dựng lại và dịch thêm dùng ngôn ngữ của bản dịch đã có; truyền cờ khác bản cũ thì báo lỗi. `--ocr-lang eng\|jpn` là bí danh cũ (`en`, `ja`) |
| `--ignore-cache` | Dịch lại dù BabelDOC đã có cache, và rút lại bảng thuật ngữ thay vì dùng lại bảng của lần chạy trước |
| `--rebuild` | Dựng lại bản dịch đã có trong `--out` từ `translations.json` cộng chỗ sửa tay (`overrides.json`, `glossary-user.csv`); chỉ các đoạn thiếu, hoặc chứa thuật ngữ vừa sửa, mới gọi LLM. Chỉ các trang có đoạn khác bản đáng có (đoạn sửa tay chưa áp, đoạn vừa khôi phục bản máy dịch, đoạn chứa thuật ngữ vừa sửa, và mọi đoạn cùng chữ nguồn với chúng như tiêu đề chạy), cộng hai trang liền kề đã dịch của mỗi trang đó, được chạy lại (BabelDOC chia đoạn theo cả trang kề, nên chạy một trang riêng có thể làm chỗ sửa mất khớp); trang khác giữ nguyên file. Không có trang nào bị ảnh hưởng thì không chạy BabelDOC và không gọi LLM; thiếu bản đồ đoạn dùng được thì dựng lại mọi trang đã dịch như trước. Dùng lại bảng thuật ngữ và các trang đã dịch của lần trước. Chạy trong thư mục tạm rồi mới đổi chỗ: hỏng hoặc bị hủy thì bản cũ còn nguyên (lần hỏng ghi vào `last-run.json`). `result.json` thêm `rebuild: true`, `rebuilt_pages` (các trang đã chạy lại, rỗng khi không có gì), `first_run` (thông tin lần dịch đầu) và `proxy_stats` có `override`, `memory`, `llm_items`. Trang kề được lấy từ bộ nhớ dịch nên không tốn LLM, nhưng chữ có thể ngắt dòng khác chút |
| `--no-toc` | Không dựng lại trang mục lục. Mặc định, các trang mục lục (và danh sách hình, bảng) được vẽ lại bằng tên mục tiếng Việt đúng cột của trang gốc thay cho bản BabelDOC, vì BabelDOC gộp các dòng mục lục thành văn xuôi. Với PDF scan, trang được dựng từ bản đã OCR (ảnh đã xoay thẳng), vị trí chữ lấy từ lớp OCR (chỉnh theo độ nghiêng còn lại của trang), chữ gốc trong ảnh được xóa bằng giấy sạch cùng hàng rồi vẽ chữ Việt lên; cỡ chữ, chữ nghiêng và màu mực đo từ ảnh, số trang dán lại nét mực gốc. Chữ đậm chưa nhận ra được. Chấm dẫn (ký tự chấm, chấm tròn hoặc nét đứt) được xóa và vẽ lại giữa tên mục và số trang; mục quá dài so với chỗ trống thì giữ tiếng Anh |
| `--no-figure-labels` | Không dịch chữ trong hình dạng ảnh. Mặc định, ở trang có lớp chữ, các ảnh đủ lớn (cạnh ngắn từ 80 pt) không có chữ vector được đọc bằng OCR (Apple Vision hay RapidOCR, như trang ảnh), các nhãn (sơ đồ, nhãn trục, chú giải, bảng chụp thành ảnh) được dịch qua cùng bảng thuật ngữ, lượt soát và chốt chặn rồi vẽ lại lên hình trong PDF mono và song ngữ; nhãn dọc, số, ký hiệu và khối dưới 3 chữ cái giữ nguyên. Chữ vector trong hình do BabelDOC dịch. Kết quả ghi ở `figures` trong `result.json`, nhãn có trong `paragraphs.json` với `kind` là `image`; lỗi ở bước này chỉ là cảnh báo, giữ nguyên bản BabelDOC |
| `--progress-json` | stdout chỉ in JSON, mỗi dòng một sự kiện (`stage`, `progress`, `done`, `error`); log người đọc đi stderr. `stage` và `progress` mang `cost_usd`: tiền lần chạy đã tốn tới lúc đó, không giảm, sự kiện cuối trước `done` bằng `result.cost_usd`, `null` khi nhà cung cấp không báo giá. Hợp đồng ở `packages/core/src/pdf_translate/events.py`. Dành cho chương trình khác gọi `pdf-translate`, hủy bằng SIGTERM (thoát mã 130) |
| `-- <tham số>` | Chuyển thẳng cho pdf2zh_next, ví dụ `-- --no-watermark` |

Thời gian và chi phí tiêu biểu (đo ngày 2026-11-20 với model mặc định `openrouter/deepseek/deepseek-chat`, QPS 8): BERT 16 trang mất khoảng 5 phút và 0,27 USD, trong đó lượt dịch nháp khoảng 0,10 USD, lượt soát khoảng 0,13 USD và lượt 0 khoảng 0,04 USD. Với cấu hình cũ (QPS 4, lượt 0 theo thứ tự) cùng bài mất khoảng 16 phút và 0,30 USD. Thời gian phụ thuộc tải của nhà cung cấp; chi phí chủ yếu do lượt dịch và lượt soát, `--no-review` giảm gần một nửa.

`pdf-translate check --env-file <file> [--model <m>]` kiểm cấu hình và kết nối: đọc file cấu hình (như lệnh dịch), gửi một yêu cầu rẻ nhất (một token ra, không thử lại) tới model qua LiteLLM rồi in đúng một dòng JSON `{"ok", "model", "latency_s", "price_known", "error"}` (`price_known` là nhà cung cấp hoặc bảng giá LiteLLM có giá của model; `error` đã che key; không in key). Mã thoát 0 khi `ok`, 1 khi không. Thiếu file, thiếu key, sai model hay lỗi mạng đều ra `ok: false` kèm lý do.

Lệnh phụ: `pdf-translate glossary` chỉ chạy lượt 0 (nhận `--pages`); `pdf-translate ocr` chỉ OCR một PDF scan; `pdf-translate proxy` chạy proxy soát độc lập cho bộ chấm hoặc gỡ lỗi (`--dump` ghi mọi request).

`pdf-translate assist --stdio` là trợ lý đọc chạy thường trực cho trình đọc: nhận request JSONL ở stdin (`{"id", "type": "ask", "mode": "explain|chat", "model", "out_dir", "selection", "paragraph_id", "side", "messages"}` hoặc `{"id", "type": "cancel"}`) và stream sự kiện JSONL ở stdout (`ready`, `delta`, `done` kèm `usage`, `error`, `cancelled`). Ngữ cảnh gửi cho LLM gồm đoạn gốc và bản dịch (từ `paragraphs.json`), các thuật ngữ có trong đoạn, tóm tắt và ngành của tài liệu; chữ lấy từ tài liệu được bọc trong dấu phân cách có mã ngẫu nhiên và prompt nói rõ đó là dữ liệu, không phải lệnh. `model` của request rỗng thì dùng `PDF_TRANSLATE_MODEL` của file env, rồi model mặc định của lõi (cùng thứ tự với lượt dịch). Thiếu key thì mỗi request trả `error` tiếng Việt, tiến trình không chết; tiến trình thoát khi stdin đóng.

`pdf-translate annotate <pdf> --notes <out>/notes.json --side src|dst --out <file>` xuất highlight và ghi chú của trình đọc thành annotation PDF để mở bằng Preview (highlight làm ở bên kia hoặc "cần xem lại" được quy thành cả đoạn). Chỉ nhận `notes.json` phiên bản 2; màu annotation theo `color`: vàng (255, 205, 0) là ý chính, xanh dương (56, 132, 255) là cần xem lại, đỏ (240, 68, 56) là dịch sai, xanh lá (52, 168, 83) là ghi nhớ; highlight thiếu màu hay màu lạ bị bỏ qua kèm lý do.

Key chỉ đọc từ biến môi trường và `--env-file` (mặc định `.env` ở thư mục hiện tại); litellm không tự nạp `.env` nào khác. Mọi giá trị `*_API_KEY` bị che khỏi `run.log`, stderr và sự kiện JSONL.

## Trình đọc song song

Ứng dụng macOS và Windows trong `apps/desktop/` (Tauri 2 + PDF.js + React) mở một PDF tiếng Anh, bấm Dịch bằng lõi `pdf-translate` có thanh tiến độ, rồi cho đọc trang gốc và trang dịch cạnh nhau với cuộn đồng bộ, mục lục, tìm kiếm, bảng thuật ngữ và mở lại bản đã dịch. Ứng dụng không có backend và không lưu key: key và model nằm trong file cấu hình bạn chọn (cùng định dạng `.env` ở mục Cấu hình).

### Cài từ file cài (không cần mã nguồn)

File cài mang sẵn lõi dịch, nên máy nhận không cần Python, uv hay mạng (trừ lời gọi tới nhà cung cấp LLM). File cài không được ký, nên lần mở đầu hệ điều hành chặn:

- **macOS chip Apple (M1 trở lên), macOS 15 trở lên**: mở file `.dmg`, kéo PDF Translate vào Applications, rồi mở app. macOS báo không mở được thì vào Cài đặt hệ thống > Quyền riêng tư & Bảo mật, kéo xuống, bấm Vẫn mở (Open Anyway) cạnh dòng nhắc PDF Translate, rồi xác nhận Mở. Chỉ cần làm một lần.
- **Windows 10 hoặc 11, 64-bit**: chạy file `…_x64-setup.exe`. Hộp SmartScreen "Windows protected your PC" hiện ra thì bấm More info, rồi Run anyway. Trình cài đặt app cho riêng tài khoản đang dùng, không cần quyền quản trị.

Sau đó làm theo Màn chào: chọn hoặc tạo file cấu hình chứa key (mục Cấu hình ở trên).

### Dựng file cài

Workflow `.github/workflows/build.yml` dựng `.dmg` trên `macos-15` và trình cài NSIS trên `windows-latest` khi đẩy tag `v*` hoặc bấm Run workflow trong tab Actions. Mỗi nền dựng lõi bằng `tools/build-core/build-core.py`, chạy `tools/build-core/checks/bundled-core-check.py --trace`, cài riêng gói của desktop (`npm ci --workspace @pdf-translate/desktop`, không có turbo), `npm run build`, `npm test` (vitest và `cargo test`), rồi `npm run tauri build -- --bundles dmg|nsis`; file cài nằm trong artifact của lần chạy (giữ 7 ngày). Lõi chỉ chạy trên đúng nền đã dựng nó, nên mỗi file cài phải dựng trên máy của nền đó.

Cần cài trước:

- Node 22.13 trở lên (PDF.js 6 đòi hỏi), Rust mới nhất qua [rustup](https://rustup.rs), Xcode Command Line Tools (`xcode-select --install`).
- Lõi dịch: chạy trong thư mục mã nguồn này (ứng dụng tự dùng `uv run --package pdf-translate pdf-translate`) hoặc cài toàn cục bằng `uv tool install --from /đường/dẫn/pdf-translate pdf-translate`. Ứng dụng từ chối lõi quá cũ không có `--progress-json`.

```bash
npm install && cd apps/desktop && npm run tauri dev   # chạy thử từ mã nguồn (cài ở gốc repo: npm workspaces)
apps/desktop/scripts/install-local.sh                         # hoặc build bản release và cài vào /Applications/PDF Translate.app
```

`install-local.sh` dựng lõi tự chứa (`tools/build-core/build-core.py`), build bằng `npm run tauri build`, xóa bản cũ trong /Applications rồi chép bản mới (`--no-build` chỉ chép bản đã build). App mang theo lõi đó trong `Contents/Resources/core` (khoảng 670 MB, nén khoảng 290 MB: Python di động, thư viện, model OCR, font và model BabelDOC) và dùng nó trước `uv run pdf-translate` của repo và bản cài trên PATH, nên repo dời hay xóa được sau khi cài; muốn app chạy mã repo thì đặt đường dẫn lõi trong Cài đặt. Lõi phải có `--progress-json` và các lệnh `assist`, `annotate`; bản cũ hơn bị bỏ qua.

Lõi đóng gói không mang bytecode Python: lần dịch đầu tiên chậm thêm khoảng 3 giây để biên dịch vào `~/Library/Caches/pdf-translate/pycache` (Windows: `%LOCALAPPDATA%\pdf-translate\pycache`; khoảng 60 MB), các lần sau như thường. Để nhẹ, BabelDOC chỉ dùng họ font tiếng Anh (Noto Sans, Noto Serif, GoNotoKurrent) cộng `SourceHanSansCN-Regular` làm font dự phòng cho ký hiệu (→ ≤ ∈ ✓ ●) và chữ Hán mà LLM thêm vào bản dịch, cộng `SourceHanSansJP-Regular` và `-Bold` (thêm 11,5 MB) cho chữ Nhật còn lại trong bản dịch (tên, câu trích, mục tham khảo) theo dáng chữ Nhật, thay cho 34 font Trung, Nhật, Hàn trước đây; ký hiệu và chữ Hán đó luôn vẽ bằng Source Han Sans, kể cả trong đoạn có chân (áp cho cả khi chạy từ repo, chi tiết ở `packages/core/src/pdf_translate/babeldoc_fonts.py`). Lõi cũng không có `boto3` (model Bedrock không chạy trong app). Sau mỗi lần nâng pdf2zh_next, BabelDOC hay litellm-core, chạy `uv run python tools/build-core/checks/bundled-core-check.py --trace`: bài này chạy mọi lệnh của lõi đóng gói trong môi trường sạch, chặn mạng, và liệt kê gói không đường nào nạp, để danh sách cắt trong `build-core.py` không cắt nhầm.

Lần đầu mở app, Màn chào dẫn qua các bước dưới; sau đó chỉnh trong Cài đặt (nút trên thanh tiêu đề hoặc Cmd+,), thay đổi chỉ áp khi bấm Lưu:

- **File cấu hình**: file chứa key, cùng định dạng `.env.example`. Đây là nguồn cấu hình duy nhất của lõi: app luôn truyền `--env-file` (file đã chọn, hoặc `/dev/null`, trên Windows `NUL`, khi chưa chọn) và xóa khỏi môi trường của lõi mọi biến `*_API_KEY`, `*_API_BASE`, `*_BASE_URL`, `PDF_TRANSLATE_*`, `LITELLM_*` và `UV_ENV_FILE`, nên một file `.env` cạnh PDF hay ở gốc repo không đổi được nơi gửi key hay model.
- **Model**: dùng cho cả lượt dịch lẫn lượt soát, truyền qua `--model`; để trống thì dùng `PDF_TRANSLATE_MODEL` trong file. `PDF_TRANSLATE_REVIEW_MODEL` và `PDF_TRANSLATE_GLOSSARY_MODEL` trong file vẫn có hiệu lực và hiện ở dạng chỉ đọc.
- **Soát**: tắt thì app truyền `--no-review`.

App không đọc giá trị key: phần Rust chỉ kiểm file có key cho model đã chọn hay chưa (bỏ dòng `#` và giá trị giữ chỗ `DIEN-KEY`) và báo ngay trong Cài đặt; chưa chọn file hoặc thiếu key thì nút Bắt đầu dịch bị khóa. Dòng lệnh app chạy:

```text
pdf-translate translate <pdf> --progress-json --env-file <file hoặc /dev/null> [--model M] [--pages P] [--no-review] [--ignore-cache]
pdf-translate translate <pdf> --progress-json --env-file <file hoặc /dev/null> [--model M] [--no-review] --rebuild --out <thư mục bản dịch>   # Dựng lại
pdf-translate translate <pdf> --progress-json --env-file <file hoặc /dev/null> [--model M] [--no-review] --append --pages <trang> --out <thư mục bản dịch>   # Dịch thêm
pdf-translate annotate <pdf> --notes <thư mục bản dịch>/notes.json --side src|dst --out <file.pdf>                              # Xuất ghi chú
```

Trong ứng dụng: màn đầu là Thư viện, lưới bìa (dựng từ trang 1) của mọi tài liệu đã dịch hoặc đã thêm vào app (bản dịch làm bằng dòng lệnh không tự hiện ra), có bộ lọc trạng thái, ô tìm theo tên bài hoặc tác giả không phân biệt dấu và hoa thường, hàng "Đọc tiếp" và ba ô tóm tắt của tháng; mục mất file gốc không mở được và có nút Quên (kèm Hoàn tác). Mở PDF (nút Mở PDF, Cmd+O, hoặc kéo thả một file vào cửa sổ) mở trình đọc; bấm Dịch… → chọn chương (hoặc gõ khoảng trang) → Bắt đầu. Hộp Dịch luôn hiện ước tính số trang, thời gian và tiền của lần đó; không chọn gì thì dịch cả tài liệu. Khi xong hai khung tự mở. Lần sau mở lại cùng PDF, ứng dụng nhận ra thư mục `<tên>-vi/` cạnh nó và mở ngay hai khung mà không gọi LLM, ở đúng trang đọc lần trước. Thanh tiêu đề có nút Thống kê: chi phí theo tháng, theo lượt, so sánh model và bảng số, đọc từ `runs.jsonl` của các bài trong Thư viện. Khi thiếu file cấu hình, key hoặc lõi, Màn chào ba bước tự hiện lúc khởi động (chọn hoặc tạo file cấu hình, kiểm kết nối bằng `pdf-translate check`, dịch thử trang 1 kèm ước tính); mở lại được từ Cài đặt.

Sách dài dịch dần: hộp Dịch liệt kê chương (cấp 1, mở ra được các mục cấp 2) từ mục lục PDF của bản gốc, mỗi chương ghi đã dịch, dịch một phần hay chưa dịch; chọn một hoặc nhiều chương và/hoặc gõ khoảng trang thì nút ghi "Dịch N trang" và dịch thêm vào cùng bản dịch (chương đã dịch hết bị khóa; sách không có mục lục thì chỉ có ô trang). Ước tính dùng hệ số đo từ các phần đã dịch cùng model của chính cuốn sách, chưa có thì dùng hệ số đo từ BERT (0,27 USD và 5,1 phút cho 62 710 chữ), trang ảnh tính thô; giá chưa biết thì ghi "chưa biết giá". Ở khung bản dịch, trang chưa dịch hiện trang gốc kèm băng "Chương này chưa dịch" và nút "Dịch chương này" mở hộp Dịch với chương đó chọn sẵn. Các lần dịch thêm vào hàng đợi mang dải trang chụp lúc xếp; hai lần thêm cho cùng một sách đang chờ được gộp, "Dựng lại" xếp sau lần dịch thêm (dịch thêm không dựng lại trang cũ). Thư viện ghi "N/tổng trang đã dịch". "Dịch lại cả bản" của sách đã dịch nhiều phần chỉ dịch lại các trang đã dịch (kèm ước tính), không đụng các trang chưa dịch.

Chọn nhiều file trong hộp thoại Mở, hoặc kéo thả nhiều file, chỉ thêm chúng vào Thư viện (trạng thái "chưa dịch"), không dịch ngay: mọi lần dịch đều đi qua hộp Dịch có ước tính. Chọn nhiều bài trong Thư viện rồi bấm Dịch… để mở hộp dịch gộp (ước tính từng bài và tổng cộng). Hàng đợi nằm ngay trong Thư viện: bài đang dịch hiện ba bước (đọc chữ OCR khi cần, rút thuật ngữ, dịch và dựng PDF), thời gian đã chạy và còn lại, tiền đã tốn so với ước tính; Dừng phải bấm hai lần; bài đang chờ bỏ được (kèm Hoàn tác). Bài lỗi hoặc bị dừng thành thẻ lỗi có nguyên nhân, số trang đã dịch, Mở Cài đặt, Xem nhật ký và Thử lại; Thử lại chạy lại đúng lựa chọn cũ và lõi dùng lại phần đã dịch của lần trước nên không trả tiền hai lần. Mỗi lúc một lõi chạy; trong lúc đó vẫn mở và đọc tài liệu khác được; xong thì có thông báo "Đã dịch xong" kèm số tiền và nút Mở. Hàng đợi không được giữ sau khi tắt app.

Sửa bản dịch: bấm vào một đoạn ở bên dịch (hoặc bôi chọn trong đoạn) rồi chọn "Sửa bản dịch". Hộp thoại hiện chữ gốc và bản dịch thô còn placeholder (`{v1}`, thẻ `<style>`) thành chip; xóa placeholder, đổi chữ số hay để trống thì app báo ngay (nêu đúng số thiếu hay thừa) và không cho lưu (cùng chốt chặn với lõi). "Lưu và dựng lại" (Cmd+Enter) lưu rồi dựng lại PDF ngay; sửa nhiều đoạn thì bấm "Lưu chỗ sửa" từng đoạn rồi dựng lại một lần. Tab Thuật ngữ sửa được cột bản dịch ngay tại chỗ, thêm thuật ngữ mới, hoặc quay về bản của lượt 0. Nút trạng thái trên thanh tiêu đề báo "Dựng lại · N"; bấm để xem trước danh sách cũ → mới (bỏ chọn một mục để hủy chỗ sửa đó) cùng ước tính, rồi dựng PDF từ bộ nhớ dịch cộng chỗ sửa (chỉ đoạn chứa thuật ngữ đã sửa mới gọi LLM), mở lại đúng trang đang đọc. Dựng lại hỏng hoặc bị hủy thì bản cũ còn nguyên; bản sửa bị lõi từ chối có gạch lượn sóng trên trang, nút trạng thái "N chỗ sửa bị từ chối" và thẻ lý do với Sửa lại hoặc Bỏ chỗ sửa. Đang dịch file khác thì lần dựng lại chen lên đầu hàng đợi. Chỗ sửa còn nguyên khi Dịch lại, kể cả với model khác.

Bôi chọn trên trang hiện một thanh nổi: bốn ô màu highlight (vàng là ý chính, xanh dương cần xem lại, đỏ dịch sai, xanh lá ghi nhớ), Ghi chú, Giải thích, Hỏi (và Sửa bản dịch ở bên dịch). Phím H highlight bằng màu dùng gần nhất, N mở ô ghi chú, E giải thích. Bấm vào một highlight mở thẻ Ghi chú để đổi màu, viết ghi chú (Cmd+Enter lưu) hay bỏ highlight (kèm Hoàn tác); Esc đóng thẻ, bấm ra ngoài không đóng. Thanh bên (cột icon, Cmd+\) có Mục lục, Tìm, Các trang (ảnh thu nhỏ có chấm màu highlight), Bản dịch (cần kiểm tra, lượt soát, chi phí từng lượt), Thuật ngữ, Ghi chú (lọc theo màu, "Xuất PDF": chọn bản gốc hay bản dịch, chọn nơi lưu, lõi ghi một PDF có highlight đúng màu và ghi chú dạng annotation để mở bằng Preview) và Hỏi AI.

Phím tắt (trên Windows dùng Ctrl thay Cmd; bảng tra: Cmd+/ hoặc ?): Cmd+O mở, Cmd+, Cài đặt, Cmd+F tìm, Cmd+G và Cmd+Shift+G kết quả sau và trước, Cmd+= và Cmd+- zoom, Cmd+0 vừa chiều rộng, Cmd+\ thanh bên, ← → Space lật trang, F chế độ Tập trung (Esc thoát).

Hạn chế hiện tại:

- Chưa đóng gói `.dmg` hay ký ứng dụng; `install-local.sh` chỉ cài trên chính máy build.
- Key nằm trong file cấu hình dạng chữ thường, như khi dùng dòng lệnh; chưa dùng Keychain.
- Bản dịch ghi bằng `--out` ra thư mục khác không cạnh PDF gốc chỉ mở lại được qua thư viện.
- Tìm kiếm chữ Việt có thể lệch vài kết quả so với đếm tay vì BabelDOC ngắt giữa từ (lỗi đã biết ở mục Trạng thái).
- Cuộn thật nhanh trên tài liệu dài (300 trang) đẩy bộ nhớ của WebKit lên khoảng 0,7 GB; xem `plans/reports/spike-261120-tauri-pdfjs-sync-scroll.md`.

Kiểm thử của ứng dụng: `cd apps/desktop && npm test` (vitest cho logic giao diện, rồi `cargo test` cho lõi Rust; cần build giao diện trước bằng `npm run build`, hoặc dùng `npx turbo run test --filter=@pdf-translate/desktop` ở gốc), và tích hợp với lõi thật qua máy chủ giả lập: `cargo test translate_integration -- --ignored --test-threads=1` (bắt buộc một luồng vì một test đặt biến môi trường; các stub dùng cổng 9931 đến 9935 và 9941 đến 9943, phải đang trống).

## Pipeline

1. **Trang chỉ có ảnh** (`imagepage/`): trang có dưới 50 ký tự lớp chữ và ảnh phủ ít nhất 60% diện tích đi đường riêng, tài liệu trộn được tách theo trang. Apple Vision hoặc RapidOCR đọc chữ (`vision.py` chọn engine, `rapid.py` là bản RapidOCR: khung dò nới 1,8, khung dòng thu về mực chữ theo chiều dọc, khung từ nới 0,16 chiều cao dòng; RapidOCR thua Vision ở slide nền ảnh chụp, chốt chặn theo nhóm trong `plans/reports/eval-261125-1239-ocr-linux-thay-apple-vision.md`); các dòng được gộp thành khối dịch (đoạn, nút, ô bảng, nhãn) kèm vật chứa, màu, font Noto Sans hoặc Serif, độ đậm và cỡ chữ nhận từ ảnh (`layout.py`); khối đi qua cùng bảng thuật ngữ, prompt, nháp, soát và chốt chặn như đường BabelDOC (`translate.py`); chữ gốc được xóa và chữ dịch vẽ lại thành chữ thật, rồi kiểm không tràn và không đè (`render.py`). Ảnh gốc giữ nguyên byte, chỗ xóa là các mảng ảnh nhỏ. Trang scan dày chữ nhỏ (sách, bài báo) và `--image-mode babeldoc`: OCRmyPDF (`ocr.py`) với plugin RapidOCR (`ocr_rapid.py`: PP-OCRv6 small, bỏ dòng chữ CJK, sắp thứ tự đọc bằng XY-cut để trang hai cột đọc hết cột trái rồi mới sang cột phải) khi 80% số trang không có lớp chữ, có xoay thẳng trang (`--deskew`, vì trang scan nghiêng dù chỉ vài phần mười độ cho lớp chữ nghiêng mà BabelDOC bỏ qua, cả trang không được dịch), rồi đảo lớp chữ lên trên ảnh, vì OCRmyPDF vẽ lớp chữ dưới ảnh và chữ dịch sẽ bị ảnh che; kết quả là ô trắng chữ đen.
2. **Lượt 0** (`glossary.py`): tóm tắt tài liệu, rút thuật ngữ từng khối 600 token (bỏ phần danh sách tham khảo, và chỉ lấy các trang được dịch), gộp và bầu bản dịch, bảng ngành thắng khi xung đột, rồi các lượt LLM soát bảng chạy song song. Chạy lại cùng PDF, trang, bảng ngành, model và phiên bản trong cùng thư mục thì dùng lại bảng của lần trước. Ghi CSV cho `--glossaries` của pdf2zh_next; tự rút của BabelDOC bị tắt.
3. **Proxy soát** (`review.py`): pdf2zh_next chỉ nói chuyện với endpoint OpenAI-compatible, nên một proxy trong tiến trình nhận request của BabelDOC, lấy bản nháp qua LiteLLM (bất kỳ nhà cung cấp nào), rồi cho một lượt biên tập viên soát lỗi nghĩa, số, thuật ngữ, câu thiếu hoặc thừa. Chốt chặn so bản soát với đoạn nguồn (placeholder, số, tỷ lệ độ dài); hỏng thì trả lại nháp. Mục tham khảo được trả nguyên văn, không gọi LLM.
4. **pdf2zh_next** dịch và dựng lại các trang có lớp chữ với prompt hệ thống tiếng Việt (`prompts/system-vi.txt`); prompt có luật văn khoa học: giữ đúng mức chắc chắn của nguồn (không bỏ từ rào đón, "associated with" không thành nhân quả), "we" là "chúng tôi" hay "ta" theo ngữ cảnh, Figure/Table/Eq. thành Hình/Bảng/Phương trình. Bộ kiểm các luật này là `tools/eval/style-check.py` trên đoạn mẫu của `tools/eval/blind-eval.py`.

Số liệu chấm mù và các quyết định nằm trong `plans/reports/`.

## Trạng thái

Đang ở giai đoạn đầu, dùng được qua dòng lệnh và qua trình đọc song song chạy từ mã nguồn (chưa đóng gói). Đã thử trên hai bài báo học thuật (Attention Is All You Need, BERT) và một bản scan mẫu; sách scan thật chưa thử. Trang chỉ có ảnh (slide xuất ảnh, ảnh chụp) trên macOS được vẽ lại bằng Apple Vision: chấm mù 9/9 trang slide thắng đường OCR + BabelDOC, chi phí LLM khoảng 0,56 đến 0,77 lần, thời gian ngang nhau (3 trang mất khoảng 45 đến 75 s); chữ nghiêng được vẽ thẳng và ký tự ngoài font Noto thành ô vuông. Trang scan sách dày chữ nhỏ vẫn đi đường OCR vì đường vẽ lại thua 3/4 trang (chi tiết: `plans/reports/eval-261120-trang-anh-ve-lai-chu.md`). Lỗi ngắt dòng giữa từ và chữ co nhỏ ở một số đoạn là hạn chế của BabelDOC (font Noto Serif rộng hơn Times và cơ chế ngắt theo ký tự), không sửa được bằng prompt. Giấy phép AGPL-3.0-or-later (xem `LICENSE`) vì BabelDOC là AGPL; áp cho cả lõi Python lẫn ứng dụng trong `apps/desktop/`.

## Phát triển

Repo là một npm workspace (`apps/*`, `packages/*`, một `package-lock.json` ở gốc) chạy bằng Turborepo. Mỗi gói có `package.json` riêng, mà script của nó bọc lệnh `uv`, `vitest` hay `cargo`; cấu hình task ở `turbo.json`. Cài một lần ở gốc bằng `npm install` (cần thêm uv và Rust), rồi:

```bash
npx turbo run lint typecheck test                                  # mọi gói: tsc, ruff, pyright, vitest, cargo test, rồi pytest (shard song song)
npx turbo run lint typecheck --filter=@pdf-translate/core          # chỉ lõi: ruff check, ruff format --check, pyright
npx turbo run typecheck test --filter=@pdf-translate/desktop       # chỉ app (build giao diện trước cargo test)
npx turbo run test --filter=@pdf-translate/core --only             # chỉ lõi, như uv run python tools/run-test-shards.py
npm run test:full --workspace @pdf-translate/core                  # lõi, uv run pytest tuần tự ở gốc repo
```

Ruff và pyright của lõi ghim trong nhóm uv `dev` và cấu hình ở `packages/core/pyproject.toml` (luật E, F, W, I, PLR0913, PLR0915, dòng 140; pyright basic cho `src/`, `tests/` chỉ báo import không tìm thấy; bỏ qua mã sinh `pdf_translate/contracts/`). Sửa định dạng bằng `cd packages/core && uv run ruff format . && uv run ruff check --fix .`. CI chạy lint và typecheck của lõi một lần, trong job `desktop`.

`turbo.json` xếp test của desktop chạy trước test lõi: các shard của lõi chiếm gần hết CPU trong khoảng 11 phút, chạy song song thì vitest quá hạn 5 giây. Vì thế chỉ chạy lõi thì thêm `--only`, không thì turbo kéo cả test của desktop vào. Không bật remote cache. Turborepo gửi telemetry ẩn danh nếu không tắt: đặt `export TURBO_TELEMETRY_DISABLED=1` trong shell (CI đã đặt), hoặc chạy `npx turbo telemetry disable` một lần cho máy.

Chạy thử toàn pipeline không tốn API bằng máy chủ LLM giả lập:

```bash
uv run python packages/core/tests/support/stub_llm.py --port 9911
```

```bash
OPENAI_API_KEY=stub uv run pdf-translate translate samples/scan/attention-scanned.pdf --out /tmp/thu --model openai/stub --api-base http://127.0.0.1:9911/v1 --pages 1-2
```

Bộ test pytest (không tốn API, tự bật stub ở cổng trống khi cần; test pipeline chạy trên PDF tổng hợp trong `tools/golden/fixtures/`, ca cần `samples/` hay macOS tự bỏ qua kèm lý do):

```bash
uv run python tools/run-test-shards.py            # cả bộ, chia shard chạy cùng lúc (khoảng 11-12 phút thay vì 50)
uv run pytest -q                                  # cả bộ, tuần tự trong một tiến trình
uv run pytest -q -m "not samples and not macos"   # như CI, tuần tự
uv run pytest -q packages/core/tests/test_progress_json.py      # --progress-json: chạy trọn vẹn và hủy giữa chừng
uv run python tools/golden/golden.py compare      # golden của nền này, chạy riêng (xem tools/golden/README.md)
```

Các shard khai báo ở `packages/core/tests/shards.toml`; mỗi job CI chạy một shard của bố cục `ci` (`run-test-shards.py ci --shard <tên>`), kể cả golden Linux. Shard cuối `rest` là mọi test không được liệt kê, nên test mới luôn được chạy; script kiểm bằng `--collect-only` rằng mỗi test nằm đúng một shard. Script in kết quả từng shard và tổng lượt kiểm theo file của mọi shard. Trên macOS, tiến trình CLI mà test sinh ra chạy mô hình bố cục bằng CPU provider của onnxruntime như Linux (nhanh hơn khoảng 7 giây mỗi lần gọi); `PDF_TRANSLATE_TEST_COREML=1` giữ CoreML. Golden darwin luôn chạy CoreML, và nên chạy riêng: khi máy bận, các trang ảnh của `slides` xong theo thứ tự khác nên khóa trong `imagepage-cache.json` đổi thứ tự và golden báo khác.

Trong đó: `packages/core/tests/test_parmap.py` (bản đồ đoạn, bộ nhớ dịch, tra cứu của proxy), `packages/core/tests/test_rebuild.py` (dựng lại, sửa đoạn, sửa thuật ngữ, hủy và hỏng giữa chừng), `packages/core/tests/test_redact.py` (che key, cấu hình chỉ từ `--env-file`), `packages/core/tests/test_runs_ledger.py` (sổ lần chạy, chi phí trong sự kiện, nhật ký soát theo lần chạy, dịch tiếp sau hủy), `packages/core/tests/test_append.py` (dịch thêm), `packages/core/tests/test_check_command.py` (lệnh `check`).

Các file khác: `packages/core/tests/test_assist.py` (trợ lý), `packages/core/tests/test_annotate.py` (xuất annotation), `packages/core/tests/test_toc_page.py` (trang mục lục; đặt `TOC_CHECK_PDF=<pdf>` để in các trang mục lục nhận ra trong một PDF thật), `packages/core/tests/test_figure_labels.py` (chữ trong hình dạng ảnh), `packages/core/tests/test_review_log_title.py` (nhật ký soát, phần dở dang, tên bài, nhãn bố cục), `packages/core/tests/test_japanese_text.py` (nguồn tiếng Nhật: prompt, thuật ngữ, chốt chặn, proxy), `packages/core/tests/test_glossary_trim.py` (chọn trang và cắt phần tham khảo của lượt 0), `packages/core/tests/test_babeldoc_fonts.py` (bảng font đã cắt của BabelDOC), `tools/build-core/checks/test_ssim_shim.py` (bản rút gọn `structural_similarity` của lõi đóng gói), `packages/core/tests/test_imagepage_*.py` (trang chỉ có ảnh: OCR, bố cục, dịch, vẽ lại), `packages/core/tests/test_ocr_rapid.py` và `packages/core/tests/test_deskew_box.py` (OCR trang scan bằng RapidOCR, xoay thẳng).

Bộ chấm mù và bài test gieo lỗi của lượt soát nằm trong `tools/eval/` (`uv run python tools/eval/review-seeded.py`).
