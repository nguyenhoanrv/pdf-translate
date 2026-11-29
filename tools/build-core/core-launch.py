"""Launcher of the bundled core, shared by macOS and Windows; build-core.py copies this file to `core/launch.py`.

  <core>/python/bin/python3 -B -s <core>/launch.py <command> ...       (macOS)
  <core>\\python\\python.exe -B -s <core>\\launch.py <command> ...      (Windows)

Every path is computed from this file's own location, so the whole core directory runs wherever it is moved. This file only sets
environment variables, then runs a fresh Python `python -s -m pdf_translate.cli <command> ...` (macOS: `execv`, same PID; Windows
has no real exec, so it runs a child process and returns its exit code). It goes through a fresh Python because:
- `-B` on this step keeps the app bundle read-only: Python writes bytecode for the modules loaded at startup before this file gets
  to set the bytecode directory. The second Python reads PYTHONPYCACHEPREFIX from the start and has no `-B`, so it and its child
  processes (pdf2zh_next's multiprocessing spawn takes the parent's flags) still write bytecode into the user's cache.
- The core's child processes (spawn, `python -m ocrmypdf`) only inherit environment variables; spawn re-imports the main module by
  the name `pdf_translate.cli`, exactly as when run with `-m`.
- PYTHONUTF8=1: on Windows, Python's piped stdout defaults to the machine's code page, which would garble the Vietnamese JSONL of
  `--progress-json`; UTF-8 mode also changes the default encoding of `open()`, for both the core and its child processes.

Standard library only, and only `os`, `sys` loaded on macOS, so this step is fast.
"""
import os
import sys


def pycache_dir() -> str | None:
    """Bytecode directory in the user's cache; None if there is none or it cannot be created."""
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
    """`extra_paths` go before the core's site-packages; only used by the check (recording the modules every process loaded)."""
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

        # stdin, stdout, stderr connect straight to the child process (the app writes `assist --stdio` requests to stdin and
        # reads JSONL from stdout).
        child = subprocess.Popen(cmd, stdin=sys.stdin, stdout=sys.stdout, stderr=sys.stderr)
        while True:
            try:
                code = child.wait()
                break
            except KeyboardInterrupt:  # Ctrl+C in the console window also reaches the child: wait for it to finish cleaning up
                continue
        # Windows exit codes are unsigned 32-bit numbers (errors like 0xC0000005); sys.exit takes a signed 32-bit number, so
        # convert to the matching negative value.
        sys.exit(code - (1 << 32) if code >= 1 << 31 else code)
    os.execv(sys.executable, cmd)


if __name__ == "__main__":
    main()
