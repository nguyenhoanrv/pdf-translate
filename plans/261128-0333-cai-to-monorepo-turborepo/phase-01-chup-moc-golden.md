---
phase: 1
title: "Chụp mốc và golden"
status: completed
priority: P1
effort: "1.5d"
dependencies: []
---

# Phase 1: Chụp mốc và golden

## Goal

Có một lệnh so được "bản dịch sau cải tổ có giống hệt trước cải tổ không" mà không tốn tiền LLM, có đi qua proxy soát, bộ nhớ dịch, lượt soát, dựng lại và dịch thêm, và có mốc lượt kiểm của từng script test để phase 2 so lại.

## Bối cảnh

- `tests/stub-llm.py` là máy chủ OpenAI-compatible giả. Bản dịch chỉ dựng từ chữ nguồn (`"[VI] " + nguồn`, `stub-llm.py:53-55`), nên stub không thấy prompt. Muốn golden thấy prompt và glossary thì phải lấy thân request từ log của stub (`--log`).
- pdf2zh_next có **cache dịch dùng chung cho cả máy** ở `~/.cache/pdf2zh_next/cache.v1.db`, khóa theo engine, tham số và chữ nguồn. Trúng cache thì không có request nào tới proxy soát. Lõi chỉ truyền `--ignore-cache` khi `opts.ignore_cache or opts.bypass_cache` (`pipeline.py:486-487`), và cổng proxy là một phần của khóa cache (`pipeline.py:461-463`).
- Các nguồn bất định đã biết:
  - `review.jsonl` có `ts` lấy từ `time.time()` và được ghi theo thứ tự request xong (`review.py:440-563`, `ThreadingHTTPServer` ở `:719`).
  - `result.json` có đường dẫn tuyệt đối: `glossary`, `glossary_report`, `paragraph_map`, `outputs`, `ocr`, `vision_layer`, `glossary_effective` (`pipeline.py:443,456,665,772,783,814,848`).
  - `Settings.from_env` đọc `PDF_TRANSLATE_*` và LiteLLM đọc `*_API_KEY` từ môi trường của shell (`config.py:135-150`).
- Trang ảnh đi Apple Vision trên macOS và RapidOCR ở nơi khác, nên golden ghi **theo nền**. `baseline-darwin` (máy dev) gồm mọi fixture. `baseline-linux` chỉ gồm các fixture không có trang ảnh và chạy trong CI (phase 3).

<!-- Red Team: golden phải tránh cache dịch, tất định, giữ khóa app đọc, có ca dựng lại và dịch thêm, và cô lập môi trường -->

## Files to Create / Modify

- Create: `tools/golden/golden.py` (lệnh `record` và `compare`)
- Create: `tools/golden/fixtures/{text,scan,slides,toc,ja}.pdf`: PDF nhỏ tự dựng. Commit chính byte PDF, không dựng lại mỗi lần, vì bản PyMuPDF khác có thể cho byte khác.
- Create: `tools/golden/baseline-darwin/`, `tools/golden/baseline-linux/`
- Create: `tools/check-no-personal-data.py`: chặn chuỗi `/Users/`, `/home/`, `/private/`, `C:\Users` và tên người dùng trong `tools/golden/` và `packages/contracts/corpus/` (phase 6). CI gọi script này ở phase 3.
- Create: `plans/261128-0333-cai-to-monorepo-turborepo/reports/test-baseline.md`

## Tasks & Steps

1. Tạo nhánh `refactor/monorepo-turborepo` từ `main` và gắn tag `pre-restructure` ở `main`.
2. Dựng 5 fixture, mỗi file dưới 200 KB, không có nội dung có bản quyền của bên thứ ba. `text`, `scan` và `slides` lấy từ `tests/make-ci-samples.py`. `toc.pdf` là trang mục lục có cột số trang, dựng như `tests/toc-page-check.py`. `ja.pdf` là 2 trang chữ ngang tiếng Nhật, dựng như `jp.pdf` của `tests/babeldoc-fonts-check.py`.
3. Viết `golden.py`:
   - **Cô lập môi trường:** môi trường của tiến trình con chỉ gồm `PATH`, `HOME`, `TMPDIR` và `OPENAI_API_KEY=stub`, giống `tests/redact-check.py:79`. Truyền đủ `--model`, `--review-model`, `--glossary-model` (đều là `openai/stub`), `--api-base`, `--env-file /dev/null`.
   - **Tránh cache:** mọi lần chạy có `--ignore-cache` và `--port <cổng trống>`. Stub chạy với `--log` và `--terms` (vài thuật ngữ có trong fixture), để lượt 0, chèn glossary và lượt soát có dữ liệu thật.
   - **Các ca:** với mỗi fixture, chạy (a) dịch thường, (b) `--rebuild` sau khi ghi một `overrides.json` và một `glossary-user.csv` mẫu, (c) `--rebuild` lần nữa (không có gì đổi). Thêm (d) dịch `text.pdf` trang 1 rồi `--append` trang 2.
   - **Chuẩn hóa:**
     - Đường dẫn đổi thành đường dẫn tương đối so với thư mục ra, không bỏ khóa. Chỉ bỏ khóa thời gian và id: `elapsed_s`, các `*_s` trong `timing`, `started_at`, `finished_at`, `run_id`, `run_ids`, `ts`. Không bao giờ bỏ `proxy_stats`, `usage`, `cost_usd`.
     - Danh sách bỏ phải lập từ `git grep -n 'result\["[a-z_]*"\] ='` chứ không đoán.
     - Dòng của `review.jsonl` sắp theo (`source_key`, `status`).
     - Thân request trong log của stub (prompt, khối glossary, request soát) sắp theo nội dung rồi ghi vào golden.
     - Ngoài ra golden có `paragraphs.json` (hộp làm tròn tới 1e-4), `translations.json`, `runs.jsonl`, và chữ từng trang của `*.vi.mono.pdf` và `*.vi.dual.pdf` lấy bằng pypdfium2.
     - Chạy với `--progress-json` và ghi luồng sự kiện đã chuẩn hóa: giữ thứ tự các sự kiện `stage` và nguyên sự kiện cuối (`done` hoặc `error`), bỏ các sự kiện `progress` giữa chừng và `cost_usd`. <!-- Updated: Validation Session 1 - luồng --progress-json thành hợp đồng ở phase 6 -->
     - Giao thức `assist` không đi qua golden. Test của nó (`tests/assist-smoke.py`, thành `test_assist_smoke.py`) là cổng của phase 6.
   - **So sánh:** so JSON giữ **thứ tự khóa** và **kiểu số** (int khác float) cho file do lõi ghi. Khác thì in đường dẫn khóa và thoát 1.
   - Script chỉ gọi CLI qua `uv run pdf-translate`, không import lõi, để vẫn chạy được sau khi dời thư mục ở phase 4.
4. Chạy `record` hai lần liên tiếp rồi `compare`. Nếu khác, tìm nguồn bất định và chuẩn hóa nó. Chỉ khóa thời gian hoặc id mới được đưa vào danh sách bỏ.
5. Chạy `tools/check-no-personal-data.py` trên `tools/golden/`.
6. **Mốc test:** chạy từng script trong `tests/` và đếm theo đúng định dạng in của script đó:
   - `check()` in `  ok   `/`  FAIL `.
   - `glossary-trim-check.py:17-20` in `  ok  `/`  LOI `.
   - `progress-json-smoke.py:78-81` in `  ok  ` và dừng ở lỗi đầu tiên.
   - `imagepage-{layout,render,translate,vision}-check.py` in `ĐẠT`/`LỖI` theo tỉ lệ.
   - `private-tmpdir-check.py` dùng `assert` trần.
   
   Với script không có `check()`, ghi tay từng điều kiện và ngưỡng (ví dụ "≥ 90% kiểu chữ đúng") vào `reports/test-baseline.md`. Ghi cả điều kiện chạy (cần `samples/`, chỉ chạy trên macOS, thời gian) và script nào đang FAIL sẵn trên `main`. Có 29 script test; 7 file còn lại là công cụ (`stub-llm.py`, `make-ci-samples.py`, `make-slide-samples.py`, 4 file `bundled-*`) và chỉ ghi tên.

## Verification

- `compare` thoát 0 trên `main`, chạy hai lần.
- Cố ý sửa một chữ trong `src/pdf_translate/prompts/system-vi.txt` (không commit) thì `compare` báo khác ở thân request. Cách này chứng minh golden thấy prompt.
- `check-no-personal-data.py` thoát 0.
- `reports/test-baseline.md` có 29 dòng script test, mỗi dòng có số lượt kiểm hoặc danh sách ngưỡng.

## Kết quả (2026-11-28)

- [x] Bước 1: nhánh và tag `pre-restructure` (có sẵn trước phase).
- [x] Bước 2: 5 fixture trong `tools/golden/fixtures/` (lớn nhất 199 KB), dựng bằng `tools/golden/make-fixtures.py`. `text.pdf` có 2 trang để có ca dịch thêm; `scan.pdf` dùng JPEG chất lượng 75 để dưới 200 KB.
- [x] Bước 3: `tools/golden/golden.py record|compare`, đủ ca a đến d. Khác với bước 3: dựng lại và dịch thêm không truyền `--ignore-cache`, vì lõi từ chối cờ này đi cùng `--append` (`book.py:191`), app không gửi nó với hai lệnh này, và lượt dịch bên trong của cả hai luôn bỏ cache (`book.py:209,343`, `pipeline.py:357`). Khóa thời gian và id được che bằng `<kiểu>` chứ không bị xóa, nên khóa, thứ tự và kiểu JSON vẫn được so. Golden ghi thêm mọi file khác của thư mục ra (trừ `run.log`), kể cả bảng thuật ngữ và `glossary-user.applied.json`.
- [x] Bước 4: nguồn bất định duy nhất tìm thấy là thứ tự mục trong `translations.json` (theo thứ tự luồng xong); golden sắp lại theo khóa. Ghi hai lần liên tiếp ra giống hệt; `compare` khớp hai lần trên macOS và hai lần trong container `linux/amd64`.
- [x] Bước 5: `tools/check-no-personal-data.py` thoát 0 trên `tools/golden/`.
- [x] Bước 6: `reports/test-baseline.md`, 29 script đều đạt trên `main`.
- [x] Kiểm: sửa một chữ của `prompts/system-vi.txt` (không commit, đã trả lại) làm `compare` báo 28 chỗ khác ở `requests.json` (prompt nháp và prompt soát).
- `baseline-linux` được ghi bằng Docker trên macOS (`tools/golden/README.md`). Phase 3 chỉ cần chạy `compare` trên runner. Nếu runner thật lệch với container thì ghi lại mốc trên CI và ghi lý do.

## Risks

- Golden chỉ phủ fixture tổng hợp. Các ca chỉ có trên bài thật (BERT, scan Attention) vẫn do test `samples` bảo vệ trên máy dev.
