---
phase: "4b"
title: "Tăng tốc bộ test"
status: completed
priority: P1
effort: "1d"
dependencies: [4]
---

# Phase 4b: Tăng tốc bộ test

## Goal

Bộ test chạy đủ trong **tối đa 15 phút** ở cả hai nơi, không giảm lượt kiểm nào:
- Máy dev (có `samples/`, macOS): cả bộ, kể cả ca `samples` và `macos`.
- CI Linux: mỗi job chạy không quá 15 phút (đo từ lúc bắt đầu tới lúc xong job).

Yêu cầu này do anh đặt sau khi đo: toàn bộ khoảng 50 phút ở máy dev, `core` trên CI 20 phút 52 giây.

## Bối cảnh

Số đo và phân tích ở `reports/test-speed.md`: thời gian của bộ test là số lần gọi CLI nặng nhân thời gian một lần gọi; phần Python của test dưới 1 giây mỗi test. Trên macOS mỗi lần gọi mất thêm khoảng 7 giây vì CoreML biên dịch mô hình bố cục ở cả hai lượt BabelDOC, và CoreML tắc khi nhiều lần chạy chồng nhau. pytest-xdist kém hơn chia shard theo node id (ca nặng xếp nối đuôi), và không dùng được trên runner CI 2 vCPU.

## Cách làm (đã làm)

1. **Hai test được sửa để chạy song song an toàn**, số kiểm giữ nguyên:
   - `test_parmap.py::test_pages_from_three`: dịch một bản chép có tên riêng và kiểm đúng thư mục `<tên>.map-*` của lần chạy đó trong `~/.cache/babeldoc/working`, thay vì so cả thư mục dùng chung trước và sau. Fixture `work_cache_before` không còn ai dùng nên bỏ.
   - `test_cancel_deferred.py`: fixture đặt handler SIGINT mặc định của Python trong lúc test, vì `_thread.interrupt_main()` không làm gì khi SIGINT bị bỏ qua (pytest chạy nền bằng `cmd &`).
2. **CPU provider cho tiến trình CLI của test trên macOS**: `packages/core/tests/support/cpu-provider/sitecustomize.py` móc vào lúc import `onnxruntime` và ẩn `CoreMLExecutionProvider`. `_clean_env` (scope session) đặt thư mục đó vào `PYTHONPATH` trên macOS, trừ khi có `PDF_TRANSLATE_TEST_COREML`. Trình thông dịch không import onnxruntime vẫn một luồng. Golden không đi qua pytest nên vẫn chạy CoreML. Không đổi mã lõi.
3. **Shard theo node id**: `packages/core/tests/shards.toml` khai báo bố cục `dev` (5 shard ca nặng) và `ci` (3 shard ca nặng cùng golden). Shard cuối `rest` là cả bộ trừ các ca đã liệt kê (`--deselect`). `tools/run-test-shards.py` (stdlib) chạy mọi shard cùng lúc, in kết quả từng shard và tổng lượt kiểm theo file, hoặc chạy một shard (`--shard`, cho job CI), hoặc in tên shard (`--list`, cho ma trận CI). Trước khi chạy `rest`, script thu thập cả bộ và từng shard rồi dừng nếu có test bị sót hoặc chạy hai lần, vì `--deselect` khớp theo tiền tố.
4. **CI**: job `shards` đọc tên shard từ `shards.toml`, rồi ma trận `core (<shard>)` chạy mỗi shard ở một job (`fail-fast: false`). Golden Linux là một shard, kèm bước chặn dữ liệu cá nhân. Đã bỏ `--deselect` của `test_edits_and_glossary`. Mỗi job in `nproc; free -m`. Cache giữ như cũ. Job `desktop` không đổi.
5. **Golden không phải shard ở máy dev**: khi chạy cùng sáu shard pytest, golden darwin báo khác ở 1 trong 3 lần, chỉ do thứ tự khóa của `imagepage-cache.json` (xem "Phát hiện" ở `reports/test-speed-result.md`). Golden chạy riêng như trước.
6. Tài liệu: `README.md` (mục bộ test) và `packages/core/README.md` ghi lệnh `uv run python tools/run-test-shards.py`. `uv run pytest` vẫn chạy cả bộ tuần tự.

Không làm, theo quyết định: pytest-xdist, tách `test_edits_and_glossary`, bỏ khoản chờ 145 giây của LLM không với tới, import lười hay đổi mã lõi, bỏ biến thể `bert`, cache thư mục làm việc, pytest-timeout. Không cần phân tầng.

## Files

- Create: `packages/core/tests/shards.toml`, `tools/run-test-shards.py`, `packages/core/tests/support/cpu-provider/sitecustomize.py`, `reports/test-speed-result.md`.
- Modify: `packages/core/tests/support/pytest_plugin.py`, `packages/core/tests/test_parmap.py`, `packages/core/tests/test_cancel_deferred.py`, `.github/workflows/ci.yml`, `README.md`, `packages/core/README.md`, `reports/ci-baseline.md`.

## Verification

Số liệu ở `reports/test-speed-result.md` và `reports/ci-baseline.md`.

- [x] Máy dev: `uv run python tools/run-test-shards.py` (đủ `samples/`) xanh, dưới 15 phút: 635 và 655 giây với bố cục cuối, 698-749 giây với bố cục có golden (ba lần, mọi shard pytest xanh).
- [x] Tổng lượt kiểm từng file bằng cột "Chạy riêng" của `reports/pytest-migration.md` (1 805), không ít hơn mốc ở `reports/test-baseline.md`.
- [x] Chạy lại 5 lần lúc máy yên (sáu shard pytest giống hệt nhau), không test nào chập chờn. Lần chạy duy nhất có test hỏng (5 ca Apple Vision) trùng lúc một tài khoản khác đăng nhập và dùng Neural Engine; chạy lại riêng thì đạt.
- [x] Chạy riêng từng file vẫn xanh: 25/29 file đã chạy, đều xanh và đủ lượt. Anh cho bỏ 4 file còn lại: `test_runs_ledger.py`, `test_source_lang.py`, `test_toc_page.py`, `tools/build-core/checks/test_ssim_shim.py`. Bốn file này xanh trong mọi lần chạy shard.
- [x] Hợp của các shard CI bằng đúng bộ `-m "not samples and not macos"` (`--collect-only`, 96 = 96).
- [x] Golden `compare` khớp: darwin chạy riêng (CoreML), Linux ở CI.
- [x] CI: mọi job xanh, job lâu nhất 10 phút 19 giây (`core (edits)`).

## Risks

- Ca nặng mới không được liệt kê sẽ làm `rest` dài ra (không bị bỏ). Cân lại `shards.toml` theo `--durations` khi `rest` gần mốc.
- Test Apple Vision hỏng khi Neural Engine bị chương trình khác chiếm (lỗi `e5rtError`). Đây là giới hạn của máy, không phải của việc chia shard.
- Job `edits` trên CI dư 4 phút 41 giây. Nếu nó chậm dần, việc tiếp theo là bỏ khoản chờ 145 giây (ưu tiên 6 ở `reports/test-speed.md`), việc này cần anh chọn cách.
