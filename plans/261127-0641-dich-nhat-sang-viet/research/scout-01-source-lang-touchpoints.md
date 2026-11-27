# Scout: các điểm chạm của ngôn ngữ nguồn (2026-11-27)

Do agent Explore kiểm kê, chỉ đọc. Bổ sung cho bảng trong `plans/reports/brainstorm-261127-1337-dich-nhat-sang-viet.md`.

## A. Lõi CLI và pipeline

- `TranslateOptions`: `pipeline.py:31-52` (`ocr_lang` dòng 38), điền ở `cli.py:107-109`, cờ CLI ở `cli.py:215-235`. Lệnh `glossary` (`cli.py:128-138`) và `ocr` (`cli.py:140-145`, `--lang` dòng 251) không truyền ngôn ngữ.
- Metadata lần chạy: `pipeline.py:180` (`Run`), `pipeline.py:226-241` (dict `result`, ghi `result.json`), `runs.py:44-80` (`runs.jsonl`).
- Dựng lại: `pipeline.py:388-410` dùng `{**old, ...}` nên khóa cũ được giữ. Sách: `book.py:37` (`FIRST_RUN_KEYS`), `book.py:286-310` (`_commit`), `book.py:126-168` (`open_book`, kiểm sha256 dòng 147-155): nên kiểm `source_lang` khớp ở đây.
- Khóa cache: `glossary.py:273-290` (`fingerprint`, `reusable_glossary`, gọi ở `pipeline.py:422`), `pipeline.py:632-640` (`_resume_fingerprint`, so ở `resume.py:62`). `memory.py:17-19` (`source_key` = sha1 văn bản nguồn) không cần ngôn ngữ.
- OCR: `pipeline.py:713-714` truyền `opts.ocr_lang` (mã kiểu tesseract `eng`) vào `ocr_pdf`.
- Sự kiện tiến độ: `events.py:8-11` (schema), `events.py:119-126` (`stage`, `progress`, `done`).

## B. Heuristic giả định tiếng Anh hoặc khoảng trắng

- `glossary.py`: `EXTRACT_PROMPT` 29-52, `REVIEW_PROMPT` 65-85 (chuỗi trong Python), nối gạch nối 90-101 (vô hại), `REFERENCES_HEADING`/`APPENDIX_HEADING`/`trim_references` 112-130 (không nhận 参考文献, 付録), `chunks_of` 133-146 tách câu theo `[.!?]\s+` và `CHARS_PER_TOKEN = 4` (dòng 25) sai với tiếng Nhật, `singular` 152-160 (chỉ cho tiếng Anh), `is_proper_like` 193-195 (chữ hoa), `reference_block` 203-209 + `data/ai-vi.csv` (khóa tiếng Anh).
- `review.py`: prompt 17-60 ("Anh→Việt", luật giữ tiếng Anh 24-26, 45-47); `AUTHORS_RE`/`VENUE_RE`/`YEAR_RE`/`BODY_RE` 72-75; `is_reference_entry` 78-84 dùng ở 296 và 324. Bản TypeScript song song: `app/src/state/edits.ts:20-38` (`STRICT_RE`, `pyStrip`), fixture sinh bởi `app/scripts/gen-override-guard-cases.py`.
- `assist.py:113-114` chuỗi "bản gốc tiếng Anh" trong Python; `assist.py:145` đọc `prompts/{mode}-vi.txt`; giao thức (dòng 4) không có ngôn ngữ.
- `parmap.py:241-255` (`title_of`) nối bằng dấu cách: khoảng trắng thừa trong tên tiếng Nhật (chỉ hiển thị). `annotate.py`, `splice.py`, `memory.py`, `edits.py` không phụ thuộc ngôn ngữ (`edits.py:87-89` ghi `vi` là đích, đúng).
- `imagepage/`:
  - `vision.py:210,222,268` mặc định `languages=("en-US",)`; `imagepage/__init__.py:66` gọi `read_page(pdf, index)` không truyền ngôn ngữ.
  - `rapid_engine.py:101-120` (`raw_lines`): bộ lọc `cjk` (109, 120) bỏ mọi dòng có Hán/kana/Hangul; dùng ở `imagepage/rapid.py:31` và `ocr_rapid.py:37`.
  - `layout.py:512-521` (`_join`) nối dòng bằng `" "`; `layout.py:137-140` nối từ bằng `" "`; `layout.py:147-160` tách theo khoảng hở giữa từ; `layout.py:724` đếm từ bằng `split()`.
  - `render.py` làm việc trên bản Việt, không cần đổi.
- `tocpage/`: `detect.py:27` `TITLE_RE`; `detect.py:33` `ALNUM_RE` thiếu kana/kanji (dùng ở 203); `detect.py:24-26` số mục Latin (không nhận 第1章); `detect.py:97,231` nối ô bằng dấu cách; `translate.py:24-30` `PREFIX_RE`; `translate.py:36-38` khớp bảng thuật ngữ.

## C. App

- `app/src/translate/client.ts`: `TranslateResult` 55-99, `RecentEntry` 111-127, `TranslateEvent` 144-148, `TranslateOptions` 165-180, `onTranslate` 234-249.
- `app/src/state/queue.ts:32-38` (`JobOptions`), reducer 214-234, `retry` 281.
- `app/src/state/controller.ts`: `jobOptionsOf` 106-110, `recentOf` ~183-190, placeholder 206, `startTranslate` 500-516, sách 610, 668.
- Hộp thoại: `dialogs/translate-dialog.tsx:23-30`, `dialogs/translate-parts.tsx:54-57` (`RunChoice`), `dialogs/batch-translate-dialog.tsx:53`.
- Cài đặt: `state/settings.ts:10-21`, `dialogs/settings-dialog.tsx`.
- Ước tính: `translate/estimate.ts:13-17` (hằng số từ BERT), 83 (lọc lịch sử theo model/review).
- Reader: `reader/pane-head.tsx:26,71`. Không có chuỗi "tiếng Anh" trong UI ngoài test. `pdf/text-locate.ts:29-50` (`looseKey`, NFKC bỏ khoảng trắng) và `pdf/search.ts:46` ổn với tiếng Nhật.
- Rust: `translate.rs:140-170` (`TranslateOptions`, camelCase), `build_command` 286-330, test 616-690; `recents.rs:23-57` (`RecentEntry`), `set_last_page_in` 230-260; `sidecar_files.rs:97-98` đọc `result.json`; `assist.rs` không có trường ngôn ngữ.

## D. Sync backend

Chưa có mã backend trong repo (không có wrangler, D1, migration). Khi viết, `source_lang` là cột mặc định `'en'`.

## E. Kiểm thử

- Python: `uv run python tests/<tên>.py` (không pytest). Liên quan: `ocr-rapid-check.py:103-111` (khẳng định từ chối ngôn ngữ khác), `babeldoc-fonts-check.py`, `imagepage-{layout,rapid,render,translate,vision}-check.py`, `toc-page-check.py`, `glossary-trim-check.py`, `review-log-title-check.py`, `parmap-check.py`, `append-check.py`, `rebuild-check.py`, `runs-ledger-check.py`, `progress-json-smoke.py`, `stub-llm.py`, `bundled-core-check.py --trace`.
- TS: `cd app && npm test` (vitest): `translate-dialog`, `controller`, `queue`, `estimate`, `settings`, `library-model`, `job-view`, `library-screen`, `explain-card`, `text-locate`, `search`, `parmap`, `edits`.
- Rust: `cd app/src-tauri && cargo test` (`translate.rs`, `recents.rs`, `translate_integration_tests.rs`, `assist_integration_tests.rs`).
- Fixture không có ngôn ngữ: `app/src/library/fixtures/progress-*.jsonl`, `app/src/reader/sidebar/fixtures/result.json`, `runs.jsonl`, `app/src-tauri/tests/fixtures/*`. `samples/` bị `.gitignore` (dòng 4).

## F. Đóng gói

- `app/scripts/build-core.py:19` (docstring), 154-163 (chép theo `KEEP_FONTS`), 129-130 (xóa `.onnx` của wheel), 141-147 (warmup).
- `babeldoc_fonts.py:30-36`; `JP_FONT_FAMILY` chỉ có trong docstring, chưa có trong mã.
- `bundled_assets.py:16`, `rapid_engine.py:25-30` (`PDF_TRANSLATE_RAPIDOCR_MODELS`).
- `.github/workflows/build.yml:68-72` (dựng lõi + `bundled-core-check.py --trace`), 78-80 (`npm test`), 87-89 (`cargo test`); một workflow cho cả Mac và Windows.
