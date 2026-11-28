# Mốc test trước cải tổ

Ngày chạy: 2026-11-28, trên macOS (arm64), máy dev có đủ `samples/`. Mã `src/` và `tests/` giống hệt tag `pre-restructure`.
Phase 2 phải đạt ít nhất số lượt kiểm và các ngưỡng ở đây cho từng script.

## Cách đếm

- Mỗi script chạy một lần, tuần tự, bằng `uv run python tests/<script>`, ở gốc repo.
- Môi trường bỏ mọi biến `*_API_KEY`, `PDF_TRANSLATE_*`, `LITELLM_*`, `ANTHROPIC_*`, `OPENAI_*`, `OPENROUTER_*`. Mọi script đi qua `tests/stub-llm.py` hoặc không gọi LLM, nên không tốn tiền thật.
- "Lượt ok" là số dòng in theo đúng định dạng của script:
  - `check()` in `  ok   ` hoặc `  FAIL `;
  - `glossary-trim-check.py` in `  ok  ` hoặc `  LOI `;
  - `progress-json-smoke.py` in `  ok  ` và dừng ở lỗi đầu tiên (`AssertionError`), nên số này chỉ đủ khi script chạy hết.
- Script không có `check()` thì ghi điều kiện và ngưỡng ở cột cuối.
- Không script nào FAIL hay LOI trên `main`. Cả 29 script thoát 0.

## 29 script test

| # | Script | Lượt ok | Thời gian | Điều kiện chạy | Ngưỡng và ghi chú |
|---|--------|--------:|----------:|----------------|-------------------|
| 1 | annotate-check.py | 33 | 0 s | không | |
| 2 | append-check.py | 60 | 288 s | `samples/bert`, `samples/slides`; trang ảnh dùng Apple Vision | stub cổng 9916, 9919 |
| 3 | assist-smoke.py | 58 | 20 s | không | stub cổng 9912 |
| 4 | babeldoc-fonts-check.py | 27 | 19 s | font và model BabelDOC trong `~/.cache/babeldoc` | stub cổng 9973 |
| 5 | cancel-deferred-check.py | 3 | 1 s | không | |
| 6 | check-command-check.py | 11 | 11 s | không | stub cổng 9924 đến 9926 |
| 7 | deskew-box-check.py | 22 | 40 s | `samples/bert/bert.pdf` | |
| 8 | figure-labels-check.py | 18 | 5 s | engine OCR (Vision trên macOS) | |
| 9 | glossary-trim-check.py | 20 | 0 s | `samples/bert`, `samples/attention` cho phần thêm (bỏ qua khi thiếu) | định dạng `  ok  `/`  LOI ` |
| 10 | imagepage-japanese-check.py | 25 | 0 s | không | |
| 11 | imagepage-layout-check.py | không có `check()` | 3 s | `samples/slides/opus-effort-levels.pdf`, Apple Vision | ranh giới khối 80/80; kiểu chữ đúng ≥ 90% (lần này 79/79 = 100%); in `ĐẠT` |
| 12 | imagepage-rapid-check.py | 30 | 1 s | không (model RapidOCR cho phần chạy thật) | |
| 13 | imagepage-render-check.py | không có `check()` | 7 s | `samples/slides/opus-effort-levels.pdf`, Apple Vision | số trang và khổ mono/dual đúng; mono ≤ 1,5 lần bản gốc (lần này 1,19); 0 cảnh báo vẽ; chữ dịch có trong `get_text()`; không lòi chữ gốc; in `ĐẠT` |
| 14 | imagepage-translate-check.py | không có `check()` | 5 s | `samples/slides/opus-effort-levels.pdf`, Apple Vision | mỗi trang đủ id, không khối rỗng, không sót khối, bản dịch qua stub (3 trang: 27, 29, 23 khối); lần hai dùng bộ nhớ đệm và ra giống lần đầu; `--ignore-cache` bỏ bộ nhớ đệm; in `ĐẠT` |
| 15 | imagepage-vision-check.py | không có `check()` | 2 s | `samples/slides`, `samples/bert`, `samples/scan`, Apple Vision | tỉ lệ từ đúng ≥ 98% (`--min`, lần này 396/403 = 98,26%); `image_only_pages` của BERT 0/16 và của scan Attention 4/4; mỗi dòng có từ; lớp chữ ẩn thiếu ≤ 5% so với Vision; in `ĐẠT` |
| 16 | japanese-text-check.py | 88 | 1 s | `samples/ja/` cho phần trên PDF thật (bỏ qua khi thiếu hoặc sai sha256) | |
| 17 | llm-retry-check.py | 7 | 2 s | không | |
| 18 | ocr-rapid-check.py | 32 | 29 s | model RapidOCR; `samples/bert`, `samples/ja/digital-guidebook.pdf` | |
| 19 | parmap-check.py | 153 | 142 s | `samples/bert`, `samples/slides` cho phần pipeline (`--no-pipeline` để bỏ) | |
| 20 | private-tmpdir-check.py | không có `check()` | 0 s | không | 3 `assert` trần: xóa đúng 4 file (của mình và của tiến trình đã chết), giữ file của tiến trình còn sống và file lạ; in `ĐẠT` |
| 21 | progress-json-smoke.py | 53 | 97 s | `samples/bert`, `samples/scan`, `samples/slides`; kịch bản 5 và 6 cần Apple Vision | định dạng `  ok  `, dừng ở lỗi đầu tiên |
| 22 | provider-routing-check.py | 9 | 2 s | không | |
| 23 | rebuild-check.py | 134 | 895 s | `samples/bert`, `samples/slides` | stub cổng 9915; lần này không có ca trượt |
| 24 | redact-check.py | 21 | 11 s | `samples/bert/bert.pdf` | stub cổng 9913 |
| 25 | review-log-title-check.py | 50 | 0 s | không | |
| 26 | runs-ledger-check.py | 88 | 269 s | `samples/bert` | stub cổng 9927 đến 9929 |
| 27 | source-lang-check.py | 65 | 25 s | `samples/bert`; `samples/ja/jxiv-932.pdf` cho phần chạy thật (bỏ qua khi thiếu hoặc sai sha256) | stub cổng 9931 |
| 28 | ssim-shim-check.py | 14 | 0 s | scikit-image thật; `samples/bert` | |
| 29 | toc-page-check.py | 202 | 7 s | `samples/ja` cho phần thêm | |

Tổng: 24 script có `check()` với 1 223 lượt ok, cộng 5 script kiểm theo ngưỡng (`ĐẠT`). Tổng thời gian khoảng 31 phút, phần lớn ở `rebuild-check.py`, `append-check.py`, `runs-ledger-check.py` và `parmap-check.py`.

## 7 file công cụ (không phải test)

`stub-llm.py`, `make-ci-samples.py`, `make-slide-samples.py`, `bundled-core-check.py`, `bundled-core-paths.py`, `bundled-trace-launch.py`, `bundled-unused-report.py`. Thư mục `tests/bundled-trace/` (chỉ có `sitecustomize.py`) và `tests/fixtures/` là dữ liệu đi kèm.

## Golden

`tools/golden/golden.py compare` khớp hai lần liên tiếp với `baseline-darwin` (17 ca) trên máy này, và với `baseline-linux` (11 ca) trong container `linux/amd64`. Cách ghi mốc Linux nằm ở `tools/golden/README.md`.
