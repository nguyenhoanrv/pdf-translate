"""Tests for tools/check-comment-only-diff.py, each in a throw-away git repo.

Not in the default pytest testpaths (tools/ is not collected); run it explicitly:

    uv run pytest tools/test_check_comment_only_diff.py -q
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

TOOL = Path(__file__).resolve().parent / "check-comment-only-diff.py"

ORIGINAL = {
    "pkg/cli.py": '"""Dịch PDF.\n\nCách dùng: pdf-translate in.pdf"""\nimport argparse\n\n'
    "def main():\n    # phân tích tham số\n    argparse.ArgumentParser(description=__doc__)\n",
    "pkg/lib.py": '"""Thư viện."""\n\n\ndef f(x):\n    """Trả về x."""\n    return "giá trị" + x  # cộng chuỗi\n',
    "web/a.ts": '// chú thích\n/**\n * khối\n */\nexport const label: string = "Xin chào"; // đuôi\n',
    "web/b.tsx": 'export function B() {\n  return (\n    <div>\n      {/* chú thích JSX */}\n      <p title="x">chữ</p>\n    </div>\n  );\n}\n',
    "web/c.mjs": '// chú thích\nexport default "abc";\n',
    "src/main.rs": '//! Mô-đun.\n/// Hàm.\nfn main() {\n    /* khối\n       nhiều dòng */\n    let s = "chuỗi"; // đuôi\n    println!("{}", s);\n}\n',
    "ci.yml": "# chú thích\nname: CI\non: push\njobs:\n  a:\n    runs-on: ubuntu-latest  # máy\n",
    "cfg.toml": '# chú thích\n[tool]\nname = "abc"\n',
    "style.css": '/* chú thích */\n.a {\n  color: #ff0000; /* đỏ */\n  content: "x";\n}\n',
    "run.sh": '#!/bin/sh\n# chú thích\necho "xin chào"\n',
}

COMMENT_ONLY = {
    "pkg/lib.py": ('"""Thư viện."""', '"""Library."""'),
    "pkg/cli.py": ("# phân tích tham số", "# parse arguments"),
    "web/a.ts": ("// chú thích\n/**\n * khối\n */", "// comment\n/**\n * block\n * second line\n */"),
    "web/b.tsx": ("{/* chú thích JSX */}", "{/* JSX comment */}"),
    "web/c.mjs": ("// chú thích", "// comment"),
    "src/main.rs": ("//! Mô-đun.\n/// Hàm.", "//! Module.\n/// Function."),
    "ci.yml": ("# chú thích", "# comment"),
    "cfg.toml": ("# chú thích", "# comment"),
    "style.css": ("/* chú thích */", "/* comment */"),
    "run.sh": ("# chú thích", "# comment"),
}

ONE_CHAR_IN_STRING = {
    "pkg/lib.py": ('"giá trị"', '"giá trí"'),
    "web/a.ts": ('"Xin chào"', '"Xin chàp"'),
    "web/b.tsx": ('title="x"', 'title="y"'),
    "web/c.mjs": ('"abc"', '"abd"'),
    "src/main.rs": ('"chuỗi"', '"chuỗa"'),
    "ci.yml": ("name: CI", "name: CJ"),
    "cfg.toml": ('"abc"', '"abd"'),
    "style.css": ('"x"', '"y"'),
    "run.sh": ('"xin chào"', '"xin chàp"'),
}


def git(repo: Path, *args: str) -> None:
    subprocess.run(["git", *args], cwd=repo, check=True, capture_output=True)


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    git(tmp_path, "init", "-q")
    git(tmp_path, "config", "user.email", "test@example.invalid")
    git(tmp_path, "config", "user.name", "test")
    for rel, text in ORIGINAL.items():
        (tmp_path / rel).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / rel).write_text(text, encoding="utf-8")
    git(tmp_path, "add", "-A")
    git(tmp_path, "commit", "-qm", "base")
    return tmp_path


def edit(repo: Path, rel: str, old: str, new: str) -> None:
    path = repo / rel
    text = path.read_text(encoding="utf-8")
    assert old in text, (rel, old)
    path.write_text(text.replace(old, new, 1), encoding="utf-8")


def check(repo: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, str(TOOL), "HEAD", *args], cwd=repo, capture_output=True, text=True, check=False)


def test_comment_only_changes_pass_for_every_type(repo: Path) -> None:
    for rel, (old, new) in COMMENT_ONLY.items():
        edit(repo, rel, old, new)
    result = check(repo)
    assert result.returncode == 0, result.stdout + result.stderr
    assert f"{len(COMMENT_ONLY)} file(s) checked" in result.stdout


def test_comment_only_change_committed_passes_against_parent(repo: Path) -> None:
    edit(repo, "src/main.rs", "/* khối\n       nhiều dòng */", "/* block\n       several\n       lines */")
    git(repo, "commit", "-qam", "translate")
    result = subprocess.run([sys.executable, str(TOOL), "HEAD~1"], cwd=repo, capture_output=True, text=True, check=False)
    assert result.returncode == 0, result.stdout


@pytest.mark.parametrize("rel", sorted(ONE_CHAR_IN_STRING))
def test_one_char_in_a_string_fails(repo: Path, rel: str) -> None:
    edit(repo, rel, *ONE_CHAR_IN_STRING[rel])
    result = check(repo)
    assert result.returncode == 1, result.stdout
    assert rel in result.stdout


def test_docstring_read_through_doc_fails(repo: Path) -> None:
    edit(repo, "pkg/cli.py", "Dịch PDF.", "Translate a PDF.")
    result = check(repo)
    assert result.returncode == 1
    assert "pkg/cli.py:1: module docstring changed" in result.stdout


def test_docstring_of_ordinary_module_passes(repo: Path) -> None:
    edit(repo, "pkg/lib.py", '"""Trả về x."""', '"""Return x."""')
    assert check(repo).returncode == 0


def test_type_only_change_in_ts_fails_even_though_esbuild_strips_types(repo: Path) -> None:
    edit(repo, "web/a.ts", "label: string", "label: String")
    result = check(repo)
    assert result.returncode == 1
    assert "web/a.ts" in result.stdout


def test_closing_a_block_comment_early_fails(repo: Path) -> None:
    edit(repo, "src/main.rs", "/* khối\n", "/* khối */\n")
    assert check(repo).returncode == 1


def test_css_hex_colour_is_code(repo: Path) -> None:
    edit(repo, "style.css", "#ff0000", "#ff0001")
    assert check(repo).returncode == 1


def test_trailing_comment_is_review_unless_allowed(repo: Path) -> None:
    edit(repo, "src/main.rs", "// đuôi", "// trailing")
    result = check(repo)
    assert result.returncode == 1
    assert "REVIEW src/main.rs:6" in result.stdout
    assert check(repo, "--allow-trailing").returncode == 0


def test_directive_comment_change_fails(repo: Path) -> None:
    edit(repo, "pkg/lib.py", "# cộng chuỗi", "# noqa: E501")
    result = check(repo)
    assert result.returncode == 1
    assert "directive" in result.stdout


def test_uncovered_and_added_files(repo: Path) -> None:
    (repo / "notes.md").write_text("# a\n", encoding="utf-8")
    git(repo, "add", "notes.md")
    git(repo, "commit", "-qm", "md")
    (repo / "notes.md").write_text("# b\n", encoding="utf-8")
    result = check(repo)
    assert result.returncode == 1
    assert "notes.md: not covered" in result.stdout
    assert check(repo, "--allow-non-code", "*.md").returncode == 0
    (repo / "new.py").write_text("x = 1\n", encoding="utf-8")
    git(repo, "add", "new.py")
    assert "new.py: file added" in check(repo, "--allow-non-code", "*.md").stdout


def test_paths_restricts_the_check(repo: Path) -> None:
    edit(repo, "cfg.toml", '"abc"', '"abd"')
    edit(repo, "ci.yml", "# chú thích", "# comment")
    assert check(repo, "--paths", "ci.yml").returncode == 0
    assert check(repo).returncode == 1


def test_translating_the_reason_after_a_directive_passes(repo: Path) -> None:
    edit(repo, "pkg/lib.py", "# cộng chuỗi", "# noqa: E501 - cộng chuỗi")
    git(repo, "commit", "-qam", "directive")
    edit(repo, "pkg/lib.py", "# noqa: E501 - cộng chuỗi", "# noqa: E501 - string concatenation")
    assert check(repo).returncode == 0
