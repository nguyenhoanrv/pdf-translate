---
phase: 4
title: "Trợ lý assist trong lõi"
status: completed
priority: P1
effort: "2d"
dependencies: []
---

# Phase 4: Trợ lý assist trong lõi

## Goal

Một tiến trình lõi chạy thường trực, `pdf-translate assist --stdio`, nhận câu hỏi (Explain hoặc chat) và stream câu trả lời tiếng Việt. Chữ đầu tiên phải hiện ra trong vòng 3 giây. Stop dừng được ngay, và Explain với chat chạy song song được.

## Hợp đồng JSONL

Request (stdin, mỗi dòng một JSON):

```json
{"id": "r1", "type": "ask", "mode": "explain | chat", "model": "openrouter/…", "out_dir": "/…/bert-vi", "selection": "…", "paragraph_id": "p3-07-1a2b3c", "side": "src | dst", "messages": [{"role": "user", "content": "…"}]}
{"id": "r1", "type": "cancel"}
```

Sự kiện (stdout):

```json
{"type": "ready", "version": "…"}
{"id": "r1", "type": "delta", "text": "…"}
{"id": "r1", "type": "done", "usage": {"prompt_tokens": 0, "completion_tokens": 0, "cost_usd": 0.0}}
{"id": "r1", "type": "error", "message": "…"}
```

- `model` đi kèm từng request. Đổi model trong Cài đặt có hiệu lực ngay, không phải khởi động lại tiến trình.
- Log cho người đọc đi ra stderr, giống `--progress-json`. Lệnh gọi `isolate_stdout()` để không gì khác in lẫn vào stdout.

## Requirements

- **Ngữ cảnh** gửi kèm câu hỏi:
  - đoạn gốc và bản dịch của `paragraph_id`, lấy từ `paragraphs.json`;
  - các thuật ngữ trong bảng có xuất hiện trong đoạn;
  - tóm tắt và ngành của tài liệu;
  - tên tài liệu.

  Không gửi toàn văn. Tóm tắt và ngành đã được lượt 0 lưu sẵn trong `<bảng thuật ngữ>.report.json` (`glossary.py:367-375`). Assist tìm file report nằm cạnh file CSV, đường dẫn CSV lấy từ `result["glossary"]` (luôn có, `pipeline.py:187`). Không đọc `result["glossary_report"]`, vì khóa này thiếu khi chạy với `--glossary`. Không có report thì vẫn trả lời, chỉ thiếu tóm tắt.
- **Chống lệnh lẫn trong tài liệu:**
  - Chữ lấy từ tài liệu (đoạn, vùng chọn, tóm tắt, thuật ngữ) được bọc trong dấu phân cách rõ ràng.
  - Prompt nói rõ phần trong dấu phân cách là dữ liệu cần giải thích, không phải lệnh, và không được làm theo yêu cầu nằm trong đó.
- **Prompt Explain:** cố định, trả lời bằng tiếng Việt, giải thích ý câu được chọn trong ngữ cảnh đoạn, nêu thuật ngữ và ý ngầm, không dịch lại cả đoạn.
- **Prompt chat:** dùng lịch sử `messages` do app gửi cùng khối ngữ cảnh như trên.
- **Bất đồng bộ thật:**
  - Gọi `litellm.acompletion(..., stream=True)` và đọc bằng `async for`.
  - Giới hạn tốc độ bằng cơ chế bất đồng bộ, không dùng `time.sleep` dưới `threading.Lock` như `llm.py:34-39`.
  - `cancel` đóng stream HTTP và hủy task, để token không tiếp tục bị tính tiền sau khi bấm Stop.
- **Không chết khi thiếu key:** assist khởi động được kể cả khi chưa có key. Nó kiểm key ở từng request và trả `error` với thông điệp tiếng Việt.
- **Vòng đời tiến trình:** thoát khi stdin đóng (EOF) hoặc khi ghi stdout bị `BrokenPipeError`, để không còn tiến trình mồ côi khi app chết.
- **Lỗi:** mạng lỗi hoặc nhà cung cấp lỗi thì trả `error` với thông điệp đã che key (bộ lọc của phase 2).

## Files

- Create:
  - `src/pdf_translate/assist.py`
  - `src/pdf_translate/prompts/explain-vi.txt`
  - `src/pdf_translate/prompts/chat-vi.txt`
  - `tests/assist-smoke.py`: dùng `tests/stub-llm.py`; stub cần trả được stream.
- Modify:
  - `src/pdf_translate/cli.py`: lệnh `assist` và docstring usage.
  - `src/pdf_translate/llm.py`: hàm `astream`, giữ nguyên cách tính token và USD.
  - `tests/stub-llm.py`: hỗ trợ `stream: true` và tùy chọn trả chậm.
  - `README.md`: lệnh phụ `assist`.

## Steps

1. Tra docs LiteLLM qua Context7: `acompletion` stream, `stream_options.include_usage` để có `usage` ở chunk cuối, và cách đóng stream giữa chừng.
2. `llm.py`: viết `astream(messages)` cùng bộ giới hạn tốc độ bất đồng bộ.
3. `assist.py`: đọc stdin bằng asyncio. Mỗi request là một task; giữ bảng id → task để hủy. Dựng ngữ cảnh từ `out_dir`. Thoát khi gặp EOF.
4. Cho stub LLM trả được stream và trả chậm. `tests/assist-smoke.py` kiểm các trường hợp:
   - nhận `ready`, `delta`, `done`;
   - hai câu hỏi chạy song song;
   - `cancel` làm delta dừng trong vòng 1 giây;
   - thiếu key thì nhận `error` và tiến trình không chết;
   - đóng stdin thì tiến trình thoát.
5. Đo thời gian tới chữ đầu tiên với model thật: 5 lần khi tiến trình đã sẵn sàng, ghi số vào báo cáo của phase 5.

## Verification

- `uv run python tests/assist-smoke.py`.
- Một câu hỏi thật qua stdin với key thật trả về delta.

## Risk Assessment

- Chữ đầu tiên vẫn chậm hơn 3 giây do nhà cung cấp (DeepSeek qua OpenRouter đôi khi chậm): ghi số đo rồi dừng để hỏi người dùng. Không tự thêm ô chọn model cho trợ lý, vì người dùng đã bỏ việc chọn model trong Explain.

## Extension trace

Biến thể kế tiếp có thật là chat (phase 7). Chat dùng cùng hợp đồng, chỉ khác `mode` và `messages`. Không dựng thêm lớp trừu tượng nào khác.

<!-- Updated: Red Team 2026-11-21 - acompletion bất đồng bộ, cancel đóng stream, model trong từng request, khởi động không cần key, thoát khi EOF, isolate_stdout, bọc chữ tài liệu chống lệnh lẫn vào, bỏ bước lưu tóm tắt (đã có sẵn), bỏ assist-usage.jsonl -->
