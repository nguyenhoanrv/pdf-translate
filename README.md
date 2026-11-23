# pdf-translate

Dịch PDF Anh→Việt giữ nguyên bố cục (hai cột, công thức, hình, bảng), chạy trên máy của bạn với API key LLM của bạn. Lõi dịch và giữ bố cục là [pdf2zh_next](https://github.com/PDFMathTranslate/PDFMathTranslate-next) (BabelDOC). Phần riêng của dự án là lớp tiếng Việt: bảng thuật ngữ rút và soát trước khi dịch, một lượt soát bản dịch, và đường riêng cho trang chỉ có ảnh (slide xuất ảnh, ảnh chụp, scan) trên macOS: Apple Vision đọc chữ rồi chữ dịch được vẽ lại với màu nền, màu chữ, font và cỡ chữ lấy từ chính ảnh.

## Cài đặt

Cần Python 3.12 hoặc 3.13 và [uv](https://docs.astral.sh/uv/). Trang chỉ có ảnh trên macOS dùng Apple Vision (đi kèm, không cần cài thêm). Với PDF scan ngoài macOS, hoặc khi chọn `--image-mode babeldoc`, cần thêm Tesseract (`brew install tesseract`).

```bash
uv tool install --from /đường/dẫn/pdf-translate pdf-translate
```

Hoặc chạy trong thư mục mã nguồn bằng `uv run pdf-translate ...`.

## Cấu hình

Chép `.env.example` thành `.env` trong thư mục bạn chạy lệnh, điền key của nhà cung cấp và chọn model. Model viết theo cú pháp LiteLLM, ví dụ `openrouter/deepseek/deepseek-chat`, `anthropic/claude-sonnet-4-5`, `gemini/gemini-2.5-pro`. Máy chủ OpenAI-compatible tự chọn (Ollama, LM Studio) dùng `openai/<tên model>` cộng `PDF_TRANSLATE_API_BASE`. Lượt soát và lượt 0 có thể dùng model khác với model dịch (`PDF_TRANSLATE_REVIEW_MODEL`, `PDF_TRANSLATE_GLOSSARY_MODEL`): lượt 0 tốn token ngang lượt dịch nên hợp với model rẻ. Mọi biến đều có thể ghi đè bằng tham số dòng lệnh (`--model`, `--review-model`, `--glossary-model`, `--api-base`, `--qps`, `--workers`, `--env-file`). `PDF_TRANSLATE_QPS` (mặc định 8) vừa giới hạn số request mỗi giây vừa quyết định số request dịch chạy song song; gặp lỗi 429 từ nhà cung cấp thì hạ xuống 4. `PDF_TRANSLATE_WORKERS` (mặc định 8) là số luồng của lượt 0.

## Dùng

```bash
pdf-translate translate bai-bao.pdf
```

Kết quả nằm trong `bai-bao-vi/`: `bai-bao.vi.mono.pdf` (chỉ tiếng Việt), `bai-bao.vi.dual.pdf` (song ngữ, trang gốc cạnh trang dịch), `bai-bao.glossary.csv` và `.report.json` (bảng thuật ngữ đã dùng và lý do), `review.jsonl` (các đoạn lượt soát đã sửa hoặc từ chối), `run.log`, `result.json` (phiên bản, `status` là `ok`/`cancelled`/`error`, trang đã dịch, thời gian từng giai đoạn, token và tiền (USD) từng lượt, thống kê). Khi có trang chỉ có ảnh: `image_mode`, `image_pages` (số trang từ 1), `layout_warnings` (chữ dịch phải thu nhỏ quá 70%, ra ngoài khung hoặc đè khối khác), `image_unchanged` (khối còn nguyên tiếng Anh, thường là tên riêng) và thời gian `vision_s`, `render_s`; thư mục đầu ra có thêm `<tên>.vision.pdf` (PDF gốc cộng lớp chữ ẩn Vision đọc, dùng cho lượt 0 và để gỡ lỗi) và `imagepage-cache.json` (bản dịch từng trang, dịch lại sau khi chỉnh cách vẽ không gọi LLM). Đặt `PDF_TRANSLATE_DEBUG_IMAGEPAGE=1` để ghi ảnh gỡ lỗi bố cục vào `imagepage-debug/`. Số tiền lấy từ giá nhà cung cấp trả về trong từng lần gọi; với nhà cung cấp không báo giá và LiteLLM không có bảng giá thì ghi `null`.

Ngoài các file trên, thư mục kết quả có các file phục vụ đọc tương tác (trình đọc dùng chúng; lệnh dòng lệnh không cần):

| File | Ai ghi | Nội dung |
|---|---|---|
| `paragraphs.json` | lõi | bản đồ đoạn: mỗi đoạn có `id`, `page`, `kind` (`body`, `toc`, `image`), `src_box` và `dst_boxes` (0..1, gốc trên trái), `src_text`, `dst_text`, `source_key` và `src_raw`, `dst_raw` (chữ proxy nhận và bản dịch thô, còn placeholder `{vN}` và thẻ `<style>`). `result.json` có thêm `paragraph_map` và `paragraph_count`; lỗi dựng bản đồ chỉ là cảnh báo (`paragraph_map_error`) |
| `translations.json` | lõi (proxy) | bộ nhớ dịch: chữ nguồn proxy nhận (khóa `source_key`) → bản dịch cuối sau soát, kèm model đã dịch. Ghi vào file tạm trong lúc chạy và chỉ thay `translations.json` khi lần chạy thành công, nên hủy hay hỏng giữa chừng không làm mất bộ nhớ cũ |
| `overrides.json` | app | các đoạn người dùng sửa tay: `{"version": 1, "items": {id đoạn: {"source_key", "src_text", "translation"}}}`. Áp ở mọi lần chạy (có chỗ sửa thì cache của BabelDOC, vốn không thấy chỗ sửa, bị bỏ qua và bộ nhớ dịch cùng model thay vào đó; đổi model thì các đoạn khác được dịch lại bằng model mới); placeholder và số phải giữ đúng như chữ nguồn, không thì bị từ chối kèm lý do (`override_rejected` trong `result.json`). Khóa theo chữ nguồn, nên các đoạn có chữ nguồn giống hệt nhau (chú thích hay chân trang lặp) cùng đổi theo |
| `glossary-user.csv` | app | thuật ngữ người dùng sửa (`source,target,tgt_lng`), gộp đè lên bảng của lượt 0 ở mọi lần chạy thành `<tên>.glossary.effective.csv` |
| `notes.json`, `chat.json` | app | highlight, ghi chú và lịch sử chat; không nằm trong PDF nên dựng lại không làm mất |

Bản đồ đoạn do một lượt chạy phụ của BabelDOC ở chế độ debug tạo ra (debug làm PDF bị vẽ thêm khung gỡ lỗi nên không dùng làm kết quả). Lượt phụ lấy mọi câu trả lời từ bộ nhớ dịch nên không gọi LLM, và thêm khoảng nửa thời gian của lượt BabelDOC thường (BERT 16 trang: khoảng 20 đến 50 s) cùng khoảng 1 GB ghi tạm vào `~/.cache/babeldoc/working/` (tự xóa khi xong). Chi tiết đo ở `plans/reports/spike-261121-ban-do-doan-va-dung-lai.md`.

Tùy chọn hay dùng:

| Tham số | Ý nghĩa |
|---|---|
| `--no-review` | Tắt lượt soát (cả soát bảng thuật ngữ lẫn soát bản dịch): nhanh và rẻ hơn khoảng một nửa |
| `--glossary file.csv` | Dùng bảng thuật ngữ có sẵn, bỏ qua lượt 0 |
| `--core file.csv` | Bảng ngành làm tham chiếu cho lượt 0 (mặc định bảng AI/NLP đi kèm trong `src/pdf_translate/data/ai-vi.csv`) |
| `--pages 1-3,7` | Chỉ dịch một số trang; lượt 0 cũng chỉ rút thuật ngữ từ các trang đó |
| `--image-mode auto\|overlay\|babeldoc` | Cách xử lý trang chỉ có ảnh. `auto` (mặc định): Apple Vision đọc chữ rồi vẽ lại chữ dịch lên ảnh với màu, font, cỡ lấy từ ảnh (macOS), nơi khác dùng đường BabelDOC. `overlay`: luôn vẽ lại, báo lỗi nếu máy không có Vision. `babeldoc`: OCR Tesseract rồi BabelDOC (ô trắng chữ đen, mất màu và font) |
| `--ocr force` / `--ocr skip` | Ép đường OCR Tesseract + BabelDOC cho cả tài liệu (`force`) hoặc bỏ qua phát hiện scan của đường đó (`skip`) |
| `--ignore-cache` | Dịch lại dù BabelDOC đã có cache, và rút lại bảng thuật ngữ thay vì dùng lại bảng của lần chạy trước |
| `--rebuild` | Dựng lại bản dịch đã có trong `--out` từ `translations.json` cộng chỗ sửa tay (`overrides.json`, `glossary-user.csv`); chỉ các đoạn thiếu, hoặc chứa thuật ngữ vừa sửa, mới gọi LLM. Dùng lại bảng thuật ngữ và `--pages` của lần dịch trước. Chạy trong thư mục tạm rồi mới đổi chỗ: hỏng hoặc bị hủy thì bản cũ còn nguyên (lần hỏng ghi vào `last-run.json`). `result.json` thêm `rebuild: true`, `first_run` (thông tin lần dịch đầu) và `proxy_stats` có `override`, `memory`, `llm_items` |
| `--no-toc` | Không dựng lại trang mục lục. Mặc định, các trang mục lục (và danh sách hình, bảng) được vẽ lại bằng tên mục tiếng Việt đúng cột của trang gốc thay cho bản BabelDOC, vì BabelDOC gộp các dòng mục lục thành văn xuôi. Với PDF scan, vị trí chữ lấy từ lớp OCR (chỉnh theo độ nghiêng của trang), chữ gốc trong ảnh được xóa bằng giấy sạch cùng hàng rồi vẽ chữ Việt lên; cỡ chữ, chữ nghiêng và màu mực đo từ ảnh, số trang dán lại nét mực gốc. Chữ đậm chưa nhận ra được. Chấm dẫn (ký tự chấm, chấm tròn hoặc nét đứt) được xóa và vẽ lại giữa tên mục và số trang; mục quá dài so với chỗ trống thì giữ tiếng Anh |
| `--progress-json` | stdout chỉ in JSON, mỗi dòng một sự kiện (`stage`, `progress`, `done`, `error`); log người đọc đi stderr. Dành cho chương trình khác gọi `pdf-translate`, hủy bằng SIGTERM (thoát mã 130) |
| `-- <tham số>` | Chuyển thẳng cho pdf2zh_next, ví dụ `-- --no-watermark` |

Thời gian và chi phí tiêu biểu (đo ngày 2026-11-20 với model mặc định `openrouter/deepseek/deepseek-chat`, QPS 8): BERT 16 trang mất khoảng 5 phút và 0,27 USD, trong đó lượt dịch nháp khoảng 0,10 USD, lượt soát khoảng 0,13 USD và lượt 0 khoảng 0,04 USD. Với cấu hình cũ (QPS 4, lượt 0 theo thứ tự) cùng bài mất khoảng 16 phút và 0,30 USD. Thời gian phụ thuộc tải của nhà cung cấp; chi phí chủ yếu do lượt dịch và lượt soát, `--no-review` giảm gần một nửa.

Lệnh phụ: `pdf-translate glossary` chỉ chạy lượt 0 (nhận `--pages`); `pdf-translate ocr` chỉ OCR một PDF scan; `pdf-translate proxy` chạy proxy soát độc lập cho bộ chấm hoặc gỡ lỗi (`--dump` ghi mọi request).

`pdf-translate assist --stdio` là trợ lý đọc chạy thường trực cho trình đọc: nhận request JSONL ở stdin (`{"id", "type": "ask", "mode": "explain|chat", "model", "out_dir", "selection", "paragraph_id", "side", "messages"}` hoặc `{"id", "type": "cancel"}`) và stream sự kiện JSONL ở stdout (`ready`, `delta`, `done` kèm `usage`, `error`, `cancelled`). Ngữ cảnh gửi cho LLM gồm đoạn gốc và bản dịch (từ `paragraphs.json`), các thuật ngữ có trong đoạn, tóm tắt và ngành của tài liệu; chữ lấy từ tài liệu được bọc trong dấu phân cách có mã ngẫu nhiên và prompt nói rõ đó là dữ liệu, không phải lệnh. `model` của request rỗng thì dùng `PDF_TRANSLATE_MODEL` của file env, rồi model mặc định của lõi (cùng thứ tự với lượt dịch). Thiếu key thì mỗi request trả `error` tiếng Việt, tiến trình không chết; tiến trình thoát khi stdin đóng.

`pdf-translate annotate <pdf> --notes <out>/notes.json --side src|dst --out <file>` xuất highlight và ghi chú của trình đọc thành annotation PDF để mở bằng Preview (highlight làm ở bên kia hoặc "cần xem lại" được quy thành cả đoạn).

Key chỉ đọc từ biến môi trường và `--env-file` (mặc định `.env` ở thư mục hiện tại); litellm không tự nạp `.env` nào khác. Mọi giá trị `*_API_KEY` bị che khỏi `run.log`, stderr và sự kiện JSONL.

## Trình đọc song song

Ứng dụng macOS trong `app/` (Tauri 2 + PDF.js + React) mở một PDF tiếng Anh, bấm Dịch bằng lõi `pdf-translate` có thanh tiến độ, rồi cho đọc trang gốc và trang dịch cạnh nhau với cuộn đồng bộ, mục lục, tìm kiếm, bảng thuật ngữ và mở lại bản đã dịch. Ứng dụng không có backend và không lưu key: key và model nằm trong file cấu hình bạn chọn (cùng định dạng `.env` ở mục Cấu hình).

Cần cài trước:

- Node 22.13 trở lên (PDF.js 6 đòi hỏi), Rust mới nhất qua [rustup](https://rustup.rs), Xcode Command Line Tools (`xcode-select --install`).
- Lõi dịch: chạy trong thư mục mã nguồn này (ứng dụng tự dùng `uv run pdf-translate`) hoặc cài toàn cục bằng `uv tool install --from /đường/dẫn/pdf-translate pdf-translate`. Ứng dụng từ chối lõi quá cũ không có `--progress-json`.

```bash
cd app && npm install && npm run tauri dev   # chạy thử từ mã nguồn
app/scripts/install-local.sh                 # hoặc build bản release và cài vào /Applications/PDF Translate.app
```

`install-local.sh` build bằng `npm run tauri build`, xóa bản cũ trong /Applications rồi chép bản mới (`--no-build` chỉ chép bản đã build). App cài vào /Applications vẫn dùng lõi `uv run pdf-translate` của repo này (đường dẫn biên dịch sẵn) và ưu tiên nó hơn bản cài trên PATH, nên đừng dời hay xóa repo; nếu repo không còn, app dùng bản cài trên PATH, hoặc báo lỗi kèm danh sách lõi đã thử. Lõi phải có `--progress-json` và các lệnh `assist`, `annotate`; bản cũ hơn bị bỏ qua.

Lần đầu mở app, vào Cài đặt (nút trên thanh công cụ hoặc Cmd+,):

- **File cấu hình**: file chứa key, cùng định dạng `.env.example`. Đây là nguồn cấu hình duy nhất của lõi: app luôn truyền `--env-file` (file đã chọn, hoặc `/dev/null` khi chưa chọn) và xóa khỏi môi trường của lõi mọi biến `*_API_KEY`, `*_API_BASE`, `*_BASE_URL`, `PDF_TRANSLATE_*`, `LITELLM_*` và `UV_ENV_FILE`, nên một file `.env` cạnh PDF hay ở gốc repo không đổi được nơi gửi key hay model.
- **Model**: dùng cho cả lượt dịch lẫn lượt soát, truyền qua `--model`; để trống thì dùng `PDF_TRANSLATE_MODEL` trong file. `PDF_TRANSLATE_REVIEW_MODEL` và `PDF_TRANSLATE_GLOSSARY_MODEL` trong file vẫn có hiệu lực và hiện ở dạng chỉ đọc.
- **Soát**: tắt thì app truyền `--no-review`.

App không đọc giá trị key: phần Rust chỉ kiểm file có key cho model đã chọn hay chưa (bỏ dòng `#` và giá trị giữ chỗ `DIEN-KEY`) và báo ngay trong Cài đặt; chưa chọn file hoặc thiếu key thì nút Bắt đầu dịch bị khóa. Dòng lệnh app chạy:

```text
pdf-translate translate <pdf> --progress-json --env-file <file hoặc /dev/null> [--model M] [--pages P] [--no-review] [--ignore-cache]
pdf-translate translate <pdf> --progress-json --env-file <file hoặc /dev/null> [--model M] [--no-review] --rebuild --out <thư mục bản dịch>   # Dựng lại
pdf-translate annotate <pdf> --notes <thư mục bản dịch>/notes.json --side src|dst --out <file.pdf>                              # Xuất ghi chú
```

Trong ứng dụng: Mở PDF (hoặc kéo thả vào cửa sổ) → Dịch → chọn trang → Bắt đầu dịch. Khi xong hai khung tự mở. Bấm Dừng để hủy giữa chừng; lõi và các tiến trình con của nó đều bị dọn. Lần sau mở lại cùng PDF, ứng dụng nhận ra thư mục `<tên>-vi/` cạnh nó và mở ngay hai khung mà không gọi LLM; màn hình đầu là thư viện: mọi tài liệu đã dịch hoặc đã mở trong app (bản dịch làm bằng dòng lệnh không tự hiện ra), ô tìm theo tên file không phân biệt dấu và hoa thường, mục mất file gốc hiện mờ kèm nút Quên.

Chọn nhiều file trong hộp thoại Mở, hoặc kéo thả nhiều file (hay kéo thả trong lúc đang dịch), thì các file vào hàng đợi và được dịch lần lượt, mỗi lúc một lõi, theo tùy chọn trong Cài đặt. Hàng đợi hiện trong thư viện (nút Thư viện trên thanh công cụ) với trạng thái đang chờ, đang dịch, xong, lỗi; bỏ được file đang chờ, hủy được file đang dịch. Trong lúc đó vẫn mở và đọc tài liệu khác được; file dịch nền xong thì vào thư viện. Hàng đợi không được giữ sau khi tắt app.

Sửa bản dịch: bấm vào một đoạn ở bên dịch rồi chọn "Sửa đoạn". Hộp thoại hiện chữ gốc và bản dịch thô còn placeholder (`{v1}`, thẻ `<style>`) tô màu; xóa placeholder, đổi chữ số hay để trống thì app báo và không cho lưu (cùng chốt chặn với lõi). Nút chính "Lưu và dựng lại" lưu rồi dựng lại PDF ngay; sửa nhiều đoạn thì bấm "Chỉ lưu" từng đoạn rồi Dựng lại một lần. Đoạn đã sửa có dấu cam ở góc. Tab Thuật ngữ sửa được cột bản dịch ngay tại chỗ, thêm thuật ngữ mới, hoặc bấm ↺ để quay về bản của lượt 0. Thanh trên báo "Có N thay đổi chưa dựng lại"; bấm Dựng lại để dựng PDF từ bộ nhớ dịch cộng chỗ sửa (chỉ đoạn chứa thuật ngữ đã sửa mới gọi LLM), mở lại đúng trang đang đọc. Dựng lại hỏng hoặc bị hủy thì bản cũ còn nguyên; bản sửa bị lõi từ chối được liệt kê kèm lý do. Đang dịch file khác thì lần dựng lại chen lên đầu hàng đợi. Chỗ sửa còn nguyên khi Dịch lại, kể cả với model khác.

Ghi chú viết được ngay trên trang: bôi đen rồi bấm "Ghi chú" (tạo highlight và mở ô ghi chú cạnh vùng chọn), hoặc bấm vào một highlight rồi chọn "Ghi chú" / "Sửa ghi chú"; Cmd+Enter lưu, Esc đóng. Tab Ghi chú có "Xuất ghi chú…": chọn bản gốc hay bản dịch, chọn nơi lưu, lõi ghi một PDF có highlight và ghi chú dạng annotation để mở bằng Preview.

Phím tắt: Cmd+O mở, Cmd+, Cài đặt, Cmd+F tìm, Cmd+G và Cmd+Shift+G kết quả sau và trước, Cmd+= và Cmd+- zoom, Cmd+0 vừa chiều rộng.

Hạn chế hiện tại:

- Chưa đóng gói `.dmg` hay ký ứng dụng; `install-local.sh` chỉ cài trên chính máy build.
- Key nằm trong file cấu hình dạng chữ thường, như khi dùng dòng lệnh; chưa dùng Keychain.
- Bản dịch ghi bằng `--out` ra thư mục khác không cạnh PDF gốc chỉ mở lại được qua thư viện.
- Tìm kiếm chữ Việt có thể lệch vài kết quả so với đếm tay vì BabelDOC ngắt giữa từ (lỗi đã biết ở mục Trạng thái).
- Cuộn thật nhanh trên tài liệu dài (300 trang) đẩy bộ nhớ của WebKit lên khoảng 0,7 GB; xem `plans/reports/spike-261120-tauri-pdfjs-sync-scroll.md`.

Kiểm thử của ứng dụng: `cd app && npm test` (logic giao diện), `cd app/src-tauri && cargo test` (lõi Rust), và tích hợp với lõi thật qua máy chủ giả lập: `cargo test translate_integration -- --ignored --test-threads=1` (bắt buộc một luồng vì một test đặt biến môi trường; các stub dùng cổng 9931 đến 9934 và 9941 đến 9943, phải đang trống).

## Pipeline

1. **Trang chỉ có ảnh** (`imagepage/`): trang có dưới 50 ký tự lớp chữ và ảnh phủ ít nhất 60% diện tích đi đường riêng, tài liệu trộn được tách theo trang. Apple Vision đọc chữ (`vision.py`); các dòng được gộp thành khối dịch (đoạn, nút, ô bảng, nhãn) kèm vật chứa, màu, font Noto Sans hoặc Serif, độ đậm và cỡ chữ nhận từ ảnh (`layout.py`); khối đi qua cùng bảng thuật ngữ, prompt, nháp, soát và chốt chặn như đường BabelDOC (`translate.py`); chữ gốc được xóa và chữ dịch vẽ lại thành chữ thật, rồi kiểm không tràn và không đè (`render.py`). Ảnh gốc giữ nguyên byte, chỗ xóa là các mảng ảnh nhỏ. Ngoài macOS hoặc với `--image-mode babeldoc`: OCRmyPDF (`ocr.py`) khi 80% số trang không có lớp chữ, rồi đảo lớp chữ lên trên ảnh, vì OCRmyPDF vẽ lớp chữ dưới ảnh và chữ dịch sẽ bị ảnh che; kết quả là ô trắng chữ đen.
2. **Lượt 0** (`glossary.py`): tóm tắt tài liệu, rút thuật ngữ từng khối 600 token (bỏ phần danh sách tham khảo, và chỉ lấy các trang được dịch), gộp và bầu bản dịch, bảng ngành thắng khi xung đột, rồi các lượt LLM soát bảng chạy song song. Chạy lại cùng PDF, trang, bảng ngành, model và phiên bản trong cùng thư mục thì dùng lại bảng của lần trước. Ghi CSV cho `--glossaries` của pdf2zh_next; tự rút của BabelDOC bị tắt.
3. **Proxy soát** (`review.py`): pdf2zh_next chỉ nói chuyện với endpoint OpenAI-compatible, nên một proxy trong tiến trình nhận request của BabelDOC, lấy bản nháp qua LiteLLM (bất kỳ nhà cung cấp nào), rồi cho một lượt biên tập viên soát lỗi nghĩa, số, thuật ngữ, câu thiếu hoặc thừa. Chốt chặn so bản soát với đoạn nguồn (placeholder, số, tỷ lệ độ dài); hỏng thì trả lại nháp. Mục tham khảo được trả nguyên văn, không gọi LLM.
4. **pdf2zh_next** dịch và dựng lại các trang có lớp chữ với prompt hệ thống tiếng Việt (`prompts/system-vi.txt`).

Số liệu chấm mù và các quyết định nằm trong `plans/reports/`.

## Trạng thái

Đang ở giai đoạn đầu, dùng được qua dòng lệnh và qua trình đọc song song chạy từ mã nguồn (chưa đóng gói). Đã thử trên hai bài báo học thuật (Attention Is All You Need, BERT) và một bản scan mẫu; sách scan thật chưa thử. Trang chỉ có ảnh (slide xuất ảnh, ảnh chụp) trên macOS được vẽ lại bằng Apple Vision: chấm mù 9/9 trang slide thắng đường OCR + BabelDOC, chi phí LLM khoảng 0,56 đến 0,77 lần, thời gian ngang nhau (3 trang mất khoảng 45 đến 75 s); chữ nghiêng được vẽ thẳng và ký tự ngoài font Noto thành ô vuông. Trang scan sách dày chữ nhỏ vẫn đi đường OCR vì đường vẽ lại thua 3/4 trang (chi tiết: `plans/reports/eval-261120-trang-anh-ve-lai-chu.md`). Lỗi ngắt dòng giữa từ và chữ co nhỏ ở một số đoạn là hạn chế của BabelDOC (font Noto Serif rộng hơn Times và cơ chế ngắt theo ký tự), không sửa được bằng prompt. Giấy phép AGPL-3.0-or-later (xem `LICENSE`) vì BabelDOC là AGPL; áp cho cả lõi Python lẫn ứng dụng trong `app/`.

## Phát triển

Chạy thử toàn pipeline không tốn API bằng máy chủ LLM giả lập:

```bash
uv run python tests/stub-llm.py --port 9911
```

```bash
OPENAI_API_KEY=stub uv run pdf-translate translate samples/scan/attention-scanned.pdf --out /tmp/thu --model openai/stub --api-base http://127.0.0.1:9911/v1 --pages 1-2
```

Kiểm tra `--progress-json` (chạy trọn vẹn và hủy giữa chừng, không cần bật stub trước):

```bash
uv run python tests/progress-json-smoke.py
```

Các bài kiểm tra khác (đều chạy không tốn API, tự bật stub ở cổng riêng khi cần): `tests/parmap-check.py` (bản đồ đoạn, bộ nhớ dịch, tra cứu của proxy), `tests/rebuild-check.py` (dựng lại, sửa đoạn, sửa thuật ngữ, hủy và hỏng giữa chừng), `tests/assist-smoke.py` (trợ lý), `tests/redact-check.py` (che key, cấu hình chỉ từ `--env-file`), `tests/annotate-check.py` (xuất annotation), `tests/toc-page-check.py` (trang mục lục).

Bộ chấm mù và bài test gieo lỗi của lượt soát nằm trong `eval/` (`uv run python eval/review-seeded.py`).
