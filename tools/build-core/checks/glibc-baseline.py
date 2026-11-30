"""Fail if any ELF file of a built core (or an unpacked package) needs a glibc newer than the baseline the release supports.

  python3 tools/build-core/checks/glibc-baseline.py <directory> [--max 2.35]

Reads the versioned symbols (`GLIBC_x.y`) each ELF file imports with `objdump -T` (binutils) and prints the files that need the highest
version. Exit 1 when that version is above --max, 2 when there is nothing to check or objdump is missing. Standard library only; run it on
the Linux machine that built the core. The build runs on the oldest system the release supports (Ubuntu 22.04, glibc 2.35), so a wheel
that was built against a newer glibc is the usual cause of a failure: pin an older version of that package.
"""
from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
from pathlib import Path

GLIBC = re.compile(r"\(?GLIBC_(\d+)\.(\d+)(?:\.(\d+))?\)?")
ELF_MAGIC = b"\x7fELF"


def parse_version(text: str) -> tuple[int, ...]:
    return tuple(int(p) for p in text.split("."))


def needed_glibc(objdump_output: str) -> tuple[int, ...]:
    """Highest GLIBC_x.y among the *undefined* symbols (`*UND*`) of `objdump -T`: the ones the file needs from the system's libc.
    Defined versions (what a library itself exports) are not a requirement."""
    best: tuple[int, ...] = ()
    for line in objdump_output.splitlines():
        if "*UND*" not in line:
            continue
        for m in GLIBC.finditer(line):
            version = tuple(int(g) for g in m.groups() if g is not None)
            best = max(best, version)
    return best


def is_elf(path: Path) -> bool:
    try:
        with path.open("rb") as f:
            return f.read(4) == ELF_MAGIC
    except OSError:
        return False


def elf_files(root: Path) -> list[Path]:
    return sorted(p for p in root.rglob("*") if p.is_file() and not p.is_symlink() and is_elf(p))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("directory", type=Path)
    ap.add_argument("--max", default="2.35", help="highest glibc version allowed (default 2.35, Ubuntu 22.04)")
    args = ap.parse_args()
    if not shutil.which("objdump"):
        print("Lỗi: không thấy objdump (cài binutils).", file=sys.stderr)
        return 2
    limit = parse_version(args.max)
    files = elf_files(args.directory)
    if not files:
        print(f"Lỗi: không có tệp ELF nào trong {args.directory}.", file=sys.stderr)
        return 2
    worst: list[tuple[tuple[int, ...], Path]] = []
    for f in files:
        out = subprocess.run(["objdump", "-T", str(f)], capture_output=True, text=True).stdout
        worst.append((needed_glibc(out), f))
    worst.sort(key=lambda t: t[0], reverse=True)
    top = worst[0][0]
    print(f"{len(files)} tệp ELF; glibc cao nhất cần: {'.'.join(map(str, top)) or 'không có'} (giới hạn {args.max})")
    for version, f in worst[:5]:
        print(f"  {'.'.join(map(str, version)) or '-':>6}  {f.relative_to(args.directory)}")
    over = [(v, f) for v, f in worst if v > limit]
    if over:
        print(f"HỎNG: {len(over)} tệp cần glibc cao hơn {args.max}:")
        for v, f in over:
            print(f"  {'.'.join(map(str, v))}  {f.relative_to(args.directory)}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
