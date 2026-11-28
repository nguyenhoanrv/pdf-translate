# Kết quả tăng tốc bộ test

Ngày 2026-11-28 và 29, máy dev macOS arm64, 10 lõi, đủ `samples/`, cache BabelDOC và model RapidOCR ấm. Nhánh `refactor/monorepo-turborepo`. Cách làm và lý do ở `phase-04b-tang-toc-test.md`; phân tích trước khi làm ở `test-speed.md`.

## Kết luận

| | Trước | Sau | Mốc 15 phút |
|---|---:|---:|---|
| Máy dev, cả bộ (141 test, 1 805 lượt kiểm) | 49 phút 58 giây, tuần tự | **10 phút 35 giây và 10 phút 55 giây** (bố cục cuối, máy yên) | đạt, dư hơn 4 phút |
| CI, job dài nhất | `core` 20 phút 52 giây, chưa gồm ca `edits` | **10 phút 19 giây** (`core (edits)`), có ca `edits` | đạt, dư 4 phút 41 giây |

Không lượt kiểm nào mất: tổng theo file ở máy dev bằng đúng cột "Chạy riêng" của `pytest-migration.md`, và ở CI bằng đúng cột "Clone sạch". Ở push và PR, CI giờ chạy thêm `test_edits_and_glossary[synthetic]`.

## Commit

| Commit | Nội dung |
|---|---|
| `836adc6` | `test_pages_from_three` kiểm đúng thư mục làm việc của lần chạy đó; `test_cancel_deferred` đặt handler SIGINT mặc định |
| `afd10c7` | CPU provider cho tiến trình CLI của test trên macOS (`support/cpu-provider/sitecustomize.py`, `_clean_env`) |
| `bd3c735` | `packages/core/tests/shards.toml`, `tools/run-test-shards.py`, README |
| `3c5ba45` | `ci.yml`: ma trận mỗi shard một job, golden là một shard |
| `47a38c0` | Golden không còn là shard ở máy dev (xem "Phát hiện" 1) |

## Máy dev: `uv run python tools/run-test-shards.py`

Mỗi lần chạy, script đều in "shards cover the suite: 141 tests in 6 pytest shards, 141 collected" trước khi chạy. Cột shard là giây từ lúc bắt đầu tới lúc shard xong. Lần 1-3 là bố cục ban đầu, có golden darwin là shard thứ bảy. Lần 4-6 là bố cục cuối, chỉ có sáu shard pytest.

| Lần | Thời gian thực | edits-bert | edits-synthetic | bert-rebuild-ledger | append-ledger | rebuild-append-progress | rest | golden | Kết quả | Máy |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| 1 | 740 s | 671 | 607 | 708 | 625 | 659 | 736 | 520 | 7/7 đạt, 1 805/1 805 | yên (agent đo vừa dừng) |
| 2 | 749 s | 662 | 606 | 706 | 615 | 703 | 746 | 424 | 7/7 đạt, 1 805/1 805 | yên |
| 3 | 698 s | 646 | 587 | 689 | 606 | 644 | 695 | 412 FAIL | 6 shard pytest đạt, 1 805/1 805; golden khác thứ tự khóa | yên |
| 4 | **635 s** | 584 | 528 | 632 | 553 | 577 | 624 | | 6/6 đạt, 1 805/1 805 | yên |
| 5 | **655 s** | 611 | 544 | 652 | 567 | 611 | 649 | | 6/6 đạt, 1 805/1 805 | yên |
| 6 | 978 s | 823 | 728 | 961 | 827 | 936 | 975 FAIL | | 5 shard đạt; `rest` hỏng 5 ca Apple Vision | **bị chiếm**: tài khoản khác đăng nhập lúc 00:28 và chạy game, load average lên 113 |

- Sáu shard pytest giống hệt nhau ở cả sáu lần (bố cục chỉ khác ở shard golden), và đạt ở cả 5 lần máy yên (lần 1-5): không test nào chập chờn khi chạy song song. Không chạy thêm lần thứ bảy, vì từ lần 6 tài khoản kia vẫn đang dùng máy (game).
- Golden làm lần chạy dài thêm khoảng 1,5-2 phút (lần 1-2 so với lần 4-5) và làm lần chạy chập chờn (lần 3), nên đã đưa ra khỏi bố cục dev.
- CPU: lần 4 dùng 3 592 giây user và 505 giây system trong 635 giây, tức trung bình khoảng 6,5 lõi trên 10.
- Phân tích dự kiến 626 giây cho sáu shard (`test-speed.md` mục 4.2); đo được 635-655 giây.
- `rest` là shard gồm 125 test vừa phải (dài nhất `test_figure_labels` 64 giây, `test_toc_page_in_new_part[synthetic]` 50 giây, `test_image_page_in_new_part` 49 giây, `test_pipeline_map[bert-*]` 36-44 giây). Nếu cần dư thêm, chuyển `test_parmap.py::test_pipeline_map` (khoảng 80 giây cho hai biến thể `bert`) sang `edits-synthetic`, shard xong sớm nhất. Chưa làm vì đã dư hơn 4 phút, và đổi bố cục thì phải đo lại cả loạt.

### Lượt kiểm theo file

Giống nhau ở lần 1, 2, 3, 4 và 5, và bằng đúng cột "Chạy riêng" của `pytest-migration.md`. Ca trang ảnh của append (`test_image_page_in_new_part`, 4 lượt) chạy cả năm lần, nên không có chênh 4 lượt đã biết.

| File | Mốc (`test-baseline.md`) | "Chạy riêng" (`pytest-migration.md`) | Shard, lần 1-5 |
|---|---:|---:|---:|
| test_annotate.py | 33 | 33 | 33 |
| test_append.py | 60 | 116 | 116 |
| test_assist.py | 58 | 58 | 58 |
| test_babeldoc_fonts.py | 27 | 27 | 27 |
| test_cancel_deferred.py | 3 | 3 | 3 |
| test_check_command.py | 11 | 11 | 11 |
| test_deskew_box.py | 22 | 22 | 22 |
| test_figure_labels.py | 18 | 18 | 18 |
| test_glossary_trim.py | 20 | 20 | 20 |
| test_imagepage_japanese.py | 25 | 25 | 25 |
| test_imagepage_layout.py | `ĐẠT` | 85 | 85 |
| test_imagepage_rapid.py | 30 | 30 | 30 |
| test_imagepage_render.py | `ĐẠT` | 161 | 161 |
| test_imagepage_translate.py | `ĐẠT` | 15 | 15 |
| test_imagepage_vision.py | `ĐẠT` | 10 | 10 |
| test_japanese_text.py | 88 | 88 | 88 |
| test_llm_retry.py | 7 | 7 | 7 |
| test_ocr_rapid.py | 32 | 32 | 32 |
| test_parmap.py | 153 | 184 | 184 |
| test_private_tmpdir.py | 3 `assert` | đạt | đạt (không có `check`) |
| test_progress_json.py | 53 | 90 | 90 |
| test_provider_routing.py | 9 | 9 | 9 |
| test_rebuild.py | 134 | 224 | 224 |
| test_redact.py | 21 | 21 | 21 |
| test_review_log_title.py | 50 | 50 | 50 |
| test_runs_ledger.py | 88 | 176 | 176 |
| test_source_lang.py | 65 | 74 | 74 |
| test_ssim_shim.py | 14 | 14 | 14 |
| test_toc_page.py | 202 | 202 | 202 |
| Tổng | 1 223 + 5 `ĐẠT` | 1 805 | **1 805** |

Mỗi lần: 139 đạt và 2 skip (`test_translate_live`, `test_real_pdf`, hai ca tùy chọn).

### Chạy riêng từng file

Vòng `uv run pytest -q -rs -p no:cacheprovider <file>`, từng file một, tuần tự, sau lần 6 (máy còn có game của tài khoản kia). Nó chạy xong **25 trên 29 file, cả 25 đều xanh**, và lượt kiểm của từng file bằng cột "Chạy riêng" của `pytest-migration.md`. Ví dụ: append 116 (5 đạt, 374 giây), parmap 184 (154 giây), progress 90 (165 giây), rebuild 224 (7 đạt, 1 522 giây), deskew 22, ocr_rapid 32, cả năm file `imagepage_*` (gồm các test Vision hỏng ở lần 6), figure_labels 18. `test_private_tmpdir.py` đạt (không có `check`).

**Bốn file còn lại không chạy riêng, theo quyết định của anh (bỏ phần còn lại của phase 4b):** `packages/core/tests/test_runs_ledger.py` (bị dừng giữa chừng, không có kết quả), `packages/core/tests/test_source_lang.py`, `packages/core/tests/test_toc_page.py` và `tools/build-core/checks/test_ssim_shim.py`. Cả bốn đều xanh và đủ lượt (176, 74, 202, 14) trong cả năm lần chạy shard lúc máy yên, nhưng chưa có lần chạy riêng từng file sau phase 4b.

### `uv run pytest` không qua script

- `uv run pytest --collect-only -q`: 141 test, như trước.
- Vòng chạy riêng từng file ở trên dùng `uv run pytest -q -rs <file>`.

## Hai test được sửa

- `test_cancel_deferred.py`, chạy như job nền của bash (`cmd &`, SIGINT bị bỏ qua và kế thừa): bản ở `f92fee7` cho "2 failed, 1 passed"; bản mới cho "3 passed", 3/3 lượt. Chạy thường cũng 3/3.
- `test_parmap.py::test_pages_from_three`: chạy cả hai biến thể trong lúc agent đo đang chạy `pytest -n 5` trên `test_rebuild.py` từ một worktree khác (cùng `~/.cache/babeldoc/working`, tạo các thư mục `paper.map-*`): đạt, 6/6 lượt. Ở phase 4, đúng tình huống này làm kiểm thứ ba hỏng. Sau đó nó đạt trong cả sáu lần chạy shard.

## CI

Chi tiết ở mục "Sau phase 4b" của `ci-baseline.md`. Lần chạy [46163107541](https://github.com/nguyenhoanrv/pdf-translate/actions/runs/46163107541) (`3c5ba45`): mọi job xanh. Runner 2 vCPU, 7 931 MB RAM.

| Job | Thời gian |
|---|---:|
| `core (edits)` | 10 phút 19 giây |
| `core (rest)` | 7 phút 12 giây |
| `core (rebuild)` | 6 phút 25 giây |
| `core (ledger)` | 6 phút 8 giây |
| `core (golden)` | 3 phút 40 giây |
| `desktop` | 3 phút 38 giây |
| `shards` | 7 giây |

Tổng lượt kiểm của bốn job pytest là 1 120/1 120 trên 24 file, bằng cột "Clone sạch" của `pytest-migration.md`.

Chứng minh phân chia CI không sót test: `uv run pytest --collect-only -q -m "not samples and not macos"` cho 96 node id. Bốn lệnh của bốn shard pytest CI (ba danh sách và `rest` với `--deselect`) cộng lại cũng là 96 node id, 96 cái khác nhau, và `diff` với danh sách đầy đủ thì rỗng. Thử cố ý liệt kê `test_review_log_title.py::test_resume` (tiền tố của `test_resume_reviews`) và `test_assist.py` ở hai shard: script dừng với "missing [...test_resume_reviews], more than once [...test_assist]".

Commit `47a38c0` bỏ `--baseline tools/golden/baseline-{platform}` khỏi lệnh golden. Golden tự chọn `baseline-linux` trên runner, nên job golden chạy cùng baseline như trước. Lần đẩy kèm commit này chưa được chờ tới khi xong; xem "Còn mở".

## Golden

- Darwin, chạy riêng, máy yên: "golden: 17 cases match baseline-darwin", thoát 0, 207 giây. Đây là đường CoreML: golden dựng env riêng cho tiến trình con, không có `PYTHONPATH`, và 207 giây khớp số đo CoreML ở `test-speed.md` (204 giây, so với 148 giây khi dùng CPU provider).
- Darwin, chạy cùng sáu shard: khớp ở lần 1 (520 giây) và lần 2 (424 giây). Lần 3 báo 3 khác biệt (xem "Phát hiện" 1).
- Linux: "golden: 11 cases match baseline-linux" ở job `core (golden)`.

## Phát hiện (đã ghi, chưa sửa)

1. **Thứ tự khóa của `imagepage-cache.json` phụ thuộc thứ tự các trang dịch xong.** `PageTranslator.translate_page` (`packages/core/src/pdf_translate/imagepage/translate.py`) dịch các trang ảnh trong `ThreadPoolExecutor` (`parallel=4`). Nó thêm `self._cache[key]` khi một trang xong rồi ghi cả dict, nên khi máy bận, các khóa ra theo thứ tự khác. Golden so cả thứ tự khóa. Ở lần 3, ba ca `slides/{a-translate,b-rebuild,c-rebuild}/out/imagepage-cache.json` báo "$.entries: keys differ (same keys, different order)". Nội dung giống hệt, chỉ khác thứ tự. Lõi đọc file này như một dict, nên không có hậu quả cho người dùng. Golden thì chập chờn khi máy bận. Hai cách sửa, cần anh chọn:
   - lõi ghi `sort_keys=True` cho file này;
   - hoặc golden không so thứ tự khóa của `entries`.
2. **Apple Vision hỏng khi Neural Engine bị chương trình khác chiếm.** Ở lần 6, lúc một tài khoản khác vừa đăng nhập, 5 test gọi Vision trong tiến trình pytest hỏng cùng một lỗi: `Vision lỗi: TextRecognition.CRImageReaderError.e5rtError("e5rt_execution_stream_operation_create_precompiled_compute_operation_with_options call failed", 13)`. Đó là `test_figure_labels`, `test_imagepage_layout`, `test_imagepage_render`, `test_imagepage_translate::test_translate_offline` và `test_imagepage_vision::test_word_accuracy_and_text_layer`.
   - Cùng lúc đó, `ANECompilerService` chạy 93% CPU dù không có tiến trình nào của bộ test.
   - Chạy lại `test_imagepage_vision.py` riêng ngay sau đó: 3 đạt.
   - Các test này không đi qua shim. Chúng đã đạt ở lần 1-5 và trong vòng chạy riêng từng file.
   - Cũng ở lần đó, `test_append.py` chỉ được 9 lượt, vì `test_image_page_in_new_part` coi lỗi Vision là "máy không có Vision" và skip. Điểm này đã ghi ở `pytest-migration.md`, mục "Phát hiện khi đóng phase".
3. `test_babeldoc_fonts.py::test_translate_with_kept_fonts_only` dựng env riêng không có `PYTHONPATH`, nên vẫn chạy CoreML. Chấp nhận như `test-speed.md` mục 7.2 đã nêu: một test, khoảng 40 giây trong shard `rest`.

## Tiến trình

Sau mọi lần chạy không còn tiến trình pytest, stub hay lõi nào của phiên này. Hai stub cũ (`stub_llm.py --port 0`, từ 18:27 và 18:50) là của agent đo. Chúng đã tự dừng trước lần chạy 2; phiên này không đụng tới.

## Còn mở

- Chưa chạy riêng 4 file nêu ở mục "Chạy riêng từng file". Anh đã cho bỏ.
- Chưa chờ CI xanh cho lần đẩy kèm `47a38c0` và các commit tài liệu.
- Phát hiện 1 (thứ tự khóa `imagepage-cache.json`) cần anh chọn cách sửa.
