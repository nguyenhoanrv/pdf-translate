"""Lệnh khởi chạy của lõi đóng gói, dùng chung cho macOS và Windows; build-core.py chép file này thành `core/launch.py`.

  <core>/python/bin/python3 -B -s <core>/launch.py <lệnh> ...       (macOS)
  <core>\\python\\python.exe -B -s <core>\\launch.py <lệnh> ...      (Windows)

Mọi đường dẫn tính từ vị trí của chính file này, nên dời cả thư mục core đi đâu cũng chạy. File này chỉ đặt biến môi trường rồi
chạy một Python mới `python -s -m pdf_translate.cli <lệnh> ...` (macOS: `execv`, cùng PID; Windows không có exec thật nên chạy
tiến trình con và trả lại mã thoát của nó). Chạy qua một Python mới vì:
- `-B` của bước này giữ bundle app chỉ đọc: Python ghi bytecode của các module nạp lúc khởi động trước khi file này kịp đặt thư
  mục bytecode. Python thứ hai đọc PYTHONPYCACHEPREFIX ngay từ đầu và không mang `-B`, nên nó và các tiến trình con
  (multiprocessing spawn của pdf2zh_next lấy cờ của tiến trình cha) vẫn ghi bytecode vào cache của người dùng.
- Tiến trình con của lõi (spawn, `python -m ocrmypdf`) chỉ thừa hưởng biến môi trường; spawn import lại module chính theo tên
  `pdf_translate.cli`, giống hệt khi chạy bằng `-m`.
- PYTHONUTF8=1: stdout nối ống của Python trên Windows mặc định theo trang mã của máy, JSONL tiếng Việt của `--progress-json` sẽ
  hỏng; chế độ UTF-8 cũng đổi mã hoá mặc định của `open()`, cho cả lõi và tiến trình con.

Chỉ dùng thư viện chuẩn và chỉ nạp `os`, `sys` trên macOS, để bước này nhanh.
"""
import os
import sys


def pycache_dir() -> str | None:
    """Thư mục bytecode trong cache của người dùng; None nếu không có hoặc không tạo được."""
    if sys.platform == "win32":
        base = os.environ.get("LOCALAPPDATA")
    elif os.environ.get("HOME"):
        base = os.path.join(os.environ["HOME"], "Library", "Caches") if sys.platform == "darwin" else \
            os.environ.get("XDG_CACHE_HOME") or os.path.join(os.environ["HOME"], ".cache")
    else:
        base = None
    if not base:
        return None
    path = os.path.join(base, "pdf-translate", "pycache")
    try:
        os.makedirs(path, exist_ok=True)
    except OSError:
        return None
    return path


def main(extra_paths: tuple[str, ...] = ()) -> None:
    """`extra_paths` đứng trước site-packages của lõi; chỉ bài kiểm dùng (ghi module mọi tiến trình đã nạp)."""
    here = os.path.dirname(os.path.realpath(__file__))
    env = os.environ
    env["PYTHONPATH"] = os.pathsep.join([*extra_paths, os.path.join(here, "site-packages")])
    env["PYTHONNOUSERSITE"] = "1"
    env["PYTHONUTF8"] = "1"
    cache = pycache_dir()
    if cache:
        env["PYTHONPYCACHEPREFIX"] = cache
        env.pop("PYTHONDONTWRITEBYTECODE", None)
    else:
        env["PYTHONDONTWRITEBYTECODE"] = "1"
    env["PDF_TRANSLATE_RAPIDOCR_MODELS"] = os.path.join(here, "models", "rapidocr")
    env["PDF_TRANSLATE_BABELDOC_ASSETS"] = os.path.join(here, "models", "babeldoc")
    cmd = [sys.executable, "-s", "-m", "pdf_translate.cli", *sys.argv[1:]]
    if sys.platform == "win32":
        import subprocess

        # stdin, stdout, stderr nối thẳng vào tiến trình con (app ghi request của `assist --stdio` vào stdin, đọc JSONL ở stdout).
        child = subprocess.Popen(cmd, stdin=sys.stdin, stdout=sys.stdout, stderr=sys.stderr)
        while True:
            try:
                code = child.wait()
                break
            except KeyboardInterrupt:  # Ctrl+C ở cửa sổ dòng lệnh cũng tới tiến trình con: chờ nó dọn dẹp xong
                continue
        # Mã thoát của Windows là số 32 bit không dấu (lỗi kiểu 0xC0000005); sys.exit nhận số có dấu 32 bit, nên đổi về dạng âm tương ứng.
        sys.exit(code - (1 << 32) if code >= 1 << 31 else code)
    os.execv(sys.executable, cmd)


if __name__ == "__main__":
    main()
