"""Reading assistant: `twinlex assist --stdio`, a long-running process that receives questions and streams Vietnamese answers.

JSONL contract (one JSON per line):
  stdin:  {"id", "type": "ask", "mode": "explain|chat", "model", "out_dir", "selection", "paragraph_id", "side": "src|dst",
           "messages": [{"role", "content"}]}
          {"id", "type": "cancel"}
  stdout: {"type": "ready", "version"}
          {"type": "error", "message"}   (an error not tied to a question: broken line, no id)
          {"id", "event": <AG-UI event>}   one event of the question `id`, built with `ag-ui-protocol` (camelCase keys)
A question is one AG-UI run: RUN_STARTED (threadId = hash of out_dir, runId = id), TEXT_MESSAGE_START, TEXT_MESSAGE_CONTENT
(`delta`)..., TEXT_MESSAGE_END, then RUN_FINISHED (`result.usage`: prompt_tokens, completion_tokens, cost_usd) or RUN_ERROR (`message`,
`code`). Only RUN_FINISHED and RUN_ERROR end a question. RUN_ERROR codes: `cancelled` (stopped after `cancel`), `bad_request`, `busy`,
`timeout`, `llm`, `internal`; the app adds `interrupted` when the process stops under a question.
Human-readable logs go to stderr. The process exits when stdin closes or when writing stdout raises BrokenPipe, so it is not
orphaned when the app dies.

Text taken from the document (paragraph, selection, summary, terms) is wrapped in delimiters carrying a random code, and the prompt
states clearly that it is data, not instructions.
"""

import asyncio
import csv
import hashlib
import json
import os
import secrets
import signal
import sys
import threading
from pathlib import Path

from ag_ui.core import (
    BaseEvent,
    RunErrorEvent,
    RunFinishedEvent,
    RunStartedEvent,
    TextMessageContentEvent,
    TextMessageEndEvent,
    TextMessageStartEvent,
)

from . import __version__, parmap, resource_path
from .cjk import strip_cjk_spaces
from .config import DEFAULT_MODEL, ensure_provider_key, load_env_file, redact
from .contracts.assist_request import AskRequest, ChatMessage
from .contracts_io import field_valid, valid
from .llm import LLM, LLMError
from .source_lang import DEFAULT as DEFAULT_SOURCE, NAMES as SOURCE_NAMES

MAX_LINE = 4 * 1024 * 1024
MAX_SELECTION = 4000
MAX_PARAGRAPH = 6000
MAX_MESSAGES = 20
MAX_MESSAGE_CHARS = 8000
MAX_CONCURRENT = 8
MAX_GLOSSARY_TERMS = 30
REQUEST_TIMEOUT = 300.0

# RUN_ERROR codes (`interrupted` is only written by the app, when the process stops under a question)
CANCELLED = "cancelled"
BAD_REQUEST = "bad_request"
BUSY = "busy"
TIMEOUT = "timeout"
LLM_FAILED = "llm"
INTERNAL = "internal"


class BadRequest(ValueError):
    pass


def run_line(rid: str, event: BaseEvent) -> dict:
    """The stdout envelope of one AG-UI event of the question `rid` (keys serialized the way the package does: camelCase, absent
    optional fields left out)."""
    return {"id": rid, "event": event.model_dump(mode="json", by_alias=True)}


def run_error(rid: str, message: str, code: str) -> dict:
    return run_line(rid, RunErrorEvent(message=message, code=code))


def thread_id_of(out_dir: object) -> str:
    """AG-UI threadId of a question: a short hash of its translation directory (the conversation is per document), never the path
    itself."""
    raw = out_dir if isinstance(out_dir, str) else ""
    return hashlib.sha256(raw.encode("utf-8", "surrogatepass")).hexdigest()[:16]


def fence(text: str, nonce: str) -> str:
    """Wrap `text` in delimiters carrying the code `nonce`. Text in the document cannot guess the code, so it cannot close the
    delimiter."""
    text = text.replace("<<<", "‹‹‹").replace(">>>", "›››")  # do not let document text fake a delimiter
    return f"<<<DU_LIEU:{nonce}>>>\n{text}\n<<<HET_DU_LIEU:{nonce}>>>"


def clip(text: str, limit: int) -> str:
    text = text.strip()
    return text if len(text) <= limit else text[:limit].rstrip() + " […]"


JA_NOTE = "\n\nBản gốc là tiếng Nhật: tên người viết theo romaji; khi nhắc một thuật ngữ tiếng Nhật thì kèm chữ gốc trong ngoặc ở lần đầu."


def source_lang_of(out_dir: Path) -> str:
    """Source language of the translation in `out_dir` (`result.json`; a missing file or key means English)."""
    try:
        lang = json.loads((out_dir / "result.json").read_text(encoding="utf-8")).get("source_lang")
    except (OSError, ValueError, AttributeError):
        return DEFAULT_SOURCE
    return lang if lang in SOURCE_NAMES else DEFAULT_SOURCE


def glossary_terms(out_dir: Path, text: str) -> tuple[list[tuple[str, str]], dict]:
    """(glossary terms that appear in `text`, the pass-0 report). A missing file just drops that part, without an error."""
    try:
        result = json.loads((out_dir / "result.json").read_text(encoding="utf-8"))
        csv_path = Path(result["glossary"])
    except (OSError, ValueError, KeyError, TypeError):
        return [], {}
    terms: list[tuple[str, str]] = []
    lowered = strip_cjk_spaces(text).lower()  # Japanese text selected in pdf.js may still have spaces at line breaks
    try:
        with open(csv_path, encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                src, tgt = (row.get("source") or "").strip(), (row.get("target") or "").strip()
                if src and tgt and strip_cjk_spaces(src).lower() in lowered:
                    terms.append((src, tgt))
    except OSError:
        pass
    try:
        report = json.loads(csv_path.with_suffix(".report.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        report = {}
    return sorted(set(terms))[:MAX_GLOSSARY_TERMS], report if isinstance(report, dict) else {}


_MAP_CACHE: dict[str, tuple[tuple[int, int], dict | None]] = {}


def cached_map(out_dir: Path) -> dict | None:
    """`parmap.read_map` memoized by (mtime, size): repeated questions about the same document do not re-read a large file every
    time."""
    path = out_dir / parmap.FILE_NAME
    try:
        st = path.stat()
    except OSError:
        return None
    stamp = (st.st_mtime_ns, st.st_size)
    hit = _MAP_CACHE.get(str(path))
    if hit and hit[0] == stamp:
        return hit[1]
    data = parmap.read_map(out_dir)
    if len(_MAP_CACHE) > 8:
        _MAP_CACHE.clear()
    _MAP_CACHE[str(path)] = (stamp, data)
    return data


def build_context(out_dir: Path, paragraph_id: str | None, selection: str, nonce: str) -> str:
    """Context block sent with the question: document name, summary and field, source paragraph and its translation, terms in the
    paragraph. The full text is never sent."""
    data = cached_map(out_dir)
    paragraph = next((p for p in (data or {}).get("paragraphs", []) if p.get("id") == paragraph_id), None) if paragraph_id else None
    text_for_terms = " ".join(
        filter(None, [selection, paragraph and paragraph.get("src_text", ""), paragraph and paragraph.get("dst_text", "")])
    )
    terms, report = glossary_terms(out_dir, text_for_terms)
    parts = []
    name = (data or {}).get("source_pdf")
    if name:
        parts.append(f"Tên tài liệu:\n{fence(str(name), nonce)}")
    if report.get("domain") or report.get("summary"):
        parts.append(
            "Ngành và tóm tắt tài liệu:\n"
            f"{fence(clip(' — '.join(filter(None, [str(report.get('domain') or ''), str(report.get('summary') or '')])), 1500), nonce)}"
        )
    if paragraph:
        parts.append(
            f"Đoạn đang xem, bản gốc {SOURCE_NAMES[source_lang_of(out_dir)]}:\n"
            f"{fence(clip(str(paragraph.get('src_text', '')), MAX_PARAGRAPH), nonce)}"
        )
        parts.append(f"Đoạn đang xem, bản dịch tiếng Việt:\n{fence(clip(str(paragraph.get('dst_text', '')), MAX_PARAGRAPH), nonce)}")
    if terms:
        parts.append("Thuật ngữ trong đoạn (gốc → dịch):\n" + fence("\n".join(f"{s} → {t}" for s, t in terms), nonce))
    return "\n\n".join(parts)


def build_messages(req: dict) -> list[dict]:
    """Build the message list sent to the LLM from a validated request. Raises BadRequest when the request is invalid.

    Each key is checked against the type in `AskRequest` (the whole line is not validated with the model): unknown keys are
    ignored, missing keys get defaults, and every error has its own message."""
    mode = req.get("mode")
    if not field_valid(AskRequest, "mode", mode):
        raise BadRequest("mode phải là explain hoặc chat")
    out_dir = req.get("out_dir")
    if not field_valid(AskRequest, "out_dir", out_dir) or not out_dir or not Path(out_dir).is_dir():
        raise BadRequest("thư mục bản dịch không tồn tại")
    selection = req.get("selection") or ""
    if not field_valid(AskRequest, "selection", selection):
        raise BadRequest("selection phải là chuỗi")
    paragraph_id = req.get("paragraph_id")
    if not field_valid(AskRequest, "paragraph_id", paragraph_id):
        raise BadRequest("paragraph_id phải là chuỗi")
    history = req.get("messages") or []
    if not isinstance(history, list) or len(history) > 200:
        raise BadRequest("messages không hợp lệ")
    clean: list[dict] = []
    for m in history:
        if not valid(ChatMessage, m):
            raise BadRequest("mỗi message cần role user hoặc assistant và content là chuỗi")
        if m["content"].strip():
            clean.append({"role": m["role"], "content": m["content"][:MAX_MESSAGE_CHARS]})
    clean = clean[-MAX_MESSAGES:]
    nonce = secrets.token_hex(6)
    lang = source_lang_of(Path(out_dir))
    system = resource_path("prompts", f"{mode}-vi.txt").read_text(encoding="utf-8").strip().replace("{source_name}", SOURCE_NAMES[lang])
    if lang == "ja":
        system += JA_NOTE
    context = build_context(Path(out_dir), paragraph_id, selection, nonce)
    if selection.strip():
        context += (
            f"\n\nPhần người đọc đang chọn ({'bản gốc' if req.get('side') == 'src' else 'bản dịch'}):\n"
            f"{fence(clip(selection, MAX_SELECTION), nonce)}"
        )
    system = f"{system}\n\nNgữ cảnh (dấu phân cách có mã {nonce}):\n\n{context.strip()}"
    if mode == "explain":
        if not selection.strip():
            raise BadRequest("Explain cần selection")
        return [{"role": "system", "content": system}, {"role": "user", "content": "Giải thích phần tôi đang chọn."}]
    if not clean or clean[-1]["role"] != "user":
        raise BadRequest("chat cần message cuối của người dùng")
    return [{"role": "system", "content": system}, *clean]


class Assistant:
    def __init__(self, emit, env_file: Path | None = None, api_base: str | None = None):
        self.emit = emit
        self.api_base = api_base
        if env_file is not None:
            load_env_file(env_file)
        self.llms: dict[str, LLM] = {}
        self.tasks: dict[str, asyncio.Task] = {}

    def llm_for(self, model: str) -> LLM:
        api_base = self.api_base or os.environ.get("TWINLEX_API_BASE") or None
        if not api_base:
            ensure_provider_key(model)  # a missing key is reported per request, the process stays alive
        if model not in self.llms:
            self.llms[model] = LLM(model, qps=float(os.environ.get("TWINLEX_QPS", "8")), api_base=api_base)
        return self.llms[model]

    async def run_ask(self, req: dict) -> None:
        rid = req["id"]
        thread_id = thread_id_of(req.get("out_dir"))
        message_id = f"{rid}.answer"
        text_open = False

        async def open_text() -> None:
            nonlocal text_open
            if not text_open:
                text_open = True
                await self.emit(run_line(rid, TextMessageStartEvent(message_id=message_id, role="assistant")))

        async def end(event: BaseEvent) -> None:
            """Close the answer message (if it was opened), then send the run's final event."""
            nonlocal text_open
            if text_open:
                text_open = False
                await self.emit(run_line(rid, TextMessageEndEvent(message_id=message_id)))
            await self.emit(run_line(rid, event))

        try:
            await self.emit(run_line(rid, RunStartedEvent(thread_id=thread_id, run_id=rid)))
            # the request's model, then TWINLEX_MODEL from the env file, then the default model: same order as the translation pass
            model = req.get("model") or os.environ.get("TWINLEX_MODEL") or DEFAULT_MODEL
            if not isinstance(model, str) or not model.strip() or len(model) > 200:
                raise BadRequest("model không hợp lệ")
            messages = await asyncio.to_thread(build_messages, req)  # read the paragraph map (can be tens of MB) off the event loop
            llm = self.llm_for(model.strip())
            usage = None
            async with asyncio.timeout(REQUEST_TIMEOUT):
                async for part in llm.astream(messages):
                    if "delta" in part:
                        await open_text()
                        await self.emit(run_line(rid, TextMessageContentEvent(message_id=message_id, delta=part["delta"])))
                    else:
                        usage = part["usage"]
            await open_text()  # an empty answer is still one (empty) assistant message
            await end(RunFinishedEvent(thread_id=thread_id, run_id=rid, result={"usage": usage}))
        except asyncio.CancelledError:
            await end(RunErrorEvent(message="Đã dừng theo yêu cầu", code=CANCELLED))
            raise
        except TimeoutError:
            await end(RunErrorEvent(message="Hết thời gian chờ câu trả lời", code=TIMEOUT))
        except BadRequest as e:
            await end(RunErrorEvent(message=redact(str(e)), code=BAD_REQUEST))
        except (LLMError, RuntimeError) as e:
            await end(RunErrorEvent(message=redact(str(e)), code=LLM_FAILED))
        except Exception as e:  # noqa: BLE001 - one broken request must not kill the process
            await end(RunErrorEvent(message=redact(f"{type(e).__name__}: {e}"), code=INTERNAL))
        finally:
            self.tasks.pop(rid, None)

    async def handle_line(self, line: str) -> None:
        try:
            req = json.loads(line)
        except ValueError:
            await self.emit({"type": "error", "message": "Dòng request không phải JSON"})
            return
        if not isinstance(req, dict):
            await self.emit({"type": "error", "message": "Request phải là một đối tượng JSON"})
            return
        rid = req.get("id")
        if not field_valid(AskRequest, "id", rid) or not isinstance(rid, str):  # string of 1-100 characters, same rule for ask and cancel
            await self.emit({"type": "error", "message": "Request thiếu id"})
            return
        kind = req.get("type")
        if kind == "cancel":
            task = self.tasks.get(rid)
            if task:
                task.cancel()
            return
        if kind != "ask":
            await self.emit(run_error(rid, "type phải là ask hoặc cancel", BAD_REQUEST))
            return
        if rid in self.tasks:
            await self.emit(run_error(rid, "id đang được dùng", BUSY))
            return
        if len(self.tasks) >= MAX_CONCURRENT:
            await self.emit(run_error(rid, "Quá nhiều câu hỏi đang chạy cùng lúc", BUSY))
            return
        self.tasks[rid] = asyncio.create_task(self.run_ask(req))

    async def shutdown(self) -> None:
        tasks = list(self.tasks.values())
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


TOO_LONG = object()  # request line longer than MAX_LINE


def read_stdin_lines(loop: asyncio.AbstractEventLoop, lines: asyncio.Queue) -> None:
    """Read stdin line by line in a separate thread and push the lines into `lines`; at end of stdin push b"". A line longer than
    MAX_LINE is discarded up to its end and reported as TOO_LONG.

    asyncio pipes are not used because the Windows event loop cannot read the anonymous pipe the app connects to stdin. Reading
    uses os.read rather than sys.stdin.buffer: this thread is still blocked reading when the process exits, and if it holds the
    stdin buffer lock then Python aborts the process (SIGABRT) during cleanup."""
    put = lambda item: loop.call_soon_threadsafe(lines.put_nowait, item)  # noqa: E731
    buf, skipping = bytearray(), False
    try:
        while chunk := os.read(sys.stdin.fileno(), 1 << 16):
            buf += chunk
            while (end := buf.find(b"\n")) >= 0:
                line = bytes(buf[: end + 1])
                del buf[: end + 1]
                if skipping:
                    skipping = False
                else:
                    put(line)
            if len(buf) > MAX_LINE:
                if not skipping:
                    put(TOO_LONG)
                buf.clear()
                skipping = True
        if buf and not skipping:
            put(bytes(buf))
    except (OSError, ValueError):  # a broken stdin counts as end of stdin: the process exits instead of hanging
        pass
    finally:
        put(b"")


async def serve(args) -> int:
    from .cli import isolate_stdout

    out = isolate_stdout()
    stop = asyncio.Event()
    write_lock = asyncio.Lock()

    async def emit(event: dict) -> None:
        line = redact(
            json.dumps(event, ensure_ascii=False), patterns=False
        )  # error messages are already fully redacted where they are created; a valid answer must not have `sk-...` turned into `***`
        async with write_lock:
            try:
                out.write(line + "\n")
                out.flush()
            except (BrokenPipeError, ValueError):  # the app died or closed stdout: exit, do not leave an orphan process
                stop.set()

    loop = asyncio.get_running_loop()
    if sys.platform != "win32":  # Windows: no such signals for the event loop; the app stops the core by ending the whole process tree
        for sig in (signal.SIGTERM, signal.SIGINT):
            loop.add_signal_handler(sig, stop.set)
    lines: asyncio.Queue = asyncio.Queue()
    threading.Thread(target=read_stdin_lines, args=(loop, lines), daemon=True).start()
    assistant = Assistant(emit, args.env_file, args.api_base)
    await asyncio.to_thread(__import__, "litellm")  # preload (about 2 seconds) so the first question does not wait
    await emit({"type": "ready", "version": __version__})
    try:
        while not stop.is_set():
            read = asyncio.ensure_future(lines.get())
            waiter = asyncio.ensure_future(stop.wait())
            done, _ = await asyncio.wait({read, waiter}, return_when=asyncio.FIRST_COMPLETED)
            waiter.cancel()
            if read not in done:
                read.cancel()
                break
            raw = read.result()
            if raw is TOO_LONG:
                await emit({"type": "error", "message": "Request quá lớn"})
                continue
            if not raw:  # EOF: the app closed stdin
                break
            line = raw.decode("utf-8", errors="replace").strip()
            if line:
                await assistant.handle_line(line)
    finally:
        await assistant.shutdown()
    return 0


def run(args) -> int:
    return asyncio.run(serve(args))
