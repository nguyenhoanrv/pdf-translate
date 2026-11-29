"""Check that a formatting or lint-fix change left every Python file's syntax tree untouched.

For each `.py` file that differs between a git revision and the working tree, parse both versions and compare
`ast.dump`. Docstrings are normalised with `inspect.cleandoc` first, because `ruff format` re-indents them (the
string value changes, the behaviour does not). Anything else that differs is reported, and the exit code is 1.

    uv run python tools/check-ast-equal.py            # against HEAD
    uv run python tools/check-ast-equal.py HEAD~1     # against another revision

Two looser modes, for changes that are allowed to touch one kind of node:

    --imports   each run of consecutive import statements is compared as a sorted set of imported names (isort
                reorders and merges them). Names that disappear are listed (unused-import removal); a name that
                appears, or any other difference, fails.
    --reflow    docstrings are compared with all whitespace collapsed (a long docstring line wrapped in two).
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
Imported = tuple[str, str, int, str, str]  # (kind, module, level, name, asname)


def git(*args: str) -> str:
    proc = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise SystemExit(f"git {' '.join(args)} failed: {proc.stderr.strip()}")
    return proc.stdout


def normalise_docstrings(tree: ast.AST, reflow: bool) -> None:
    for node in ast.walk(tree):
        if not isinstance(node, DOC_OWNERS) or not node.body:
            continue
        first = node.body[0]
        if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) and isinstance(first.value.value, str):
            text = inspect.cleandoc(first.value.value)
            first.value.value = " ".join(text.split()) if reflow else text


def imported_names(node: ast.Import | ast.ImportFrom) -> list[Imported]:
    if isinstance(node, ast.Import):
        return [("import", "", 0, a.name, a.asname or "") for a in node.names]
    return [("from", node.module or "", node.level, a.name, a.asname or "") for a in node.names]


def all_imports(tree: ast.AST) -> set[Imported]:
    return {n for node in ast.walk(tree) if isinstance(node, (ast.Import, ast.ImportFrom)) for n in imported_names(node)}


def canonical_imports(tree: ast.AST, drop: set[Imported]) -> None:
    """Replace each run of consecutive imports by one sorted pseudo-statement, leaving out the names in `drop`."""
    for node in ast.walk(tree):
        for field in ("body", "orelse", "finalbody"):
            body = getattr(node, field, None)
            if not isinstance(body, list):
                continue
            out: list[ast.stmt] = []
            run: list[Imported] = []
            for stmt in [*body, None]:
                if isinstance(stmt, (ast.Import, ast.ImportFrom)):
                    run.extend(imported_names(stmt))
                    continue
                kept = sorted(set(run) - drop)
                if kept:
                    out.append(ast.Expr(ast.Constant(repr(kept))))
                run = []
                if stmt is not None:
                    out.append(stmt)
            setattr(node, field, out)


def dump(tree: ast.AST, reflow: bool, drop: set[Imported] | None) -> str:
    normalise_docstrings(tree, reflow)
    if drop is not None:
        canonical_imports(tree, drop)
    return ast.dump(tree, include_attributes=False)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("rev", nargs="?", default="HEAD", help="git revision to compare the working tree with")
    parser.add_argument("--imports", action="store_true", help="compare import runs as sets; list removed names")
    parser.add_argument("--reflow", action="store_true", help="compare docstrings with whitespace collapsed")
    args = parser.parse_args(argv)

    changed = [p for p in git("diff", "--name-only", "--diff-filter=M", args.rev, "--", "*.py").splitlines() if p]
    added_or_removed = [p for p in git("diff", "--name-only", "--diff-filter=ADR", args.rev, "--", "*.py").splitlines() if p]
    if added_or_removed:
        print("added, deleted or renamed files (not a formatting-only change):", *added_or_removed, sep="\n  ")
        return 1

    differ = []
    for rel in changed:
        old = ast.parse(git("show", f"{args.rev}:{rel}"), filename=rel)
        new = ast.parse((ROOT / rel).read_text(encoding="utf-8"), filename=rel)
        drop: set[Imported] | None = None
        if args.imports:
            old_names, new_names = all_imports(old), all_imports(new)
            if new_names - old_names:
                print(f"{rel}: imports added: {sorted(new_names - old_names)}")
                differ.append(rel)
                continue
            drop = old_names - new_names
            for kind, module, level, name, asname in sorted(drop):
                where = f"from {'.' * level}{module} " if kind == "from" else ""
                print(f"{rel}: removed {where}import {name}{f' as {asname}' if asname else ''}")
        before = dump(old, args.reflow, drop)
        after = dump(new, args.reflow, set() if args.imports else None)
        if before != after:
            differ.append(rel)
    for rel in differ:
        print(f"AST differs: {rel}")
    print(f"{len(changed) - len(differ)}/{len(changed)} changed files have the same AST (docstrings normalised)")
    return 1 if differ else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
