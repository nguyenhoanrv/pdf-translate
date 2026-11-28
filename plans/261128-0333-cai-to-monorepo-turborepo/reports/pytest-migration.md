# Chuyển test sang pytest: giai đoạn 1

Ngày: 2026-11-28, macOS arm64, máy dev có đủ `samples/`. Giai đoạn 1 dựng hạ tầng chung và chuyển 12 trong 29 script. Giai đoạn 2 chuyển 17 script còn lại bằng cùng hạ tầng và khuôn.

## Hạ tầng

- `pyproject.toml`: nhóm `dev` có `pytest==9.2.0`, và `[tool.pytest.ini_options]` gồm `testpaths = ["tests"]`, `pythonpath = ["tests"]` (gói `support`), `--import-mode=importlib`, `-ra`, các marker `samples`, `macos`, `slow`, và bộ lọc cảnh báo của thư viện ngoài. `build-core.py` xuất phụ thuộc bằng `--no-dev`, nên lõi đóng gói không mang pytest.
- `tests/conftest.py`: docstring đầu file mô tả đủ API của fixture (xem mục "API cho giai đoạn 2").
- `tests/support/`:
  - `paths.py`: các hằng `REPO` (thư mục cha gần nhất có `uv.lock`), `CORE`, `TESTS`, `SUPPORT`, `SAMPLES`, `STUB`, `FIXTURES` (`tools/golden/fixtures/`), `TEST_FIXTURES` (`tests/fixtures/`).
  - `stub_llm.py`: stub LLM dời từ `tests/stub-llm.py`. Nó nhận `--port 0` và luôn in URL thật ở dòng đầu.
  - `books.py`: cuốn thử của các kịch bản pipeline (xem mục "Cuốn thử tổng hợp").
  - `toc.py`: `build_source(kind)`, là chỗ duy nhất còn nạp `tests/toc-page-check.py`.
  - `make-ci-samples.py`, `make-slide-samples.py`: dời từ `tests/`.
- `tools/build-core/checks/`: `bundled-core-check.py`, `bundled-core-paths.py`, `bundled-trace-launch.py`, `bundled-unused-report.py`, `bundled-trace/`. Gốc repo tìm theo `uv.lock`, còn file cùng thư mục thì tìm theo `HERE`.
- Đã sửa mọi nơi gọi: `translate_integration_tests.rs`, `build.yml`, `README.md`, `app/README.md`, `build-core.py`, `job-view.test.ts`, `edits.test.ts`, `source-lang.test.ts`, `source-lang-cases.json`, `gen-override-guard-cases.py` (đã sinh lại `override-guard-cases.json`, chỉ đổi chuỗi `what`), `golden.py` (`DEFAULT_STUB`), `make-fixtures.py`, `tools/golden/README.md`, các script spike, và các script chưa chuyển đang gọi stub.

## Cuốn thử tổng hợp

Mỗi kịch bản pipeline chạy hai lần, qua fixture `book`:
- `synthetic`: chạy được ở mọi nơi.
- `bert`: có marker `samples`, chạy y như script cũ.

Logic kiểm giữ nguyên. Chỉ các giá trị riêng của từng tài liệu được đọc từ `Book`: tên file, số trang, tên bài, thuật ngữ, ngưỡng số đoạn. Ở `bert`, các giá trị này đúng bằng hằng của script cũ.

| Giá trị | BERT (như cũ) | Tổng hợp |
|---|---|---|
| Số trang | 16 | 10 (trang 1-2 là `text.pdf`, trang 3-10 là chữ tự sinh, có mục lục PDF) |
| Tên bài | Bidirectional Transformers | Sparse Routing |
| Thuật ngữ trang 1-2 | language model, masked (thêm `cloze` cho stub) | router, translation model |
| Thuật ngữ chỉ có ở trang 3-4 | wordpiece | tokenizer |
| Thuật ngữ sửa trong rebuild | bidirectional, transformer | router, model |
| Số đoạn trang 1-2, trang 3, trang 1-3 lớn hơn | 20, 10, 40 | 12, 4, 16 (đo được 15, 6, 21) |
| Bản rút ngắn trong append | 8 trang | 5 trang (`pages // 2`) |

## Ca đã chuyển

Cột "Lượt ok" là tổng của `pytest_terminal_summary` khi chạy riêng từng file trên máy dev, gồm cả biến thể `samples`. Số trong ngoặc là phần không tính biến thể `synthetic`, tức phần so được với mốc. Không ca nào FAIL hay bị skip.

| Script cũ | File mới | Mốc | Lượt ok | Không cần samples/ | Ghi chú |
|---|---|---:|---:|---|---|
| cancel-deferred-check.py | test_cancel_deferred.py | 3 | 3 | cả 3 ca | Ca SIGTERM chạy trong một trình thông dịch mới (xem "Phát hiện") |
| private-tmpdir-check.py | test_private_tmpdir.py | 3 `assert` | 3 `assert` | có | `tempfile.tempdir` đổi qua monkeypatch |
| llm-retry-check.py | test_llm_retry.py | 7 | 7 | có | Đồng hồ giả qua monkeypatch |
| provider-routing-check.py | test_provider_routing.py | 9 | 9 | có | Env qua monkeypatch |
| check-command-check.py | test_check_command.py | 11 | 11 | có | 3 stub, cổng trống |
| redact-check.py | test_redact.py | 21 | 21 | có (`text.pdf`) | Không có gì riêng của BERT, nên không có biến thể `samples` |
| source-lang-check.py | test_source_lang.py | 65 | 74 (65) | `text.pdf`, `ja.pdf` | Ca chạy thật chạy trên `ja.pdf` và trên `jxiv-932` (`samples`). Nhận diện `samples/ja/*` và `bert.pdf` là ca `samples` riêng. 9 lượt dư so với mốc là phần chạy trên fixture: nhận diện `text.pdf`, `ja.pdf` và ca chạy thật `[fixture]` |
| progress-json-smoke.py | test_progress_json.py | 53 | 90 (63) | kịch bản 1-4 | Kịch bản 5-6 (slide, Vision) có marker `samples` và `macos`. Ca `--scan` thành `test_scan_full_run` (`samples`). Các kiểm dừng ở lỗi đầu tiên qua `check.require` |
| parmap-check.py | test_parmap.py | 153 | 184 (153) | phần 1-4, bản đồ 2 trang, `--pages 3`, mục lục | Trang ảnh và tài liệu trộn có marker `samples`. `fix_rotation` trên trang không xoay dùng `text.pdf`. `--no-pipeline` thay bằng `-m "not slow"` |
| rebuild-check.py | test_rebuild.py | 134 | 224 (134) | sửa đoạn và thuật ngữ, mục lục, ca dùng chung, dựng lại theo trang | Trang ảnh và tài liệu trộn có marker `samples`. Phần mục lục tách thành `test_toc_rows`, chạy một lần |
| append-check.py | test_append.py | 60 | 116 (60) | cuốn sách, mục lục trong phần mới | Trang ảnh trong phần mới có marker `samples` |
| runs-ledger-check.py | test_runs_ledger.py | 88 | 176 (88) | cả kịch bản | Một hàm test tuần tự, 3 stub |

Chạy chung cả 12 file bằng `uv run pytest` thì 58 test đều đạt, mất 47 phút, tổng 915 lượt ok. Số lượt của từng file giống hệt khi chạy riêng. Sau khi chạy không còn stub hay tiến trình lõi nào sống.

## Ca chưa chuyển được sang fixture tổng hợp

Các ca dưới đây vẫn cần `samples/`. Chúng tự skip kèm lý do khi thiếu file.

- Trang ảnh và tài liệu trộn trong rebuild, append, parmap, progress: cần `samples/slides/opus-effort-levels.pdf` và Apple Vision. Ngưỡng của chúng (3 trang slide, hơn 10 khối, `image_pages == [1, 2, 3]`) là của bộ slide thật, trong khi `tools/golden/fixtures/slides.pdf` chỉ có 2 slide. Muốn chạy trên CI Linux (RapidOCR) thì cần chọn ngưỡng mới, việc này để giai đoạn 2 hoặc phase 3 quyết.
- `--scan` của progress: `fixtures/scan.pdf` chỉ có 1 trang, còn kịch bản kiểm `pages == "1-2"` và `total_pages > 2`.
- Nhận diện ngôn ngữ trên `samples/ja/*.pdf` và `bert.pdf`.

## Phát hiện

- `events.cancel_deferred` chặn SIGTERM bằng `pthread_sigmask`, mà lệnh này chỉ áp cho luồng đang gọi. Trong tiến trình có luồng khác chưa chặn SIGTERM, nhân có thể giao tín hiệu cho luồng đó, và Python chạy handler ở luồng chính ngay giữa khối. Lỗi tái hiện được: chạy `test_provider_routing.py` (để lại luồng của litellm) rồi đến ca SIGTERM trong cùng tiến trình, thì khối bị ngắt giữa chừng. Lõi thật có luồng proxy và luồng của litellm, nên lời hủy bằng SIGTERM ở bước đổi chỗ file có thể không được giữ lại. Theo luật của phase 2, lỗi này chưa sửa mà mở việc riêng. Ca test chạy kịch bản trong một trình thông dịch mới, giống script cũ.

## API cho giai đoạn 2

Xem docstring đầu `tests/conftest.py`. Tóm tắt:

- `check(ok, what) -> bool` là kiểm mềm, đếm vào tổng của từng file. `check.require(ok, what)` cũng đếm nhưng dừng ngay khi sai.
- `stub_llm(*, log=False, tag_file=None, terms=None, delay=None, fail401=False, fail401_after=None, no_cost=False) -> Stub` có scope function, và `stub_llm_module` là bản scope module. `Stub` có `.url`, `.port`, `.log`, `.requests()` và `.proc`.
- `stub_module()` trả một lần import mới của stub, dùng cho `figure-labels-check.py` và `imagepage-translate-check.py`.
- `sample(rel, sha256=None) -> Path` có scope session, skip khi thiếu file.
- `book` là cuốn thử `synthetic` hoặc `bert`.
- Marker: `samples`, `macos` (tự skip khi không phải macOS), `slow`.
- Mỗi test bắt đầu với env đã bỏ `*_API_KEY`, `PDF_TRANSLATE_*`, `LITELLM_*`, `ANTHROPIC_*`, `OPENAI_*`, `OPENROUTER_*`. Env, PATH hay cwd chỉ đổi qua `monkeypatch`. Env của tiến trình con phải dựng trong test, không dựng lúc import.
- Đường dẫn lấy từ `support.paths`. Tiến trình con của lõi chạy với `cwd=CORE`.

## Việc của giai đoạn 2

17 script còn lại: annotate-check, assist-smoke, babeldoc-fonts-check, deskew-box-check, figure-labels-check, glossary-trim-check, imagepage-japanese-check, imagepage-layout-check, imagepage-rapid-check, imagepage-render-check, imagepage-translate-check, imagepage-vision-check, japanese-text-check, ocr-rapid-check, review-log-title-check, ssim-shim-check, toc-page-check.

- Đường dẫn stub trong `assist-smoke`, `babeldoc-fonts-check`, `deskew-box-check`, `figure-labels-check` và `imagepage-translate-check` đã trỏ sang `tests/support/stub_llm.py`. Các script này vẫn chạy được bằng `uv run python tests/<tên>.py` cho tới khi chuyển. Chúng vẫn dùng cổng cứng, và giai đoạn 2 sẽ bỏ.
- Khi chuyển `toc-page-check.py`, dời `build_source`, `CHAPTERS`, `VI` và các hằng nó dùng vào `tests/support/toc.py`. Sửa `tools/golden/make-fixtures.py` cho nạp từ đó, rồi bỏ phần nạp script trong `support/toc.py`.
- `README.md` còn liệt kê các script chưa chuyển dưới tên cũ.
- Bước 7 (clone sạch) và bước 8 (`bundled-core-check --trace` với lõi đã dựng, golden) của phase làm sau khi cả 29 script đã chuyển.

## Stage 2 group A

Ngày 2026-11-28, macOS arm64, máy dev có đủ `samples/` và model RapidOCR. Tám script đã chuyển bằng `git mv` rồi sửa. Cột "Lượt ok" là tổng của `pytest_terminal_summary` khi chạy riêng từng file. Chạy chung cả tám file thì 26 test đạt và 1 test skip (ca live), tổng 380 lượt ok, mất 84 giây. Không còn stub hay tiến trình lõi nào sống sau khi chạy.

| Script cũ | File mới | Mốc | Lượt ok | Chạy được trên Linux, không cần samples/ | Cần samples/ hoặc macOS |
|---|---|---:|---:|---|---|
| imagepage-japanese-check.py | test_imagepage_japanese.py | 25 | 25 | cả 5 test | không |
| imagepage-rapid-check.py | test_imagepage_rapid.py | 30 | 30 | cả 4 test. `test_recognize` cần model RapidOCR, không có thì skip kèm lý do | không |
| ocr-rapid-check.py | test_ocr_rapid.py | 32 | 32 | thứ tự đọc, lọc CJK, từ tiếng Nhật, ngôn ngữ (17 lượt) | `samples`: chiều deskew, PDF scan hai cột (`bert.pdf`), scan tiếng Nhật (`ja/digital-guidebook.pdf`, kiểm sha256) |
| deskew-box-check.py | test_deskew_box.py | 22 | 22 | xoay ngược so với Pillow, `src_box` theo trang (9 lượt) | `samples`: độ lệch tâm từ, cả pipeline (thêm `slow`, chạy BabelDOC) |
| imagepage-layout-check.py | test_imagepage_layout.py | không có `check()` | 85 | không | `samples` + `macos` |
| imagepage-render-check.py | test_imagepage_render.py | không có `check()` | 161 | không | `samples` + `macos` |
| imagepage-translate-check.py | test_imagepage_translate.py | không có `check()` | 15 | không | `samples` + `macos`. Ca live skip mặc định |
| imagepage-vision-check.py | test_imagepage_vision.py | không có `check()` | 10 | không | Độ đúng từ và lớp chữ ẩn: `samples` + `macos`. Phát hiện trang chỉ có ảnh trên BERT và scan Attention: chỉ `samples` (không cần Vision) |

Bốn script không có `check()` giờ dùng `check` cho từng điều kiện mà script cũ đưa vào danh sách lỗi, nên có số lượt. Mọi ngưỡng ghi tay trong mốc vẫn còn và đã đo lại:
- layout: mỗi khối của fixture có đúng ranh giới (80/80), không có khối thừa, kiểu chữ đúng ≥ 90% (`MIN_STYLE_RATIO`, đo được 79/79 = 100%).
- render: số trang và khổ mono/dual, mono ≤ 1,5 lần bản gốc (`MAX_MONO_RATIO`, đo được 1,19), 0 cảnh báo vẽ, chữ dịch có trong `get_text()`, không lòi chữ gốc.
- translate: đủ id, không khối rỗng, không sót khối, bản dịch qua stub (27, 29, 23 khối). Lần hai dùng bộ nhớ đệm và ra giống lần đầu. `--ignore-cache` bỏ bộ nhớ đệm.
- vision: tỉ lệ từ đúng ≥ 98% (đo được 396/403 = 98,26%), `image_only_pages` của BERT 0/16 và của scan Attention 4/4, mỗi dòng có từ, lớp chữ ẩn thiếu ≤ 5%.

Đổi cách chạy:
- Tham số dòng lệnh thành biến môi trường: `IMAGEPAGE_LAYOUT_DEBUG=DIR` (`--debug`), `IMAGEPAGE_RENDER_COMPARE=DIR` (`--compare`), `IMAGEPAGE_VISION_PDF`, `IMAGEPAGE_VISION_FIXTURE`, `IMAGEPAGE_VISION_MIN` và `IMAGEPAGE_VISION_KEEP` (tham số vị trí, `--min`, `--keep`; `make-slide-samples.py` dùng chúng để đo bộ slide dark/gradient). Tham số `pdf` và `fixture` của layout và render đã bỏ, vì fixture gắn với bộ slide Opus.
- `imagepage-translate-check.py --live` thành `test_translate_live`. Test này skip khi chưa đặt `IMAGEPAGE_TRANSLATE_LIVE=1`, vì nó gọi model thật. `--glossary` và `--save-table` thành `IMAGEPAGE_TRANSLATE_GLOSSARY` và `IMAGEPAGE_TRANSLATE_SAVE_TABLE`. Các biến mà `load_env_file` nạp từ `.env` được chuyển sang monkeypatch, nên chúng mất khi test xong. Ca này chưa chạy lần nào sau khi chuyển.
- Stub của translate chạy `Handler` trong luồng qua `stub_module`. Stub của deskew dùng `stub_llm` trên cổng trống (bỏ cổng 9921).
- Env và PATH đổi qua monkeypatch: biến chọn engine `PDF_TRANSLATE_IMAGE_OCR`, `OPENAI_API_KEY`, và việc giấu `tesseract` khỏi PATH. `vision_available`, `rapid_available`, `ocr_rapid._engine` và `parmap.unrotate_src_boxes` cũng thay qua `monkeypatch.setattr`.
- Ca kiểm mã ngôn ngữ của ocr-rapid giờ chạy trên `tools/golden/fixtures/text.pdf` thay cho `bert.pdf`. Mã ngôn ngữ được kiểm trước khi mở file (`from_ocr_code` trong `ocr_pdf`, `type=` của argparse ở CLI), nên điều kiện kiểm không đổi.
- Helper chung mới: `tests/support/image_ocr.py` có `require_vision()`, `require_rapid_model()`, `hide_tesseract(monkeypatch)` và `tilt_scan(src, tmp, degrees)`. Nó thay cho việc `deskew-box-check.py` nạp `ocr-rapid-check.py` như một module.

Còn cần `samples/`: các ca OCR scan dựng từ trang 2 của BERT có ngưỡng riêng của bài đó, ví dụ ≥ 40 dòng, hơn 300 từ hai cột, hơn 200 từ ghép được, ≥ 6 đoạn thân, phủ chữ ≥ 95%. Muốn chạy chúng trên CI thì cần một trang hai cột tổng hợp và chọn ngưỡng mới. Việc đó là quyết định riêng, chưa làm.

Tên cũ còn sót ở file ngoài phạm vi nhóm A: `pyproject.toml:15` (comment nhắc `tests/ocr-rapid-check.py`) và danh sách script trong `README.md`. Docstring của `tests/support/make-slide-samples.py` đã trỏ sang `tests/test_imagepage_vision.py`; cách đo một bộ slide khác là đặt các biến `IMAGEPAGE_VISION_*` ở trên.

## Stage 2 group B

Ngày 2026-11-28, macOS arm64, máy dev có đủ `samples/`, font và model BabelDOC trong `~/.cache/babeldoc`. Chín script đã chuyển bằng `git mv` rồi sửa. Số lượt của từng file giống nhau khi chạy riêng và khi chạy chung. Chạy chung cả chín file: 55 test đạt, 1 test skip (`test_real_pdf`, chẩn đoán tùy chọn), tổng 510 lượt ok, bằng tổng mốc, mất 50 giây. Với `-m "not samples and not macos"`: 44 test đạt, 11 test bị bỏ chọn, 489 lượt ok. Sau khi chạy không còn stub hay tiến trình lõi nào sống. Không ca nào FAIL.

| Script cũ | File mới | Mốc | Lượt ok | Chạy được không cần samples/ | Cần samples/ hoặc macOS |
|---|---|---:|---:|---|---|
| annotate-check.py | test_annotate.py | 33 | 33 | cả bài (1 test) | không |
| assist-smoke.py | test_assist.py | 58 | 58 | cả bài (1 test, `stub_llm` trên cổng trống) | không |
| babeldoc-fonts-check.py | test_babeldoc_fonts.py | 27 | 27 | cả 5 test, xem ghi chú về cache BabelDOC | không |
| figure-labels-check.py | test_figure_labels.py | 18 | 18 | `test_units` (3 lượt) ở mọi nơi. `test_figure_labels` (15 lượt) cần engine OCR, tức Vision trên macOS hoặc model RapidOCR trên Linux; thiếu thì skip kèm lý do | không |
| glossary-trim-check.py | test_glossary_trim.py | 20 | 20 | `parse_pages`, `trim_references` trên chuỗi (12 lượt) | `samples`: BERT và Attention (8 lượt) |
| japanese-text-check.py | test_japanese_text.py | 88 | 88 | 9 test, 79 lượt: prompt, bảng ngành, tách câu, nhận mục tham khảo trên fixture, tỉ lệ độ dài, proxy, sửa lỗi lặp, tra thuật ngữ, trợ lý | `samples` (kiểm sha256): `test_text_jxiv_932/936/1746` và `test_references_on_sample` cho 4 PDF (9 lượt) |
| review-log-title-check.py | test_review_log_title.py | 50 | 50 | cả 6 test | không |
| ssim-shim-check.py | test_ssim_shim.py | 14 | 14 | ảnh ngẫu nhiên, lỗi (12 lượt) | `samples`: trang 1 BERT (2 lượt) |
| toc-page-check.py | test_toc_page.py | 202 | 202 | 16 test, 200 lượt: 9 kịch bản (`parametrize`), tràn chỗ, ca biên, scan, scan nghiêng (OCRmyPDF + RapidOCR), song song, 目次 từ fixture, trang không phải mục lục | `samples` (kiểm sha256): `test_japanese_guidebook` (2 lượt) |

Đổi cách chạy:
- Mỗi hàm `check_*` cũ thành một `test_*`. Phần cần `samples/` được tách thành test riêng có marker `samples` và dùng fixture `sample(...)`. Script cũ in "bỏ qua" rồi vẫn thoát 0 khi thiếu file; giờ test đó skip kèm lý do.
- `glossary-trim-check.py` dùng `check(tên, ok)`. Giờ nó dùng `check(ok, tên)` như các file khác, với cùng điều kiện và cùng tên.
- `assist`: stub qua `stub_llm(log=True)` (bỏ cổng 9912). Mọi tiến trình `assist --stdio` được ghi lại và bị dừng ở teardown, kể cả khi test hỏng giữa chừng. Tiến trình chạy ở thư mục có file cấu hình không còn đặt `PYTHONPATH`, vì gói đã cài editable.
- `babeldoc-fonts`: stub qua `stub_llm(tag_file=...)` (bỏ cổng 9973). Lần dịch thật có marker `slow` và chạy với `cwd=CORE`.
- `figure-labels`: stub chạy `Handler` trong luồng qua `stub_module`, trên cổng trống, trong fixture `settings`. `OPENAI_API_KEY` đặt qua monkeypatch. Việc thay `figures.translate_figures` dùng `monkeypatch.context()`. Ba kiểm đơn vị không cần OCR giờ chạy cả khi máy không có engine OCR, còn script cũ bỏ qua cả bài.
- `japanese-text`: thư mục tạm `mkdtemp` (không được xóa) đổi thành `tmp_path`.
- `toc-page`: tham số dòng lệnh thành biến môi trường. `TOC_CHECK_PDF` và `TOC_CHECK_PAGES` thay cho `pdf` và `--pages`, trong `test_real_pdf`; test này skip khi chưa đặt biến. `TOC_CHECK_KEEP=DIR` thay cho `--keep`, và ảnh được lưu vào `DIR` thay vì `tests/.toc-out`. File tạm cố định `toc-check-book.pdf` trong thư mục tạm hệ thống đổi thành `tmp_path`.
- `build_source`, `CHAPTERS`, `VI` và `LEADER_KINDS` đã dời vào `tests/support/toc.py`. File này không còn nạp script cũ. `tools/golden/make-fixtures.py` nạp `tests/support/toc.py` theo đường dẫn, như với `make-ci-samples.py`. Chạy lại `make-fixtures.py` vào một thư mục tạm cho ra cả năm PDF giống bản đã commit từng byte, trừ `/ID` ngẫu nhiên của trailer. `tools/golden/fixtures/` không bị đụng tới.
- Không có helper chung mới, và `conftest.py` không đổi.

Ghi chú cho CI Linux (chưa chạy trên Linux):
- `test_translate_with_kept_fonts_only` và các test bảng font dùng font và model BabelDOC trong `~/.cache/babeldoc`. Thiếu font thì `assets` của BabelDOC tự tải về. Lần dịch thì symlink `models`, `cmap` và `tiktoken` của cache thật vào một thư mục chặn mạng. Vì vậy trên máy sạch cần làm ấm cache trước, nếu không test sẽ FAIL chứ không skip. Hành vi này giống script cũ.
- `test_scan_measure_and_tilt` của toc gọi `ocr_pdf` (OCRmyPDF + plugin RapidOCR), nên cần model RapidOCR và các công cụ mà OCRmyPDF đòi.
- `test_real_pdf` (toc) và `test_translate_live` (nhóm A) skip với lý do không phải `samples` hay `macos`. Chúng là ca tùy chọn, nên bước kiểm `pytest -rs` của phase phải coi hai lý do này là hợp lệ.

Tên cũ đã sửa ngoài `tests/`: `README.md` (danh sách các file test), `app/scripts/build-core.py`, `app/scripts/core-shims/skimage/metrics/__init__.py`, `app/src-tauri/src/assist_integration_tests.rs`, `src/pdf_translate/babeldoc_fonts.py`, `src/pdf_translate/imagepage/__init__.py`, `src/pdf_translate/ocr_rapid.py` (chỉ comment hoặc docstring), `tests/support/make-slide-samples.py` và `tools/golden/make-fixtures.py`. Còn đúng một chỗ: `pyproject.toml:15` nhắc `tests/ocr-rapid-check.py`. Chỗ này không được sửa trong giai đoạn này; khi sửa thì thay bằng `tests/test_ocr_rapid.py`.

## Closing verification

Ngày 2026-11-28, macOS arm64, máy dev có đủ `samples/`, model RapidOCR và cache BabelDOC ấm. Mã ở commit `38dd5b3` (cả 29 script đã chuyển). Trong lúc chạy, phase 3 đã commit thêm, nhưng chỉ đổi `.github/workflows/ci.yml` và `plans/`, còn `src/`, `tests/`, `tools/` và `pyproject.toml` vẫn giống hệt `38dd5b3`. Không lần chạy nào gọi model thật.

### Bước 6: cả bộ trên máy dev

`uv run pytest -q -rs --durations=30`: 138 test đạt, 3 test skip, 0 FAIL, mất 49 phút 58 giây, tổng 1 801 lượt ok.

Ba lý do skip:
- `test_translate_live` và `test_real_pdf`: hai ca tùy chọn, như đã ghi ở nhóm A và nhóm B.
- `test_append.py::test_image_page_in_new_part`: "máy không có Apple Vision: bỏ qua trang ảnh". Xem mục "Phát hiện khi đóng phase" bên dưới.

Lượt kiểm của từng file so với mốc. Cột "Chạy chung" là lần chạy cả bộ ở trên. Cột "Chạy riêng" là vòng `for f in tests/test_*.py; do uv run pytest -q -rs "$f"; done` trên máy dev (bước kiểm thứ tự, bên dưới). Cột "Clone sạch" là bước 7. Với 7 file có biến thể `synthetic`, số trong ngoặc là phần so được với mốc, như ở mục "Ca đã chuyển".

| File | Mốc | Chạy chung | Chạy riêng | Clone sạch |
|---|---:|---:|---:|---:|
| test_annotate.py | 33 | 33 | 33 | 33 |
| test_append.py | 60 | 112 (56) | 116 (60) | 56 |
| test_assist.py | 58 | 58 | 58 | 58 |
| test_babeldoc_fonts.py | 27 | 27 | 27 | 27 |
| test_cancel_deferred.py | 3 | 3 | 3 | 3 |
| test_check_command.py | 11 | 11 | 11 | 11 |
| test_deskew_box.py | 22 | 22 | 22 | 9 |
| test_figure_labels.py | 18 | 18 | 18 | 18 |
| test_glossary_trim.py | 20 | 20 | 20 | 12 |
| test_imagepage_japanese.py | 25 | 25 | 25 | 25 |
| test_imagepage_layout.py | `ĐẠT` | 85 | 85 | bỏ chọn |
| test_imagepage_rapid.py | 30 | 30 | 30 | 30 |
| test_imagepage_render.py | `ĐẠT` | 161 | 161 | bỏ chọn |
| test_imagepage_translate.py | `ĐẠT` | 15 | 15 | bỏ chọn |
| test_imagepage_vision.py | `ĐẠT` | 10 | 10 | bỏ chọn |
| test_japanese_text.py | 88 | 88 | 88 | 79 |
| test_llm_retry.py | 7 | 7 | 7 | 7 |
| test_ocr_rapid.py | 32 | 32 | 32 | 17 |
| test_parmap.py | 153 | 184 (153) | 184 (153) | 144 |
| test_private_tmpdir.py | 3 `assert` | đạt | đạt | đạt |
| test_progress_json.py | 53 | 90 (63) | 90 (63) | 27 |
| test_provider_routing.py | 9 | 9 | 9 | 9 |
| test_rebuild.py | 134 | 224 (134) | 224 (134) | 124 |
| test_redact.py | 21 | 21 | 21 | 21 |
| test_review_log_title.py | 50 | 50 | 50 | 50 |
| test_runs_ledger.py | 88 | 176 (88) | 176 (88) | 88 |
| test_source_lang.py | 65 | 74 (65) | 74 (65) | 60 |
| test_ssim_shim.py | 14 | 14 | 14 | 12 |
| test_toc_page.py | 202 | 202 | 202 | 200 |
| Tổng | 1 223 + 5 `ĐẠT` | 1 801 | 1 805 | 1 120 |

Khi chạy riêng, mọi file đều đạt hoặc vượt mốc. Khi chạy chung, chỉ `test_append.py` thiếu 4 lượt, do một ca bị skip. Ngưỡng ghi tay của bốn file `imagepage` (80/80 khối, kiểu chữ ≥ 90%, mono ≤ 1,5 lần, từ đúng ≥ 98%) vẫn được kiểm, và cả hai lần chạy đều đạt.

### Bước 7: clone sạch, không có `samples/`

Clone `38dd5b3` vào một thư mục tạm, chạy `uv sync`, rồi chạy `uv run pytest -m "not samples and not macos" -rs -v --durations=0`. Máy vẫn là macOS, nên `test_figure_labels` đọc chữ bằng Vision, và cache BabelDOC đã ấm sẵn.

Kết quả: 95 test đạt, 1 test skip, 45 test bị bỏ chọn, 0 FAIL, mất 27 phút 34 giây, tổng 1 120 lượt ok.
- Lý do skip duy nhất là `test_real_pdf` ("chỉ chạy khi đặt TOC_CHECK_PDF"), một ca tùy chọn. `test_translate_live` có marker `samples` và `macos`, nên bị bỏ chọn chứ không skip.
- Các test rebuild (124 lượt), append (56), runs (88), redact (21), progress (27) và parmap (144) đều chạy thật trên cuốn thử tổng hợp.

Thời gian theo file (cộng setup, call và teardown):

| File | Giây |
|---|---:|
| test_rebuild.py | 859 |
| test_runs_ledger.py | 262 |
| test_append.py | 225 |
| test_parmap.py | 115 |
| test_progress_json.py | 49 |
| test_figure_labels.py | 29 |
| test_assist.py | 29 |
| test_babeldoc_fonts.py | 21 |
| test_source_lang.py | 19 |
| test_check_command.py | 11 |
| test_redact.py | 10 |
| test_toc_page.py | 8 |
| 12 file còn lại | dưới 2 mỗi file |

Tám test chậm nhất:

| Test | Giây |
|---|---:|
| test_rebuild.py::test_edits_and_glossary[synthetic] | 501 |
| test_rebuild.py::test_rebuild_by_page[synthetic] | 287 |
| test_runs_ledger.py::test_book_ledger[synthetic] | 262 |
| test_append.py::test_book[synthetic] | 171 |
| test_rebuild.py::test_toc_rows | 71 |
| test_append.py::test_toc_page_in_new_part[synthetic] | 54 |
| test_progress_json.py::test_text_runs[synthetic] | 49 |
| test_parmap.py::test_toc_map | 35 |

Đây là số đo trên macOS arm64. Runner Linux của CI có thể chậm hơn, và ở lần chạy đầu còn phải nạp thư viện và làm ấm cache BabelDOC.

### Không phụ thuộc thứ tự

Chạy riêng từng file trên máy dev, có đủ `samples/` và mọi marker: cả 29 file thoát 0, tổng 1 805 lượt ok, khoảng 53 phút. Lý do skip chỉ là hai ca tùy chọn. Ca trang ảnh của append đạt.

### Bước 8: Rust, lõi đóng gói, golden

- `cd app/src-tauri && cargo test -- --ignored --test-threads=1`: 16 test đạt (6 của assist, 10 của translate), mất 5 phút 24 giây. Stub được gọi ở `tests/support/stub_llm.py`. `--test-threads=1` là cách chạy ghi ở đầu `translate_integration_tests.rs`.
- `uv run python app/scripts/build-core.py`: dựng lõi 653 MB trong 21 giây, dùng `app/.build-cache`. Sau đó chạy `uv run python tools/build-core/checks/bundled-core-check.py --trace`: đạt cả 10 đường (translate text, scan, slides, hủy qua stdin, glossary, ocr, annotate, assist, check), lõi không có `.pyc`, 653 MB thô, 299 MB nén, 7,7 MB gói không được nạp. Lần chạy mất 2 phút 29 giây.
- `uv run python tools/golden/golden.py compare --baseline tools/golden/baseline-darwin`: "17 cases match baseline-darwin", thoát 0, mất 3 phút 47 giây.

Sau mọi lần chạy, không còn stub, lõi hay tiến trình pytest nào sống. Thư mục clone tạm đã được xóa.

### Phát hiện khi đóng phase

- **Ca trang ảnh của append bị skip một lần khi chạy chung.** Trong lần chạy cả bộ, `test_append.py::test_image_page_in_new_part` gặp lệnh `--append` thoát khác 0 và có chữ "Vision" trong stderr, nên đã skip. Ca này chạy thứ 20, khoảng phút 35, sau một loạt lần chạy BabelDOC. Không tái hiện được trong 9 lần thử:
  - chạy riêng 6 lần;
  - chạy cùng `test_annotate.py` 1 lần;
  - chạy ngay sau ca đứng trước nó, `test_runs_ledger.py::test_book_ledger[bert]`, 1 lần;
  - và trong vòng chạy riêng từng file, 1 lần.
  Điều kiện skip (`proc.returncode != 0 and "Vision" in proc.stderr`) chép nguyên từ `append-check.py`. Vì vậy mọi lỗi của Vision lúc chạy (ví dụ `RuntimeError("Vision lỗi: …")` trong `imagepage/vision.py`) đều bị coi là "máy không có Vision". Lần đó stderr không được lưu, nên chưa rõ đó là lỗi Vision thoáng qua hay một bug thật.
  - Theo luật của phase, cả test lẫn lõi đều chưa sửa.
  - Đề xuất mở việc riêng: chỉ skip khi `vision_available()` trả về False, và cho lỗi Vision còn lại thành FAIL, kèm đuôi stderr.
- Lõi dựng ở `app/src-tauri/resources/core` (đã gitignore) được để lại. Phase 4 dời thư mục này.
