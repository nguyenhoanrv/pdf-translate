# Code review: feat/redesign-app vs main (app/, src/pdf_translate)

Date: 2026-11-24. Reviewer: code-reviewer (read-only). Scope: `git diff main...HEAD` for app/ and src/pdf_translate (233 files, +21k/-5k).
Plan: plans/261123-1022-ap-design-moi-vao-app/plan.md. Contract: plans/reports/brainstorm-261123-1715-ap-design-moi-vao-app.md.

## Checks run
- `cargo test` (app/src-tauri): 107 passed, 16 ignored (integration tests that need the core/stub).
- `npm run build` (tsc + vite): passes. ESLint has no flat config (eslint v10), so lint was not run.
- `vitest run`: 716 passed, 1 failed: `src/state/reading-state.test.ts` readParagraphMap. **This failure comes from UNCOMMITTED working-tree edits** (`app/src/pdf/parmap.ts` now requires `source_key`, the test fixture has none). It is not in HEAD, but it blocks acceptance #1 if committed as is.
- Python: `tests/review-log-title-check.py` and `tests/annotate-check.py` pass (no network). I did not run the stub-server scripts (runs-ledger, check-command, append, rebuild, progress-json) because they bind to ports 9916-9929, so the claim "cost goes up and matches the final `cost_usd`" (acceptance #4) is verified by reading the code only.
- No paid translations were run.

## Critical
None found.

## High

### H1. A failed or cancelled re-translate deletes the review log of the good translation that is kept
`src/pdf_translate/pipeline.py:209-210` runs `(out_dir / REVIEW_FILE).unlink(missing_ok=True)` at the start of every `kind == "translate"` run, before any work. If that run fails or is cancelled, `write_result` (`pipeline.py:212-218`) sees `previous_ok(target)`, writes `last-run.json` and leaves the old `result.json` (and its `run_ids`) in place, on purpose, so the old translation stays.
Failure scenario: the user opens a finished translation and clicks "Dịch lại" (retranslate, which goes through the normal `translate` path with the same out_dir, `controller.ts:547`), then cancels or hits a 401 partway through. The old mono/dual PDFs and `result.json` survive. But `review.jsonl` has already been deleted, so `load_review` returns [] and the Report tab / review-changes dialog for the still-current translation is empty for good. The only new lines carry the failed run's run_id, which is not in `run_ids`.
Fix: do not unlink at the start. Either write the new run's review log to a temp name and swap it in only when `status == "ok"`, or delete the old log only after the run succeeds (next to `run.resume.discard()` at `pipeline.py:181-182`). Lines are already filtered by `run_ids`, so the old lines don't even have to be deleted: `parse_review` ignores them once `result.json` names only the new run.

## Medium

### M1. A resumed run loses the review entries of every paragraph finished before the interruption
`review.py:230-233`: resumed hits return `(hit, "resume")` without running the review. The review lines for those paragraphs were written under the failed run's run_id. On the retry, H1's unlink deletes them anyway (same `kind == "translate"` path), and the new `result.json.run_ids` holds only the new run.
Scenario: a 30-page translation is cancelled at 80%, then run again. The resume saves the money, but the Report tab shows review changes for only the last 20%. `reviewed_items/changed_items` in runs.jsonl also cover only the new part, which is fine for stats but should be stated.
Fix: store the review outcome (status/draft/final/reason) in the resume item and log it again under the new run_id on a resume hit, or carry the failed run_id into `run_ids` when resume items are used.

### M2. Stale `last_page` from the frontend overwrites the saved reading position
`recents.rs:182-191` (`upsert`) keeps the old `last_page` only when the incoming entry has `None`. `controller.ts:198-203` (`untranslatedOf`) copies the whole `RecentView` from `latest.current.recents`, `last_page` included. `LastPageSaver` (`library.ts:62-105`) never refreshes `recents` after `set_last_page`.
Scenario: open an untranslated PDF A (list says last_page 3) and read to page 20 (saved through `set_last_page`). Open B, then open A again: `rememberUntranslated` → `addRecent(entry with last_page: 3)` → `recents.json` goes back to 3, and the next resume starts at page 3. The same happens on the "translate job error" path (`controller.ts:459`).
Fix: have `untranslatedOf` send `last_page: null, last_read_at: null` like `recentOf` does, or have `upsert` always keep the stored value (only `set_last_page` writes it, as the struct doc says).

### M3. `read_recents` silently and permanently deletes entries it can't parse
`recents.rs:145-165` now drops malformed entries one by one, and `update_recents` (`recents.rs:267-272`) writes the filtered list back on every `add_recent`, `set_last_page` or `remove_recent`. The comment says a bad entry "chỉ làm mất mục đó" (only that entry is lost), but it is lost for good on the next write, which happens about once a second while reading. Whole-file corruption still means an empty list and then a wipe on the next write (this was already true on main).
Scenario: a hand edit, a future build adding an enum value such as a new `RecentStatus`, or a downgrade leaves one entry the current serde can't read. The user scrolls a page, and the entry disappears from `recents.json`.
Fix: keep the raw `serde_json::Value` of entries that don't parse and write them back unchanged, or back up `recents.json` before the first lossy write.

### M4. Every sidecar command now re-reads `recents.json` and canonicalizes every library entry
`sidecar_files.rs:118-122` (`recent_dirs` → `recents::trusted` → `check_recent_entry` → `same_dir` → `fs::canonicalize` twice per entry, plus per known dir) runs inside `on_dir` (`sidecar_files.rs:778`) for every `save_notes`, `save_chat`, `load_*` and `load_review` call. It costs O(entries × (1 + known)) filesystem syscalls per highlight save.
Scenario: a library of 200 books, some on a sleeping `/Volumes` disk or an offline network share. Each note save or chat save blocks until those canonicalize calls time out, and saves queue up behind one another in `WriteQueue`.
Fix: check the requested dir first (canonicalize once, compare against `expected_out_dir(entry.pdf)` lexically), or cache the trusted set keyed by the recents mtime.

### M5. Acceptance #7 regression: the core still treats a missing `status` as ok
`src/pdf_translate/book.py:98`, `book.py:125` and `pipeline.py:152` (`previous_ok`) still use `old.get("status", "ok")`. The contract (brainstorm line 44, acceptance 7) says these branches must be removed. Rust now classifies the same folder as `NeedsRetranslate` (`recents.rs result_state`), so the core and the app disagree. For example, `--append` into a legacy folder is accepted by the core, and `previous_ok` protects a legacy `result.json` the app can no longer open.
Fix: require `status == "ok"` (and `finished_at`) in those three places.

## Low

- L1. `LastPageSaver` loses the previous document's page when a write is in flight. `report()` (`library.ts:86-95`) sets `pending` to the new doc right after `writeNow()`. If `WriteQueue.loop` is already running, it reads `snapshot()` only on its next pass (`write-queue.ts`), so doc A's last pending page is never written. It only happens when switching documents during a slow write.
- L2. Glossary resume caches an empty result for a non-empty answer that doesn't parse (`glossary.py:327-341`): `answer` is truthy, `pairs == []`, `put_chunk` stores [] and the retry never extracts that chunk again under the same fingerprint.
- L3. `set_last_page` rewrites `recents.json` even when no entry matched (`recents.rs:318-326` → `update_recents` always writes). It should skip the write when `changed == false`.
- L4. `copy_env_template` (`onboarding.rs:59-115`) accepts any absolute path from the webview. The path the save dialog picked is not bound to it. With a compromised webview it can create a file with the fixed template content at any path that does not exist yet, then `open -t` it. The impact is limited by `create_new`, the fixed content and the git-ignore check, so it is noted, not blocking.
- L5. The resume fingerprint (`pipeline.py _resume_fingerprint`) hashes the provided glossary but not the generated one. If the summary or some chunks have to be extracted again, the new glossary can differ from the one the resumed paragraphs were translated with, so terms can be inconsistent within one document.
- L6. A `.resume.json` shipped inside a third-party translation folder is trusted when its fingerprint matches, and the fingerprint is computable from the PDF. This allows injecting translated text into a run (no code execution). Acceptable for the current threat model, but it should be documented.

## Verified OK (no finding)
- Cost goes up monotonically: `Progress.cost_usd` reads `usage_of(run.llms)` (LLM usage only increases). It is pinned to `result.cost_usd` after the map step (`pipeline.py:763`), so the events after it (append splice) match. `queue.ts costAfter` clamps with `Math.max` and `done` sets it to `result.cost_usd`. A null price stays null in the core (`usage_report`).
- runs.jsonl: one `O_APPEND` write per run (`runs.py write`), inside the `finally` of `translate()`. Runs rejected at input checks don't write (`started`). Cancellation maps to `cancelled` through KeyboardInterrupt (`cli.py` SIGTERM handler, `pipeline.py:141`). Rust `parse_runs` drops bad lines. The cache is keyed by (mtime, len).
- Review log merge on append/rebuild: `book._merge_into_work` appends old + new; the full rebuild appends `REVIEW_FILE` (`pipeline.py` commit loop); `run_ids` is extended in `_commit`, `_rebuild` and `_rebuild_nothing`.
- `load_review` goes through `on_dir` (known dir + status ok). `read_limited` refuses symlinks, FIFOs and oversized files (tests cover this). `list_run_stats` uses only `trusted` entries and gives no extra permission.
- `set_last_page` takes no out_dir, creates no entry, and can't widen the known-dir set.
- `check_connection`: argv array, cleaned env (`prepare_core_child`), 120 s timeout with kill on drop, model validated. `core_path` is as arbitrary as `start_translate` was on main, so nothing new.
- notes.json v2: v1 files can't be read, and `SidecarList` marks them `broken` and refuses to save (`sidecar-list.ts apply`), so the app never overwrites them. Dropping migration is the user's decision (contract line 45).
- Capabilities: `opener:allow-open-path` removed and `fs:allow-stat` added. The `fs:scope $HOME/** + /Volumes/**` read scope is on main too (it is broad: the webview can read ~/.ssh and any .env), so it is noted, not new.

## Plan follow-ups
- Acceptance #1: green in HEAD for Rust and the build. The uncommitted parmap.ts change breaks reading-state.test.ts and needs its fixture updated (add `source_key`).
- Acceptance #4: needs the stub-server checks (runs-ledger-check.py) or a short real run, executed by the owner.
- Acceptance #7: fails because of M5.

## Unresolved questions
- Opening a legacy translation (for example the user's real book `~/Documents/optimization-vi`) now looks "untranslated" to `probe`, so "Dịch" or the onboarding trial writes into that folder and replaces the legacy PDFs once it succeeds. This follows from the "no legacy support" decision. Should it ask for confirmation first?
