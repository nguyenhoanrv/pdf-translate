"""Kiểm việc che key (`config.redact`) và việc cấu hình chỉ đến từ --env-file.

  uv run python tests/redact-check.py

Phần đơn vị: giá trị `*_API_KEY` trong môi trường, chuỗi giống key và Bearer, giá trị giữ chỗ và quá ngắn không bị coi là key, luồng stderr bọc,
sự kiện JSONL và log của Progress. Phần chạy thật: `translate --progress-json` tới máy chủ giả luôn trả 401 kèm key; key không được lọt ra
stdout (sự kiện), stderr, run.log hay result.json; và một file cấu hình ở thư mục làm việc không đổi được nơi gửi key hay model.
"""
import io
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
from pdf_translate import config  # noqa: E402
from pdf_translate.events import Progress  # noqa: E402

FAILURES: list[str] = []
SECRET = "sk-or-v1-redactcheck9876543210zyxwvu"
PORT = 9913


def check(ok: bool, what: str) -> None:
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        FAILURES.append(what)


def port_open(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def unit() -> None:
    print("== che key trong chuỗi")
    os.environ["ZZ_TEST_API_KEY"] = "abcdef123456789"
    os.environ["ZZ_OTHER_SECRET"] = "shhh-secret-value"
    os.environ["ZZ_PLACEHOLDER_API_KEY"] = "sk-or-DIEN-KEY-CUA-BAN"
    os.environ["ZZ_SHORT_API_KEY"] = "abc"
    os.environ["ZZ_NOT_A_KEY"] = "plainvalue123"
    check(config.redact("401: key abcdef123456789 sai") == "401: key *** sai", "giá trị biến *_API_KEY bị che")
    check(config.redact("lỗi shhh-secret-value") == "lỗi ***", "biến *_SECRET cũng bị che")
    check(config.redact("Incorrect API key: sk-proj-AbCdEfGh1234 end") == "Incorrect API key: *** end", "chuỗi giống key (sk-...) bị che dù không có trong môi trường")
    check(config.redact("Authorization: Bearer eyJhbGciOi.abc-def_123") == "Authorization: ***", "Bearer token bị che")
    check("sk-or-DIEN-KEY-CUA-BAN" not in config.secret_values(), "giá trị giữ chỗ của file mẫu không được tính là key bí mật")
    check(config.redact("abc và plainvalue123") == "abc và plainvalue123", "giá trị quá ngắn hoặc biến không phải key không bị che")
    check(config.redact("") == "" and config.redact("không có gì") == "không có gì", "chuỗi rỗng và chuỗi sạch giữ nguyên")
    os.environ["ZZ_LONG_API_KEY"] = "abcdef123456789-extra-long"
    check(config.redact("a abcdef123456789-extra-long b abcdef123456789 c") == "a *** b *** c", "key dài chứa key ngắn: thay giá trị dài trước, không để lại đuôi")
    print("== luồng bọc và Progress")
    buf = io.StringIO()
    stream = config.RedactingStream(buf)
    stream.write("lỗi abcdef123456789\n")
    stream.flush()
    check(buf.getvalue() == "lỗi ***\n", "RedactingStream che chữ ghi qua nó và chuyển tiếp flush")
    out = io.StringIO()
    p = Progress(jsonl=True, out=out)
    p.error("401 abcdef123456789 sai", log_path="/x/abcdef123456789")
    p.stage("translate", "key abcdef123456789")
    lines = [json.loads(line) for line in out.getvalue().splitlines()]
    check(all("abcdef123456789" not in json.dumps(e) for e in lines) and len(lines) == 2, "sự kiện JSONL không chứa key và vẫn là JSON hợp lệ")
    old = sys.stdout
    sys.stdout = cap = io.StringIO()
    try:
        Progress().log("log abcdef123456789")
    finally:
        sys.stdout = old
    check("abcdef123456789" not in cap.getvalue() and "***" in cap.getvalue(), "Progress.log che key")


def run_translate(tmp: Path, cwd: Path, extra_env: dict, *args: str) -> subprocess.CompletedProcess:
    env = {k: v for k, v in os.environ.items() if not (k.endswith("_API_KEY") or k.startswith(("PDF_TRANSLATE_", "LITELLM_")))}
    env.update(extra_env)
    env["PYTHONPATH"] = str(ROOT / "src")
    return subprocess.run([sys.executable, "-m", "pdf_translate.cli", "translate", str(ROOT / "samples" / "bert" / "bert.pdf"), "--pages", "1-2", "--out", str(tmp / "out"), "--progress-json", *args],
                          capture_output=True, text=True, env=env, cwd=cwd)


def real_runs() -> None:
    print("== key sai không lọt ra log hay sự kiện")
    stub = subprocess.Popen([sys.executable, str(ROOT / "tests" / "support" / "stub_llm.py"), "--port", str(PORT), "--fail401"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(50):
            if port_open(PORT):
                break
            time.sleep(0.2)
        with tempfile.TemporaryDirectory() as t:
            tmp = Path(t)
            proc = run_translate(tmp, ROOT, {"OPENAI_API_KEY": SECRET}, "--model", "openai/stub", "--api-base", f"http://127.0.0.1:{PORT}/v1", "--env-file", os.devnull)
            check(proc.returncode != 0, f"dịch thất bại vì key sai (mã {proc.returncode})")
            events = [json.loads(line) for line in proc.stdout.splitlines() if line.strip()]
            check(any(e["type"] == "error" for e in events), "có sự kiện error")
            run_log = (tmp / "out" / "run.log").read_text(encoding="utf-8") if (tmp / "out" / "run.log").exists() else ""
            result = (tmp / "out" / "result.json").read_text(encoding="utf-8") if (tmp / "out" / "result.json").exists() else ""
            for name, blob in (("stdout", proc.stdout), ("stderr", proc.stderr), ("run.log", run_log), ("result.json", result)):
                check(SECRET not in blob and "redactcheck" not in blob, f"{name} không chứa key")
            check(bool(run_log) and bool(result), "run.log và result.json có được ghi")
            # file cấu hình ở thư mục làm việc và cạnh PDF không đổi được nơi gửi key hay model
            work = tmp / "work"
            work.mkdir()
            dotenv = work / ("." + "env")
            dotenv.write_text("OPENAI_API_KEY=sk-from-working-dir-0000000\nPDF_TRANSLATE_API_BASE=http://127.0.0.1:9/v1\nPDF_TRANSLATE_MODEL=openai/doi-model\n", encoding="utf-8")
            envfile = tmp / "chon.settings"
            envfile.write_text(f"OPENAI_API_KEY={SECRET}\nPDF_TRANSLATE_API_BASE=http://127.0.0.1:{PORT}/v1\nPDF_TRANSLATE_MODEL=openai/stub\n", encoding="utf-8")
            proc = run_translate(tmp, work, {}, "--env-file", str(envfile))
            result = json.loads((tmp / "out" / "result.json").read_text(encoding="utf-8"))
            check(result.get("model") == "openai/stub", f"model lấy từ --env-file, không phải file ở thư mục làm việc ({result.get('model')})")
            check("127.0.0.1:9/" not in proc.stderr + proc.stdout and "sk-from-working-dir" not in proc.stderr + proc.stdout, "nơi gửi key không bị file ở thư mục làm việc đổi")
            check(SECRET not in proc.stdout + proc.stderr, "key trong --env-file cũng không lộ khi lỗi")
    finally:
        stub.terminate()


def main() -> int:
    if port_open(PORT):
        print(f"cổng {PORT} đang bận")
        return 2
    unit()
    real_runs()
    print("ĐẠT" if not FAILURES else f"{len(FAILURES)} KIỂM TRA HỎNG: " + "; ".join(FAILURES))
    return 1 if FAILURES else 0


if __name__ == "__main__":
    sys.exit(main())
