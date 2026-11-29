# tools/eval

Translation quality experiments: the blind A/B evaluation (`blind-eval.py`, `blind-image-pages.py`), the seeded-error
and selectivity tests of the review pass (`review-seeded.py`, `review-selectivity.py`), the style checker
(`style-check.py`) and the cost table (`cost-table.py`). Each script's module docstring explains how to run it. Most
of them call a real model and cost money; their results are working notes kept outside git. See also
[the Evaluation section of docs/development.md](../../docs/development.md#evaluation).

- `passages.json`: the sample passages, extracted from the PDFs in `samples/` (gitignored, dev machine only).
- `prompts/`: one prompt file per evaluated system.
- `outputs/`, `rounds/`: recorded results of past runs, kept as they were measured.

The `map` of some `outputs/*.json` files (for example `pdf-baseline.json`) still names translated PDFs under
`spike/out/...`: that directory was the local output folder of the old `spike/` scripts, which were removed from the
tree when the repository became a monorepo (they remain in git history). These files are historical records, so the
paths are left unchanged.
