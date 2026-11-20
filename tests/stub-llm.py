"""Máy chủ OpenAI-compatible giả lập để chạy thử toàn pipeline mà không tốn tiền API.

Nhận diện từng loại prompt của pdf-translate và trả về câu trả lời đúng định dạng:
  - request dịch của BabelDOC (mảng JSON hoặc một đoạn): trả nguyên văn đoạn nguồn, thêm tiền tố "[VI] "
  - lượt soát (bản nháp đi kèm): trả lại đúng bản nháp
  - lượt 0 (tóm tắt / rút thuật ngữ / soát bảng): JSON rỗng hoặc tóm tắt cố định

Dùng:  uv run python tests/stub-llm.py --port 9911
Rồi:   OPENAI_API_KEY=stub uv run pdf-translate translate <pdf> --model openai/stub --api-base http://127.0.0.1:9911/v1
"""
import argparse
import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))
from pdf_translate.review import BATCH_MARKER, SINGLE_MARKER, parse_json_array, source_of_single, sources_of_batch  # noqa: E402


def answer(text: str) -> str:
    if "=== BẢN NHÁP (JSON) ===" in text or "=== BẢN NHÁP ===" in text:
        return text.rsplit("===", 1)[1].strip()
    if BATCH_MARKER in text:
        return json.dumps([{"id": int(k) if k.isdigit() else k, "output": "[VI] " + v} for k, v in sources_of_batch(text).items()], ensure_ascii=False)
    if SINGLE_MARKER in text:
        return "[VI] " + source_of_single(text)
    if "Phần đầu tài liệu:" in text:
        return json.dumps({"domain": "thử nghiệm", "summary": "Tài liệu thử nghiệm."}, ensure_ascii=False)
    if "Bảng cần soát (JSON):" in text:
        entries = parse_json_array(text.split("Bảng cần soát (JSON):", 1)[1]) or []
        return json.dumps([{**e, "action": "keep"} for e in entries if isinstance(e, dict)], ensure_ascii=False)
    return "[]"


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    def do_POST(self):
        req = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))))
        text = "\n\n".join(str(m.get("content", "")) for m in req.get("messages", []))
        content = answer(text)
        body = json.dumps({
            "id": "chatcmpl-stub", "object": "chat.completion", "created": int(time.time()), "model": "stub",
            "choices": [{"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": len(text) // 4, "completion_tokens": len(content) // 4, "total_tokens": (len(text) + len(content)) // 4,
                      "cost": (len(text) * 0.28 + len(content) * 0.42) / 4e6},  # giá giả theo token, để test offline đi qua nhánh có tiền
        }).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=9911)
    args = ap.parse_args()
    print(f"stub LLM tại http://127.0.0.1:{args.port}/v1", flush=True)
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
