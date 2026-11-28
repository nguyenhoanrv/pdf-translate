"""Dựng lõi Python tự chứa cho app: Python di động + thư viện đã khoá + model OCR + font/model BabelDOC, để app chạy trên máy
không có uv, không có repo và không cần mạng (trừ lời gọi LLM). Chạy trên macOS chip Apple và Windows x64; lõi dựng ra chỉ chạy
trên đúng nền của máy dựng (thư viện nhị phân là bản của nền đó).

  uv run python tools/build-core/build-core.py [thư mục ra]      (mặc định apps/desktop/src-tauri/resources/core)

Cần uv và mạng ở lúc dựng (tải thư viện và model); chạy lại thì dựng lại từ đầu, phần đã tải được giữ trong apps/desktop/.build-cache.
Kiểm lõi vừa dựng: `uv run python tools/build-core/checks/bundled-core-check.py` (mọi đường lệnh trong môi trường sạch, in kích thước).

Kết quả (macOS khoảng 670 MB, nén gzip khoảng 290 MB):
  launch.py              lệnh khởi chạy (tools/build-core/core-launch.py): `python -B -s launch.py <lệnh>` đặt PYTHONPATH, đường tới
                         model và thư mục bytecode theo vị trí của chính nó rồi chạy `python -m pdf_translate.cli`
  bin/pdf-translate      (macOS) hay bin/pdf-translate.cmd (Windows): gọi launch.py, cho người dùng dòng lệnh; app không dùng
  python/                CPython di động của uv (python-build-standalone), bỏ pip, Tk, idle; Windows thêm DLL runtime Visual C++
  site-packages/         thư viện của uv.lock (không dev) và pdf_translate, đã cắt gói không dùng, thêm core-shims/ (skimage rút
                         gọn); không có bytecode (biên dịch vào cache của người dùng ở lần chạy đầu); trên macOS thư viện nhị phân
                         đã strip và ký ad-hoc
  models/rapidocr/       hai file onnx của RapidOCR
  models/babeldoc/       font họ tiếng Anh và một font ký hiệu, model bố cục, cmap, tiktoken của BabelDOC
"""
from __future__ import annotations

import os
import platform
import re
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = next(p for p in HERE.parents if (p / "uv.lock").is_file())  # repository root
CORE = ROOT / "packages" / "core"
CACHE = ROOT / "apps" / "desktop" / ".build-cache"
PYVER = "3.12"
WINDOWS = sys.platform == "win32"

# Gói không dùng: không đường nào của lõi nạp chúng (`tools/build-core/checks/bundled-core-check.py --trace` ghi module của mọi tiến trình qua mọi
# lệnh; chạy lại bài đó sau mỗi lần nâng pdf2zh_next, BabelDOC hay litellm-core). Theo nhóm:
# - giao diện web gradio của pdf2zh_next và các phụ thuộc kéo theo của nó và của pandas, sklearn: gradio gradio_client gradio_pdf
#   gradio_i18n langcodes language_data marisa_trie pandas pytz narwhals sklearn rapidfuzz Levenshtein rtree typer pydub
# - nhà dịch khác của pdf2zh_next (lõi luôn gọi kiểu OpenAI-compatible qua proxy soát): deepl ollama xinference_client tencentcloud
# - Hugging Face Hub: chỉ litellm nạp khi đếm token cho một model Bedrock; BabelDOC khai phụ thuộc nhưng không import
# - joblib: pdf2zh_next chỉ nạp trên Windows, trong try/except, để chặn cửa sổ PowerShell bật lên dưới pythonw.exe (lõi chạy
#   python.exe); PyObjCTest: dữ liệu thử của PyObjC; bin: lệnh của các gói, lõi không gọi
# Giữ azure, fastapi, starlette, websockets, opentelemetry: litellm nạp chúng theo cấu hình người dùng (model azure/, lỗi guardrail).
PRUNE_PACKAGES = """gradio gradio_client gradio_pdf gradio_i18n langcodes language_data marisa_trie pandas pytz narwhals sklearn
rapidfuzz Levenshtein rtree typer pydub deepl ollama xinference_client tencentcloud huggingface_hub hf_xet fsspec joblib PyObjCTest
bin""".split()
# BabelDOC chỉ dùng skimage.metrics.structural_similarity (rust_scan_service.py); scikit-image kéo theo scipy, networkx, imageio,
# tifffile. Thay bằng bản rút gọn trong core-shims (tools/build-core/checks/test_ssim_shim.py so với bản thật).
SKIMAGE_STACK = "skimage scipy scipy.libs networkx imageio tifffile lazy_loader".split()


def die(msg: str) -> None:
    sys.exit(f"Lỗi: {msg}")


def step(msg: str) -> None:
    print(f"== {msg}", flush=True)


def run(cmd: list, **kw) -> subprocess.CompletedProcess:
    return subprocess.run([str(c) for c in cmd], check=True, **kw)


def rm(*paths: Path) -> None:
    for p in paths:
        if p.is_dir() and not p.is_symlink():
            shutil.rmtree(p)
        elif p.exists() or p.is_symlink():
            p.unlink()


def portable_python() -> Path:
    """Thư mục CPython của uv (không phải python của .venv trong repo, thứ `uv python find` có thể trả về)."""
    target = {("Darwin", "arm64"): "macos-aarch64", ("Windows", "AMD64"): "windows-x86_64"}.get((platform.system(), platform.machine()))
    if target is None:
        die(f"chưa hỗ trợ dựng lõi trên {platform.system()} {platform.machine()} (chỉ macOS chip Apple và Windows x64).")
    run(["uv", "python", "install", PYVER], stdout=subprocess.DEVNULL)
    base = Path(subprocess.run(["uv", "python", "dir"], check=True, capture_output=True, text=True).stdout.strip())
    pattern = re.compile(rf"cpython-{re.escape(PYVER)}\.(\d+)-{target}-none$")
    found = sorted((int(m.group(1)), p) for p in base.iterdir() if (m := pattern.match(p.name)))
    if not found:
        die(f"không thấy CPython {PYVER} của uv ({target}) trong {base}.")
    return found[-1][1]


class Layout:
    """Đường dẫn trong thư mục python/ theo bố cục của python-build-standalone trên từng nền."""

    def __init__(self, py: Path) -> None:
        self.root = py
        if WINDOWS:
            self.exe, self.stdlib = py / "python.exe", py / "Lib"
        else:
            self.exe, self.stdlib = py / "bin" / "python3", py / "lib" / f"python{PYVER}"

    def extras(self) -> list[Path]:
        """Trình cài gói, giao diện Tk, idle và công cụ dòng lệnh đi kèm Python di động; lõi không dùng cái nào."""
        lib = self.stdlib
        common = [*lib.glob("site-packages/pip*"), *(lib / d for d in ("idlelib", "ensurepip", "tkinter", "turtledemo"))]
        py = self.root
        if WINDOWS:
            return [*common, py / "tcl", py / "include", py / "libs", py / "Scripts", *py.glob("DLLs/_tkinter*"), *py.glob("DLLs/tcl*.dll"),
                    *py.glob("DLLs/tk*.dll")]
        return [*common, *lib.glob("lib-dynload/_tkinter*"), *(py / "lib").glob("tcl9*"), *(py / "lib").glob("tk9*"),
                *(py / "lib").glob("thread*"), *(py / "lib").glob("itcl*"), *(py / "lib").glob("libtcl9*"), *(py / "lib").glob("libtk9*"),
                py / "lib" / "pkgconfig", py / "include", py / "share",
                *(py / "bin" / n for n in ("pip", "pip3", f"pip{PYVER}", "idle3", f"idle{PYVER}", "2to3", f"2to3-{PYVER}", "pydoc3", f"pydoc{PYVER}"))]


def install_packages(layout: Layout, sp: Path) -> None:
    step("Cài thư viện theo uv.lock")
    req = CACHE / "requirements.txt"
    run(["uv", "export", "--frozen", "--package", "pdf-translate", "--no-dev", "--no-editable", "--no-emit-project", "--no-hashes", "-o", req], cwd=ROOT,
        stdout=subprocess.DEVNULL)
    # --link-mode copy: bước strip và ký bên dưới sửa file tại chỗ, không được lan vào cache của uv nếu người dựng đặt UV_LINK_MODE=hardlink
    common = ["uv", "pip", "install", "--python", layout.exe, "--target", sp, "--no-deps", "--link-mode", "copy", "-q"]
    run([*common, "-r", req])
    run([*common, CORE])


def prune(layout: Layout, sp: Path) -> None:
    step("Cắt gói không dùng")
    for pkg in PRUNE_PACKAGES:
        rm(sp / pkg, *sp.glob(f"{pkg}.cp*.so"), *sp.glob(f"{pkg}.cp*.pyd"))  # vài gói chỉ là một file thư viện nhị phân
    rm(*(d for d in sp.rglob("*") if d.is_dir() and d.name in ("tests", "test")))

    step("Cắt phần thừa")
    # Wheel của rapidocr mang sẵn model, trùng hệt models/rapidocr bên dưới; rapid_engine luôn trỏ Global.model_root_dir vào đó.
    rm(*sp.glob("rapidocr/models/*.onnx"))
    rm(*layout.extras())
    # Công cụ dev của onnxruntime (chuyển đổi, lượng tử hoá model), giao diện web quản trị của proxy litellm, mã nguồn C chỉ cần lúc biên dịch.
    rm(*(sp / "onnxruntime" / d for d in ("transformers", "tools", "quantization")), sp / "litellm" / "proxy" / "_experimental" / "out")
    rm(*(f for f in sp.rglob("*") if f.suffix in (".c", ".h", ".pyx", ".pxd") and f.is_file()))
    rm(*(sp / d for d in SKIMAGE_STACK))
    shutil.copytree(HERE / "core-shims", sp, dirs_exist_ok=True)


def fetch_models(layout: Layout, out: Path, sp: Path) -> None:
    stage = CACHE / "home"
    step(f"Model OCR và font BabelDOC (tải một lần vào {stage})")
    stage.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "HOME": str(stage), "USERPROFILE": str(stage), "PYTHONPATH": str(sp)}
    run([layout.exe, "-c", "from pdf_translate import rapid_engine\n"
                           "from babeldoc.assets.assets import warmup\n"
                           "rapid_engine.get_engine()  # hai model onnx vào ~/.cache/pdf-translate/rapidocr\n"
                           "warmup()  # font, model bố cục, cmap, tiktoken vào ~/.cache/babeldoc\n"], env=env)
    rapid = out / "models" / "rapidocr"
    rapid.mkdir(parents=True)
    for onnx in (stage / ".cache" / "pdf-translate" / "rapidocr").glob("*.onnx"):
        shutil.copy2(onnx, rapid)
    babeldoc = out / "models" / "babeldoc"
    shutil.copytree(stage / ".cache" / "babeldoc", babeldoc, ignore=shutil.ignore_patterns("working", "cache.v1.db*"))
    # Chỉ các font trong KEEP_FONTS: họ tiếng Anh và một font ký hiệu (pdf_translate/babeldoc_fonts.py giải thích vì sao); cache của
    # các lần dựng cũ có thể còn cả bộ font CJK.
    keep = subprocess.run([str(layout.exe), "-c", "from pdf_translate.babeldoc_fonts import KEEP_FONTS; print('\\n'.join(KEEP_FONTS))"],
                          env=env, check=True, capture_output=True, text=True).stdout.split()
    for font in (babeldoc / "fonts").iterdir():
        if font.name not in keep:
            rm(font)
    have = sorted(f.name for f in (babeldoc / "fonts").iterdir())
    if have != sorted(keep):
        die(f"models/babeldoc/fonts không khớp KEEP_FONTS: thiếu {sorted(set(keep) - set(have))}.")


def write_launchers(out: Path) -> None:
    shutil.copy2(HERE / "core-launch.py", out / "launch.py")
    (out / "bin").mkdir()
    if WINDOWS:
        (out / "bin" / "pdf-translate.cmd").write_text(
            '@echo off\r\nrem Lệnh khởi chạy lõi cho người dùng dòng lệnh; mọi thiết lập nằm trong launch.py.\r\n'
            '"%~dp0..\\python\\python.exe" -B -s "%~dp0..\\launch.py" %*\r\n', encoding="utf-8")
    else:
        sh = out / "bin" / "pdf-translate"
        sh.write_text('#!/bin/sh\n# Lệnh khởi chạy lõi cho người dùng dòng lệnh; mọi thiết lập nằm trong launch.py.\n'
                      'here=$(cd "$(dirname "$0")/.." && pwd -P)\n'
                      'exec "$here/python/bin/python3" -B -s "$here/launch.py" "$@"\n', encoding="utf-8")
        sh.chmod(0o755)
    shutil.copy2(ROOT / ".env.example", out / ".env.example")  # app lấy file mẫu cấu hình ở đây khi máy không có repo


def strip_and_sign(out: Path, layout: Layout) -> None:
    """macOS: ký hiệu cục bộ chiếm khoảng 15% thư viện nhị phân. strip làm hỏng chữ ký, và macOS giết ngay tiến trình nạp thư viện có
    chữ ký hỏng (thử: import cv2 chết), nên ký ad-hoc lại từng file rồi kiểm; một file không ký được là dựng lỗi."""
    step("Strip và ký lại thư viện nhị phân")
    exe = layout.root / "bin" / f"python{PYVER}"
    libs = [f for f in out.rglob("*") if f.is_file() and not f.is_symlink() and (f.suffix in (".so", ".dylib") or f == exe)]
    for lib in libs:
        subprocess.run(["strip", "-x", lib], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)  # vài file không có gì để strip
        if subprocess.run(["codesign", "--force", "--sign", "-", lib], capture_output=True).returncode:
            die(f"không ký được {lib}.")
        if subprocess.run(["codesign", "--verify", lib], capture_output=True).returncode:
            die(f"chữ ký hỏng sau khi ký: {lib}.")


def bundle_vc_runtime(layout: Layout) -> None:
    """Windows: onnxruntime và opencv cần thư viện C++ của Visual C++ (msvcp140.dll...) mà wheel không kèm và máy sạch có thể chưa
    cài. Chép bộ DLL runtime từ thư mục Redist của Visual Studio trên máy dựng vào cạnh python.exe (Microsoft cho phép kèm theo app
    kiểu này; Windows tìm DLL phụ thuộc của extension trong thư mục của python.exe). File Python di động đã có thì giữ."""
    step("Thư viện Visual C++ cạnh python.exe")
    roots = [Path(os.environ.get(v, "")) / "Microsoft Visual Studio" for v in ("ProgramFiles", "ProgramFiles(x86)")]
    found = sorted((p for r in roots for p in r.glob("*/*/VC/Redist/MSVC/*/x64/Microsoft.VC*.CRT") if p.is_dir()),
                   key=lambda p: [int(x) for x in re.findall(r"\d+", p.parent.parent.name)])
    if not found:
        die("không thấy thư mục VC/Redist/MSVC/*/x64/Microsoft.VC*.CRT của Visual Studio (cài Visual Studio Build Tools).")
    for dll in found[-1].glob("*.dll"):
        if not (layout.root / dll.name).exists():
            shutil.copy2(dll, layout.root)
    print(f"  từ {found[-1]}")


def tree_mb(path: Path) -> int:
    return sum(f.lstat().st_size for f in path.rglob("*") if f.is_file() and not f.is_symlink()) >> 20


def main() -> None:
    if not shutil.which("uv"):
        die("không thấy uv. Cài từ https://docs.astral.sh/uv/.")
    out = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "apps" / "desktop" / "src-tauri" / "resources" / "core"
    if out == Path(out.anchor) or out in (ROOT, CORE, HERE):
        die(f"thư mục ra không hợp lệ: {out}")
    py_home = portable_python()
    step(f"Python di động {py_home.name}")

    step(f"Dựng lại {out}")
    rm(out)
    out.mkdir(parents=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    (out / ".gitkeep").touch()  # Tauri đòi thư mục resources có mặt ngay cả khi chưa dựng lõi; file này được commit
    shutil.copytree(py_home, out / "python", symlinks=True)
    layout = Layout(out / "python")
    sp = out / "site-packages"

    install_packages(layout, sp)
    prune(layout, sp)
    fetch_models(layout, out, sp)
    # Không gói bytecode (khoảng 160 MB, nằm cạnh chính các file .py): launch.py để Python biên dịch vào cache của người dùng ở lần
    # chạy đầu (chậm thêm khoảng 3 giây một lần). Bước tải model ở trên đã ghi __pycache__ vào cây này, nên xoá sau nó.
    step("Bỏ bytecode")
    rm(*(d for d in out.rglob("__pycache__") if d.is_dir()))
    write_launchers(out)
    if sys.platform == "darwin":
        strip_and_sign(out, layout)
    if WINDOWS:
        bundle_vc_runtime(layout)

    step("Kích thước")
    for part in (out / "python", sp, out / "models" / "rapidocr", out / "models" / "babeldoc"):
        print(f"  {tree_mb(part):6d} MB  {part}")
    print(f"  {tree_mb(out):6d} MB  tổng")


if __name__ == "__main__":
    main()
