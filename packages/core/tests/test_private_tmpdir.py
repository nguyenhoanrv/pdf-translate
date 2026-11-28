"""sweep_onnx_temp: xóa file onnxruntime của tiến trình đã chết hoặc của chính tiến trình này, giữ của tiến trình khác còn sống."""

import os
import subprocess
import tempfile
from pathlib import Path

from pdf_translate import cli

UUID = "032C796E-F9A1-4C6B-83C0-3F15870FFC4E"


def test_sweep_onnx_temp(tmp_path, monkeypatch):
    base = tmp_path
    monkeypatch.setattr(tempfile, "tempdir", str(base))
    dead = subprocess.Popen(["true"])
    dead.wait()
    sleeper = subprocess.Popen(["sleep", "30"])
    try:

        def make(pid: int, suffix: str) -> Path:
            f = base / f"onnxruntime-{UUID}-{pid}-00000225D8D038D5.model.{suffix}"
            if suffix.endswith("c"):
                f.mkdir()
                (f / "weights.bin").write_bytes(b"x")
            else:
                f.write_bytes(b"x")
            return f

        mine = [make(os.getpid(), "mlmodel"), make(os.getpid(), "mlmodelc")]
        gone = [make(dead.pid, "mlmodel"), make(dead.pid, "mlmodelc")]
        other = [make(sleeper.pid, "mlmodel")]
        unrelated = base / "onnxruntime-notes.txt"
        unrelated.write_bytes(b"x")

        n = cli.sweep_onnx_temp()
        assert n == 4, n
        assert not any(p.exists() for p in mine + gone), "file của mình và của tiến trình đã chết phải bị xóa"
        assert other[0].exists() and unrelated.exists(), "file của tiến trình còn sống và file lạ phải giữ"
    finally:
        sleeper.kill()
        sleeper.wait()
