"""Kiểm lệnh `pdf-translate check` qua máy chủ LLM giả (cổng 9924 báo giá, 9925 không báo giá, 9926 luôn trả 401 kèm key), không tốn API.

  uv run python tests/check-command-check.py

  - cấu hình đúng: stdout đúng một dòng JSON {ok, model, latency_s, price_known, error}, mã thoát 0; --model thay model của file;
  - nhà cung cấp không báo giá (và LiteLLM không có bảng giá): price_known false;
  - lỗi xác thực có chứa key: ok false, error đã che key, key không xuất hiện ở stdout lẫn stderr, mã thoát 1;
  - thiếu file cấu hình, thiếu key, không kết nối được: ok false kèm lý do.
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT, NO_COST_PORT, FAIL_PORT = 9924, 9925, 9926
KEY = "sk-checkcmd-SECRET-0123456789abcdef"
FAILURES: list[str] = []
KEYS = {"ok", "model", "latency_s", "price_known", "error"}


def check(ok: bool, what: str) -> None:
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        FAILURES.append(what)


def port_open(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def env_file(tmp: Path, name: str, lines: list[str]) -> Path:
    path = tmp / name
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def run_check(env: Path, *extra: str) -> tuple[int, list[str], str]:
    clean = {k: v for k, v in os.environ.items() if not k.endswith("_API_KEY") and not k.startswith(("PDF_TRANSLATE_", "LITELLM_"))}
    proc = subprocess.run([sys.executable, "-m", "pdf_translate.cli", "check", "--env-file", str(env), *extra], capture_output=True, text=True, env=clean, cwd=ROOT, timeout=120)
    return proc.returncode, [line for line in proc.stdout.splitlines() if line.strip()], proc.stderr


def main() -> int:
    for port in (PORT, NO_COST_PORT, FAIL_PORT):
        if port_open(port):
            print(f"cổng {port} đang bận")
            return 2
    stub = [sys.executable, str(ROOT / "tests" / "support" / "stub_llm.py"), "--port"]
    procs = [subprocess.Popen([*stub, str(PORT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL),
             subprocess.Popen([*stub, str(NO_COST_PORT), "--no-cost"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL),
             subprocess.Popen([*stub, str(FAIL_PORT), "--fail401"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)]
    try:
        for port in (PORT, NO_COST_PORT, FAIL_PORT):
            for _ in range(50):
                if port_open(port):
                    break
                time.sleep(0.2)
        with tempfile.TemporaryDirectory() as t:
            tmp = Path(t)
            base = [f"OPENAI_API_KEY={KEY}", "PDF_TRANSLATE_MODEL=openai/stub"]

            print("== cấu hình đúng")
            good = env_file(tmp, "good.env", [*base, f"PDF_TRANSLATE_API_BASE=http://127.0.0.1:{PORT}/v1"])
            code, out, err = run_check(good)
            report = json.loads(out[0]) if len(out) == 1 else {}
            check(len(out) == 1 and set(report) == KEYS, f"stdout đúng một dòng JSON có đủ trường ({out[:2]})")
            check(code == 0 and report.get("ok") is True and report.get("model") == "openai/stub" and report.get("error") is None, f"ok true, model của file, error null, mã 0 ({report}, mã {code})")
            check(isinstance(report.get("latency_s"), (int, float)) and report["latency_s"] >= 0 and report.get("price_known") is True, "có latency_s, nhà cung cấp báo giá nên price_known true")
            check(KEY not in "".join(out) + err, "không in key")
            code, out, _ = run_check(good, "--model", "openai/stub-khac")
            check(code == 0 and json.loads(out[0])["model"] == "openai/stub-khac", "--model thay model của file")

            print("== không biết giá")
            nocost = env_file(tmp, "nocost.env", [*base, f"PDF_TRANSLATE_API_BASE=http://127.0.0.1:{NO_COST_PORT}/v1"])
            code, out, _ = run_check(nocost)
            report = json.loads(out[0])
            check(code == 0 and report["ok"] is True and report["price_known"] is False, f"price_known false khi không có giá ({report})")

            print("== lỗi")
            bad = env_file(tmp, "bad.env", [*base, f"PDF_TRANSLATE_API_BASE=http://127.0.0.1:{FAIL_PORT}/v1"])
            code, out, err = run_check(bad)
            report = json.loads(out[0]) if len(out) == 1 else {}
            check(code == 1 and report.get("ok") is False and bool(report.get("error")) and report.get("latency_s") is None, f"lỗi xác thực: ok false, có error, mã 1 ({str(report)[:160]})")
            check(KEY not in "".join(out) + err and "***" in report.get("error", ""), "key trong thông báo lỗi của nhà cung cấp đã bị che")
            code, out, _ = run_check(tmp / "khong-co.env")
            report = json.loads(out[0])
            check(code == 1 and report["ok"] is False and "khong-co.env" in report["error"], f"thiếu file cấu hình: báo rõ ({report['error']})")
            nokey = env_file(tmp, "nokey.env", ["PDF_TRANSLATE_MODEL=openrouter/deepseek/deepseek-chat", "OPENROUTER_API_KEY=DIEN-KEY"])
            code, out, _ = run_check(nokey)
            report = json.loads(out[0])
            check(code == 1 and report["ok"] is False and "thiếu key" in report["error"] and report["model"] == "openrouter/deepseek/deepseek-chat", f"thiếu key: báo rõ ({report})")
            closed = env_file(tmp, "closed.env", [*base, "PDF_TRANSLATE_API_BASE=http://127.0.0.1:1/v1"])
            started = time.monotonic()
            code, out, _ = run_check(closed)
            report = json.loads(out[0])
            check(code == 1 and report["ok"] is False and bool(report["error"]), f"không kết nối được: ok false sau {time.monotonic() - started:.0f} s")
    finally:
        for p in procs:
            p.terminate()
    print("ĐẠT" if not FAILURES else f"{len(FAILURES)} KIỂM TRA HỎNG: " + "; ".join(FAILURES))
    return 1 if FAILURES else 0


if __name__ == "__main__":
    sys.exit(main())
