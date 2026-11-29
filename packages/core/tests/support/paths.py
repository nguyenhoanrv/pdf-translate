"""Well-known paths of the repository, independent of where the calling file lives.

The repository root is the nearest parent directory holding `uv.lock`, so the constants stay right when tests or
tools move to another directory (the monorepo move only has to update this file).
"""

from __future__ import annotations

from pathlib import Path


def _repo_root() -> Path:
    here = Path(__file__).resolve()
    for parent in here.parents:
        if (parent / "uv.lock").is_file():
            return parent
    raise RuntimeError(f"no uv.lock above {here}")


REPO = _repo_root()
# Root of the Python core package (packages/core: pyproject.toml, packages/core/src/pdf_translate). Subprocesses of the core run with this
# as cwd.
CORE = REPO / "packages" / "core"
TESTS = CORE / "tests"
SUPPORT = TESTS / "support"
# Real documents (gitignored). Use the `sample` fixture, which skips when a file is missing.
SAMPLES = REPO / "samples"
# Fake OpenAI-compatible server. Use the `stub_llm` / `stub_module` fixtures instead of spawning it by hand.
STUB = SUPPORT / "stub_llm.py"
# Small committed PDFs shared with the golden check: text.pdf (2 pages), toc.pdf, scan.pdf, slides.pdf, ja.pdf.
FIXTURES = REPO / "tools" / "golden" / "fixtures"
# Data files of the old scripts (slide transcripts, Japanese TOC).
TEST_FIXTURES = TESTS / "fixtures"
