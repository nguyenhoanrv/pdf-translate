"""Smoke test cho `pdf-translate translate --progress-json` qua máy chủ LLM giả lập (không tốn API).

Chạy:  uv run python tests/progress-json-smoke.py [--scan]

Bốn kịch bản, tất cả trên 2 trang đầu:
  1. chạy trọn vẹn: mọi dòng stdout là JSON, có progress của giai đoạn translate với percent không giảm,
     kết thúc bằng `done` có `outputs` tồn tại và result.json có status ok;
  2. SIGTERM giữa giai đoạn rút thuật ngữ: thoát mã 130 trong 10 giây, không còn tiến trình con, status cancelled;
  3. SIGTERM giữa giai đoạn dịch: như trên;
  4. dịch lại vào thư mục đã có bản dịch tốt rồi hủy: result.json vẫn là bản tốt, lần hủy ghi vào last-run.json.
`--scan` dùng bản scan mẫu (cần Tesseract) và kiểm tra thêm sự kiện giai đoạn ocr.
Tự bật tests/stub-llm.py ở cổng 9911 nếu chưa có ai nghe ở đó.
"""
import argparse
import json
import os
import signal
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STUB_PORT = 9911
ENV = {**os.environ, "OPENAI_API_KEY": "stub"}
CLI = [sys.executable, "-m", "pdf_translate.cli", "translate"]
LLM_ARGS = ["--model", "openai/stub", "--api-base", f"http://127.0.0.1:{STUB_PORT}/v1"]


def port_open(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def descendants(pid: int) -> set[int]:
    table = subprocess.run(["ps", "-A", "-o", "pid=,ppid="], capture_output=True, text=True, check=True).stdout.split()
    children: dict[int, list[int]] = {}
    for child, parent in zip(map(int, table[0::2]), map(int, table[1::2])):
        children.setdefault(parent, []).append(child)
    found, todo = set(), [pid]
    while todo:
        for child in children.get(todo.pop(), []):
            if child not in found:
                found.add(child)
                todo.append(child)
    return found


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


def spawn(pdf: Path, out: Path, extra: list[str]) -> subprocess.Popen:
    cmd = [*CLI, str(pdf), "--pages", "1-2", "--out", str(out), "--progress-json", *LLM_ARGS, *extra]
    return subprocess.Popen(cmd, cwd=ROOT, env=ENV, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)


def read_events(proc: subprocess.Popen):
    assert proc.stdout is not None
    for line in proc.stdout:
        try:
            yield json.loads(line)
        except json.JSONDecodeError:
            raise AssertionError(f"dòng stdout không phải JSON: {line!r}")


def check(cond: bool, message: str) -> None:
    if not cond:
        raise AssertionError(message)
    print(f"  ok  {message}")


def full_run(pdf: Path, out: Path, scan: bool) -> None:
    print("1. chạy trọn vẹn")
    proc = spawn(pdf, out, [])
    events = list(read_events(proc))
    check(proc.wait() == 0, "thoát mã 0")
    kinds = [e["type"] for e in events]
    check(kinds[-1] == "done" and kinds.count("done") == 1, "kết thúc bằng đúng một sự kiện done")
    stages = [e["stage"] for e in events if e["type"] == "stage"]
    check(stages == (["ocr"] if scan else []) + ["glossary", "translate"], f"thứ tự giai đoạn {stages}")
    translate = [e["percent"] for e in events if e["type"] == "progress" and e["stage"] == "translate"]
    check(len(translate) >= 2 and translate == sorted(translate) and translate[-1] == 100.0, f"percent của translate không giảm ({len(translate)} mẫu, cuối {translate[-1]})")
    result = events[-1]["result"]
    check(bool(result["outputs"]) and all(Path(p).exists() for p in result["outputs"]), "outputs tồn tại")
    on_disk = json.loads((out / "result.json").read_text(encoding="utf-8"))
    check(on_disk["status"] == "ok" and on_disk["pages"] == "1-2" and on_disk["version"], "result.json có status ok, pages, version")
    check(on_disk["model"] == "openai/stub" and on_disk["total_pages"] > 2 and on_disk["finished_at"], "result.json có model, total_pages, finished_at")


def cancel_run(pdf: Path, out: Path, stage: str, extra: list[str], result_file: str = "result.json") -> None:
    print(f"cancel giữa giai đoạn {stage}")
    proc = spawn(pdf, out, extra)
    tree: set[int] = set()
    sent = 0.0
    for event in read_events(proc):
        if not sent and event["type"] == "progress" and event["stage"] == stage:
            time.sleep(0.5 if stage == "glossary" else 1.5)  # để tiến trình con kịp sinh ra
            tree = descendants(proc.pid)
            os.kill(proc.pid, signal.SIGTERM)
            sent = time.monotonic()
    check(bool(sent), f"đã thấy progress của {stage} để gửi SIGTERM")
    try:
        code = proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()
        raise AssertionError("không thoát trong 10 giây sau SIGTERM")
    check(code == 130, f"thoát mã 130 (được {code}) sau {time.monotonic() - sent:.1f}s")
    time.sleep(1.0)
    left = [p for p in tree if alive(p)]
    check(not left, f"không còn tiến trình con ({len(tree)} tiến trình đã theo dõi, còn {left})")
    status = json.loads((out / result_file).read_text(encoding="utf-8"))["status"]
    check(status == "cancelled", f"{result_file} có status cancelled")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--scan", action="store_true", help="dùng PDF scan mẫu, kiểm tra giai đoạn ocr")
    scan = ap.parse_args().scan
    pdf = ROOT / ("samples/scan/attention-scanned.pdf" if scan else "samples/bert/bert.pdf")

    stub = None
    if not port_open(STUB_PORT):
        stub = subprocess.Popen([sys.executable, str(ROOT / "tests/stub-llm.py"), "--port", str(STUB_PORT)], stdout=subprocess.DEVNULL)
        for _ in range(50):
            if port_open(STUB_PORT):
                break
            time.sleep(0.1)
    try:
        with tempfile.TemporaryDirectory(prefix="pdf-translate-smoke-") as tmp:
            tmp_dir = Path(tmp)
            full_run(pdf, tmp_dir / "full", scan)
            if not scan:
                cancel_run(pdf, tmp_dir / "cancel-glossary", "glossary", ["--ignore-cache"])
                cancel_run(pdf, tmp_dir / "cancel-translate", "translate", ["--ignore-cache", "--glossary", str(tmp_dir / "full" / "bert.glossary.csv")])
                print("dịch lại vào thư mục đã có bản dịch tốt rồi hủy")
                cancel_run(pdf, tmp_dir / "full", "glossary", ["--ignore-cache"], result_file="last-run.json")
                kept = json.loads((tmp_dir / "full" / "result.json").read_text(encoding="utf-8"))["status"]
                check(kept == "ok", "result.json của lần dịch tốt trước đó vẫn giữ nguyên status ok")
        print("smoke test đạt")
    finally:
        if stub:
            stub.terminate()


if __name__ == "__main__":
    main()
