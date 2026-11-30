"""Fail if an ELF file of a built core needs a system shared library the machine may not have.

  python3 tools/build-core/checks/shared-libs-check.py <directory> [--allow libGL.so.1 --allow libglib-2.0.so.0 ...]

Runs `ldd` on every ELF file under <directory> (without LD_LIBRARY_PATH: the core is meant to run without it, the libraries it needs beside
its own files are found through RUNPATH) and prints the libraries that are `not found`. A library named with --allow is expected to come
from the system; it is the list a package declares as dependencies. Exit 1 when an unallowed library is missing, 2 when nothing could be
checked. Run it inside a minimal container (only ca-certificates installed) to see what a clean machine lacks. Standard library only.
"""
from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

NOT_FOUND = re.compile(r"^\s*(\S+)\s+=>\s+not found\s*$")


def missing_libraries(ldd_output: str) -> list[str]:
    return [m.group(1) for line in ldd_output.splitlines() if (m := NOT_FOUND.match(line))]


def is_elf(path: Path) -> bool:
    try:
        with path.open("rb") as f:
            return f.read(4) == b"\x7fELF"
    except OSError:
        return False


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("directory", type=Path)
    ap.add_argument("--allow", action="append", default=[], help="library expected from the system (repeatable)")
    args = ap.parse_args()
    if not shutil.which("ldd"):
        print("Lỗi: không thấy ldd.", file=sys.stderr)
        return 2
    env = {k: v for k, v in os.environ.items() if k != "LD_LIBRARY_PATH"}
    files = sorted(p for p in args.directory.rglob("*") if p.is_file() and not p.is_symlink() and is_elf(p))
    if not files:
        print(f"Lỗi: không có tệp ELF nào trong {args.directory}.", file=sys.stderr)
        return 2
    # Wheels vendor their own libraries (`pillow.libs/libxcb-<hash>.so`) and the dynamic loader resolves them by name once the first one is
    # loaded, but `ldd` run on one vendored file alone cannot: a name that exists inside the tree is not a missing system library.
    vendored = {f.name for f in files}
    needs: dict[str, list[str]] = {}
    for f in files:
        out = subprocess.run(["ldd", str(f)], capture_output=True, text=True, env=env).stdout
        for lib in missing_libraries(out):
            if lib in vendored:
                continue
            needs.setdefault(lib, []).append(str(f.relative_to(args.directory)))
    print(f"{len(files)} tệp ELF; thiếu {len(needs)} thư viện hệ thống")
    bad = False
    for lib, users in sorted(needs.items()):
        allowed = lib in args.allow
        bad |= not allowed
        print(f"  {'cho phép' if allowed else 'THIẾU   '}  {lib}  ({len(users)} tệp, ví dụ {users[0]})")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
