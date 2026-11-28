"""Smoke test cho `pdf-translate translate --progress-json` qua máy chủ LLM giả lập (không tốn API).

Chạy:  uv run python tests/progress-json-smoke.py [--scan]

Sáu kịch bản (1 đến 4 trên 2 trang đầu của PDF có lớp chữ, 5 và 6 trên trang chỉ có ảnh, cần macOS có Apple Vision):
  1. chạy trọn vẹn: mọi dòng stdout là JSON, có progress của giai đoạn translate với percent không giảm,
     kết thúc bằng `done` có `outputs` tồn tại và result.json có status ok; mọi stage và progress có `cost_usd` không giảm,
     sự kiện cuối trước `done` bằng `result.cost_usd`, runs.jsonl có một dòng ok cùng run_id và tiền;
  2. SIGTERM giữa giai đoạn rút thuật ngữ: thoát mã 130 trong 10 giây, không còn tiến trình con, status cancelled, runs.jsonl có dòng cancelled;
  3. SIGTERM giữa giai đoạn dịch: như trên;
  4. dịch lại vào thư mục đã có bản dịch tốt rồi hủy: result.json vẫn là bản tốt, lần hủy ghi vào last-run.json;
  5. PDF chỉ có ảnh (slide) và tài liệu trộn (2 trang BERT + 1 slide): đường vẽ lại, đủ ba giai đoạn ocr, glossary, translate,
     cùng số trang và khổ trang, result.json có image_pages; BERT không gọi Vision (không có image_pages);
  6. SIGTERM giữa giai đoạn đọc chữ bằng Vision và giữa giai đoạn dịch trang ảnh: thoát mã 130, status cancelled.
`--scan` dùng bản scan mẫu (OCR bằng RapidOCR, lần đầu cần mạng để tải model) và kiểm tra thêm sự kiện giai đoạn ocr.
Tự bật tests/support/stub_llm.py ở cổng 9911 nếu chưa có ai nghe ở đó.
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


def spawn(pdf: Path, out: Path, extra: list[str], pages: str | None = "1-2") -> subprocess.Popen:
    cmd = [*CLI, str(pdf), *(["--pages", pages] if pages else []), "--out", str(out), "--progress-json", *LLM_ARGS, *extra]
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
    # scan trên macOS: Vision đọc trước để nhận ra trang tài liệu dày chữ, rồi OCRmyPDF; mỗi bước một sự kiện `ocr`
    # (app về 0% và đổi câu mô tả, giữ giờ bắt đầu của bước). Gộp các sự kiện liền nhau cùng giai đoạn trước khi so.
    order = [s for i, s in enumerate(stages) if i == 0 or s != stages[i - 1]]
    check(order == (["ocr"] if scan else []) + ["glossary", "translate"], f"thứ tự giai đoạn {stages}")
    translate = [e["percent"] for e in events if e["type"] == "progress" and e["stage"] == "translate"]
    check(len(translate) >= 2 and translate == sorted(translate) and translate[-1] == 100.0, f"percent của translate không giảm ({len(translate)} mẫu, cuối {translate[-1]})")
    result = events[-1]["result"]
    check(bool(result["outputs"]) and all(Path(p).exists() for p in result["outputs"]), "outputs tồn tại")
    on_disk = json.loads((out / "result.json").read_text(encoding="utf-8"))
    check(on_disk["status"] == "ok" and on_disk["pages"] == "1-2" and on_disk["version"], "result.json có status ok, pages, version")
    check(on_disk["model"] == "openai/stub" and on_disk["total_pages"] > 2 and on_disk["finished_at"], "result.json có model, total_pages, finished_at")
    ticks = [e for e in events if e["type"] in ("stage", "progress")]
    costs = [e.get("cost_usd", "thiếu") for e in ticks]
    check(all(isinstance(c, (int, float)) for c in costs) and costs == sorted(costs), f"mọi stage và progress có cost_usd không giảm ({len(costs)} sự kiện)")
    check(costs[-1] == result["cost_usd"] == on_disk["cost_usd"], f"cost_usd của sự kiện cuối trước done bằng result.cost_usd ({costs[-1]} / {on_disk['cost_usd']})")
    runs = [json.loads(line) for line in (out / "runs.jsonl").read_text(encoding="utf-8").splitlines()]
    check(len(runs) == 1 and runs[0]["status"] == "ok" and runs[0]["run_id"] == on_disk["run_id"] and runs[0]["cost_usd"] == on_disk["cost_usd"], "runs.jsonl có một dòng ok cùng run_id và tiền với result.json")


def cancel_run(pdf: Path, out: Path, stage: str, extra: list[str], result_file: str = "result.json", pages: str | None = "1-2", delay: float | None = None) -> None:
    print(f"cancel giữa giai đoạn {stage}")
    proc = spawn(pdf, out, extra, pages)
    tree: set[int] = set()
    sent = 0.0
    for event in read_events(proc):
        if not sent and event["type"] == "progress" and event["stage"] == stage:
            time.sleep(delay if delay is not None else 0.5 if stage == "glossary" else 1.5)  # để tiến trình con kịp sinh ra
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
    written = json.loads((out / result_file).read_text(encoding="utf-8"))
    check(written["status"] == "cancelled", f"{result_file} có status cancelled")
    runs = [json.loads(line) for line in (out / "runs.jsonl").read_text(encoding="utf-8").splitlines()]
    check(runs[-1]["status"] == "cancelled" and runs[-1]["run_id"] == written["run_id"], "runs.jsonl có dòng cancelled cùng run_id")


def image_runs(tmp_dir: Path) -> None:
    import pymupdf

    slides = ROOT / "samples/slides/opus-effort-levels.pdf"
    if not slides.is_file():
        print("5. bỏ qua: chưa có samples/slides/opus-effort-levels.pdf")
        return
    print("5a. PDF chỉ có ảnh")
    out = tmp_dir / "image"
    proc = spawn(slides, out, [], pages=None)
    events = list(read_events(proc))
    check(proc.wait() == 0, "thoát mã 0")
    stages = [e["stage"] for e in events if e["type"] == "stage"]
    check(stages == ["ocr", "glossary", "translate"], f"thứ tự giai đoạn {stages}")
    for stage in ("ocr", "glossary", "translate"):
        pct = [e["percent"] for e in events if e["type"] == "progress" and e["stage"] == stage]
        check(bool(pct) and pct == sorted(pct) and pct[-1] == 100.0, f"percent của {stage} không giảm, kết thúc ở 100 ({len(pct)} mẫu)")
    result = events[-1]["result"]
    on_disk = json.loads((out / "result.json").read_text(encoding="utf-8"))
    check(on_disk["status"] == "ok" and on_disk["image_pages"] == [1, 2, 3] and on_disk["image_mode"] == "auto", "result.json có status ok, image_pages [1, 2, 3], image_mode auto")
    check("layout_warnings" in on_disk and "vision_s" in on_disk["timing"] and "render_s" in on_disk["timing"], "result.json có layout_warnings, vision_s, render_s")
    mono, dual = [Path(p) for p in sorted(result["outputs"]) if p.endswith((".mono.pdf", ".dual.pdf"))][::-1]
    with pymupdf.open(str(slides)) as src, pymupdf.open(str(mono)) as m, pymupdf.open(str(dual)) as d:
        check(len(m) == len(src) == len(d) and all(abs(m[i].rect.width - src[i].rect.width) < 0.01 and abs(d[i].rect.width - 2 * src[i].rect.width) < 0.01 for i in range(len(src))), "mono và dual cùng số trang, khổ trang như bản gốc")
        check("[VI]" in m[0].get_text(), "mono có lớp chữ dịch tìm kiếm được")

    print("5b. tài liệu trộn: 2 trang BERT rồi 1 slide")
    mixed = tmp_dir / "mixed.pdf"
    with pymupdf.open() as doc, pymupdf.open(str(ROOT / "samples/bert/bert.pdf")) as bert, pymupdf.open(str(slides)) as sl:
        doc.insert_pdf(bert, from_page=0, to_page=1)
        doc.insert_pdf(sl, from_page=0, to_page=0)
        doc.save(str(mixed))
    out = tmp_dir / "mixed-out"
    proc = spawn(mixed, out, [], pages=None)
    events = list(read_events(proc))
    check(proc.wait() == 0, "thoát mã 0")
    stages = [e["stage"] for e in events if e["type"] == "stage"]
    check(stages[0] == "ocr" and stages[1] == "glossary" and set(stages[2:]) == {"translate"}, f"giai đoạn {stages}")
    pct = [e["percent"] for e in events if e["type"] == "progress" and e["stage"] == "translate"]
    check(pct == sorted(pct) and pct[-1] == 100.0, f"percent của translate không giảm qua cả hai đường ({len(pct)} mẫu)")
    on_disk = json.loads((out / "result.json").read_text(encoding="utf-8"))
    check(on_disk["status"] == "ok" and on_disk["image_pages"] == [3], "result.json: image_pages [3]")
    mono = Path(next(p for p in on_disk["outputs"] if p.endswith(".vi.mono.pdf")))
    with pymupdf.open(str(mono)) as m, pymupdf.open(str(next(p for p in on_disk["outputs"] if p.endswith(".vi.dual.pdf")))) as d:
        check(len(m) == 3 and len(d) == 3, "mono và dual đủ 3 trang theo thứ tự gốc")
        check("[VI]" in m[0].get_text() and "[VI]" in m[2].get_text(), "trang 1 do BabelDOC dịch, trang 3 do đường vẽ lại dịch")
    check(not list(out.glob("*babeldoc-base*")), "không để lại file nền tạm")

    print("5c. PDF có lớp chữ không gọi Vision")
    check("image_pages" not in json.loads((tmp_dir / "full" / "result.json").read_text(encoding="utf-8")), "result.json của BERT không có image_pages")

    print("6. hủy ở đường vẽ lại")
    cancel_run(slides, tmp_dir / "cancel-vision", "ocr", ["--ignore-cache"], pages=None)
    cancel_run(slides, tmp_dir / "cancel-image", "translate", ["--ignore-cache"], pages=None, delay=0.1)  # 3 trang ảnh dịch xong trong khoảng 1,5 s sau tiến độ đầu tiên: gửi sớm để tiến trình còn chạy


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--scan", action="store_true", help="dùng PDF scan mẫu, kiểm tra giai đoạn ocr")
    scan = ap.parse_args().scan
    pdf = ROOT / ("samples/scan/attention-scanned.pdf" if scan else "samples/bert/bert.pdf")

    stub = None
    if not port_open(STUB_PORT):
        stub = subprocess.Popen([sys.executable, str(ROOT / "tests/support/stub_llm.py"), "--port", str(STUB_PORT)], stdout=subprocess.DEVNULL)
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
                image_runs(tmp_dir)
        print("smoke test đạt")
    finally:
        if stub:
            stub.terminate()


if __name__ == "__main__":
    main()
