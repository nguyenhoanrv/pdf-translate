# Dời thư mục sang monorepo

Ngày 2026-11-28, macOS arm64, máy dev có đủ `samples/`. Nhánh `refactor/monorepo-turborepo`.

## Commit

| Commit | Nội dung |
|---|---|
| `5cc3850` | Commit 0: chỉ `.gitignore`. Có cả `app/...` lẫn `apps/desktop/...`; `.env`, `.env.*` không neo, kèm `!.env.example`. Dòng env đặt trước các dòng `resources/core/*`, để `!.env.example` không làm lộ `resources/core/.env.example` của lõi đã dựng. `git status --ignored` trước và sau giống hệt |
| `478d657` | Commit 1: chỉ `git mv`, 451 file, tất cả là đổi tên 100% (0 dòng thêm, 0 dòng bớt) |
| `d74ccd5` | Không phải của phase này: plan phase 4b, được commit chen vào giữa lúc làm |
| `783d6e2` | Commit 2: sửa đường dẫn |
| `f8e0dc1` | Commit 3: `repo_root()` trả `None` ở bản release, kèm test. Đây là thay đổi hành vi của app, có ghi trong commit message |

## Quyết định trong lúc làm

- **Cấu hình pytest nằm ở `pyproject.toml` gốc** (virtual workspace, không có `[project]`). `testpaths = ["packages/core/tests", "tools/build-core/checks"]`, `pythonpath = ["packages/core/tests"]`.
  - `uv run pytest` ở gốc chạy cả hai thư mục: 141 test, bằng số trước khi dời.
  - Trong `packages/core` (cách phase 5 sẽ gọi), pytest vẫn tìm thấy cấu hình ở gốc. Vì cwd không phải rootdir nên `testpaths` không áp, và chỉ có `packages/core` được thu: 138 test, không có `test_ssim_shim.py`.
- **`test_ssim_shim.py` dời sang `tools/build-core/checks/`** như bảng dời. Nó cần fixture `check` và `sample`, vốn nằm trong `conftest.py` của lõi, mà conftest chỉ áp cho thư mục của nó.
  - Thân của `conftest.py` được `git mv` sang `packages/core/tests/support/pytest_plugin.py`.
  - Hai file `conftest.py` một dòng (`packages/core/tests/` và `tools/build-core/checks/`) nạp plugin đó qua `pytest_plugins`. Plugin chỉ được nạp một lần, nên bảng lượt kiểm theo file vẫn là một bảng chung: `test_ssim_shim.py 14 ok / 14`.
  - Vì `conftest.py` vẫn còn ở chỗ cũ, git ghi `pytest_plugin.py` là file thêm mới chứ không phải đổi tên. `git blame -C` vẫn lần được về các dòng cũ.
- **`packages/core/LICENSE` là một bản chép của `LICENSE`.** Wheel cũ mang `dist-info/licenses/LICENSE`.
  - `license-files = ["../../LICENSE"]` cho ra mục zip `licenses/../../LICENSE`, là một đường dẫn đi ngược ra ngoài, nên không dùng.
  - Symlink sẽ hỏng trên Windows.
  - Đã kiểm: wheel mới và lõi đóng gói đều có `licenses/LICENSE`.
- **`packages/core/README.md` ngắn**, vì hatchling không nhận readme nằm ngoài gói. `METADATA` của wheel giờ mang README ngắn này thay cho README gốc.
- **`support/paths.py`: `CORE = packages/core`.** Tiến trình con của lõi trong test giờ chạy với cwd là `packages/core`, không còn là gốc repo. `--env-file` mặc định của CLI là `.env` trong cwd, nên test không còn có thể vô tình đọc `.env` thật ở gốc. CI (không có `.env`) đã xanh trước đó, nên không test nào dựa vào file này. Golden vẫn chạy với cwd ở gốc như trước.
- **`build-core.py`** gọi `uv export --package pdf-translate`. Nếu không có cờ này, bản export của workspace có thêm dòng `./packages/core`. Có cờ thì danh sách phụ thuộc giống hệt trước khi dời.
- **Lệnh lõi repo là `uv run --package pdf-translate pdf-translate`, với cwd ở gốc.** Đã kiểm `uv run pdf-translate`, `uv run --package pdf-translate pdf-translate`, lệnh chạy trong `packages/core` và `uv run --project <gốc> pdf-translate` từ một thư mục khác. Cả bốn đều in `pdf-translate 0.1.0`.
- **Không sửa:**
  - `design/redesign-report.md` (`app/src/App.css`): đây là báo cáo thiết kế có ngày, và phase 10 xóa `design/`.
  - Dữ liệu đầu ra của `tools/eval/rounds/` và `outputs/`.
  - Golden baseline và golden fixture.

## Bằng chứng theo từng mục kiểm

| Mục | Kết quả |
|---|---|
| `uv tree` trước và sau | Giống hệt từng byte (336 dòng, chụp trước commit 0 và sau `uv lock && uv sync`). `uv.lock` chỉ đổi phần mô tả workspace: thêm `[manifest] members = ["pdf-translate"]`, và `source` đổi từ `editable = "."` thành `editable = "packages/core"` |
| Hai mẫu grep của phase | Mẫu 1 chỉ còn đường dẫn tương đối hợp lệ của gói (`packages = ["src/pdf_translate"]`, `CORE / "src/pdf_translate/data/ai-vi.csv"` ở hai test) và `design/redesign-report.md` (không sửa, xem ở trên). Mẫu 2 (viết `[[:space:]]`, vì `\s` không chạy trong ERE của `git grep`) chỉ còn đường dẫn mới và `spike/out` của chính `spike/` |
| `git status --ignored` | Mọi thư mục lớn đều `!!`: `node_modules`, `target`, `.build-cache`, `resources/core/*` (chỉ `.gitkeep` được track), `gen`, `dist`, `.venv`. File chưa track chỉ còn các file có sẵn từ trước (`r*.pdf`, `.claude/`, `apps/desktop/harness*`) |
| pytest (theo chỉ dẫn mới: bỏ 4 test chậm) | Xem mục bên dưới |
| `npm test` | 74 file, 768 test đạt, 0 skip. Trước khi dời là 767 đạt và 1 skip: test mục lục của bài Attention (`reader-logic.test.ts`) giờ tìm thấy `spike/out` và chạy thật (in 22 mục) |
| `npm run build` | Đạt |
| `cargo test` (debug) | 119 đạt, 16 `#[ignore]`. Có `repo_root_found_when_built_from_this_repo`, `locate_finds_the_repo_core_via_uv` và test mới `repo_root_at_recognizes_only_the_pdf_translate_repo` |
| `cargo test -- --ignored --test-threads=1` | 16/16 đạt trong 388 giây, gồm 6 test của assist và 10 của translate. Các test này chạy lõi repo thật qua `uv run`, và stub ở `packages/core/tests/support/stub_llm.py` |
| `cargo test --release` | 118 đạt. `release_build_never_uses_the_repo` đạt: `repo_root_at(CARGO_MANIFEST_DIR)` vẫn trả `Some` (đường dẫn biên dịch vẫn trỏ vào repo), còn `repo_root()` trả `None` |
| `tools/build-core/build-core.py` | Dựng xong trong 24 giây vào `apps/desktop/src-tauri/resources/core`: 653 MB, bằng số đo ở phase 2. Wheel trong lõi có `licenses/LICENSE` |
| `bundled-core-check.py --trace` | Cả 10 đường đạt (translate text, scan, slides, hủy qua stdin, glossary, ocr, annotate, assist, check). 653 MB thô, 299 MB nén, 7,7 MB gói không được nạp, không có `.pyc`. Giống hệt phase 2 |
| Golden `baseline-darwin` | "golden: 17 cases match baseline-darwin", thoát 0, mất 6 phút 16 giây |
| `install-local.sh` | Chạy hết, thoát 0. Đã dựng lại lõi (653 MB), build release trong 1 phút 30 giây, và cài `/Applications/PDF Translate.app` (dựng từ `f8e0dc1`, nên bản cài này đã có thay đổi `repo_root` của commit 3). `direct_url.json` của lõi trong app trỏ tới `packages/core` |
| `ci.yml` | Xanh ở [46142709088](https://github.com/nguyenhoanrv/pdf-translate/actions/runs/46142709088), commit `f8e0dc1`. `core` mất 19 phút 56 giây: pytest 94 đạt, 1 skip, 46 bị bỏ chọn trên 141 test (bằng mốc ở phase 3, có `test_ssim_shim.py` ở chỗ mới); "golden: 11 cases match baseline-linux"; chặn dữ liệu cá nhân đạt. `desktop` mất 7 phút 15 giây: vitest 767 đạt và 1 skip (CI không có `spike/out`), `cargo test` 119 đạt |
| `npm run tauri dev` (GUI) | **Chưa kiểm: GUI.** Thay vào đó: test Rust `locate_finds_the_repo_core_via_uv` chọn được lõi kiểu `Repo` ở chỗ mới. Ca dịch `tools/golden/fixtures/text.pdf` qua stub từ bố cục mới được golden phủ (`text/a-translate`, chạy `uv run pdf-translate` ở gốc), cùng các test Rust chạy lõi thật |

## pytest

Theo chỉ dẫn mới của điều phối, phase này không chạy cả bộ (khoảng 50 phút). Lệnh đã chạy, ở gốc repo, trên commit `783d6e2` (mã Python của `f8e0dc1` giống hệt):

```
uv run pytest -q -rs --durations=15 \
  --deselect=packages/core/tests/test_rebuild.py::test_edits_and_glossary \
  --deselect=packages/core/tests/test_rebuild.py::test_rebuild_by_page \
  --deselect=packages/core/tests/test_runs_ledger.py::test_book_ledger \
  --deselect=packages/core/tests/test_append.py::test_book
```

Kết quả: 130 đạt, 1 FAIL, 2 skip, 8 bị bỏ chọn (4 test × 2 biến thể `synthetic` và `bert`). Mất 16 phút 37 giây. Tổng 1 346/1 347 lượt kiểm.
- Hai ca skip là hai ca tùy chọn đã biết: `test_translate_live` và `test_real_pdf`.
- Ca smoke đi qua đường dẫn mới, đầu-cuối: `test_progress_json.py::test_text_runs[synthetic]` đạt, cùng mọi test pipeline còn lại (append mục lục, parmap, `test_toc_rows`, `test_image_pages`, `test_pending_cases`, redact, source-lang).

**Bốn test chậm chưa chạy lại ở phase 4.** Phase 4b chạy lại chúng sau khi tăng tốc. Mỗi file có test bị bỏ thì có số lượt thấp hơn mốc, và đó là phần bị bỏ chứ không phải kiểm bị mất:
- `test_append.py`: 14 (cả file là 116).
- `test_rebuild.py`: 44 (cả file là 224).
- `test_runs_ledger.py`: không có dòng nào, vì test duy nhất của file đã bị bỏ.

Mọi file khác bằng cột "Chạy riêng" của `reports/pytest-migration.md`. Ví dụ: annotate 33, assist 58, progress 90, source-lang 74, toc 202, ssim 14, imagepage-render 161. `test_parmap.py` được 183/184, và bằng 184 sau khi chạy lại ca hỏng (xem dưới).

**Ca FAIL đã giải thích được, không phải lỗi do dời:** `test_parmap.py::test_pages_from_three[bert]` có 1/3 kiểm thất bại: "không còn thư mục làm việc của lượt lấy bản đồ trong ~/.cache/babeldoc/working".
- Kiểm này coi mọi thư mục `*.map-*` mới xuất hiện trong `~/.cache/babeldoc/working` (dùng chung cả máy) là lỗi.
- Trong lúc chạy, một agent khác trên cùng máy đang chạy `pytest -n 5` trên `test_rebuild.py`, từ một bản chép riêng ở `scratchpad/prof/` (việc của phase 4b). Các tiến trình `pdf_translate.cli translate` của nó tạo thư mục `paper.map-*` trong cùng thư mục đó: lúc kiểm đã thấy ba thư mục `paper.map-*` tạo lúc 18:52.
- Chạy lại khi agent kia còn đang chạy: cả hai biến thể đều hỏng đúng ở kiểm đó.
- Chạy lại khi máy không còn lần dịch nào khác: `2 passed`, 6/6 lượt.

Phát hiện cho phase 4b: kiểm này không an toàn khi chạy song song (xdist, hoặc hai bộ test cùng lúc), vì nó đọc thư mục làm việc dùng chung của BabelDOC.

## Chưa kiểm

- GUI (`npm run tauri dev`): không lái app được trong phiên này. Xem dòng GUI ở bảng trên.
- Bốn test chậm (xem trên): để phase 4b.
- `build.yml` chưa chạy trên Actions: workflow chỉ chạy khi đẩy tag hoặc bấm tay, và lần đẩy này không làm việc đó. Đường dẫn đã sửa giống `ci.yml`, còn build-core và `bundled-core-check` đã chạy ở máy.
