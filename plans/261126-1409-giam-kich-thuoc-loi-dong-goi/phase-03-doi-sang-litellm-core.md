---
phase: 3
title: "Đổi sang litellm-core"
status: pending
priority: P2
effort: "2h"
dependencies: [2]
---

# Phase 3: Đổi sang litellm-core

## Goal

Thay phụ thuộc `litellm` bằng `litellm-core` (cùng mã SDK, cùng namespace `litellm`, không có giao diện quản trị và không bắt buộc `boto3`, `tokenizers`, `huggingface-hub`), để lõi nhẹ thêm 30-40 MB mà mã của lõi không đổi.

## Bối cảnh

- Tài liệu chính thức (docs.litellm.ai/docs/litellm_core, đọc 2026-11-26): `litellm-core` giữ completion đồng bộ và bất đồng bộ, streaming, bảng giá và tính chi phí, ánh xạ lỗi nhà cung cấp; không được cài cùng `litellm` trong một môi trường (import sẽ lỗi).
- PyPI có `litellm-core` 1.110.1, cùng bản với `litellm` đang khoá trong `uv.lock`; wheel macOS arm64 33 MB so với 40 MB.
- Trong `uv.lock`, chỉ `pdf-translate` phụ thuộc `litellm`. `tokenizers` chỉ do litellm kéo vào; `huggingface-hub` còn do BabelDOC và gradio kéo vào nên vẫn ở lại cho tới phase 6.
- Mã dùng litellm: `src/pdf_translate/llm.py` (`acompletion`, `completion`, `cost_per_token`, `completion_cost`, `suppress_debug_info`, `drop_params`), `assist.py` (nạp trước), `cli.py` (`LITELLM_MODE=PRODUCTION` để litellm không tự nạp `.env`), `tests/llm-retry-check.py` (các lớp lỗi `RateLimitError`, `APIConnectionError`, `AuthenticationError`).

## Files to Create / Modify

- Modify: `pyproject.toml` — `litellm>=1.70` thành `litellm-core>=1.110,<1.111` (cùng dòng bản đang khoá; mở trần khi nâng có kiểm).
- Modify: `uv.lock` — sinh lại bằng `uv lock`.
- Modify: `app/scripts/build-core.sh` — bỏ `boto3 botocore s3transfer` khỏi `PRUNE_PACKAGES` nếu chúng không còn trong lock (giữ danh sách đúng với thực tế); bước xoá `litellm/proxy/_experimental/out` của phase 2 giữ nguyên, không lỗi khi thư mục không có.

## Tasks & Steps

1. Đổi phụ thuộc, `uv lock`, `uv sync`. Kiểm môi trường repo chỉ còn `litellm-core` (`uv pip list`), và `uv.lock` không còn `litellm`, `tokenizers`, `boto3`.
2. Kiểm hành vi giữ nguyên: `LITELLM_MODE=PRODUCTION` vẫn chặn việc tự nạp `.env` (đặt một `.env` có key giả ở thư mục hiện tại, chạy `check` với `--env-file` khác, key giả không được dùng); bảng giá có sẵn trong gói (`cost_per_token` của một model OpenRouter trả số khác 0 khi chặn mạng).
3. Chạy các bài kiểm có dùng LLM: `tests/llm-retry-check.py`, `tests/provider-routing-check.py`, `tests/check-command-check.py`, `tests/assist-smoke.py`, `tests/progress-json-smoke.py`, `tests/glossary-trim-check.py`; `cd app/src-tauri && cargo test`.
4. Dựng lại lõi, chạy bài kiểm phase 1 (cả `TRACE=1`). Ghi kích thước và các gói đã rời lõi vào báo cáo.

## Verification

```bash
uv run python tests/llm-retry-check.py && uv run python tests/check-command-check.py && uv run python tests/assist-smoke.py
app/scripts/build-core.sh && zsh tests/bundled-core-check.sh
```

Đều đạt; `site-packages` của lõi không còn `tokenizers`; lõi nhẹ hơn cuối phase 2 ít nhất 25 MB.

## Risks

- **`litellm-core` không có một module mà litellm thường có** và lõi dùng gián tiếp (ví dụ khi một nhà cung cấp cần `boto3` cho Bedrock): đúng như hiện nay, vì `boto3` đã bị cắt khỏi lõi; ghi trong README rằng Bedrock không có trong bản đóng gói.
- **Bản `litellm-core` chậm ra so với `litellm`**: trần `<1.111` buộc nâng có chủ đích; nếu một ngày `litellm-core` ngừng phát hành, quay về `litellm` chỉ là đổi một dòng.

## Todo

- [x] `pyproject.toml`, `uv.lock` đổi sang `litellm-core`; môi trường repo không còn `litellm`
- [x] Bảng giá offline giữ nguyên hành vi (so với `litellm` 1.110.1: cùng 4.877 model, cùng thiếu `openrouter/deepseek/deepseek-chat`)
- [ ] `LITELLM_MODE` vẫn chặn tự nạp file env của thư mục hiện tại: chưa thử được (hook chặn mọi lệnh có tên file đó); mã đặt biến không đổi
- [x] Các bài kiểm LLM và `cargo test` đạt
- [x] Lõi dựng lại, bài kiểm phase 1 đạt, số đo vào báo cáo
