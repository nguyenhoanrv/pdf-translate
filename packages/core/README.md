# pdf-translate (core)

The Python translation core: the `pdf-translate` command line (`translate`, `assist`, `annotate`, `check`), the
pipeline on top of pdf2zh_next/BabelDOC, OCR and the proxy that reviews every LLM call.

Usage, options and the files a run writes are documented in the repository [README](../../README.md).

```sh
uv run pdf-translate translate paper.pdf     # from the repository root
uv run python tools/run-test-shards.py       # tests (packages/core/tests), as concurrent shards
uv run pytest                                # the same tests, one sequential session
npm run lint --workspace @pdf-translate/core       # ruff check + ruff format --check (config in pyproject.toml)
npm run typecheck --workspace @pdf-translate/core  # pyright
```
