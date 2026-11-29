"""Kiểm lõi đóng gói của app chạy đủ mọi đường lệnh trong môi trường sạch (PATH tối thiểu, thư mục người dùng rỗng, mạng bị chặn
trừ LLM giả cục bộ) và in kích thước của lõi. Bằng chứng lõi tự chứa: không uv, không repo, không tải gì lúc chạy. Chạy được trên
macOS và Windows.

  uv run python tools/build-core/checks/bundled-core-check.py
  uv run python tools/build-core/checks/bundled-core-check.py --core ".../PDF Translate.app/Contents/Resources/core"   # lõi đã nằm trong app
  uv run python tools/build-core/checks/bundled-core-check.py --trace     # thêm: ghi module mọi tiến trình đã nạp, liệt kê gói không đường nào dùng
  uv run python tools/build-core/checks/bundled-core-check.py --samples <thư mục>   # PDF mẫu khác (text.pdf, scan.pdf, slides.pdf)

PDF mẫu mặc định là ba file thật trong samples/ khi có đủ (bert, attention bản scan, dark-deck); không có (máy build của CI) thì
dựng ba PDF tổng hợp bằng packages/core/tests/support/make-ci-samples.py.
Các đường: translate (PDF có chữ, PDF scan --ocr force, slide ảnh), glossary, ocr, annotate, assist (explain và chat), check.
Chạy lại sau mỗi lần đổi build-core.py hay nâng pdf2zh_next, BabelDOC, litellm-core: danh sách gói bị cắt dựa vào bài này.
"""
import argparse
import gzip
import os
import shutil
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent


def repo_root() -> Path:
    """Repository root: the nearest parent directory holding uv.lock (does not depend on where this script lives)."""
    for parent in HERE.parents:
        if (parent / "uv.lock").is_file():
            return parent
    sys.exit(f"Lỗi: không thấy uv.lock ở thư mục cha nào của {HERE}")


ROOT = repo_root()
SUPPORT = ROOT / "packages" / "core" / "tests" / "support"
REAL_SAMPLES = {"text.pdf": "samples/bert/bert.pdf", "scan.pdf": "samples/scan/attention-scanned.pdf",
                "slides.pdf": "samples/slides/dark-deck.pdf"}
MB = 1 << 20


def port_open(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(0.3)
        return s.connect_ex(("127.0.0.1", port)) == 0


class _Counter:
    """File that only counts the bytes written to it, to measure the compressed size without storing the archive."""

    def __init__(self) -> None:
        self.size = 0

    def write(self, data: bytes) -> int:
        self.size += len(data)
        return len(data)

    def flush(self) -> None:
        pass


def sizes(core: Path) -> tuple[int, int]:
    """Raw size (sum of file sizes, symlinks not followed) and the size of the whole directory as tar + gzip level 6."""
    raw = sum(p.lstat().st_size for p in core.rglob("*") if p.is_file() and not p.is_symlink())
    counter = _Counter()
    with gzip.GzipFile(fileobj=counter, mode="wb", compresslevel=6) as gz, tarfile.open(fileobj=gz, mode="w|") as tar:
        tar.add(core, arcname=core.name)
    return raw, counter.size


def samples_dir(arg: str | None, work: Path) -> Path:
    """Directory with text.pdf, scan.pdf, slides.pdf: `--samples` if it has all three; else the real samples/ if present, else synthetic."""
    out = Path(arg).resolve() if arg else work / "samples"
    if all((out / name).is_file() for name in REAL_SAMPLES):
        return out
    out.mkdir(parents=True, exist_ok=True)
    if not arg and all((ROOT / src).is_file() for src in REAL_SAMPLES.values()):
        for name, src in REAL_SAMPLES.items():
            shutil.copyfile(ROOT / src, out / name)
        print(f"== PDF mẫu: samples/ thật ({', '.join(REAL_SAMPLES.values())})", flush=True)
    else:
        subprocess.run([sys.executable, str(SUPPORT / "make-ci-samples.py"), str(out)], check=True, stdout=subprocess.DEVNULL)
        print(f"== PDF mẫu: tổng hợp (packages/core/tests/support/make-ci-samples.py) trong {out}", flush=True)
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--core", default=str(ROOT / "apps" / "desktop" / "src-tauri" / "resources" / "core"))
    ap.add_argument("--samples", help="thư mục có text.pdf, scan.pdf, slides.pdf; nếu thư mục chưa có thì dựng PDF tổng hợp vào đó")
    ap.add_argument("--port", type=int, default=9971)
    ap.add_argument("--trace", action="store_true", help="ghi module mọi tiến trình đã nạp và liệt kê gói không được nạp")
    args = ap.parse_args()

    core = Path(args.core).resolve()
    python = core / "python" / ("python.exe" if sys.platform == "win32" else "bin/python3")
    if not (core / "launch.py").is_file() or not python.is_file():
        sys.exit(f"Lỗi: không thấy {core / 'launch.py'} hoặc {python}; chạy tools/build-core/build-core.py trước.")
    # If the port already has a listener (another run of this test?), stop: the core would talk to someone else's stub.
    if port_open(args.port):
        sys.exit(f"Lỗi: cổng {args.port} đang bận; đặt --port <cổng trống>.")
    work = Path(tempfile.mkdtemp(prefix="bundled-core-check."))
    samples = samples_dir(args.samples, work)

    stub_log = open(work / "stub-llm.log", "w", encoding="utf-8")
    stub = subprocess.Popen([sys.executable, str(SUPPORT / "stub_llm.py"), "--port", str(args.port)], cwd=ROOT,
                            stdout=stub_log, stderr=subprocess.STDOUT)
    try:
        for _ in range(450):  # a fresh machine (CI) loads libraries slowly the first time, sometimes over ten seconds
            if port_open(args.port) or stub.poll() is not None:
                break
            time.sleep(0.2)
        if not port_open(args.port):
            stub_log.flush()
            tail = (work / "stub-llm.log").read_text(encoding="utf-8", errors="replace")[-3000:]
            sys.exit(f"Lỗi: LLM giả không lên ở cổng {args.port} (mã thoát {stub.poll()}). Cuối log:\n{tail}")
        cmd = [str(python), "-I", "-B", "-X", "utf8", str(HERE / "bundled-core-paths.py"), str(core), str(work),
               f"http://127.0.0.1:{args.port}/v1", "--samples", str(samples)]
        mods = work / "mods"
        if args.trace:
            mods.mkdir()
            cmd += ["--trace", str(mods)]
        rc = subprocess.call(cmd)  # -B: the test must not write bytecode into the core
    finally:
        stub.terminate()
        stub.wait()
        stub_log.close()

    print("== kích thước", flush=True)
    raw, packed = sizes(core)
    print(f"  {raw // MB} MB thô")
    print(f"  {packed // MB} MB nén gzip -6", flush=True)
    if args.trace:
        subprocess.call([str(python), "-I", "-B", "-X", "utf8", str(HERE / "bundled-unused-report.py"), str(core), str(mods)])
    # The core ships no bytecode and its launcher writes bytecode to the user's cache: a .pyc inside the core means the app bundle was
    # written at run time.
    pyc = sum(1 for _ in core.rglob("*.pyc"))
    if pyc:
        print(f"  LỖI lõi có {pyc} file .pyc (bytecode gói sẵn hoặc bị ghi lúc chạy)")
        rc = 1
    else:
        print("  ok   lõi không có file .pyc")
    print(f"== log trong {work}")
    sys.exit(rc)


if __name__ == "__main__":
    main()
