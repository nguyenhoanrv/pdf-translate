# pdf-translate (core)

The Python translation core: the `pdf-translate` command line (`translate`, `glossary`, `ocr`, `proxy`, `annotate`,
`assist`, `check`), the pipeline on top of pdf2zh_next/BabelDOC, OCR, and the proxy that reviews every LLM call.

Documentation lives in the repository: commands and options in [docs/cli.md](../../docs/cli.md), the files a run writes
in [docs/file-formats.md](../../docs/file-formats.md), the pipeline in
[docs/architecture.md](../../docs/architecture.md#core-layout), tests and checks in
[docs/development.md](../../docs/development.md).

```sh
uv run pdf-translate translate paper.pdf     # from the repository root
uv run python tools/run-test-shards.py       # tests (packages/core/tests), as concurrent shards
uv run pytest                                # the same tests, one sequential session
npm run lint --workspace @pdf-translate/core       # ruff check + ruff format --check (config in pyproject.toml)
npm run typecheck --workspace @pdf-translate/core  # pyright
```

This file is also the package's `readme` in its wheel metadata (hatchling does not accept a readme outside the
package), so it stays short.
