---
phase: 8
title: "Ruff và pyright"
status: completed
priority: P2
effort: "1d"
dependencies: [7]
---

# Phase 8: Ruff và pyright

## Goal

Lõi Python có lint, format và kiểm kiểu được khóa trong cấu hình. Lint chặn hàm quá nhiều tham số hoặc quá dài. Tất cả chạy qua `turbo run lint typecheck` ở máy và CI, với 0 lỗi.

## Bối cảnh

- Repo đang có `.ruff_cache/` (ruff từng được chạy tay) và nhiều `# noqa: E402`, nhưng `pyproject.toml` không có cấu hình ruff hay pyright.
- Phạm vi anh yêu cầu: ruff (lint và format), pyright, chặn hàm quá dài hoặc quá nhiều tham số. **Không** bật thêm các họ luật khác (`B`, `UP`, `PLR0911`, `PLR0912`). Chạy thử thì riêng các họ này đã ra 32 lỗi, có chỗ sửa sẽ đổi hành vi, ví dụ thêm `zip(strict=True)` hay sửa closure ở `ocr.py:101`.

<!-- Red Team: chỉ giữ các họ luật đã yêu cầu, test được miễn PLR, so AST sau format có chuẩn hóa docstring -->

## Files to Create / Modify

- Modify: `packages/core/pyproject.toml`:
  - thêm `[tool.ruff]`, `[tool.ruff.lint]`, `[tool.pyright]`;
  - thêm `ruff` và `pyright` vào nhóm dev, ghim phiên bản chính xác.
- Modify: `packages/core/package.json`:
  - `lint`: `uv run ruff check . && uv run ruff format --check .`
  - `typecheck`: `uv run pyright`
- Modify: các file Python bị ruff hoặc pyright báo lỗi.

## Cấu hình

- `line-length = 140`, `target-version = "py312"`.
- `lint.select = ["E", "F", "W", "I", "PLR0913", "PLR0915"]`, với `lint.pylint.max-args = 6`. `max-statements` để mặc định (50).
- `lint.per-file-ignores`: `"tests/**" = ["PLR0913", "PLR0915"]`. Hàm test dài là kịch bản tuần tự có chủ đích (phase 2).
- `extend-exclude` thư mục mã sinh `pdf_translate/contracts/`.
- Pyright:
  - `typeCheckingMode = "basic"` cho `src/`;
  - `tests/` chỉ bật `reportMissingImports`;
  - `reportMissingTypeStubs = false` cho thư viện không có stub (pdf2zh_next, babeldoc, ocrmypdf). Không tự viết stub.

## Tasks & Steps

1. **Commit A**: chỉ chạy `ruff format .`, không sửa tay gì. Rồi kiểm hành vi không đổi:
   - Viết một script nhỏ so `ast.dump` của mọi file trước và sau, sau khi chuẩn hóa mọi hằng chuỗi docstring bằng `inspect.cleandoc`. Lý do: `ruff format` thụt lại docstring (đã thấy ở `review.py`, docstring của `ProxyState`).
   - Chạy pytest.
2. **Commit B**: `ruff check --fix` cho các luật an toàn (`I`, `F401`), rồi chạy pytest.
3. **Commit C**: sửa tay phần còn lại của `E` và `F`.
   - Lỗi `E402` của các dòng `sys.path.insert` đã hết sau phase 2.
   - `noqa` chỉ dùng khi bắt buộc và kèm lý do trên cùng dòng. Các hàm bọc giữ giao diện ở phase 7 đã có `noqa` sẵn.
4. **Commit D**: pyright.
   - Sửa kiểu thật.
   - `# type: ignore[...]` chỉ dùng ở biên với thư viện không có kiểu, kèm lý do.
5. Thêm `npx turbo run lint typecheck --filter=@pdf-translate/core` vào `ci.yml`, ở đúng một chỗ (job `core` là ma trận theo shard nên không đặt ở đó).

## Verification

- `npx turbo run lint typecheck --filter=@pdf-translate/core` báo 0 lỗi, ở máy và CI.
- So AST của commit A giống hệt (sau khi chuẩn hóa docstring). `uv run pytest -q` xanh. Golden khớp.

## Kết quả (2026-11-29)

Commit trên `refactor/monorepo-turborepo`, sau `0d32778`:

| Commit | Nội dung |
|---|---|
| `0b21c62` | Cấu hình ruff và pyright trong `packages/core/pyproject.toml`; `ruff==0.17.5`, `pyright==1.1.414` trong nhóm dev; script `lint`, `typecheck`; `gen.mjs` chạy `ruff format --isolated` |
| `83ba28c`, `3828754` | `tools/check-ast-equal.py` (stdlib): so `ast.dump` của mọi file `.py` đổi so với một revision; `--imports`, `--reflow` |
| `71880b3` | A: chỉ `ruff format` (91 file) |
| `1882ff8` | B: `ruff check --fix` cho `I`, `F401` |
| `bd9c884` | C1: dòng quá 140 cột (E501) |
| `516b9f5` | C2: E741, E402, E731, F811, F841, chỗ đặt `noqa: PLR0913` |
| `77725f7`, `8c6b284` | D: pyright |
| `c5ea9b4` | CI |
| `feaf631` | README và `packages/core/README.md` |

Ghi chú cấu hình:
- `src = ["src", "tests"]` để `support` của test là first-party khi sắp import; `combine-as-imports`.
- Pyright: execution environment không nhận `typeCheckingMode`, nên `tests/` tắt từng luật mà chế độ basic bật (cột "Basic" của bảng mặc định trong `docs/configuration.md` của pyright), trừ `reportMissingImports`.
- `gen` ghi mã sinh thẳng vào `packages/core/src/pdf_translate/contracts/` khi không có `--check`; ruff ở đó sẽ đọc cấu hình của lõi (dòng 140) và đổi mã sinh. `--isolated` giữ mặc định của ruff, nên ghi tại chỗ và `--check` ra cùng byte (đã chạy `gen` tại chỗ: không file nào đổi).
- CI: bước "Lint và typecheck lõi" trong job `desktop` (đã có uv với nhóm dev và node), một lần cho cả CI.

Kiểm:
- [x] A: `check-ast-equal.py`: 91/91 file cùng cây cú pháp (docstring chuẩn hóa bằng `inspect.cleandoc`). `pytest -m "not slow"` 118 đạt; golden 17 ca khớp `baseline-darwin`.
- [x] B: cây cú pháp đổi vì bỏ import, nên kiểm bằng `check-ast-equal.py --imports` (mỗi cụm import so như tập tên): 14/14 file giống, tên bị bỏ đúng 4 import F401 (`annotate.atomic_write_text`, `book.merge_book_glossary`, `tocpage.render.statistics`, `tocpage.scan.Heading`); `git grep` không thấy nơi nào đọc chúng qua module; import mọi module đổi đạt; `pytest -m "not slow"` và `test_babeldoc_fonts.py` đạt. `test_babeldoc_fonts.py` giữ `import pdf_translate` trước `babeldoc` bằng `# isort: split` (finder cắt bảng font phải cài trước).
- [x] C1: `check-ast-equal.py --reflow` (docstring bỏ khoảng trắng): 59/59 file giống. `--help` của lệnh chính và 7 lệnh con giống từng byte ở `COLUMNS=80` và `200`.
- [x] C2 và D: thay đổi nhỏ, từng chỗ giữ nguyên hành vi (đổi tên biến cục bộ, `isinstance` sau `field_valid` cùng kết quả, `TypeGuard`, `cast`, tách nhánh `h`/`e`); `pytest -m "not slow"` đạt sau mỗi commit.
- [x] `npx turbo run lint typecheck --filter=@pdf-translate/core`: ruff 0 lỗi, 94 file đã format, pyright 0 lỗi.
- [x] Ruff `PLR0913,PLR0915` với `--ignore-noqa` trên `src`: đúng 8 hàm bọc đã ghi ở 7A và 7C.
- [x] `tools/run-test-shards.py`: 6/6 shard đạt, 1 977/1 977 lượt ok, 609 giây. Mọi file bằng hoặc hơn cột "Chạy riêng" của `pytest-migration.md`.
- [x] `golden.py compare` trên HEAD cuối: "17 cases match baseline-darwin", thoát 0.
- [x] `gen -- --check`, `tools/check-no-personal-data.py` (582 file).
- [ ] CI trên HEAD (bước "Lint và typecheck lõi" của job `desktop`, các shard `core`): chạy sau lần đẩy duy nhất của phase, kết quả ghi ở báo cáo giao việc, chưa ghi ở đây.

Giữ nguyên, có `noqa` hay ignore kèm lý do:
- `E501`: 8 prompt LLM (`review.py`, `glossary.py`, `tocpage/translate.py`) và 6 chuỗi HTML của `tests/support/make-slide-samples.py` (xuống dòng là một phần giá trị); docstring của `cli.py` (là nội dung `--help`).
- `noqa: E731` có sẵn của `test_rebuild.py` và `test_imagepage_rapid.py` về lại dòng đầu câu lệnh (ruff format đã đẩy xuống dòng cuối); `noqa: PLR0913` của `glossary.fingerprint` và `_figure_step` về lại dòng `def`; `# type: ignore[operator]` có sẵn của `imagepage/layout.py` về lại dòng báo lỗi.
- `cast` cho bất biến pyright không thấy: model của `Settings` sau `from_env` (`review_model`, `glossary_model`), màu ba kênh, khung bốn tọa độ, ô tên mục và ô số trang của dòng mục lục, vật chứa của dòng chữ, bố cục PDF kết quả (`_targets`), file của bộ nhớ dịch.
- `pyright: ignore[...]` chỉ ở biên thư viện: pymupdf (`fontsize`, `get_text()`, hằng `PDF_REDACT_*`, `fill=False`, `Document` lặp được), pypdfium2 (`scale`), cv2 (`MatLike`, `imread`), numpy (`float32` của list, `numpy.bool_`), Pillow (`getbbox`), pyobjc (module dựng lúc chạy; thiếu trên Linux), litellm (`ModelResponse`), BabelDOC (`get_font_and_metadata`).

Phát hiện, chưa sửa (ngoài phạm vi):
- Lần chạy `run-test-shards.py` đầu tiên: 1 962/1 963, hỏng một kiểm của `test_progress_json.py::test_text_runs[synthetic]` ("thoát mã 130 (được 1)", ca hủy giữa lượt 0). Lượt 0 xong trong 0,4 giây nên SIGTERM tới lúc pdf2zh_next đang dựng tiến trình con; nó báo `IPC error: [Errno 9] Bad file descriptor`, lần chạy ghi `status: error` và thoát 1 thay vì `cancelled` và 130. Chạy riêng file đó (90/90) và lần chạy cả bộ thứ hai đều đạt. Cùng loại với hai lần hỏng ghi ở 7A (ca hủy phụ thuộc thời điểm). Đường hủy không đổi trong phase này. Đây là một kẽ hở thật của sản phẩm: hủy đúng lúc pdf2zh_next khởi động thì bị ghi là lỗi.
- `ruff format` đẩy vài comment cuối dòng vào trong ngoặc (`set_cost_source(...)` của `finalize.py`, mặc định `source_lang` của `TranslateOptions`). Chỉ là hình thức; phase 9 viết lại comment.
