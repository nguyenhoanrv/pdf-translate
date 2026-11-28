"""Check that a formatting-only change left every Python file's syntax tree untouched.

For each `.py` file that differs between a git revision and the working tree, parse both versions and compare
`ast.dump`. Docstrings are normalised with `inspect.cleandoc` first, because `ruff format` re-indents them (the
string value changes, the behaviour does not). Anything else that differs is reported, and the exit code is 1.

    uv run python tools/check-ast-equal.py            # against HEAD
    uv run python tools/check-ast-equal.py HEAD~1     # against another revision
"""

from __future__ import annotations

import argparse
import ast
import inspect
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOC_OWNERS = (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)


def git(*args: str) -> str:
    proc = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise SystemExit(f"git {' '.join(args)} failed: {proc.stderr.strip()}")
    return proc.stdout


def normalised_dump(source: str, name: str) -> str:
    tree = ast.parse(source, filename=name)
    for node in ast.walk(tree):
        if not isinstance(node, DOC_OWNERS) or not node.body:
            continue
        first = node.body[0]
        if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) and isinstance(first.value.value, str):
            first.value.value = inspect.cleandoc(first.value.value)
    return ast.dump(tree, include_attributes=False)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("rev", nargs="?", default="HEAD", help="git revision to compare the working tree with")
    args = parser.parse_args(argv)

    changed = [p for p in git("diff", "--name-only", "--diff-filter=M", args.rev, "--", "*.py").splitlines() if p]
    added_or_removed = [p for p in git("diff", "--name-only", "--diff-filter=ADR", args.rev, "--", "*.py").splitlines() if p]
    if added_or_removed:
        print("added, deleted or renamed files (not a formatting-only change):", *added_or_removed, sep="\n  ")
        return 1

    differ = []
    for rel in changed:
        before = normalised_dump(git("show", f"{args.rev}:{rel}"), rel)
        after = normalised_dump((ROOT / rel).read_text(encoding="utf-8"), rel)
        if before != after:
            differ.append(rel)
    for rel in differ:
        print(f"AST differs: {rel}")
    print(f"{len(changed) - len(differ)}/{len(changed)} changed files have the same AST (docstrings normalised)")
    return 1 if differ else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
