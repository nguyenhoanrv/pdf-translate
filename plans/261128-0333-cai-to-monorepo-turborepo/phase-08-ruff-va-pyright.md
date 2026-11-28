---
phase: 8
title: "Ruff và pyright"
status: pending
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
5. Thêm `npx turbo run lint typecheck --filter=@pdf-translate/core` vào job `core` của `ci.yml`.

## Verification

- `npx turbo run lint typecheck --filter=@pdf-translate/core` báo 0 lỗi, ở máy và CI.
- So AST của commit A giống hệt (sau khi chuẩn hóa docstring). `uv run pytest -q` xanh. Golden khớp.
