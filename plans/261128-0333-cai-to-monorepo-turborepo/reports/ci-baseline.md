# Mốc CI Linux

Ngày: 2026-11-28. Workflow `.github/workflows/ci.yml` trên nhánh `refactor/monorepo-turborepo`, runner `ubuntu-latest` (x86_64, Python 3.13 do uv cài theo `uv.lock`). Đây là lần đầu lõi chạy trên CI Linux.

## Ba lần chạy

| Lần chạy | Commit | Kết quả | `core` | `desktop` | Ghi chú |
|---|---|---|---:|---:|---|
| [46128484608](https://github.com/nguyenhoanrv/pdf-translate/actions/runs/46128484608) | 8cc77a2 | xanh | 27 phút 53 giây | 6 phút 14 giây | Cache trống: tải model BabelDOC, RapidOCR, crate Rust. Chạy mọi ca |
| [46130796075](https://github.com/nguyenhoanrv/pdf-translate/actions/runs/46130796075) | 5b897f7 | đỏ (cố ý) | 18 phút 11 giây | 3 phút 28 giây | Commit tạm làm hỏng một kiểm trong `test_rebuild_by_page` |
| [46132262722](https://github.com/nguyenhoanrv/pdf-translate/actions/runs/46132262722) | 471b000 | xanh | 20 phút 52 giây | 3 phút 37 giây | Revert của commit tạm. Đây là mốc thời gian của push và PR |

Các bước tốn thời gian ở lần chạy mốc (46132262722):

| Job | Bước | Thời gian |
|---|---|---:|
| core | Làm ấm model (cache đã có) | 5 giây |
| core | `pytest -m "not samples and not macos"` | 17 phút 42 giây (pytest báo 1 058 giây) |
| core | Golden Linux (11 ca) | 2 phút 41 giây |
| core | `check-no-personal-data.py` | dưới 1 giây |
| desktop | Gói apt của Tauri | 25 giây |
| desktop | `npm test` (vitest) | 1 phút 15 giây |
| desktop | `cargo test` (đã có rust-cache) | 32 giây. Lần cache trống mất 2 phút 52 giây |

## Kết quả test

- `core`, pytest: 94 đạt, 1 skip, 46 bị bỏ chọn trên 141 test. Ca skip là `test_toc_page.py::test_real_pdf`, một ca chẩn đoán tùy chọn chỉ chạy khi đặt `TOC_CHECK_PDF`. Không có skip vì thiếu model: model RapidOCR có sẵn nên `test_recognize`, `test_figure_labels` và `test_scan_measure_and_tilt` chạy thật.
- Các test pipeline trên cuốn thử tổng hợp đều ở trạng thái PASSED trong log:
  - rebuild: `test_rebuild_by_page[synthetic]`, `test_toc_rows`, `test_pending_cases`
  - append: `test_book[synthetic]`, `test_toc_page_in_new_part[synthetic]`
  - runs: `test_runs_ledger.py::test_book_ledger[synthetic]`
  - redact: `test_redact_unit`, `test_key_never_leaks_from_real_runs`
  - progress: `test_progress_json.py::test_text_runs[synthetic]`
  - parmap: `test_pipeline_map[synthetic-cache]`, `test_pipeline_map[synthetic-ignore-cache]`, `test_pages_from_three[synthetic]`, `test_toc_map` và 6 test đơn vị
- Golden: `golden: 11 cases match baseline-linux` ở cả hai lần chạy xanh. Mốc ghi trong container `linux/amd64` ở phase 1 khớp với runner thật, nên không phải ghi lại `baseline-linux`. Lúc ghi, mốc Linux và mốc macOS của ba fixture `text`, `toc`, `ja` giống nhau, nên không có khác biệt nào giữa hai nền cần giải thích.
- `desktop`: vitest có 74 file, 767 test đạt và 1 skip. `cargo test` có 118 đạt, 0 lỗi và 16 bị `#[ignore]` (các test tích hợp chạy lõi thật). `locate_finds_the_repo_core_via_uv` đạt nhờ job đã `uv sync --frozen`.

## Chứng minh test pipeline thật sự chạy

Commit tạm 5b897f7 đổi `returncode == 0` thành `== 1` ở kiểm "dịch trang 1–2" của `test_rebuild_by_page`. Job `core` đỏ, đúng một test hỏng:

```
FAILED tests/test_rebuild.py::test_rebuild_by_page[synthetic] - AssertionError: 1/27 kiểm thất bại:
  - dịch trang 1–2
= 1 failed, 93 passed, 1 skipped, 46 deselected, 1 warning in 1052.78s (0:17:32) =
```

Commit 471b000 revert commit đó (commit mới, không viết lại lịch sử đã đẩy), và lần chạy sau xanh. Commit tạm và revert được dựng trong một worktree tạm, nên `tests/test_rebuild.py` trong thư mục làm việc chung không lần nào bị sửa.

## Vượt mốc 15 phút (bước 4 của phase)

Lần chạy đầu, job `core` mất 27 phút 53 giây. Ca chậm nhất là `test_rebuild.py::test_edits_and_glossary[synthetic]`, mất 480 giây. Ca này giờ chỉ chạy khi bấm tay (`workflow_dispatch`). Ở push và PR, `ci.yml` bỏ nó bằng `--deselect`.

Lọc theo node id chứ không theo marker `slow`, vì `conftest.py` định nghĩa `slow` là "chạy BabelDOC". Marker này đã gắn cho mọi test pipeline: rebuild, append, runs, redact, progress, parmap, source-lang và babeldoc-fonts. Do đó:
- Bỏ `slow` ở PR sẽ tắt toàn bộ lưới pipeline, trái với Success Criteria của plan.
- Gắn thêm `slow` cho ca chậm nhất thì không đổi gì, vì ca đó đã có marker.

Vì vậy không file test nào bị sửa.

Sau bước 4, `core` còn 20 phút 52 giây, vẫn trên 15 phút. Phần lớn thời gian nằm ở bốn ca pipeline: `test_book_ledger` 255 giây, `test_rebuild_by_page` 253 giây, `append::test_book` 156 giây và `test_toc_rows` 65 giây. Golden mất thêm 2 phút 41 giây. Bỏ thêm ca thì mất phần dựng lại, dịch thêm và sổ chạy mà plan bắt buộc phải chạy ở mọi PR, nên không làm. Muốn xuống dưới 15 phút thì có hai cách, đều chưa làm:
- Chia pytest thành nhiều job chạy song song theo file. Cách này chỉ đổi workflow.
- Dùng `pytest-xdist`. Cách này thêm phụ thuộc vào `uv.lock`.

## Không có lỗi chỉ xuất hiện trên Linux

Mọi test chọn chạy đều đạt trên Linux ngay ở lần đầu, và golden khớp, nên không có `reports/ci-linux-findings.md` và không ca nào bị đánh dấu `macos` thêm.

## CI chưa kiểm

- Test `samples` (cần `samples/`, chỉ ở máy dev) và `macos` (Apple Vision), theo Validation Log của plan.
- `test_edits_and_glossary` ở push và PR (chỉ chạy khi bấm tay).
- Các test Rust có `#[ignore]` và `bundled-core-check --trace`. Hai thứ này vẫn nằm ở `build.yml`.
- Golden của `scan` và `slides` (trang ảnh): Linux đọc trang ảnh bằng RapidOCR, nên `baseline-linux` không có hai fixture này.

## Sau phase 4b: mỗi shard một job

Ngày 2026-11-28, lần chạy [46163107541](https://github.com/nguyenhoanrv/pdf-translate/actions/runs/46163107541), commit `3c5ba45`, cache model và uv đã ấm. Job `core` cũ được thay bằng ma trận đọc từ bố cục `[ci]` của `packages/core/tests/shards.toml`. Ca `test_edits_and_glossary[synthetic]` giờ chạy ở mọi push và PR, không còn `--deselect`.

Máy chạy (bước `nproc; free -m`): **2 vCPU, 7 931 MB RAM**, swap 3 071 MB.

| Job | Thời gian job | pytest báo | Kết quả |
|---|---:|---:|---|
| `shards` (đọc tên shard) | 7 giây | | |
| `core (edits)` | **10 phút 19 giây** | 590 giây (1 test) | 1 đạt |
| `core (rest)` | 7 phút 12 giây | 375 giây | 87 đạt, 1 skip (`test_real_pdf`, ca tùy chọn), 53 bỏ chọn; dòng "shards cover the suite: 96 tests in 4 pytest shards, 96 collected" |
| `core (rebuild)` | 6 phút 25 giây | 348 giây | 3 đạt |
| `core (ledger)` | 6 phút 8 giây | 332 giây | 4 đạt, 2 bỏ chọn (biến thể `bert`) |
| `core (golden)` | 3 phút 40 giây | | "golden: 11 cases match baseline-linux"; chặn dữ liệu cá nhân đạt (429 file) |
| `desktop` | 3 phút 38 giây | | đạt |

- Job dài nhất 10 phút 19 giây, dưới mốc 15 phút. Cả lần chạy, từ lúc đẩy tới job cuối, mất 10 phút 30 giây (trước đây 20 phút 52 giây mà chưa có ca `edits`).
- Tổng lượt kiểm của bốn job pytest: **1 120/1 120 trên 24 file**, từng file bằng cột "Clone sạch" của `reports/pytest-migration.md` (rebuild 124, runs 88, append 56, parmap 144, progress 27, toc 200, ...). 96 test = 95 test được chọn trước đây cộng ca `edits`.
- Ca `edits` mất 590 giây trên runner so với 480 giây ở lần chạy đầu (46128484608). Phần chờ LLM không với tới (khoảng 145 giây) vẫn còn; chưa cần bỏ vì job còn dư 4 phút 41 giây.
- Tổng phút tính tiền (làm tròn từng job lên phút): 1 + 11 + 8 + 7 + 7 + 4 + 4 = 42 phút mỗi lần đẩy, so với khoảng 25 phút trước đây.
