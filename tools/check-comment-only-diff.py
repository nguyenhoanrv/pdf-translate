"""Prove that the working tree differs from a git revision only in comments.

    uv run python tools/check-comment-only-diff.py HEAD~1
    uv run python tools/check-comment-only-diff.py HEAD~1 --paths packages/core/src
    uv run python tools/check-comment-only-diff.py HEAD~1 --allow-non-code README.md docs --allow-trailing

Every file that differs between <rev> and the working tree is checked by type:

    .py                    `ast.dump` after dropping docstrings. A module that reads `__doc__` (argparse help, usage
                           text) keeps its module docstring, and one that reads `x.__doc__` keeps all of them, so a
                           translated user-facing docstring fails.
    .ts .tsx .js .mjs      whitespace-minified esbuild output (no comments) must be identical, and every changed line must be a
                           comment line: esbuild strips types, so a type-only edit would otherwise slip through.
    .rs .swift .css        changed lines must be whole comment lines (`//`, `///`, `//!`, `/* ... */`).
    .yml .yaml .toml .sh   changed lines must be whole `#` comment lines (also `.example`, `.gitignore`, Dockerfile).

A changed line mixing code and a trailing comment, whose code part is unchanged, is listed for manual review and fails
unless --allow-trailing is passed. Directive comments (`noqa`, `type: ignore`, `eslint-disable`, `@ts-expect-error`,
...) must stay identical everywhere. Added, deleted or renamed files fail, and so do files of other types unless they
match --allow-non-code. Exit 0 when every difference is comment-only, 1 otherwise, 2 on usage or git errors.
"""

from __future__ import annotations

import argparse
import ast
import difflib
import fnmatch
import json
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

TOOL_ROOT = Path(__file__).resolve().parent.parent  # where node_modules/esbuild lives
DOC_OWNERS = (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)
BLANK, COMMENT, MIXED, CODE = "blank", "comment", "mixed", "code"

# Comments that change tool behaviour. The directive and its codes must survive a translation untouched; the free-text
# reason after them (after " - " for noqa, after " -- " for eslint) may be translated.
RULES = r"(?:[ \t]*,?[ \t]*[A-Za-z@][\w@/.-]*)*"
DIRECTIVE = re.compile(
    r"noqa(?::[ \t]*[A-Z]+[0-9]+(?:[ \t]*,[ \t]*[A-Z]+[0-9]+)*)?|type:\s*ignore(?:\[[^\]]*\])?|pyright:\s*[\w-]+(?:\[[^\]]*\])?"
    r"|fmt:\s*(?:off|on|skip)|isort:\s*\w+|ruff:\s*\w+|pragma:?\s*no\s*cover|eslint-(?:disable|enable)[\w-]*"
    + RULES
    + r"|@ts-(?:ignore|expect-error|nocheck|check)|prettier-ignore|biome-ignore[ \t]+\S+|deno-lint-ignore[\w-]*"
    + RULES
    + r"|istanbul ignore[ \t]+\w+|c8 ignore[ \t]+\w+|@vite-ignore|[#@]__PURE__|@jsx\w*[ \t]+\S+|shellcheck[ \t]+\S+"
    r"|-\*-[^\n]*-\*-|yaml-language-server:[ \t]*\S+|rust-analyzer[^\n]*",
    re.ASCII,
)

# Reads [{loader, before, after}] on stdin, writes [{same, error}]: one node start for the whole batch.
ESBUILD_HELPER = r"""
const esbuild = require("esbuild");
let input = "";
process.stdin.on("data", (c) => (input += c));
process.stdin.on("end", () => {
  const out = JSON.parse(input).map(({ loader, before, after }) => {
    try {
      const opts = { loader, legalComments: "none", minifyWhitespace: true }; // unminified output keeps some JSDoc comments
      const a = esbuild.transformSync(before, opts).code;
      const b = esbuild.transformSync(after, opts).code;
      return { same: a === b, error: null };
    } catch (e) {
      return { same: false, error: String(e.message || e).split("\n")[0] };
    }
  });
  process.stdout.write(JSON.stringify(out));
});
"""


@dataclass(frozen=True)
class Style:
    markers: tuple[str, ...]  # line-comment openers
    block: bool  # `/* ... */` block comments
    blank_is_review: bool = False  # blank lines can be data (YAML block scalars, TOML multi-line strings)


SLASH = Style(("//",), block=True)
CSS = Style((), block=True)
HASH = Style(("#",), block=False)
HASH_DATA = Style(("#",), block=False, blank_is_review=True)
JS_LOADERS = {".ts": "ts", ".tsx": "tsx", ".js": "js", ".mjs": "js"}
LINE_STYLES = {".rs": SLASH, ".swift": SLASH, ".css": CSS, ".yml": HASH_DATA, ".yaml": HASH_DATA, ".toml": HASH_DATA}
LINE_STYLES |= {".sh": HASH, ".example": HASH} | dict.fromkeys(JS_LOADERS, SLASH)
NAMED_STYLES = {"Dockerfile": HASH, ".gitignore": HASH}


@dataclass
class Report:
    failures: list[str]
    reviews: list[str]


def git(cwd: Path, *args: str) -> str:
    proc = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        print(f"git {' '.join(args)} failed: {proc.stderr.strip()}", file=sys.stderr)
        raise SystemExit(2)
    return proc.stdout


def style_for(path: str) -> Style | None:
    name = Path(path).name
    return NAMED_STYLES.get(name) or LINE_STYLES.get(Path(path).suffix)


def classify(lines: list[str], style: Style) -> list[tuple[str, str]]:
    """Return (kind, code part) per line, tracking `/* */` blocks across lines. Strings are not lexed."""
    out: list[tuple[str, str]] = []
    in_block = False
    for i, line in enumerate(lines):
        s = line.strip()
        if in_block:
            end = s.find("*/")
            if end < 0:
                out.append((COMMENT, ""))
                continue
            in_block = False
            rest = s[end + 2 :].strip()
            out.append((COMMENT, "") if rest in ("", "}") else (MIXED, rest))  # `*/}` closes a JSX comment
            continue
        if not s:
            out.append((BLANK, ""))
        elif i == 0 and s.startswith("#!"):
            out.append((CODE, s))  # shebang
        elif s.startswith(style.markers) and style.markers:
            out.append((COMMENT, ""))
        elif style.block and s.startswith(("/*", "{/*")):
            body = s[s.index("/*") + 2 :]
            end = body.find("*/")
            if end < 0:
                in_block = True
                out.append((COMMENT, ""))
            else:
                rest = body[end + 2 :].strip()
                out.append((COMMENT, "") if rest in ("", "}") else (MIXED, rest))
        else:
            openers = [*style.markers, *(("/*",) if style.block else ())]
            hits = [p for p in (line.find(m) for m in openers) if p >= 0]
            if not hits:
                out.append((CODE, s))
                continue
            first = min(hits)
            out.append((MIXED, line[:first].strip()))
            if style.block and line.startswith("/*", first) and "*/" not in line[first + 2 :]:
                in_block = True
    return out


def check_lines(path: str, before: str, after: str, style: Style, report: Report) -> None:
    """Diff line by line; every changed line must be a comment, and unchanged lines must keep their kind."""
    old_lines, new_lines = before.splitlines(), after.splitlines()
    old_kinds, new_kinds = classify(old_lines, style), classify(new_lines, style)
    matcher = difflib.SequenceMatcher(None, old_lines, new_lines, autojunk=False)
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        where = f"{path}:{j1 + 1}"
        if tag == "equal":
            for k in range(i2 - i1):
                if old_kinds[i1 + k][0] != new_kinds[j1 + k][0]:
                    report.failures.append(f"{path}:{j1 + k + 1}: unchanged line is now {new_kinds[j1 + k][0]} (comment boundary moved)")
                    break
            continue
        old_side, new_side = old_kinds[i1:i2], new_kinds[j1:j2]
        kinds = {kind for kind, _ in old_side + new_side}
        if CODE in kinds:
            line = next(j for j, (kind, _) in enumerate(new_side + old_side) if kind == CODE)
            report.failures.append(f"{where}: code line changed (line {line + 1} of the hunk)")
        elif MIXED in kinds:
            old_code = [code for kind, code in old_side if kind == MIXED]
            new_code = [code for kind, code in new_side if kind == MIXED]
            if old_code != new_code:
                report.failures.append(f"{where}: code before a trailing comment changed")
            else:
                for j in range(j1, j2):
                    if new_kinds[j][0] == MIXED:
                        report.reviews.append(f"{path}:{j + 1}: trailing comment changed: {new_lines[j].strip()[:120]}")
        elif BLANK in kinds and style.blank_is_review:
            report.reviews.append(f"{where}: blank lines added or removed (can be data in this file type)")


def strip_docstrings(tree: ast.Module) -> str:
    """Drop docstrings that no code reads, return what still matters (`__doc__` read by the module itself survives)."""
    names = {n.id for n in ast.walk(tree) if isinstance(n, ast.Name)}
    attrs = {n.attr for n in ast.walk(tree) if isinstance(n, ast.Attribute)}
    keep_all = "__doc__" in attrs
    for node in ast.walk(tree):
        if keep_all or not isinstance(node, DOC_OWNERS) or not node.body:
            continue
        if isinstance(node, ast.Module) and "__doc__" in names:
            continue
        first = node.body[0]
        if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) and isinstance(first.value.value, str):
            node.body = node.body[1:]
    return "keep-all" if keep_all else ("keep-module" if "__doc__" in names else "strip")


def check_python(path: str, before: str, after: str, report: Report) -> None:
    try:
        old, new = ast.parse(before, filename=path), ast.parse(after, filename=path)
    except SyntaxError as e:
        report.failures.append(f"{path}:{e.lineno}: syntax error: {e.msg}")
        return
    old_doc, new_doc = ast.get_docstring(old, clean=False), ast.get_docstring(new, clean=False)
    mode = strip_docstrings(old)
    if strip_docstrings(new) != mode:
        report.failures.append(f"{path}: use of __doc__ changed")
        return
    if ast.dump(old) == ast.dump(new):
        return
    if mode != "strip" and old_doc != new_doc:
        report.failures.append(f"{path}:1: module docstring changed, but the module prints it through __doc__")
        return
    line = next((b.lineno for a, b in zip(old.body, new.body) if ast.dump(a) != ast.dump(b)), 1)
    report.failures.append(f"{path}:{line}: Python AST differs (docstrings ignored{'' if mode == 'strip' else ' except __doc__'})")


def run_esbuild(jobs: list[tuple[str, str, str, str]], report: Report) -> None:
    """Compare esbuild output for (path, loader, before, after), one node process for the batch."""
    if not jobs:
        return
    payload = json.dumps([{"loader": loader, "before": b, "after": a} for _, loader, b, a in jobs])
    try:
        proc = subprocess.run(["node", "-e", ESBUILD_HELPER], cwd=TOOL_ROOT, input=payload, capture_output=True, text=True, check=False)
    except FileNotFoundError:
        print("node not found; it is needed for .ts/.tsx/.js/.mjs files", file=sys.stderr)
        raise SystemExit(2) from None
    if proc.returncode != 0:
        print(f"esbuild helper failed (run `npm ci` at the repo root?): {proc.stderr.strip()[:500]}", file=sys.stderr)
        raise SystemExit(2)
    for (path, *_), result in zip(jobs, json.loads(proc.stdout), strict=True):
        if result["error"]:
            report.failures.append(f"{path}: esbuild could not parse it: {result['error']}")
        elif not result["same"]:
            report.failures.append(f"{path}: esbuild output differs (code changed, not only comments)")


def matches(path: str, patterns: list[str]) -> bool:
    return any(path == p.rstrip("/") or path.startswith(p.rstrip("/") + "/") or fnmatch.fnmatch(path, p) for p in patterns)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("rev", help="git revision to compare the working tree with, e.g. HEAD~1")
    parser.add_argument("--paths", nargs="+", default=[], metavar="PATH", help="only check these paths or prefixes")
    parser.add_argument("--allow-non-code", nargs="+", default=[], metavar="PATH", help="skip these paths, prefixes or globs")
    parser.add_argument("--allow-trailing", action="store_true", help="list changed trailing comments but do not fail on them")
    args = parser.parse_args(argv)

    root = Path(git(Path.cwd(), "rev-parse", "--show-toplevel").strip())
    fields = git(Path.cwd(), "diff", "--name-status", "-z", "--no-renames", args.rev, "--", *args.paths).split("\0")
    entries = list(zip(fields[0::2], fields[1::2]))
    report = Report([], [])
    js_jobs: list[tuple[str, str, str, str]] = []
    skipped: list[str] = []
    checked = 0
    for status, path in entries:
        if matches(path, args.allow_non_code):
            skipped.append(path)
            continue
        if status != "M":
            report.failures.append(f"{path}: file {'added' if status == 'A' else 'deleted' if status == 'D' else status}")
            continue
        is_python, style = path.endswith(".py"), style_for(path)
        if not is_python and style is None:
            report.failures.append(f"{path}: not covered (file type not handled; pass --allow-non-code to skip)")
            continue
        before = git(root, "show", f"{args.rev}:{path}")
        after = (root / path).read_text(encoding="utf-8")
        checked += 1
        old_directives, new_directives = DIRECTIVE.findall(before), DIRECTIVE.findall(after)
        if old_directives != new_directives:
            changed = sorted(set(old_directives) ^ set(new_directives)) or ["order or count"]
            report.failures.append(f"{path}: directive comments changed: {changed[:5]}")
        if style is None:
            check_python(path, before, after, report)
            continue
        check_lines(path, before, after, style, report)
        loader = JS_LOADERS.get(Path(path).suffix)
        if loader:
            js_jobs.append((path, loader, before, after))
    run_esbuild(js_jobs, report)

    for line in report.failures:
        print(f"FAIL {line}")
    for line in report.reviews:
        print(f"REVIEW {line}")
    if skipped:
        print(f"skipped (--allow-non-code): {len(skipped)} file(s)")
    failed = bool(report.failures) or (bool(report.reviews) and not args.allow_trailing)
    verdict = "NOT comment-only" if failed else "comment-only"
    print(f"{checked} file(s) checked against {args.rev}: {verdict} ({len(report.failures)} failure(s), {len(report.reviews)} to review)")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
