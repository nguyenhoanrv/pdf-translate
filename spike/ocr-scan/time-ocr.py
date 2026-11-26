"""Đo giây đồng hồ một lệnh ocrmypdf với các cờ cho trước (vd: --jobs 4 --no-use-threads).

  uv run python spike/ocr-scan/time-ocr.py SRC.pdf [cờ ocrmypdf ...]
"""
import subprocess
import sys
import tempfile
import time
from pathlib import Path

src, flags = sys.argv[1], sys.argv[2:]
with tempfile.TemporaryDirectory() as tmp:
    cmd = [sys.executable, "-m", "ocrmypdf", "--plugin", "pdf_translate.ocr_rapid", "-l", "eng", "--skip-text", "--deskew", *flags, src, str(Path(tmp) / "o.pdf")]
    start = time.monotonic()
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print(f"{' '.join(flags) or '(mặc định)'}: {time.monotonic() - start:.1f}s")
