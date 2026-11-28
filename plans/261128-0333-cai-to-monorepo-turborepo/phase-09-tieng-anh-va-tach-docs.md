---
phase: 9
title: "Tiếng Anh và tách docs"
status: pending
priority: P2
effort: "3d"
dependencies: [8]
---

# Phase 9: Tiếng Anh và tách docs

## Goal

Comment, docstring, README và docs viết bằng tiếng Anh, giữ nguyên ý và lý do. README 47 KB được tách thành vài trang docs. Mã chạy không đổi, trừ các chỗ đổi có chủ đích được liệt kê ở dưới.

## Phạm vi ngôn ngữ (đã chốt)

<!-- Red Team: docstring dùng làm __doc__ của CLI giữ tiếng Việt, cổng kiểm dùng thư viện thay vì lexer tự viết, name: của CI và CSS là thay đổi có chủ đích -->

| Chuyển sang tiếng Anh | Giữ tiếng Việt |
|---|---|
| Comment và docstring trong `.py`, `.rs`, `.ts`, `.tsx`, `.css`, `.yml`, `.toml` | Chuỗi giao diện app (JSX, toast, nhãn) |
| `README.md`, `apps/desktop/README.md`, `docs/` | Thông báo CLI, log, nội dung lỗi người dùng thấy (`RuntimeError(...)`, `die(...)`) |
| Comment trong `.env.example` và `.github/workflows/*` | **Docstring của `cli.py`**: nó là phần đầu của `pdf-translate --help` (`cli.py:224`, `description=__doc__`) |
| Docstring được in qua `__doc__` trong công cụ cho người làm dự án (`tools/eval/*.py`, `bundled-core-check.py:79`) | Prompt LLM trong `prompts/*.txt` (đã khóa hash trong test tiếng Nhật), bảng `data/*.csv`, help của argparse, `plans/` |

Thay đổi có chủ đích, mỗi loại một commit riêng, không đi qua cổng "chỉ comment":
- tên bước `name:` trong CI (là chuỗi thật, thành tên job và nhãn artifact);
- docstring được in qua `__doc__` trong công cụ cho người làm dự án.

Comment điều khiển công cụ (`# noqa`, `# type: ignore`, `// eslint-disable…`, `// @ts-…`, `#[allow]`) giữ nguyên nội dung điều khiển; chỉ dịch phần lý do.

## Files to Create / Modify

- Create: `tools/check-comment-only-diff.py <rev>`, dựng trên thư viện có sẵn, không viết lexer:
  - **`.py`**: so `ast.dump` (thư viện chuẩn) sau khi bỏ docstring, **trừ** docstring của các module có dùng `__doc__` (`cli.py`, các file có `description=__doc__` hoặc `print(__doc__)`). Docstring của các module đó vẫn phải giống hệt, nên dịch nhầm sẽ bị bắt.
  - **`.ts`, `.tsx`**: biên dịch file trước và sau bằng `esbuild.transformSync(code, { loader, legalComments: "none" })` rồi so. esbuild bỏ comment. Nó **không** có trong `package-lock.json` hiện tại (Vite 8 không kéo theo), nên thêm `esbuild` làm devDependency ghim phiên bản chính xác ở `package.json` gốc, chỉ dành cho công cụ này. Không dùng compiler API của `typescript`, vì bản 7.0.2 không có `createSourceFile`.
  - **`.rs`, `.yml`, `.toml`, `.css`**: dùng `git diff -U0`. Mọi dòng `-` và `+` phải là dòng comment trọn vẹn (bắt đầu bằng `//`, `///`, `//!` cho Rust và CSS `/* */`, `#` cho YAML và TOML). Dòng có mã kèm comment ở đuôi thì in ra để người duyệt kiểm tay. Không bóc `#` ở giữa dòng CSS (mã màu `#hex`).
  - Khác thì thoát 1 và in tên file cùng vị trí.
- Create:
  - `docs/architecture.md`: các khối lõi, desktop, contracts; luồng dữ liệu; chỗ để sẵn cho `apps/sync`.
  - `docs/file-formats.md`: bảng file trong thư mục kết quả, trỏ tới `packages/contracts/schema/` thay vì chép lại.
  - `docs/cli.md`: bảng tham số, `--progress-json`, `assist`.
  - `docs/development.md`: lệnh turbo, golden, chạy test có `samples/`, tắt telemetry của Turbo.
- Modify: `README.md` (tiếng Anh, dưới 200 dòng: giới thiệu, cài đặt, dùng nhanh, link docs), `apps/desktop/README.md`.
- Modify: comment trong toàn bộ mã nguồn.

## Tasks & Steps

1. Viết `check-comment-only-diff.py` và chạy thử trên một commit chỉ đổi comment, rồi trên một commit đổi một ký tự trong chuỗi: lần đầu phải thoát 0, lần sau phải thoát 1.
2. Dịch theo từng package, mỗi package một commit: `packages/core/src`, `packages/core/tests`, `apps/desktop/src`, `apps/desktop/src-tauri`, `tools/`, `packages/contracts`, cấu hình và CI. Sau mỗi commit chạy `check-comment-only-diff.py HEAD~1`.
3. Khi dịch phải giữ đủ lý do, số đo và đường dẫn report trong comment ("vì sao", "đo được bao nhiêu", `plans/reports/...`). Không rút gọn thành câu chung chung.
4. Làm các commit thay đổi có chủ đích (CI `name:`, `__doc__` của công cụ cho người làm dự án).
5. Tách README sang `docs/` và dịch. Sửa các comment đang trỏ "README gốc (mục …)" để trỏ trang docs mới.
6. Cập nhật `CLAUDE.md` hoặc `AGENTS.md` nếu repo có, để ghi rằng comment viết bằng tiếng Anh.

## Verification

- Mỗi commit dịch comment đều qua `check-comment-only-diff.py HEAD~1`.
- `pdf-translate --help` cho đúng văn bản như ở commit cuối của phase 8.
- `uv run pytest -q` xanh, gồm test khóa hash prompt. Golden khớp. `npx turbo run lint typecheck test` xanh.
- Không còn comment tiếng Việt: `git grep -nP '[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]' -- '*.py' '*.rs' '*.ts' '*.tsx' '*.css' '*.yml' '*.toml'`, sau khi lọc bỏ dòng có chuỗi trong dấu nháy, chỉ còn chuỗi UI, thông báo và docstring của `cli.py`. Kiểm tay danh sách còn lại, vì phép grep này cũng bắt dòng tiếp nối ` * …` của JSDoc.
- Mọi link trong `README.md` và `docs/` trỏ tới file có thật (kiểm bằng một script nhỏ).
