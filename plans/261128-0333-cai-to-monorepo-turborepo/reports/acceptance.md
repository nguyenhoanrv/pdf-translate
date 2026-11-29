# Nghiệm thu cải tổ monorepo

Ngày 2026-11-29, máy dev macOS arm64 (10 lõi), máy yên trong lúc đo (không có bộ test hay lần dịch nào khác). Nhánh `refactor/monorepo-turborepo`. Các cổng chạy trên `6920c24`, commit mã cuối cùng của phase 10. Các commit sau nó chỉ sửa `plans/`.

## Dọn gốc (commit)

| Commit | Nội dung |
|---|---|
| `bc5aef3` | `design/redesign-report.md` chuyển sang `plans/reports/design-261123-redesign-report.md` (dùng `git mv`, nội dung giữ nguyên). Comment trỏ tới báo cáo dùng đường dẫn mới, và qua `check-comment-only-diff.py HEAD`: 6 file, chỉ đổi comment. Test mục lục bài Attention (`reader-logic.test.ts`) đọc `samples/cost-runs/base-att/attention-is-all-you-need.vi.mono.pdf` thay cho `spike/out/...`, với `skipIf` như cũ. Thêm `tools/eval/README.md`. Docstring của `blind-eval.py` không còn bảo chạy qua `spike/with-env.sh` |
| `6920c24` | `git rm -r spike/ design/`: 47 file, lịch sử git vẫn giữ |

- Test Attention chạy thật ở máy dev: `npx vitest run src/pdf/reader-logic.test.ts --reporter=verbose` cho `✓ outline of the translated Attention paper > resolves all 22 entries…` và in 22 mục. Ở clone sạch và CI nó bị skip đúng như thiết kế (vitest "819 passed | 1 skipped").
- Bản dịch được chọn có 22 mục lục và 15 trang, giống hệt bản ở `spike/out` (đếm bằng PyMuPDF). Không dùng fixture commit, vì đây là bản dịch đầy đủ của một bài báo (khoảng 2 MB).
- `tools/eval/outputs/*.json` giữ nguyên đường dẫn `spike/out/...`. `tools/eval/README.md` giải thích lý do.
- Thư mục `spike/out/` trên đĩa (dữ liệu cục bộ, gitignore, không được track) vẫn còn. Dòng `spike/out/` trong `.gitignore` được giữ để nó không bị commit nhầm. Xóa thư mục này là xóa file chưa track, nên cần anh duyệt.
- Memory của dự án: sửa đường dẫn cũ trong `pdf-translate-bundle-size-plan` và `MEMORY.md`. Thêm vào `tooling-hooks-and-gui-testing` một bảng đổi đường dẫn cũ sang mới, thay vì sửa từng ghi chú lịch sử. `pdf-translate-distribution-plan` không có đường dẫn cũ.
- Đã tìm đường dẫn cũ trong docs (`README.md`, `docs/`, README của các gói): không thấy chỗ nào sai. `check-doc-links.py` qua.

## Các cổng

| # | Lệnh | Kết quả | Thời gian thực |
|---|---|---|---|
| 1 | `git ls-tree --name-only HEAD` | Đạt. Còn đúng `.env.example`, `.github`, `.gitignore`, `LICENSE`, `README.md`, `apps`, `docs`, `package-lock.json`, `package.json`, `packages`, `plans`, `pyproject.toml`, `tools`, `turbo.json`, `uv.lock`. Không có file cấu hình nào ngoài danh sách | tức thì |
| 2 | Clone sạch nhánh đã đẩy vào thư mục trống trong scratchpad (`git clone --branch refactor/monorepo-turborepo`, HEAD `6920c24`, không có `samples/`), rồi `npm ci && uv sync && npx turbo run lint typecheck test --log-order=stream` | Đạt. Turbo "8 successful, 8 total", 0 cached. Chi tiết ở mục dưới. Đã xóa clone sau đó | clone 4 s, `npm ci` 3 s, `uv sync` 2 s, turbo 538 s (8 phút 57 giây) |
| 3 | `uv run python tools/run-test-shards.py` (máy dev, có `samples/`, macOS) | Đạt. "shards cover the suite: 151 tests in 6 pytest shards, 151 collected". 6/6 shard đạt: 149 đạt, 2 skip tùy chọn. **1 977/1 977 lượt kiểm.** Từng file bằng hoặc hơn cột "Chạy riêng" (bảng dưới) | **573 s (9 phút 33 giây)**, dưới mốc 15 phút. CPU: 3 164 s user, 368 s sys |
| 4 | `uv run python tools/golden/golden.py compare --baseline tools/golden/baseline-darwin` | Đạt: "golden: 17 cases match baseline-darwin", thoát 0. Có đủ dịch (`a-translate`), dựng lại (`b-rebuild`), dựng lại không đổi gì (`c-rebuild`) và dịch thêm (`text/d-append-1`, `d-append-2`), trên các fixture text, scan, slides, toc, ja. Ghi chú: dạng `golden.py compare tools/golden/baseline-darwin` (đối số vị trí) bị argparse từ chối (thoát 2). Lệnh có tài liệu là `golden.py compare`, tự chọn `baseline-darwin` | 208 s |
| 5 | `npm run gen --workspace @pdf-translate/contracts -- --check`; `uv run python tools/check-no-personal-data.py`; `uv run python tools/check-doc-links.py` | Đạt cả ba, đều thoát 0: "generated code matches the schemas"; "no personal data in 582 file(s)"; "doc links: 13 file(s), 0 broken" | khoảng 1 s mỗi lệnh |
| 6 | `uv run python tools/build-core/build-core.py`, rồi `uv run python tools/build-core/checks/bundled-core-check.py --trace` | Đạt. Lõi dựng lại vào `apps/desktop/src-tauri/resources/core`. Bài kiểm chạy trên `samples/` thật: cả 10 đường đạt (help, dịch text, scan, slides, hủy bằng cách đóng stdin, glossary, ocr, annotate, assist explain và chat, check). 653 MB thô, 299 MB nén, 7,7 MB gói không được nạp, không có `.pyc`. Giống số đo ở phase 2 và 4 | build 19 s, kiểm 142 s |
| 7 | `cd apps/desktop && npm run tauri build -- --bundles dmg` | Đạt về phần dựng: ra `PDF Translate_0.1.0_aarch64.dmg`, 306,14 MiB (321 016 236 byte). Ký ad-hoc (`Signature=adhoc`, `TeamIdentifier=not set`), **không notarize** (Tauri báo thiếu `APPLE_ID`…). Phần kiểm GUI: xem mục dưới | 125 s |
| 7b | `cd apps/desktop/src-tauri && cargo test --release` | Đạt: 133 đạt, 16 `#[ignore]`. Có `release_build_never_uses_the_repo` và `repo_root_at_recognizes_only_the_pdf_translate_repo` | 71 s |
| 8 | Chạy `build.yml` bằng tay trên nhánh | Đạt ở lần chạy thứ hai (run 46224651475, commit `8554435`): macOS ra `.dmg` 344 MB trong 9 phút, Windows ra bộ cài NSIS (`.exe`) 264 MB trong 29 phút. Lần đầu (run 46223771179) macOS đạt, Windows hỏng ở "Test the UI and Rust" vì checkout Windows đổi xuống dòng của corpus thành CRLF; sửa bằng `.gitattributes` (xem mục dưới) | 9 và 29 phút |

### Cổng 2: những gì đã chạy trong clone sạch

- `@pdf-translate/core:lint`: "All checks passed!", "94 files already formatted".
- `@pdf-translate/core:typecheck`: pyright "0 errors, 0 warnings, 0 informations".
- `@pdf-translate/desktop:typecheck`, `@pdf-translate/contracts:typecheck`: `tsc --noEmit` đạt. `@pdf-translate/desktop:build`: `tsc && vite build` đạt.
- `@pdf-translate/contracts:test`: 336 test, 336 đạt.
- `@pdf-translate/desktop:test`: vitest có 75 file, "819 passed | 1 skipped (820)". Ca skip là test mục lục bài Attention, vì clone không có `samples/`. Sau đó `cargo test` cho "134 passed; 0 failed; 16 ignored".
- `@pdf-translate/core:test` chạy `tools/run-test-shards.py` với bố cục `dev`. Trong clone nó vẫn là bố cục dev, nhưng các ca cần `samples/` tự skip kèm lý do.
  - "shards cover the suite: 151 tests in 6 pytest shards, 151 collected". 6/6 shard đạt trong 479 s.
  - **1 290/1 290 lượt kiểm**, bằng đúng tổng của bốn job pytest trên CI Linux (64 + 143 + 990 + 93).
  - Có 46 ca skip. 44 ca là "cần samples/…" (bert, slides `opus-effort-levels`, scan, ja). Hai ca còn lại là ca tùy chọn: `test_imagepage_translate.py:113` (gọi model thật) và `test_toc_page.py:782` (`TOC_CHECK_PDF`).
  - Clone chạy trên macOS, nên các test `macos` không cần `samples/` vẫn chạy thật. Ví dụ: `test_figure_labels.py` 18, `test_imagepage_rapid.py` 30.
  - Bốn file chỉ có ca `samples` thì ra 0 lượt: `test_imagepage_layout`, `_render`, `_translate`, `_vision`.
- Ngân sách: test của lõi mất 479 s trong clone. Cả lệnh turbo mất 8 phút 57 giây, dưới 15 phút.

### Cổng 3: lượt kiểm theo file, so với cột "Chạy riêng"

Cột "Chạy riêng" lấy từ `pytest-migration.md` qua bảng của `test-speed-result.md`, cộng các test thêm ở phase 6D và 7B: `test_assist.py` 58 thành 59, `test_contracts_io.py` là file mới (167), `test_rebuild.py` 224 thành 228.

| File | "Chạy riêng" | Lần này |
|---|---:|---:|
| test_annotate.py | 33 | 33 |
| test_append.py | 116 | 116 |
| test_assist.py | 58 (59 sau 6D) | 59 |
| test_babeldoc_fonts.py | 27 | 27 |
| test_cancel_deferred.py | 3 | 3 |
| test_check_command.py | 11 | 11 |
| test_contracts_io.py | (mới, 167 sau 7B) | 167 |
| test_deskew_box.py | 22 | 22 |
| test_figure_labels.py | 18 | 18 |
| test_glossary_trim.py | 20 | 20 |
| test_imagepage_japanese.py | 25 | 25 |
| test_imagepage_layout.py | 85 | 85 |
| test_imagepage_rapid.py | 30 | 30 |
| test_imagepage_render.py | 161 | 161 |
| test_imagepage_translate.py | 15 | 15 |
| test_imagepage_vision.py | 10 | 10 |
| test_japanese_text.py | 88 | 88 |
| test_llm_retry.py | 7 | 7 |
| test_ocr_rapid.py | 32 | 32 |
| test_parmap.py | 184 | 184 |
| test_private_tmpdir.py | đạt (không có `check`) | đạt |
| test_progress_json.py | 90 | 90 |
| test_provider_routing.py | 9 | 9 |
| test_rebuild.py | 224 (228 sau 7B) | 228 |
| test_redact.py | 21 | 21 |
| test_review_log_title.py | 50 | 50 |
| test_runs_ledger.py | 176 | 176 |
| test_source_lang.py | 74 | 74 |
| test_ssim_shim.py | 14 | 14 |
| test_toc_page.py | 202 | 202 |
| Tổng | 1 805 (1 977 sau 6D, 7B) | **1 977** |

### Cổng 7: kiểm app đã đóng gói

**Chưa kiểm: GUI.** Phiên này không có công cụ lái GUI: không có computer-use hay trình duyệt trong danh sách công cụ của agent. Vì vậy các mục sau **chưa được kiểm**:
- dịch `tools/golden/fixtures/text.pdf` qua stub trong app;
- mở một bản dịch cũ trong `samples/`, thêm highlight, đóng rồi mở lại để xem highlight còn;
- mở một PDF tiếng Nhật để xem chữ hiển thị đủ;
- quan sát app dùng lõi đóng gói lúc chạy.

Những gì kiểm được không cần GUI (dmg mount chỉ đọc bằng `hdiutil attach -readonly`, rồi detach):
- `Info.plist`: `CFBundleIdentifier` `com.pdftranslate.reader`, phiên bản 0.1.0, `LSMinimumSystemVersion` 15.0.
- Lõi đóng gói nằm ở `PDF Translate.app/Contents/Resources/core` (`bin`, `launch.py`, `models`, `python`, `site-packages`). `du` báo 684 MiB theo khối đĩa. Không có `.pyc`.
- CMap: `apps/desktop/dist/pdfjs/cmaps` có 168 file `.bcmap`. Tauri nhúng tài nguyên giao diện vào file chạy: `strings` của `Contents/MacOS/app` có đủ 168 đường dẫn `pdfjs/cmaps/*.bcmap` khác nhau, gồm `90ms-RKSJ-H.bcmap` và `UniJIS-UTF16-H.bcmap` (CMap tiếng Nhật).
- Lõi đóng gói thay cho lõi repo:
  - file chạy bản release không chứa chuỗi đường dẫn repo nào (`strings | grep <repo>`: 0);
  - `cargo test --release` qua `release_build_never_uses_the_repo` (`repo_root()` trả `None` ở bản release);
  - `bundled-core-check` (cổng 6) chạy chính thư mục lõi được chép vào app.

  Đây là bằng chứng gián tiếp, không thay được việc quan sát app lúc chạy.

## Success Criteria

| Mục của plan | Trạng thái | Bằng chứng / lý do |
|---|---|---|
| `npx turbo run lint typecheck test` xanh ở máy và trong `ci.yml` (mọi push/PR); chạy pytest, vitest, cargo test; trên CI Linux các test dựng lại, dịch thêm, sổ chạy, redact chạy thật trên fixture tổng hợp | **Đạt, có một điểm cần nói rõ** | Ở máy: đúng lệnh này, xanh trong clone sạch (cổng 2). Trong CI: `ci.yml` chạy ở mọi push/PR và xanh ở [46219578546](https://github.com/nguyenhoanrv/pdf-translate/actions/runs/46219578546) (`6920c24`). CI **không gọi đúng nguyên lệnh đó** mà gọi các task turbo đã tách: `turbo run lint typecheck --filter=core`, `turbo run typecheck test --filter=desktop --filter=contracts`, và mỗi shard một job `turbo run test:ci --filter=core`. Cách tách này giữ mỗi job dưới 15 phút. Log CI có `PASSED` cho `test_rebuild.py::test_edits_and_glossary[synthetic]`, `test_rebuild_by_page[synthetic]`, `test_toc_rows`, `test_pending_cases`, `test_append.py::test_book[synthetic]`, `test_toc_page_in_new_part[synthetic]`, `test_runs_ledger.py::test_book_ledger[synthetic]` và cả hai test của `test_redact.py`, không có ca nào trong số đó bị skip |
| Mỗi file trong 12 hợp đồng có đúng một JSON Schema trong `packages/contracts`, kiểu Python/Rust/TS sinh từ đó; `gen --check` thoát 0 trong CI; `sidecar_files.rs` không còn struct viết tay cho các file này; giữ lớp kiểm và lớp cứu dữ liệu | **Đạt một phần** | `packages/contracts/schema/` có 13 schema cho 12 hợp đồng (assist có hai: stdin và stdout). Mã sinh đã commit ở ba bên. `gen -- --check` đạt ở máy (cổng 5) và ở job `desktop` của CI. Lớp cứu dữ liệu được giữ (phase 6 bước B, C, D). **Chưa đạt:** `sidecar_files.rs` vẫn còn struct viết tay **có chủ đích**, mỗi struct có test đối chiếu với kiểu sinh ra: `RunRecord`, `PassUsage`, `RunKind`, `RunStatus` (`runs.jsonl`), `ReviewEntry`, `ReviewStatus` (`review.jsonl`); `RecentEntry`, `RecentView` nằm ở `recents.rs`. Lý do: kiểu sinh ra sẽ làm bên đọc Rust chặt hơn (`source_lang` thành enum, kiểm `src_chars`), và đổi IPC từ `null` sang vắng khóa. Cả hai điều này chạm điều kiện dừng. Muốn bỏ ngoại lệ thì cần anh quyết (xem phase 6 bước B, "Đề nghị sửa schema"). Các struct cho notes, chat, overrides, `AppliedTerm` đã thay bằng kiểu sinh ra |
| `pipeline.py` tách thành `pipeline/steps/`, có `RunContext` (giữ `run: Run`) và `RunResult` có kiểu; ruff (`F, E, W, I, PLR0913, PLR0915`, `max-args=6`) và pyright báo 0 lỗi | **Đạt** | Có `packages/core/src/pdf_translate/pipeline/steps/` (detect, glossary, memory, translate, toc, figures, paragraph_map, finalize). `RunContext` ở `pipeline/context.py`, có trường `run: Run`. `RunResult` ở `contracts_io.py` là lớp con của `TranslateResult` sinh ra. `pyproject.toml` của lõi: `select = ["E", "F", "W", "I", "PLR0913", "PLR0915"]`, `max-args = 6`. Ruff "All checks passed!" và pyright "0 errors" trong clone sạch và trong CI. Có 8 hàm bọc giữ giao diện, mỗi hàm có `noqa` kèm lý do (phase 7A, 7C) |
| Test Python là pytest, chạy được trên clone mới không cần `samples/`; lượt kiểm và ngưỡng của từng script không ít hơn mốc ở phase 1 | **Đạt** | Clone sạch: 151 test, 1 290/1 290 lượt, xanh. Các ca thiếu `samples/` tự skip kèm lý do. Máy dev: 1 977/1 977 lượt, mỗi file bằng hoặc hơn "Chạy riêng", và cột này đã lớn hơn hoặc bằng mốc phase 1 (`test-baseline.md`, 1 223 lượt cộng 5 file `ĐẠT`; xem `pytest-migration.md`) |
| `tools/golden` khớp mốc `pre-restructure` ở mọi ca (dịch, dựng lại, dựng lại không đổi, dịch thêm); `baseline-darwin` ở máy dev, `baseline-linux` trong CI | **Đạt** | Máy dev: "golden: 17 cases match baseline-darwin" (cổng 4). CI: "golden: 11 cases match baseline-linux" ở job `core (golden)` của 46219578546. Linux có ít ca hơn, vì baseline của nó được chụp riêng cho nền đó (không có Apple Vision). Lưu ý đã biết, chưa sửa: `imagepage-cache.json` có thể ra thứ tự khóa khác khi máy bận, nên golden chỉ chạy riêng chứ không chạy chung với các shard (`test-speed-result.md`, "Phát hiện" 1; phase 7C) |
| `build.yml` chạy tay ra `.dmg` và `.exe`, chỉ cài phụ thuộc của desktop; `bundled-core-check --trace` qua | **Đạt** | Run 46224651475: `.dmg` 344 MB và NSIS `.exe` 264 MB, cả hai job xanh. `build.yml` cài bằng `npm ci --workspace @pdf-translate/desktop`. `bundled-core-check --trace` qua ở máy (cổng 6) |
| Comment, docstring, README, docs bằng tiếng Anh; chuỗi giao diện, thông báo CLI (cả docstring của `cli.py`) và prompt LLM giữ tiếng Việt | **Đạt** (kiểm bằng heuristic) | Dùng phép grep của phase 9 (`git grep -nP '[ăâđ…ỹ]'` trên `*.py *.rs *.ts *.tsx *.css *.yml *.toml *.mjs *.js *.sh`): 5 913 dòng có chữ tiếng Việt, hầu hết là chuỗi. Lọc tiếp, chỉ giữ dòng comment (và comment cuối dòng) mà sau khi bỏ phần trong dấu nháy vẫn còn chữ tiếng Việt: còn 15 dòng. Cả 15 đều là câu tiếng Anh nhắc nhãn giao diện (`Tự nhận / Tiếng Anh / Tiếng Nhật`, `Song song/Song ngữ`, `Gốc/Dịch`, `Xuất PDF`, `Hướng dẫn cài đặt`, `đ/Đ`), hoặc là chuỗi có `#`/`//` bị nhận nhầm là comment. Docstring Python (duyệt bằng `ast`): chỉ docstring của `cli.py` là tiếng Việt, đúng thiết kế. `resume.py` và `tools/eval/style-check.py` chỉ trích nhãn hay từ tiếng Việt. Phép kiểm này dựa trên heuristic, không phải chứng minh |
| Cây git ở gốc chỉ còn `apps/`, `packages/`, `tools/`, `docs/`, `plans/`, `.github/` và file cấu hình; không file commit nào có đường dẫn hay dữ liệu cá nhân | **Đạt** | Cổng 1 và cổng 5 (`check-no-personal-data.py`: 582 file) |

## Bốn việc đã được duyệt và đã làm (2026-11-29)

1. **Thùng rác:** `r.pdf`, `r2.pdf`, `r3.pdf`, `apps/desktop/harness.html` và `apps/desktop/harness-data/` đã chuyển vào Thùng rác macOS bằng Finder (khôi phục được). `git status` chỉ còn `.claude/` chưa track. `spike/out/` (dữ liệu cục bộ, gitignore) vẫn giữ.
2. **`build.yml`:** chạy hai lần. Lần 1 (run 46223771179, trên `1795704`): macOS đạt, Windows hỏng. Nguyên nhân: 5 test khóa byte trong `apps/desktop/src/translate/contracts.test.ts` so file corpus từ đĩa với đầu ra của app (LF), mà checkout Windows chuyển file sang CRLF. Không phải lỗi sản phẩm. Sửa: `.gitattributes` giữ LF cho `packages/contracts/{corpus,corpus-invalid,fixtures,gen}` và mã sinh ở Python, Rust (`8554435`). Đã tái hiện ở máy bằng clone với `core.autocrlf=true`: không có `.gitattributes` thì đúng 5 test đó hỏng và file ra `crlf`; có thì 333/333 vitest và 134 `cargo test` đạt. Lần 2 (run 46224651475, trên `8554435`): cả hai job xanh.
3. **Chạy thật bằng model rẻ** (`openrouter/deepseek/deepseek-chat`, BERT trang 1-2, `--no-review --ignore-cache`): bản mới tốn 0,01483 USD, bản `pre-restructure` tốn 0,014535 USD, tổng khoảng 0,03 USD. `result.json` của hai bản cùng 32 khóa, cùng thứ tự, cùng kiểu từng khóa; `paragraphs.json` cùng 23 đoạn và cùng khóa; cùng danh sách file; `status` ok, `pages` 1-2, `source_lang` en ở cả hai.
4. **Merge vào `main`:** theo chỉ đạo của anh (merge thẳng và push, không mở PR). Xem mục "Merge" ở cuối.

## Còn lại và phát hiện

- GUI của app đã đóng gói chưa được kiểm (xem cổng 7). Đây là việc phải làm tay trước khi merge.
- Các phát hiện cũ vẫn mở:
  - thứ tự khóa của `imagepage-cache.json` (golden chập chờn khi máy bận);
  - ca hủy đúng lúc pdf2zh_next khởi động bị ghi là lỗi (phase 8);
  - `events.cancel_deferred` với SIGTERM khi có nhiều luồng (`pytest-migration.md`).
- Không có lỗi sản phẩm mới. Không có tiến trình nào của phiên còn chạy: đã kiểm bằng `ps` sau mỗi cổng.

## CI

Lần chạy [46219578546](https://github.com/nguyenhoanrv/pdf-translate/actions/runs/46219578546) (`6920c24`): mọi job xanh.

| Job | Thời gian |
|---|---:|
| `core (rest)` | 8 phút 9 giây |
| `core (ledger)` | 7 phút 23 giây |
| `core (rebuild)` | 7 phút 20 giây |
| `core (edits)` | 7 phút 7 giây |
| `desktop` | 4 phút 30 giây |
| `core (golden)` | 2 phút 28 giây |
| `shards` | 7 giây |

Lần chạy [46222255255](https://github.com/nguyenhoanrv/pdf-translate/actions/runs/46222255255) (`8f12fc1`, commit chỉ sửa `plans/`, mã giống `6920c24`): mọi job xanh. Mọi job đều dưới mốc 15 phút.

| Job | Thời gian |
|---|---:|
| `core (edits)` | 9 phút 39 giây |
| `core (ledger)` | 7 phút 25 giây |
| `core (rebuild)` | 7 phút 19 giây |
| `core (rest)` | 6 phút 45 giây |
| `desktop` | 4 phút 43 giây |
| `core (golden)` | 3 phút 33 giây |
| `shards` | 5 giây |

## Merge

Theo chỉ đạo của anh, nhánh `refactor/monorepo-turborepo` đã được merge thẳng vào `main` bằng merge commit `08d549e` (không mở PR) và đẩy lên `origin/main` (`d3d967f..08d549e`, fast-forward: `origin/main` chỉ là tổ tiên của `main` ở máy, không có commit lạ). Tag `pre-restructure` vẫn trỏ vào `70477b9`, mốc trước cải tổ. Nhánh `refactor/monorepo-turborepo` vẫn còn trên GitHub.

## Quyết định về các struct giữ viết tay

Người dùng hỏi có nên bỏ các struct Rust viết tay (`RunRecord`, `PassUsage`, `ReviewEntry`, `RecentEntry`, `RecentView`) để đạt trọn tiêu chí "không còn struct viết tay" và giao cho đánh giá ("nếu nên bỏ thì bỏ"). Quyết định (2026-11-29): **giữ nguyên**. Bỏ chúng buộc phải đổi hành vi, mà yêu cầu của plan là không bên đọc nào trở nên chặt hơn hay lỏng hơn và không file nào đổi định dạng: kiểu sinh ra sẽ từ chối `source_lang` ngoài `en` và `ja` (hiện nhận mọi chuỗi và chuyển tiếp), kiểm thêm `src_chars` mà bên đọc hiện bỏ qua, và làm `model`, `review_model`, `cost_usd` thành khóa vắng thay vì `null` trên IPC tới giao diện. Mỗi struct này đã có test chứng minh nó nhận đúng những dòng mà kiểu sinh ra nhận. Tiêu chí "không còn struct viết tay" vì vậy được ghi là **đạt một phần có chủ đích**. Muốn bỏ sau này thì làm như một thay đổi riêng có chủ đích: sửa schema cho khớp bên đọc (ví dụ `source_lang` là chuỗi), rồi đổi giao diện nhận khóa vắng.
