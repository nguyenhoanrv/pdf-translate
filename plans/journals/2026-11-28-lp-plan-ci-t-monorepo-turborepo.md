---
title: Lập plan cải tổ monorepo Turborepo
date: 2026-11-28
summary: "Plan 10 phase cho đợt cải tổ một lần; phản biện 4 góc ra 15 phát hiện được áp, validate mở rộng contracts thành 12 hợp đồng"
---

# Lập plan cải tổ monorepo Turborepo

## What happened

Phiên ak-advise chốt đề bài: cải tổ một đợt thành monorepo Turborepo (apps/desktop, packages/core, packages/contracts, tools, docs), có pytest và CI ở mọi PR, schema chung sinh kiểu cho Python/Rust/TS, tách pipeline.py, comment tiếng Anh, hành vi dịch không đổi. ak-plan dựng plan ở `plans/261128-0333-cai-to-monorepo-turborepo/` (10 phase).

Bốn reviewer phản biện (hỏng hóc, giả định, bảo mật, phạm vi) ra 38 phát hiện, gộp thành 18; nhận 15 (1 Critical, 10 High, 4 Medium), anh duyệt áp hết. Lỗi nghiêm trọng nhất: golden dự kiến ban đầu không truyền `--ignore-cache`, nên trúng cache dịch dùng chung cả máy của pdf2zh_next (`~/.cache/pdf2zh_next/cache.v1.db`) và bỏ qua hẳn proxy soát, bộ nhớ dịch, lượt soát (`pipeline.py:486-487`). Các phát hiện lớn khác: CI Linux skip mọi test pipeline vì cần `samples/`; một schema chung xóa mất cách xử lý dữ liệu hỏng riêng của mỗi bên (TS `.catch`, Python bỏ từng mục, Rust chặt); pydantic không giữ được chỗ null với chỗ vắng khóa của `result.json`; `RunContext` lặp state của `runs.Run`; TypeScript 7.0.2 không có compiler API nên cổng "chỉ đổi comment" phải dựng bằng esbuild; docstring của `cli.py` là `--help` nên phải giữ tiếng Việt; `repo_root()` chạy cả ở bản release (lỗi có sẵn).

## Decision

- Golden: luôn `--ignore-cache`, cổng trống, env cô lập, giữ khóa đường dẫn ở dạng tương đối, có ca dựng lại, dựng lại không đổi, dịch thêm, ghi luồng `--progress-json`.
- Mã sinh chỉ mô tả hình dạng; lớp cứu dữ liệu viết tay giữ lại; JSON Schema draft-07.
- Ruff chỉ `F, E, W, I, PLR0913, PLR0915` cộng format.
- Validate: contracts gồm 12 hợp đồng (thêm translations.json, glossary-user.applied.json, --progress-json, assist, recents.json); test `samples` và `macos` chỉ chạy ở máy; giữ một đợt, khoảng 22 ngày.

## Next steps

Chưa triển khai. Bắt đầu bằng phase 1 (golden và mốc test) khi anh đồng ý chạy `/ak-cook` với plan này.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
