"""Chạy mọi đường lệnh của lõi đóng gói trong môi trường sạch; tests/bundled-core-check.sh gọi file này, không chạy riêng.

  python3 tests/bundled-core-paths.py <thư mục core> <thư mục làm việc> <base URL của LLM giả> [--trace <thư mục ghi module>]

Môi trường của lõi chỉ có PATH tối thiểu, HOME rỗng (không cache nào), key giả và proxy trỏ vào cổng đóng: mọi kết nối ra
ngoài ngoài LLM giả cục bộ đều hỏng, nên một đường cần tải gì đó sẽ lỗi ở đây thay vì ở máy người dùng.
Chỉ dùng thư viện chuẩn, để chạy được bằng python của chính lõi.

Ở chế độ --trace, lõi được gọi qua một bản sao của lệnh khởi chạy có thêm tests/bundled-trace trước PYTHONPATH (lệnh khởi
chạy thật tự đặt PYTHONPATH), nên các biến môi trường vẫn đến từ đúng lệnh khởi chạy của lõi.
"""
from __future__ import annotations

import json
import os
import queue
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FAILURES: list[str] = []


def report(ok: bool, what: str, started: float, detail: str = "") -> None:
    print(f"  {'ok  ' if ok else 'LỖI'} {what} ({time.monotonic() - started:.0f}s){' ' + detail if detail else ''}", flush=True)
    if not ok:
        FAILURES.append(what)


def run_bounded(cmd: list[str], env: dict, timeout: int, cwd: Path, log: Path | None = None) -> tuple[int, str]:
    """Chạy một lệnh trong process group riêng; hết giờ thì giết cả nhóm (gồm tiến trình con của pdf2zh_next và BabelDOC).

    Trả về mã thoát và stdout (hoặc rỗng khi ghi vào `log`); hết giờ là mã -9 kèm lời báo, để các đường sau vẫn chạy."""
    out = open(log, "w", encoding="utf-8") if log else subprocess.PIPE
    try:
        proc = subprocess.Popen(cmd, env=env, cwd=cwd, stdout=out, stderr=subprocess.STDOUT if log else subprocess.DEVNULL,
                                text=True, start_new_session=True)
        try:
            stdout, _ = proc.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()
            return -9, f"hết giờ sau {timeout}s"
        return proc.returncode, stdout or ""
    finally:
        if log:
            out.close()


def trace_launcher(core: Path, work: Path, trace_dir: Path) -> Path:
    """Bản sao lệnh khởi chạy: `here` trỏ thẳng vào core, và tests/bundled-trace đứng trước PYTHONPATH."""
    lines = []
    for line in (core / "bin" / "pdf-translate").read_text(encoding="utf-8").splitlines():
        if line.startswith("here="):
            line = f"here='{core}'"
        lines.append(line)
        if line.startswith("export PYTHONPATH="):
            lines.append(f"export PYTHONPATH='{ROOT / 'tests' / 'bundled-trace'}':\"$PYTHONPATH\"")
            lines.append(f"export IMPORT_TRACE_OUT='{trace_dir}'")
    path = work / "pdf-translate-trace"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    path.chmod(0o755)
    return path


def main() -> None:
    core, work, base = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), sys.argv[3]
    trace_dir = Path(sys.argv[sys.argv.index("--trace") + 1]).resolve() if "--trace" in sys.argv else None
    home = work / "home"
    home.mkdir(parents=True, exist_ok=True)
    closed = "http://127.0.0.1:9"
    env = {"PATH": "/usr/bin:/bin", "HOME": str(home), "OPENAI_API_KEY": "stub", "HF_HUB_OFFLINE": "1", "NO_PROXY": "127.0.0.1,localhost",
           "HTTPS_PROXY": closed, "HTTP_PROXY": closed, "ALL_PROXY": closed, "https_proxy": closed, "http_proxy": closed, "all_proxy": closed}
    cli = [str(trace_launcher(core, work, trace_dir))] if trace_dir else [str(core / "bin" / "pdf-translate")]
    llm = ["--model", "openai/stub", "--api-base", base]

    def run(args: list[str], log: str, timeout: int = 600) -> int:
        return run_bounded([*cli, *args], env, timeout, work, work / log)[0]

    print(f"== lõi {core}{' (ghi module)' if trace_dir else ''}", flush=True)
    t = time.monotonic()
    rc, out = run_bounded([*cli, "translate", "--help"], env, 120, work)
    report(rc == 0 and "--progress-json" in out, "translate --help nhắc --progress-json", t, f"rc={rc}")

    translated: dict[str, Path] = {}
    for name, pdf, extra in [("text", "samples/bert/bert.pdf", ["--pages", "1"]),
                             ("scan", "samples/scan/attention-scanned.pdf", ["--pages", "1", "--ocr", "force"]),
                             ("slides", "samples/slides/dark-deck.pdf", ["--pages", "1-2"])]:
        t, out = time.monotonic(), work / f"translate-{name}"
        rc = run(["translate", str(ROOT / pdf), "--out", str(out), *llm, *extra], f"translate-{name}.log")
        try:
            result = json.loads((out / "result.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            result = {}
        ok = rc == 0 and result.get("status") == "ok" and (result.get("paragraph_count") or 0) > 0
        report(ok, f"translate {name}", t, f"rc={rc} status={result.get('status')} paragraphs={result.get('paragraph_count')}")
        translated[name] = out

    t = time.monotonic()
    glossary = work / "glossary" / "bert.glossary.csv"
    rc = run(["glossary", str(ROOT / "samples/bert/bert.pdf"), "--out", str(glossary), "--pages", "1", *llm], "glossary.log")
    report(rc == 0 and glossary.is_file() and glossary.stat().st_size > 0, "glossary", t, f"rc={rc}")

    t = time.monotonic()
    one_page = work / "scan-page1.pdf"
    split_rc, _ = run_bounded([str(core / "python" / "bin" / "python3"), "-c",
                               "import pikepdf, sys; src = pikepdf.open(sys.argv[1]); dst = pikepdf.new(); dst.pages.append(src.pages[0]); dst.save(sys.argv[2])",
                               str(ROOT / "samples/scan/attention-scanned.pdf"), str(one_page)],
                              {**env, "PYTHONPATH": str(core / "site-packages"), "PYTHONDONTWRITEBYTECODE": "1"}, 120, work, work / "split.log")
    ocr_out = work / "scan-page1.ocr.pdf"
    rc = run(["ocr", str(one_page), str(ocr_out)], "ocr.log") if split_rc == 0 else -1
    report(rc == 0 and ocr_out.is_file(), "ocr", t, f"rc={rc}{' tách trang lỗi, xem split.log' if split_rc else ''}")

    t = time.monotonic()
    text_out = translated["text"]
    paragraphs = json.loads((text_out / "paragraphs.json").read_text(encoding="utf-8"))["paragraphs"] if (text_out / "paragraphs.json").is_file() else []
    if paragraphs:
        first = paragraphs[0]
        notes = text_out / "notes.json"
        notes.write_text(json.dumps({"version": 2, "highlights": [
            {"id": "h1", "color": "yellow", "paragraph_id": first["id"], "side": "src", "page": first["page"], "rects": [first["src_box"]],
             "text": first["src_text"][:20], "offset": 0, "note": "ghi chú thử"}]}, ensure_ascii=False), encoding="utf-8")
        annotated = work / "annotated.pdf"
        rc = run(["annotate", str(ROOT / "samples/bert/bert.pdf"), "--notes", str(notes), "--side", "src", "--out", str(annotated)], "annotate.log")
        report(rc == 0 and annotated.is_file(), "annotate", t, f"rc={rc}")
    else:
        report(False, "annotate", t, "không có paragraphs.json của translate text")

    t = time.monotonic()
    ok, detail = assist(cli, env, base, text_out, paragraphs[0] if paragraphs else None, work)
    report(ok, "assist explain và chat", t, detail)

    t = time.monotonic()
    env_file = work / "check.env"
    env_file.write_text(f"OPENAI_API_KEY=stub\nPDF_TRANSLATE_MODEL=openai/stub\nPDF_TRANSLATE_API_BASE={base}\n", encoding="utf-8")
    rc, out = run_bounded([*cli, "check", "--env-file", str(env_file)], env, 120, work)
    try:
        line = json.loads(out.strip().splitlines()[-1])
    except (IndexError, ValueError):
        line = {}
    report(rc == 0 and line.get("ok") is True, "check", t, f"rc={rc} {out.strip()[-200:]}")

    if FAILURES:
        print(f"== {len(FAILURES)} đường lỗi: {', '.join(FAILURES)}; xem log trong {work}")
        sys.exit(1)
    print("== mọi đường đạt")


def assist(cli: list[str], env: dict, base: str, out_dir: Path, paragraph: dict | None, work: Path) -> tuple[bool, str]:
    """Một câu Explain và một câu chat qua `assist --stdio`; mỗi câu phải có delta rồi done. Đóng stdin thì tiến trình phải thoát."""
    if paragraph is None:
        return False, "không có đoạn để hỏi"
    log = open(work / "assist.log", "w", encoding="utf-8")
    proc = subprocess.Popen([*cli, "assist", "--stdio", "--env-file", os.devnull, "--api-base", base], env=env, cwd=work,
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, text=True, bufsize=1, start_new_session=True)
    events: queue.Queue = queue.Queue()
    threading.Thread(target=lambda: [events.put(line) for line in proc.stdout], daemon=True).start()

    def wait(pred, timeout: float = 60.0) -> list[dict]:
        seen, end = [], time.monotonic() + timeout
        while time.monotonic() < end:
            try:
                ev = json.loads(events.get(timeout=0.5))
            except queue.Empty:
                continue
            except ValueError:
                continue
            seen.append(ev)
            if pred(ev):
                return seen
        raise TimeoutError(f"hết giờ, đã nhận {seen[-3:]}")

    try:
        wait(lambda e: e.get("type") == "ready")
        common = {"type": "ask", "model": "openai/stub", "out_dir": str(out_dir), "paragraph_id": paragraph["id"], "side": "src"}
        proc.stdin.write(json.dumps({"id": "e1", "mode": "explain", "selection": paragraph["src_text"][:30], "messages": [], **common}) + "\n")
        proc.stdin.flush()
        explain = wait(lambda e: e.get("id") == "e1" and e.get("type") in ("done", "error"))
        proc.stdin.write(json.dumps({"id": "c1", "mode": "chat", "messages": [{"role": "user", "content": "Đoạn này nói gì?"}], **common}) + "\n")
        proc.stdin.flush()
        chat = wait(lambda e: e.get("id") == "c1" and e.get("type") in ("done", "error"))
        proc.stdin.close()
        proc.wait(timeout=15)
    except Exception as e:  # noqa: BLE001  lỗi nào cũng là đường assist hỏng, không làm dừng cả bài kiểm
        return False, f"{type(e).__name__}: {str(e)[:300]}"
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()
        log.close()
    good = all(any(e.get("type") == "delta" for e in evs) and evs[-1].get("type") == "done" for evs in (explain, chat))
    return good and proc.returncode == 0, f"rc={proc.returncode} explain={explain[-1].get('type')} chat={chat[-1].get('type')}"


if __name__ == "__main__":
    main()
