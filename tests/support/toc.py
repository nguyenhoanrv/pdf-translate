"""Contents-page PDFs of the TOC checks (`build_source(kind)`, kinds such as "ragged", "merged", "aligned").

The builder still lives in tests/toc-page-check.py, which has not been converted to pytest yet. This module is the
only place that loads it: when that script becomes tests/test_toc_page.py, move `build_source` (and the data it uses)
here and update tools/golden/make-fixtures.py; callers keep importing `support.toc.build_source`.
tools/golden/fixtures/toc.pdf is `build_source("ragged")`, use it when the "ragged" page is enough.
"""
from __future__ import annotations

import functools
import importlib.util
from types import ModuleType

import pymupdf

from support.paths import TESTS


@functools.cache
def _toc_script() -> ModuleType:
    spec = importlib.util.spec_from_file_location("toc_page_check", TESTS / "toc-page-check.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def build_source(kind: str) -> pymupdf.Document:
    return _toc_script().build_source(kind)
