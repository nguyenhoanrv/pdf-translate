"""Check that every relative link in the project's Markdown docs points at a real file, and every #anchor at a real heading.

Usage: python3 tools/check-doc-links.py [FILE.md ...]

Without arguments it checks README.md, every .md under docs/, and the git-tracked READMEs of apps/, packages/ and tools/
(not the ones of built or installed dependencies). Links to http(s) and mailto are not fetched. Anchors follow GitHub's
heading slugs: lower case, punctuation other than `-` and `_` dropped, spaces turned into `-`, and `-1`, `-2`, ...
appended to repeated headings. Links inside fenced code blocks and inline code are ignored. Exit 1, listing file:line
and the broken link, when anything is broken. Standard library only.
"""

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LINK = re.compile(r"!?\[(?:[^\]\\]|\\.)*\]\(\s*<?([^)\s>]+)>?(?:\s+\"[^\"]*\")?\s*\)")
HEADING = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
FENCE = re.compile(r"^\s*(```|~~~)")
INLINE_CODE = re.compile(r"`+[^`]*`+")


def default_files() -> list[Path]:
    tracked = subprocess.run(
        ["git", "ls-files", "--", "README.md", "docs/*.md", "apps/**/README.md", "packages/**/README.md", "tools/**/README.md"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.split()
    untracked_docs = sorted((ROOT / "docs").rglob("*.md"))  # new pages are checked before they are committed
    files = {ROOT / f for f in tracked} | set(untracked_docs) | {ROOT / "README.md"}
    return sorted(f for f in files if f.is_file())


def prose_lines(path: Path) -> list[tuple[int, str]]:
    """Lines outside fenced code blocks, with their 1-based number."""
    out, fenced = [], False
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if FENCE.match(line):
            fenced = not fenced
            continue
        if not fenced:
            out.append((number, line))
    return out


def slug(text: str) -> str:
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", text)  # a link in a heading keeps only its text
    text = text.replace("`", "").strip().lower()
    text = "".join(ch for ch in text if ch.isalnum() or ch in " -_")
    return text.replace(" ", "-")


def anchors(path: Path, cache: dict[Path, set[str]]) -> set[str]:
    if path not in cache:
        seen: dict[str, int] = {}
        found = set()
        for _, line in prose_lines(path):
            m = HEADING.match(line)
            if not m:
                continue
            base = slug(m.group(2))
            n = seen.get(base, 0)
            seen[base] = n + 1
            found.add(base if n == 0 else f"{base}-{n}")
        cache[path] = found
    return cache[path]


def check(path: Path, cache: dict[Path, set[str]]) -> list[str]:
    problems = []
    for number, line in prose_lines(path):
        for m in LINK.finditer(INLINE_CODE.sub("", line)):
            target = m.group(1)
            if re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I):  # http:, https:, mailto:, ...
                continue
            file_part, _, anchor = target.partition("#")
            dest = (path.parent / file_part).resolve() if file_part else path
            where = f"{path.relative_to(ROOT) if path.is_relative_to(ROOT) else path}:{number}: {target}"
            if not dest.exists():
                problems.append(f"{where} (no such file)")
            elif anchor and dest.is_file() and dest.suffix == ".md" and anchor not in anchors(dest, cache):
                problems.append(f"{where} (no heading #{anchor})")
            elif anchor and dest.is_dir():
                problems.append(f"{where} (anchor on a directory)")
    return problems


def main() -> int:
    files = [Path(a).resolve() for a in sys.argv[1:]] or default_files()
    cache: dict[Path, set[str]] = {}
    problems = [p for f in files for p in check(f, cache)]
    for p in problems:
        print(p)
    print(f"doc links: {len(files)} file(s), {len(problems)} broken")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
