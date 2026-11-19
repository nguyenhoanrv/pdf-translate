# pdf-translate

Dịch PDF Anh→Việt giữ nguyên bố cục (hai cột, công thức, hình, bảng), chạy trên máy của bạn với API key LLM của bạn. Lõi dịch và giữ bố cục là [pdf2zh_next](https://github.com/PDFMathTranslate/PDFMathTranslate-next) (BabelDOC). Phần riêng của dự án là lớp tiếng Việt: bảng thuật ngữ rút và soát trước khi dịch, một lượt soát bản dịch, và OCR cho PDF scan.

## Cài đặt

Cần Python 3.12 hoặc 3.13 và [uv](https://docs.astral.sh/uv/). Với PDF scan cần thêm Tesseract (`brew install tesseract`).

```bash
uv tool install --from /đường/dẫn/pdf-translate pdf-translate
```

Hoặc chạy trong thư mục mã nguồn bằng `uv run pdf-translate ...`.

## Cấu hình

Chép `.env.example` thành `.env` trong thư mục bạn chạy lệnh, điền key của nhà cung cấp và chọn model. Model viết theo cú pháp LiteLLM, ví dụ `openrouter/deepseek/deepseek-chat`, `anthropic/claude-sonnet-4-5`, `gemini/gemini-2.5-pro`. Máy chủ OpenAI-compatible tự chọn (Ollama, LM Studio) dùng `openai/<tên model>` cộng `PDF_TRANSLATE_API_BASE`. Lượt soát và lượt 0 có thể dùng model khác với model dịch (`PDF_TRANSLATE_REVIEW_MODEL`, `PDF_TRANSLATE_GLOSSARY_MODEL`): lượt 0 tốn token ngang lượt dịch nên hợp với model rẻ. Mọi biến đều có thể ghi đè bằng tham số dòng lệnh (`--model`, `--review-model`, `--glossary-model`, `--api-base`, `--qps`, `--env-file`).

## Dùng

```bash
pdf-translate translate bai-bao.pdf
```

Kết quả nằm trong `bai-bao-vi/`: `bai-bao.vi.mono.pdf` (chỉ tiếng Việt), `bai-bao.vi.dual.pdf` (song ngữ, trang gốc cạnh trang dịch), `bai-bao.glossary.csv` và `.report.json` (bảng thuật ngữ đã dùng và lý do), `review.jsonl` (các đoạn lượt soát đã sửa hoặc từ chối), `run.log`, `result.json` (thời gian, token, thống kê).

Tùy chọn hay dùng:

| Tham số | Ý nghĩa |
|---|---|
| `--no-review` | Tắt lượt soát (cả soát bảng thuật ngữ lẫn soát bản dịch): nhanh và rẻ hơn khoảng một nửa |
| `--glossary file.csv` | Dùng bảng thuật ngữ có sẵn, bỏ qua lượt 0 |
| `--core file.csv` | Bảng ngành làm tham chiếu cho lượt 0 (mặc định bảng AI/NLP đi kèm trong `src/pdf_translate/data/ai-vi.csv`) |
| `--pages 1-3,7` | Chỉ dịch một số trang |
| `--ocr force` / `--ocr skip` | Ép OCR hoặc bỏ qua phát hiện scan |
| `--ignore-cache` | Dịch lại dù BabelDOC đã có cache |
| `-- <tham số>` | Chuyển thẳng cho pdf2zh_next, ví dụ `-- --no-watermark` |

Lệnh phụ: `pdf-translate glossary` chỉ chạy lượt 0; `pdf-translate ocr` chỉ OCR một PDF scan; `pdf-translate proxy` chạy proxy soát độc lập cho bộ chấm hoặc gỡ lỗi (`--dump` ghi mọi request).

## Pipeline

1. **OCR** (`ocr.py`): nếu 80% số trang không có lớp chữ thì chạy OCRmyPDF rồi đảo lớp chữ lên trên ảnh, vì OCRmyPDF vẽ lớp chữ dưới ảnh và chữ dịch sẽ bị ảnh che.
2. **Lượt 0** (`glossary.py`): tóm tắt tài liệu, rút thuật ngữ từng khối 600 token, gộp và bầu bản dịch, bảng ngành thắng khi xung đột, rồi một lượt LLM soát bảng. Ghi CSV cho `--glossaries` của pdf2zh_next; tự rút của BabelDOC bị tắt.
3. **Proxy soát** (`review.py`): pdf2zh_next chỉ nói chuyện với endpoint OpenAI-compatible, nên một proxy trong tiến trình nhận request của BabelDOC, lấy bản nháp qua LiteLLM (bất kỳ nhà cung cấp nào), rồi cho một lượt biên tập viên soát lỗi nghĩa, số, thuật ngữ, câu thiếu hoặc thừa. Chốt chặn so bản soát với đoạn nguồn (placeholder, số, tỷ lệ độ dài); hỏng thì trả lại nháp. Mục tham khảo được trả nguyên văn, không gọi LLM.
4. **pdf2zh_next** dịch và dựng lại PDF với prompt hệ thống tiếng Việt (`prompts/system-vi.txt`).

Số liệu chấm mù và các quyết định nằm trong `plans/reports/`.

## Trạng thái

Đang ở giai đoạn đầu, dùng được qua dòng lệnh, chưa có giao diện đọc song song. Đã thử trên hai bài báo học thuật (Attention Is All You Need, BERT) và một bản scan mẫu; sách scan thật chưa thử. Lỗi ngắt dòng giữa từ và chữ co nhỏ ở một số đoạn là hạn chế của BabelDOC (font Noto Serif rộng hơn Times và cơ chế ngắt theo ký tự), không sửa được bằng prompt. Giấy phép dự kiến AGPL-3.0 vì BabelDOC là AGPL.

## Phát triển

Chạy thử toàn pipeline không tốn API bằng máy chủ LLM giả lập:

```bash
uv run python tests/stub-llm.py --port 9911
```

```bash
OPENAI_API_KEY=stub uv run pdf-translate translate samples/scan/attention-scanned.pdf --out /tmp/thu --model openai/stub --api-base http://127.0.0.1:9911/v1 --pages 1-2
```

Bộ chấm mù và bài test gieo lỗi của lượt soát nằm trong `eval/` (`uv run python eval/review-seeded.py`).
