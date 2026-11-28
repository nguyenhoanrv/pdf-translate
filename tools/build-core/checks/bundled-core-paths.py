"""Chạy mọi đường lệnh của lõi đóng gói trong môi trường sạch; tools/build-core/checks/bundled-core-check.py gọi file này, không chạy riêng.

  <python của lõi> -I -B tools/build-core/checks/bundled-core-paths.py <core> <thư mục làm việc> <base URL của LLM giả> --samples <thư mục>
      [--trace <thư mục ghi module>]

`--samples` chứa text.pdf (PDF có chữ), scan.pdf (PDF scan) và slides.pdf (slide chỉ có ảnh).
Môi trường của lõi chỉ có PATH tối thiểu, thư mục người dùng rỗng (không cache nào), key giả và proxy trỏ vào cổng đóng: mọi kết
nối ra ngoài ngoài LLM giả cục bộ đều hỏng, nên một đường cần tải gì đó sẽ lỗi ở đây thay vì ở máy người dùng.
Chỉ dùng thư viện chuẩn, để chạy được bằng python của chính lõi, trên macOS và Windows.

Ở chế độ --trace, lõi được gọi qua bundled-trace-launch.py (cùng thư mục): nó chạy chính `launch.py` của lõi, chỉ thêm bundled-trace/
trước PYTHONPATH, nên các biến môi trường vẫn đến từ đúng lệnh khởi chạy của lõi.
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

HERE = Path(__file__).resolve().parent  # bundled-trace-launch.py sits next to this file
FAILURES: list[str] = []
WINDOWS = sys.platform == "win32"


def core_python(core: Path) -> Path:
    """Python di động của lõi (python-build-standalone: `bin/python3` trên macOS, `python.exe` ở gốc trên Windows)."""
    return core / "python" / ("python.exe" if WINDOWS else "bin/python3")


def core_command(core: Path, trace: bool) -> list[str]:
    """Lệnh chạy lõi, giống hệt cách app gọi: `python -B -s core/launch.py`; chế độ ghi module chen bundled-trace-launch.py."""
    head = [str(core_python(core)), "-B", "-s"]
    if trace:
        return [*head, str(HERE / "bundled-trace-launch.py"), str(core / "launch.py")]
    return [*head, str(core / "launch.py")]


def clean_env(work: Path) -> dict:
    """Môi trường sạch: PATH tối thiểu, thư mục người dùng và thư mục tạm rỗng trong `work`, proxy trỏ vào cổng đóng."""
    home, tmp = work / "home", work / "tmp"
    for d in (home, tmp, home / "AppData" / "Roaming", home / "AppData" / "Local"):
        d.mkdir(parents=True, exist_ok=True)
    closed = "http://127.0.0.1:9"
    env = {"HOME": str(home), "OPENAI_API_KEY": "stub", "HF_HUB_OFFLINE": "1", "NO_PROXY": "127.0.0.1,localhost",
           "HTTPS_PROXY": closed, "HTTP_PROXY": closed, "ALL_PROXY": closed, "https_proxy": closed, "http_proxy": closed, "all_proxy": closed}
    if WINDOWS:
        # Thiếu SystemRoot thì Python trên Windows không khởi tạo được socket và mã hoá ngẫu nhiên; các biến còn lại là của hệ điều hành,
        # không trỏ vào công cụ nào của máy build.
        system_root = os.environ["SystemRoot"]
        env.update({k: os.environ[k] for k in ("SystemRoot", "SystemDrive", "windir", "ComSpec", "PATHEXT", "NUMBER_OF_PROCESSORS",
                                              "PROCESSOR_ARCHITECTURE") if k in os.environ})
        env.update({"PATH": f"{system_root}\\System32;{system_root}", "USERPROFILE": str(home), "APPDATA": str(home / "AppData" / "Roaming"),
                    "LOCALAPPDATA": str(home / "AppData" / "Local"), "TEMP": str(tmp), "TMP": str(tmp)})
    else:
        env["PATH"] = "/usr/bin:/bin"
    return env


def popen_group(cmd: list[str], **kw) -> subprocess.Popen:
    """Tiến trình trong nhóm riêng, để kill_tree giết được cả tiến trình con của nó."""
    if WINDOWS:
        return subprocess.Popen(cmd, creationflags=subprocess.CREATE_NEW_PROCESS_GROUP, **kw)
    return subprocess.Popen(cmd, start_new_session=True, **kw)


def kill_tree(proc: subprocess.Popen) -> None:
    if WINDOWS:
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        os.killpg(proc.pid, signal.SIGKILL)
    proc.wait()


def report(ok: bool, what: str, started: float, detail: str = "") -> None:
    print(f"  {'ok  ' if ok else 'LỖI'} {what} ({time.monotonic() - started:.0f}s){' ' + detail if detail else ''}", flush=True)
    if not ok:
        FAILURES.append(what)


def run_bounded(cmd: list[str], env: dict, timeout: int, cwd: Path, log: Path | None = None, capture: bool = False) -> tuple[int, bytes]:
    """Chạy một lệnh trong nhóm tiến trình riêng; hết giờ thì giết cả nhóm (gồm tiến trình con của pdf2zh_next và BabelDOC).

    Không `log`: trả về stdout, bỏ stderr. Có `log`: stdout và stderr vào log, hoặc chỉ stderr khi `capture` (stdout trả về).
    stdout là bytes nguyên văn, để người gọi tự kiểm mã hoá. Hết giờ là mã -9 kèm lời báo, để các đường sau vẫn chạy."""
    err = open(log, "w", encoding="utf-8") if log else subprocess.DEVNULL
    out = subprocess.PIPE if capture or not log else err
    try:
        proc = popen_group(cmd, env=env, cwd=cwd, stdout=out, stderr=subprocess.STDOUT if out is err else err)
        try:
            stdout, _ = proc.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            kill_tree(proc)
            return -9, f"hết giờ sau {timeout}s".encode()
        return proc.returncode, stdout or b""
    finally:
        if log:
            err.close()


def progress_events(stdout: bytes) -> tuple[list[dict], str]:
    """Sự kiện JSONL của `--progress-json`; mọi dòng phải là UTF-8 và JSON hợp lệ (app đọc đúng như vậy). Trả về sự kiện và lỗi."""
    try:
        return [json.loads(line) for line in stdout.decode("utf-8").splitlines() if line.strip()], ""
    except (UnicodeDecodeError, ValueError) as e:
        return [], f"stdout không phải JSONL UTF-8: {e}"


def main() -> None:
    core, work, base = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), sys.argv[3]
    samples = Path(sys.argv[sys.argv.index("--samples") + 1]).resolve()
    trace_dir = Path(sys.argv[sys.argv.index("--trace") + 1]).resolve() if "--trace" in sys.argv else None
    env = clean_env(work)
    if trace_dir:
        env["IMPORT_TRACE_OUT"] = str(trace_dir)
    cli = core_command(core, trace_dir is not None)
    text_pdf, scan_pdf, slides_pdf = samples / "text.pdf", samples / "scan.pdf", samples / "slides.pdf"
    llm = ["--model", "openai/stub", "--api-base", base]

    def run(args: list[str], log: str, timeout: int = 600) -> int:
        return run_bounded([*cli, *args], env, timeout, work, work / log)[0]

    print(f"== lõi {core}{' (ghi module)' if trace_dir else ''}", flush=True)
    t = time.monotonic()
    rc, out = run_bounded([*cli, "translate", "--help"], env, 120, work)
    report(rc == 0 and b"--progress-json" in out, "translate --help nhắc --progress-json", t, f"rc={rc}")

    translated: dict[str, Path] = {}
    # Mỗi file phải đi đúng đường của nó: scan qua OCR (result.json có "ocr"), slide qua đường trang ảnh (có "image_pages").
    for name, pdf, extra, path_key in [("text", text_pdf, ["--pages", "1"], None),
                                       ("scan", scan_pdf, ["--pages", "1", "--ocr", "force"], "ocr"),
                                       ("slides", slides_pdf, ["--pages", "1-2"], "image_pages")]:
        t, out = time.monotonic(), work / f"translate-{name}"
        # Đường có chữ chạy như app gọi (--progress-json): stdout chỉ có JSONL, lời giai đoạn tiếng Việt phải nguyên vẹn qua ống.
        progress = name == "text"
        rc, stdout = run_bounded([*cli, "translate", str(pdf), "--out", str(out), *llm, *extra, *(["--progress-json"] if progress else [])],
                                 env, 600, work, work / f"translate-{name}.log", capture=progress)
        events, events_error = progress_events(stdout) if progress else ([], "")
        try:
            result = json.loads((out / "result.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            result = {}
        ok = rc == 0 and result.get("status") == "ok" and (result.get("paragraph_count") or 0) > 0 and (path_key is None or bool(result.get(path_key)))
        detail = f"rc={rc} status={result.get('status')} paragraphs={result.get('paragraph_count')}"
        if path_key:
            detail += f" {path_key}={'có' if result.get(path_key) else 'không'}"
        if progress:
            stage_vi = any(e.get("type") == "stage" and "Dịch" in (e.get("message") or "") for e in events)
            ok = ok and not events_error and stage_vi and bool(events) and events[-1].get("type") == "done"
            detail += f" jsonl={len(events)} sự kiện, cuối={events[-1].get('type') if events else None}, lời tiếng Việt={'có' if stage_vi else 'không'}"
            detail += f" {events_error}" if events_error else ""
        report(ok, f"translate {name}", t, detail)
        translated[name] = out

    t = time.monotonic()
    ok, detail = cancel_by_closing_stdin(cli, env, work, text_pdf, llm)
    report(ok, "hủy bằng cách đóng stdin (cách app dừng lõi trên Windows)", t, detail)

    t = time.monotonic()
    glossary = work / "glossary" / "bert.glossary.csv"
    rc = run(["glossary", str(text_pdf), "--out", str(glossary), "--pages", "1", *llm], "glossary.log")
    report(rc == 0 and glossary.is_file() and glossary.stat().st_size > 0, "glossary", t, f"rc={rc}")

    t = time.monotonic()
    one_page = work / "scan-page1.pdf"
    split_rc, _ = run_bounded([str(core_python(core)), "-B", "-c",
                               "import pikepdf, sys; src = pikepdf.open(sys.argv[1]); dst = pikepdf.new(); dst.pages.append(src.pages[0]); dst.save(sys.argv[2])",
                               str(scan_pdf), str(one_page)],
                              {**env, "PYTHONPATH": str(core / "site-packages")}, 120, work, work / "split.log")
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
        rc = run(["annotate", str(text_pdf), "--notes", str(notes), "--side", "src", "--out", str(annotated)], "annotate.log")
        report(rc == 0 and annotated.is_file(), "annotate", t, f"rc={rc}")
    else:
        report(False, "annotate", t, "không có paragraphs.json của translate text")

    t = time.monotonic()
    ok, detail = assist(cli, env, base, text_out, paragraphs[0] if paragraphs else None, work)
    report(ok, "assist explain và chat", t, detail)

    t = time.monotonic()
    env_file = work / "check.env"
    env_file.write_text(f"OPENAI_API_KEY=stub\nPDF_TRANSLATE_MODEL=openai/stub\nPDF_TRANSLATE_API_BASE={base}\n", encoding="utf-8")
    rc, raw = run_bounded([*cli, "check", "--env-file", str(env_file)], env, 120, work)
    out = raw.decode("utf-8", errors="replace")
    try:
        line = json.loads(out.strip().splitlines()[-1])
    except (IndexError, ValueError):
        line = {}
    report(rc == 0 and line.get("ok") is True, "check", t, f"rc={rc} {out.strip()[-200:]}")

    if FAILURES:
        print(f"== {len(FAILURES)} đường lỗi: {', '.join(FAILURES)}; xem log trong {work}")
        sys.exit(1)
    print("== mọi đường đạt")


def cancel_by_closing_stdin(cli: list[str], env: dict, work: Path, pdf: Path, llm: list[str]) -> tuple[bool, str]:
    """`translate --progress-json --cancel-on-stdin-eof`: đóng stdin ngay sau sự kiện giai đoạn đầu tiên thì lõi phải tự dọn dẹp, báo
    `error` có `cancelled` và thoát mã 130 trong 60 giây, không cần app buộc dừng."""
    log = open(work / "cancel.log", "w", encoding="utf-8")
    proc = popen_group([*cli, "translate", str(pdf), "--out", str(work / "translate-cancel"), *llm, "--pages", "1", "--progress-json",
                        "--cancel-on-stdin-eof"], env=env, cwd=work, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log)
    events: list[dict] = []
    watchdog = threading.Timer(120, kill_tree, args=(proc,))  # lõi treo không được làm treo cả bài kiểm
    watchdog.start()
    try:
        for raw in proc.stdout:
            events.append(json.loads(raw))
            if events[-1].get("type") == "stage":
                proc.stdin.close()
                break
        events += [json.loads(line) for line in proc.stdout.read().splitlines() if line.strip()]
        rc = proc.wait(timeout=60)
    except Exception as e:  # noqa: BLE001  lỗi nào cũng là đường hủy hỏng
        return False, f"{type(e).__name__}: {str(e)[:200]}"
    finally:
        watchdog.cancel()
        if proc.poll() is None:
            kill_tree(proc)
        log.close()
    last = events[-1] if events else {}
    ok = rc == 130 and last.get("type") == "error" and last.get("cancelled") is True
    return ok, f"rc={rc} sự kiện cuối={last.get('type')} cancelled={last.get('cancelled')}"


def assist(cli: list[str], env: dict, base: str, out_dir: Path, paragraph: dict | None, work: Path) -> tuple[bool, str]:
    """Một câu Explain và một câu chat qua `assist --stdio`; mỗi câu phải có delta rồi done. Đóng stdin thì tiến trình phải thoát."""
    if paragraph is None:
        return False, "không có đoạn để hỏi"
    log = open(work / "assist.log", "w", encoding="utf-8")
    proc = popen_group([*cli, "assist", "--stdio", "--env-file", os.devnull, "--api-base", base], env=env, cwd=work,
                       stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, text=True, encoding="utf-8", bufsize=1)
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
            kill_tree(proc)
        log.close()
    good = all(any(e.get("type") == "delta" for e in evs) and evs[-1].get("type") == "done" for evs in (explain, chat))
    return good and proc.returncode == 0, f"rc={proc.returncode} explain={explain[-1].get('type')} chat={chat[-1].get('type')}"


if __name__ == "__main__":
    main()
