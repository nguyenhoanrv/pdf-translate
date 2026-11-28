---
phase: "4b"
title: "Tăng tốc bộ test"
status: pending
priority: P1
effort: "1d"
dependencies: [4]
---

# Phase 4b: Tăng tốc bộ test

## Goal

Bộ test chạy đủ trong **tối đa 15 phút** ở cả hai nơi, không giảm lượt kiểm nào:
- Máy dev (có `samples/`, macOS): `uv run pytest` toàn bộ, kể cả ca `samples` và `macos`.
- CI Linux: mỗi job chạy không quá 15 phút (đo từ lúc bắt đầu tới lúc xong job).

Yêu cầu này do anh đặt sau khi đo: toàn bộ khoảng 50 phút ở máy dev, `core` trên CI 20 phút 52 giây.

## Bối cảnh (đã đo trong phase 2 và 3)

- Máy dev: 10 nhân. Toàn bộ chạy tuần tự trên một nhân, CPU trung bình chỉ khoảng 48%. Trên clone sạch: 749 s user, 126 s system, 1 652 s thực.
- Bốn test chiếm khoảng 20 trong 27 phút của clone sạch: `test_rebuild.py::test_edits_and_glossary` (501 s), `test_rebuild_by_page` (287 s), `test_runs_ledger.py::test_book_ledger` (262 s), `test_append.py::test_book` (171 s).
- `test_edits_and_glossary` gọi CLI `pdf-translate` khoảng 25 lần nối tiếp. Mỗi lần là một tiến trình Python mới nạp lại BabelDOC, pdf2zh_next và litellm. Phần lớn thời gian có thể là khởi động chứ không phải dịch.
- Mỗi test đã dùng cổng trống, thư mục ra riêng và `monkeypatch`, nên chạy song song được về nguyên tắc. Chỗ có thể đụng nhau: cache dùng chung (`~/.cache/babeldoc`, `~/.cache/pdf-translate/rapidocr`, `~/.cache/pdf2zh_next`), `--ignore-cache`, và RAM (BabelDOC khoảng 1 GB mỗi tiến trình).
- Runner `ubuntu-latest` của repo private có ít nhân. Song song trong một job không đủ, cần chia job.

## Cách làm, theo thứ tự (dừng khi đạt mốc)

1. **Đo trước.** Với một lần gọi CLI trên `text.pdf`, tách: thời gian nạp module (`python -X importtime`), thời gian dựng layout, thời gian dịch, thời gian vẽ. Ghi vào `reports/test-speed.md`. Mọi quyết định bên dưới dựa trên số này.
2. **Song song bằng `pytest-xdist`** (ghim phiên bản, thêm vào nhóm dev): `-n auto --dist loadgroup` cho máy dev. Các test dùng chung tài nguyên (ví dụ cùng khóa cache, cùng thư mục cache trên đĩa) gắn `xdist_group`. Mục tiêu: toàn bộ máy dev xuống dưới 15 phút, thời gian thực gần bằng test chậm nhất.
3. **Cắt test chậm nhất mà không đổi điều kiện kiểm.** Test chậm nhất phải xuống dưới khoảng 6 phút, nếu không song song cũng không đủ:
   - Lần dịch gốc đặt trong fixture scope module (một lần), mỗi kịch bản con chép thư mục ra gốc rồi chạy tiếp. Các kịch bản đang nối tiếp trên cùng một thư mục ra thì tách thành test độc lập khi dữ liệu đầu vào của chúng chỉ phụ thuộc vào kết quả lần dịch gốc. Kịch bản nào thật sự cần kết quả của bước trước thì giữ nguyên trong một test.
   - Mỗi điều kiện kiểm hiện có phải còn nguyên (kiểm bằng so tổng lượt kiểm từng test với `reports/test-baseline.md` và `reports/pytest-migration.md`).
4. **Giảm chi phí khởi động CLI** nếu bước 1 cho thấy nạp module chiếm phần lớn: chỉ làm bằng nạp chậm (import trong hàm) ở những module nặng mà đường chạy ngắn như `--rebuild` không cần. Đây là thay đổi mã sản phẩm, nên: không đổi hành vi, golden phải khớp, và chỉ làm khi số đo ở bước 1 chứng minh lợi ích lớn. Nếu không cần thì bỏ qua.
5. **Chia job CI:** `ci.yml` có ma trận nhiều shard cho pytest (nhóm file theo thời gian đo ở bước 1, mỗi shard dưới 10 phút để có dư địa), cache model dùng chung. Golden Linux và kiểm dữ liệu cá nhân chạy ở job riêng song song. Bỏ `--deselect` test chậm ở push/PR nếu sau khi tách nó đã nằm trong ngân sách; nếu chưa thì giữ và ghi rõ.
6. **Nếu vẫn quá 15 phút ở máy dev**, phương án cuối là phân tầng: tầng nhanh (mọi PR và mặc định) và tầng chậm (`-m slow`, chạy ở nghiệm thu mỗi phase và ở `workflow_dispatch`). Phương án này giảm phạm vi test ở mỗi PR nên **phải hỏi anh trước**.

## Files

- Modify: `pyproject.toml` (nhóm dev, cấu hình pytest), `tests/conftest.py` (fixture dùng chung scope module, nhóm xdist), `tests/test_rebuild.py`, `tests/test_runs_ledger.py`, `tests/test_append.py` và các test chậm khác nếu số đo cho thấy.
- Modify: `.github/workflows/ci.yml`.
- Create: `plans/261128-0333-cai-to-monorepo-turborepo/reports/test-speed.md`.
- (Đường dẫn là của sau phase 4: `packages/core/tests/…`, `packages/core/pyproject.toml`.)

## Verification

- Máy dev: `uv run pytest -n auto` (đủ `samples/`) xanh, tổng thời gian thực ≤ 15 phút. Ghi thời gian và số lần chạy.
- Tổng lượt kiểm từng file không ít hơn mốc ở `reports/test-baseline.md` (so bằng bảng ở `reports/pytest-migration.md`).
- Chạy lại ba lần liên tiếp, không test nào chập chờn khi chạy song song. Chạy riêng từng file vẫn xanh.
- Golden `compare` khớp (cả darwin).
- CI: mọi job xanh, job lâu nhất ≤ 15 phút (ghi thời gian ở `reports/ci-baseline.md`).
- Khi sửa đổi mã sản phẩm ở bước 4 (nếu có): golden khớp, `bundled-core-check --trace` qua.

## Risks

- Song song làm lộ test phụ thuộc trạng thái chung (cache, biến môi trường, cổng). Mỗi lỗi phải tìm đúng nguyên nhân, không giảm số worker để giấu.
- Chạy song song tăng RAM. Giới hạn số worker theo RAM nếu cần.
- Tách kịch bản thành nhiều test có thể làm mất một điều kiện phụ thuộc thứ tự. Mỗi lần tách phải đối chiếu số lượt kiểm.
