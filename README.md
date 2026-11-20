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
| `--no-toc` | Không dựng lại trang mục lục. Mặc định, các trang mục lục (và danh sách hình, bảng) được vẽ lại bằng tên mục tiếng Việt đúng cột của trang gốc thay cho bản BabelDOC, vì BabelDOC gộp các dòng mục lục thành văn xuôi. Với PDF scan, vị trí chữ lấy từ lớp OCR (chỉnh theo độ nghiêng của trang), chữ gốc trong ảnh được xóa bằng giấy sạch cùng hàng rồi vẽ chữ Việt lên; cỡ chữ, chữ nghiêng và màu mực đo từ ảnh, số trang dán lại nét mực gốc. Chữ đậm chưa nhận ra được. Chấm dẫn (ký tự chấm, chấm tròn hoặc nét đứt) được xóa và vẽ lại giữa tên mục và số trang; mục quá dài so với chỗ trống thì giữ tiếng Anh |
| `--progress-json` | stdout chỉ in JSON, mỗi dòng một sự kiện (`stage`, `progress`, `done`, `error`); log người đọc đi stderr. Dành cho chương trình khác gọi `pdf-translate`, hủy bằng SIGTERM (thoát mã 130) |
| `-- <tham số>` | Chuyển thẳng cho pdf2zh_next, ví dụ `-- --no-watermark` |

Thời gian và chi phí tiêu biểu (đo ngày 2026-11-20 với model mặc định `openrouter/deepseek/deepseek-chat`, QPS 8): BERT 16 trang mất khoảng 5 phút và 0,27 USD, trong đó lượt dịch nháp khoảng 0,10 USD, lượt soát khoảng 0,13 USD và lượt 0 khoảng 0,04 USD. Với cấu hình cũ (QPS 4, lượt 0 theo thứ tự) cùng bài mất khoảng 16 phút và 0,30 USD. Thời gian phụ thuộc tải của nhà cung cấp; chi phí chủ yếu do lượt dịch và lượt soát, `--no-review` giảm gần một nửa.

Lệnh phụ: `pdf-translate glossary` chỉ chạy lượt 0 (nhận `--pages`); `pdf-translate ocr` chỉ OCR một PDF scan; `pdf-translate proxy` chạy proxy soát độc lập cho bộ chấm hoặc gỡ lỗi (`--dump` ghi mọi request).

## Trình đọc song song (chạy từ mã nguồn)

Ứng dụng macOS trong `app/` (Tauri 2 + PDF.js + React) mở một PDF tiếng Anh, bấm Dịch bằng lõi `pdf-translate` có thanh tiến độ, rồi cho đọc trang gốc và trang dịch cạnh nhau với cuộn đồng bộ, mục lục, tìm kiếm, bảng thuật ngữ và mở lại bản đã dịch. Ứng dụng không có backend và không lưu key: key và model nằm trong file cấu hình bạn chọn (cùng định dạng `.env` ở mục Cấu hình).

Cần cài trước:

- Node 22.13 trở lên (PDF.js 6 đòi hỏi), Rust mới nhất qua [rustup](https://rustup.rs), Xcode Command Line Tools (`xcode-select --install`).
- Lõi dịch: chạy trong thư mục mã nguồn này (ứng dụng tự dùng `uv run pdf-translate`) hoặc cài toàn cục bằng `uv tool install --from /đường/dẫn/pdf-translate pdf-translate`. Ứng dụng từ chối lõi quá cũ không có `--progress-json`.

```bash
cd app && npm install && npm run tauri dev
```

Trong ứng dụng: Mở PDF (hoặc kéo thả vào cửa sổ) → Dịch → chọn trang, bật hoặc tắt lượt soát, chọn file cấu hình chứa key và model → Bắt đầu dịch. Khi xong hai khung tự mở. Bấm Dừng để hủy giữa chừng; lõi và các tiến trình con của nó đều bị dọn. Lần sau mở lại cùng PDF, ứng dụng nhận ra thư mục `<tên>-vi/` cạnh nó và mở ngay hai khung mà không gọi LLM; các bản dịch gần đây hiện ở màn hình đầu. Phím tắt: Cmd+O mở, Cmd+F tìm, Cmd+G và Cmd+Shift+G kết quả sau và trước, Cmd+= và Cmd+- zoom, Cmd+0 vừa chiều rộng.

Hạn chế hiện tại:

- Chỉ chạy từ mã nguồn; chưa đóng gói `.dmg` hay ký ứng dụng (`npm run tauri build` tạo được `.app` không ký để thử).
- Chưa sửa bản dịch tại chỗ; tab Thuật ngữ chỉ để xem. Muốn sửa, sửa file CSV rồi dịch lại.
- Bản dịch ghi bằng `--out` ra thư mục khác không cạnh PDF gốc chỉ mở lại được qua danh sách gần đây.
- Tìm kiếm chữ Việt có thể lệch vài kết quả so với đếm tay vì BabelDOC ngắt giữa từ (lỗi đã biết ở mục Trạng thái).
- Cuộn thật nhanh trên tài liệu dài (300 trang) đẩy bộ nhớ của WebKit lên khoảng 0,7 GB; xem `plans/reports/spike-261120-tauri-pdfjs-sync-scroll.md`.

Kiểm thử của ứng dụng: `cd app && npm test` (logic giao diện), `cd app/src-tauri && cargo test` (lõi Rust), và tích hợp với lõi thật qua máy chủ giả lập: `cargo test translate_integration -- --ignored --test-threads=1`.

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

Bộ chấm mù và bài test gieo lỗi của lượt soát nằm trong `eval/` (`uv run python eval/review-seeded.py`).
