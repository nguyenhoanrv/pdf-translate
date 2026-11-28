"""Máy chủ OpenAI-compatible giả lập để chạy thử toàn pipeline mà không tốn tiền API.

Nhận diện từng loại prompt của pdf-translate và trả về câu trả lời đúng định dạng:
  - request dịch của BabelDOC (mảng JSON hoặc một đoạn): trả nguyên văn đoạn nguồn, thêm tiền tố "[VI] "
  - lượt soát (bản nháp đi kèm): trả lại đúng bản nháp
  - lượt 0 (tóm tắt / rút thuật ngữ / soát bảng): JSON rỗng hoặc tóm tắt cố định
  - `--tag-file FILE`: mỗi request đọc lại file này; có chữ thì bản dịch là "[VI] <tag> <nguồn>" và bản dịch thuật ngữ gắn thêm "-<tag>",
    để test biết một đoạn hay một thuật ngữ do lần chạy nào tạo ra (test ghi tag mới trước mỗi lần chạy; chỉ dùng chữ, không dùng số)
  - `--terms a,b,c`: khi lượt 0 rút thuật ngữ từ một khối chữ, trả về mọi thuật ngữ trong danh sách có trong khối đó ("[VI] a" hoặc
    "a-<tag>")
  - `--no-cost`: không ghi `cost` trong usage (nhà cung cấp không báo giá)
  - `--delay S`: chờ S giây trước khi trả lời mỗi request (để test kịp hủy giữa chừng)
  - `--fail401-after N`: N request đầu trả lời bình thường, từ request thứ N+1 trả 401 (lỗi giữa chừng có tốn tiền)

Dùng:  uv run python packages/core/tests/support/stub_llm.py --port 9911
Rồi:   OPENAI_API_KEY=stub uv run pdf-translate translate <pdf> --model openai/stub --api-base http://127.0.0.1:9911/v1
`--port 0` lets the OS pick a free port; the first stdout line always carries the real URL (packages/core/tests/support/pytest_plugin.py
reads it).
"""

import argparse
import json
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from pdf_translate.review import BATCH_MARKER, SINGLE_MARKER, parse_json_array, source_of_single, sources_of_batch

ASSIST_MARKER = "TRỢ LÝ ĐỌC TÀI LIỆU"


TAG_FILE: str | None = None
TERMS: list[str] = []


def current_tag() -> str:
    try:
        return Path(TAG_FILE).read_text(encoding="utf-8").strip() if TAG_FILE else ""
    except OSError:
        return ""


def answer(text: str) -> str:
    tag = current_tag()
    mark = f"{tag} " if tag else ""
    if ASSIST_MARKER in text:  # lệnh assist: trả lời thử nghiệm, có đánh dấu để test thấy đúng phần ngữ cảnh đã gửi
        last = text.rsplit("\n\n", 1)[-1].strip().splitlines()[-1] if text.strip() else ""
        return "Trả lời thử nghiệm cho: " + last[:80] + ". " + " ".join(f"ý{i}" for i in range(1, 9))
    if "=== BẢN NHÁP (JSON) ===" in text or "=== BẢN NHÁP ===" in text:
        return text.rsplit("===", 1)[1].strip()
    if BATCH_MARKER in text:
        return json.dumps(
            [{"id": int(k) if k.isdigit() else k, "output": "[VI] " + mark + v} for k, v in sources_of_batch(text).items()],
            ensure_ascii=False,
        )
    if SINGLE_MARKER in text:
        return "[VI] " + mark + source_of_single(text)
    if TERMS and "Output ONLY a valid JSON array of objects" in text:  # lượt 0 rút thuật ngữ
        chunk = text.rsplit("Text:\n```\n", 1)[-1].lower()
        return json.dumps([{"src": t, "tgt": f"{t}-{tag}" if tag else f"vi {t}"} for t in TERMS if t.lower() in chunk], ensure_ascii=False)
    if "Phần đầu tài liệu:" in text:
        return json.dumps({"domain": "thử nghiệm", "summary": "Tài liệu thử nghiệm."}, ensure_ascii=False)
    if "Bảng cần soát (JSON):" in text:
        entries = parse_json_array(text.split("Bảng cần soát (JSON):", 1)[1]) or []
        return json.dumps([{**e, "action": "keep"} for e in entries if isinstance(e, dict)], ensure_ascii=False)
    return "[]"


FAIL401_ALL = False  # --fail401: mọi request đều báo 401 có chứa key
FAIL401_AFTER: int | None = None  # --fail401-after N
DELAY = 0.0  # --delay S
NO_COST = False  # --no-cost
SERVED = 0
SERVED_LOCK = threading.Lock()
LOG_PATH: str | None = None  # --log: ghi mỗi request nhận được (JSON một dòng) để test xem nội dung


def sse(handler, req: dict, text: str, content: str) -> None:
    """Trả lời dạng stream (text/event-stream). "[SLOW]" trong request làm mỗi chunk chậm 0,3 s; "[CUT]" ngắt kết nối giữa chừng."""
    handler.send_response(200)
    handler.send_header("Content-Type", "text/event-stream")
    handler.send_header("Transfer-Encoding", "chunked")
    handler.end_headers()
    words = content.split(" ")
    delay = 0.3 if "[SLOW]" in text else 0.0

    def send(obj):
        data = ("data: " + json.dumps(obj, ensure_ascii=False) + "\n\n").encode("utf-8")
        handler.wfile.write(f"{len(data):X}\r\n".encode() + data + b"\r\n")
        handler.wfile.flush()

    base = {"id": "chatcmpl-stub", "object": "chat.completion.chunk", "created": int(time.time()), "model": "stub"}
    try:
        for i, w in enumerate(words):
            send({**base, "choices": [{"index": 0, "delta": {"content": w + (" " if i < len(words) - 1 else "")}, "finish_reason": None}]})
            if "[CUT]" in text and i == 2:
                handler.wfile.flush()
                handler.connection.shutdown(
                    socket.SHUT_RDWR
                )  # ngắt hẳn kết nối (đóng đơn thuần không đủ vì còn tham chiếu từ rfile, wfile)
                return
            if delay:
                time.sleep(delay)
        send({**base, "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]})
        if (req.get("stream_options") or {}).get("include_usage"):
            send(
                {
                    **base,
                    "choices": [],
                    "usage": {
                        "prompt_tokens": len(text) // 4,
                        "completion_tokens": len(content) // 4,
                        "total_tokens": (len(text) + len(content)) // 4,
                        "cost": 0.0001,
                    },
                }
            )
        done = b"data: [DONE]\n\n"
        handler.wfile.write(f"{len(done):X}\r\n".encode() + done + b"\r\n0\r\n\r\n")
        handler.wfile.flush()
    except (BrokenPipeError, ConnectionResetError):
        if LOG_PATH:
            with open(LOG_PATH, "a", encoding="utf-8") as f:
                f.write(json.dumps({"event": "client-disconnected"}) + "\n")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    def do_POST(self):
        req = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))))
        text = "\n\n".join(str(m.get("content", "")) for m in req.get("messages", []))
        if LOG_PATH:
            with open(LOG_PATH, "a", encoding="utf-8") as f:
                f.write(
                    json.dumps({"event": "request", "auth": self.headers.get("Authorization", ""), "body": req}, ensure_ascii=False) + "\n"
                )
        global SERVED
        with SERVED_LOCK:
            SERVED += 1
            late = FAIL401_AFTER is not None and SERVED > FAIL401_AFTER
        if DELAY:
            time.sleep(DELAY)
        if FAIL401_ALL or late or "[FAIL401]" in text:  # lỗi xác thực có chứa key, như nhà cung cấp thật hay làm
            key = self.headers.get("Authorization", "").replace("Bearer ", "")
            body = json.dumps(
                {
                    "error": {
                        "message": f"Incorrect API key provided: {key}. You can find your API key at https://example.test/keys.",
                        "type": "invalid_request_error",
                        "code": "invalid_api_key",
                    }
                }
            ).encode()
            self.send_response(401)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        content = answer(text)
        if req.get("stream"):
            sse(self, req, text, content)
            return
        usage = {"prompt_tokens": len(text) // 4, "completion_tokens": len(content) // 4, "total_tokens": (len(text) + len(content)) // 4}
        if not NO_COST:
            usage["cost"] = (len(text) * 0.28 + len(content) * 0.42) / 4e6  # giá giả theo token, để test offline đi qua nhánh có tiền
        body = json.dumps(
            {
                "id": "chatcmpl-stub",
                "object": "chat.completion",
                "created": int(time.time()),
                "model": "stub",
                "choices": [{"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}],
                "usage": usage,
            }
        ).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=9911)
    ap.add_argument("--fail401", action="store_true", help="mọi request trả 401 kèm key (để test che key)")
    ap.add_argument("--log", help="ghi mỗi request nhận được vào file này (JSONL)")
    ap.add_argument("--tag-file", help="file chứa mã của lần chạy hiện tại, đọc lại ở mỗi request")
    ap.add_argument("--no-cost", action="store_true", help="không báo giá trong usage")
    ap.add_argument("--delay", type=float, default=0.0, help="chờ ngần này giây trước khi trả lời mỗi request")
    ap.add_argument("--fail401-after", type=int, help="trả 401 cho mọi request sau N request đầu")
    ap.add_argument("--terms", help="các thuật ngữ cách nhau dấu phẩy mà lượt 0 rút ra khi chúng có trong khối chữ")
    args = ap.parse_args()
    TAG_FILE = args.tag_file
    TERMS = [t.strip() for t in (args.terms or "").split(",") if t.strip()]
    LOG_PATH = args.log
    FAIL401_ALL = args.fail401
    FAIL401_AFTER = args.fail401_after
    DELAY = args.delay
    NO_COST = args.no_cost
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"stub LLM tại http://127.0.0.1:{server.server_address[1]}/v1", flush=True)
    server.serve_forever()
