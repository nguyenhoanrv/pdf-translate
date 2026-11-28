---
phase: 2
title: "Chuyển test sang pytest"
status: completed
priority: P1
effort: "3.5d"
dependencies: [1]
---

# Phase 2: Chuyển test sang pytest

## Goal

Toàn bộ test Python chạy bằng một lệnh `uv run pytest`. Các test đầu-cuối của pipeline chạy được trên Linux không cần `samples/`. Ca cần bài thật hoặc macOS tự skip kèm lý do. Logic kiểm và số lượt kiểm giữ nguyên.

## Bối cảnh

- Mỗi script tự định nghĩa `check(ok, what)` để ghi FAIL rồi chạy tiếp. Nhiều script dựng một lần chạy CLI đắt (BabelDOC) rồi kiểm hàng chục điều trên kết quả đó.
- Có các kịch bản tuần tự trên cùng một thư mục ra: `rebuild-check.py:90-316` (`run_all`), `append-check.py`, `runs-ledger-check.py`. Có script chạy 2-3 stub khác cấu hình cùng lúc (`runs-ledger-check.py:30`, `append-check.py:31`, `check-command-check.py:20`). Hai script nạp stub như một module rồi chạy `stub.Handler` trong luồng (`figure-labels-check.py:116`, `imagepage-translate-check.py:32`).
- Có script sửa `os.environ` toàn cục (`redact-check.py:43-55`, `ocr-rapid-check.py:157-158`, `deskew-box-check.py:194`). Trong một tiến trình pytest chung, các thay đổi đó sẽ lan sang test khác.
- Có hơn 20 cổng cứng (9911-9931, 9973). Mọi test đầu-cuối của pipeline đang dùng `samples/bert/bert.pdf` (`rebuild-check.py:91`, `append-check.py:105`, `runs-ledger-check.py:31`, `redact-check.py:82`, `progress-json-smoke.py:198`, `parmap-check.py:493`, `source-lang-check.py:26`).

<!-- Red Team: đủ nơi gọi stub, stub dạng factory, giữ kịch bản tuần tự, cô lập env, test pipeline dùng fixture tổng hợp -->

## Files to Create / Modify

- Create: `tests/conftest.py`, `tests/support/__init__.py`, `tests/support/paths.py`. `paths.py` có các hằng `REPO` (tìm lên tới thư mục có `uv.lock`), `CORE`, `SAMPLES`, `STUB` và `FIXTURES` (trỏ `tools/golden/fixtures/`).
- Move: `tests/stub-llm.py` → `tests/support/stub_llm.py`. `make-ci-samples.py` và `make-slide-samples.py` → `tests/support/`.
- Move: `tests/bundled-*.py` và `tests/bundled-trace/` → `tools/build-core/checks/`. Các script này vẫn chạy bằng `uv run python`, không phải pytest. Trong cùng commit, đổi cách chúng tìm gốc repo: tìm lên thư mục có `uv.lock` thay vì `Path(__file__).parent.parent` (`bundled-core-check.py:27,73,97,108,125`, `bundled-core-paths.py:26,40`).
- Rename + modify: 29 script kiểm → `tests/test_<tên_snake>.py`, ví dụ `rebuild-check.py` → `test_rebuild.py`.
- Modify: `pyproject.toml`: thêm nhóm dev `pytest` (ghim phiên bản) và `[tool.pytest.ini_options]` gồm `markers`, `testpaths`, `--import-mode=importlib`.
- Modify, nơi gọi stub từ ngoài `tests/`:
  - `app/src-tauri/src/translate_integration_tests.rs:42`
  - `app/scripts/gen-override-guard-cases.py`
  - `.github/workflows/build.yml:72`
  - `README.md:183`
  - comment ở `app/src/library/job-view.test.ts:10`

## Tasks & Steps

1. Viết `conftest.py`:
   - **Fixture `check`:** gọi `check(ok, what)` như cũ, gom lỗi rồi fail ở cuối test với danh sách mọi `what` đã FAIL. Hook `pytest_terminal_summary` in tổng số lượt kiểm đã chạy và đã qua. Script vốn dừng ở lỗi đầu tiên (`progress-json-smoke`) dùng `assert` để vẫn dừng sớm.
   - **Fixture `stub_llm` dạng factory, scope function:** mỗi lần gọi khởi động một stub trên cổng trống, nhận nguyên danh sách cờ của stub (`--tag-file`, `--terms`, `--delay`, `--fail401`, `--fail401-after`, `--no-cost`, `--log` …), và trả URL cùng đường dẫn log. Mọi stub được tắt khi test xong. Xóa hết cổng cứng.
   - **Fixture `stub_module`:** nạp `support/stub_llm.py` như module, dành cho hai script đang chạy `Handler` trong luồng.
   - **Fixture `sample(name)`:** trả đường dẫn trong `samples/`, hoặc `pytest.skip("cần samples/…")` khi thiếu file.
   - **Markers:** `samples`, `macos` (tự skip khi `sys.platform != "darwin"`), `slow`.
2. Khuôn chuyển đổi:
   - **Kịch bản tuần tự** (một chuỗi bước trên cùng thư mục ra) thành **một** hàm test. Bên trong vẫn dùng `check` để báo đủ lỗi. Không chia kịch bản thành nhiều test phụ thuộc thứ tự.
   - **Nhóm kiểm độc lập** trên một lần chạy đắt: lần chạy đặt trong fixture scope module, mỗi nhóm thành một `test_*`.
   - **Sửa env, PATH hay cwd** đi qua `monkeypatch` của pytest.
   - Không đổi điều kiện kiểm nào. Script dùng `argparse` (ví dụ `--samples`) thì đổi thành fixture hoặc biến môi trường.
3. **Test pipeline không cần `samples/`:**
   - Các kịch bản dựng lại, dịch thêm, sổ chạy, redact, progress-json và bản đồ đoạn chạy trên fixture tổng hợp (`FIXTURES/text.pdf`, `toc.pdf`) và không có marker `samples`.
   - Ca nào kiểm điều chỉ bài thật mới có (ví dụ 3 trang đầu BERT có công thức) thì giữ thêm một biến thể có marker `samples`.
   - Ghi trong report ca nào chuyển được và ca nào không.
4. Đổi `sys.path.insert(0, ROOT / "src")` thành dùng gói đã cài trong môi trường uv (`uv sync` cài `pdf_translate` ở chế độ editable).
5. Sửa các nơi gọi từ ngoài đã liệt kê ở trên.
6. Chạy `uv run pytest -q` trên máy có `samples/` và so với `reports/test-baseline.md` theo từng script: lượt kiểm và ngưỡng phải đủ. Script không có `check()` phải còn đủ từng điều kiện đã ghi tay.
7. Chạy trong một bản clone sạch (`git clone` repo vào thư mục tạm, `uv sync`): `uv run pytest -m "not samples and not macos"`.
8. Chạy `uv run python tools/build-core/checks/bundled-core-check.py --trace` (sau khi dựng lõi) và golden.

## Verification

- [x] `uv run pytest -q` xanh trên máy dev: 138 đạt, 3 skip, 0 FAIL, 49 phút 58 giây.
- [x] Lượt kiểm của từng script không ít hơn mốc, đo khi chạy riêng từng file: 1 805 lượt. Khi chạy chung thì `test_append.py` thiếu 4 lượt, vì ca trang ảnh bị skip một lần do lỗi Vision không tái hiện được. Xem mục "Closing verification" của report.
- [x] Clone sạch, không có `samples/`: `uv run pytest -m "not samples and not macos"` xanh (95 đạt, 27 phút 34 giây). Các test rebuild, append, runs, redact, progress và parmap **chạy thật**. Với `pytest -rs`, lý do skip duy nhất là ca tùy chọn `test_real_pdf`.
- [x] Không phụ thuộc thứ tự: cả bộ và từng file chạy riêng (`for f in tests/test_*.py; do uv run pytest -q "$f"; done`) đều xanh.
- [x] `cd app/src-tauri && cargo test -- --ignored` chạy được với stub ở đường dẫn mới: 16 đạt.
- [x] `bundled-core-check --trace` qua.
- [x] Golden khớp: 17 ca khớp `baseline-darwin`.

## Risks

- Phase này chỉ đổi khuôn. Phát hiện bug thật thì ghi vào report và mở việc riêng, không sửa trong cải tổ.

## Tiến độ

Phase 2 đã xong (2026-11-28).

- **Giai đoạn 1:**
  - Dựng hạ tầng: `conftest.py`, `tests/support/`, pytest trong nhóm dev.
  - Dời stub, script dựng mẫu và các bài kiểm lõi đóng gói.
  - Chuyển 12 script.
- **Giai đoạn 2:** chuyển 17 script còn lại (nhóm A và B).
- **Đóng phase:** đã chạy bước 6, 7, 8 và mọi mục Verification.
- Số liệu, thời gian theo file (đầu vào cho phase 3) và phát hiện: [reports/pytest-migration.md](./reports/pytest-migration.md), mục "Closing verification".
- Việc mở riêng, chưa sửa:
  - Lỗi `pthread_sigmask` của `events.cancel_deferred`.
  - Điều kiện skip "Vision trong stderr" của ca trang ảnh trong append.
