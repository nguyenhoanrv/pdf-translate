"""List the top-level packages in the bundled core's site-packages that no process loaded, with their sizes.

  python3 tools/build-core/checks/bundled-unused-report.py <core directory> <directory of mods-*.txt>

The input is the files written by tools/build-core/checks/bundled-trace/sitecustomize.py (one module name per line). Standard library only,
runs with the core's own python.
"""
import os
import sys

MB = 1 << 20


def tree_size(path: str) -> int:
    if os.path.isfile(path):
        return os.path.getsize(path)
    total = 0
    for d, _, files in os.walk(path):
        for f in files:
            p = os.path.join(d, f)
            if not os.path.islink(p):
                total += os.path.getsize(p)
    return total


def main() -> None:
    core, mods_dir = sys.argv[1], sys.argv[2]
    site = os.path.join(core, "site-packages")
    used: set[str] = set()
    for name in os.listdir(mods_dir):
        with open(os.path.join(mods_dir, name), encoding="utf-8") as f:
            for line in f:
                used.add(line.rstrip("\n").split("\t", 1)[0].split(".", 1)[0])
    rows = []
    for entry in os.listdir(site):
        if entry.endswith((".dist-info", ".pth", ".libs")) or entry in ("__pycache__", "bin"):
            continue
        top = entry[:-3] if entry.endswith(".py") else entry.split(".", 1)[0]
        if top not in used:
            rows.append((tree_size(os.path.join(site, entry)), entry))
    rows.sort(reverse=True)
    processes = len(os.listdir(mods_dir))
    print(f"== gói không được nạp ({processes} tiến trình đã ghi): {sum(s for s, _ in rows) / MB:.1f} MB")
    for size, entry in rows:
        print(f"  {size / MB:7.1f} MB  {entry}")


if __name__ == "__main__":
    main()
