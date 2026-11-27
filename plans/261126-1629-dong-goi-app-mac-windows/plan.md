---
title: "Đóng gói app cho macOS chip Apple và Windows"
description: "Ra hai file cài không ký (dmg cho Mac chip Apple, trình cài NSIS cho Windows x64) để phát cho vài người quen, build bằng GitHub Actions trên repo private, lõi trong mỗi file cài qua bài kiểm chạy mọi lệnh trên chính nền đó."
status: completed
priority: P1
effort: "25h"
branch: main
tags: [packaging, infra, windows, ci]
blockedBy: []
blocks: []
created: 2026-11-26
---

# Đóng gói app cho macOS chip Apple và Windows

## Overview

App hiện chỉ cài được trên chính máy build: `.app` chip Apple, không ký, lõi Python dựng bằng `app/scripts/build-core.sh` (bash, chỉ macOS arm64). Người dùng muốn phát cho vài người quen dùng Mac chip Apple và Windows, build bằng GitHub Actions trên repo private `pdf-translate` (repo chưa có remote; `gh` đã đăng nhập). Mac Intel tạm gác lại.

Bằng chứng đã đo (2026-11-26):
- **Windows x64**: mọi gói của `uv.lock` có wheel dựng sẵn cho Python 3.12, trừ `pyobjc` (chỉ macOS, đã có marker) và `audioop-lts` (chỉ Python 3.13).
- **Mã gắn Unix/macOS**: Rust `translate.rs`, `assist.rs` (process group, `libc::killpg`, SIGTERM/SIGKILL, `NO_ENV_FILE = "/dev/null"`), `sidecar_files.rs` (`O_NOFOLLOW`), `onboarding.rs` (quyền 0600), `export_notes.rs` (`MetadataExt`), `core_locator.rs` (PATH `/opt/homebrew`, lõi gói là shell script); giao diện ghép và tách đường dẫn bằng `/` (`translate/client.ts`, `controller.ts`, `step-pick-env.tsx`, `log-dialog.tsx`) và hiện nhãn phím tắt Cmd; Python `rapid_engine.py` dùng `fcntl`, `bundled_assets.py` dùng symlink; bài kiểm lõi là zsh và `nc`.
- `samples/` bị gitignore, nên CI không có PDF mẫu.
- Thư viện cho phần Rust: `process-wrap` 11 (process group trên Unix, Job Object trên Windows, cập nhật 2026-11-24), `same-file` (so hai đường dẫn cùng một file trên mọi nền).
- Mac Intel (gác lại) sẽ cần ghim bản cũ của `onnxruntime` (≤ 1.23.2), `pikepdf` (≤ 10.13), `cryptography` (≤ 46.0.3), `opencv-python-headless` theo macOS tối thiểu, và runner `macos-15-intel`.

## Goals

| # | Goal | Priority |
|---|------|----------|
| 1 | Một workflow GitHub Actions ra hai file cài: `.dmg` cho Mac chip Apple, `.exe` NSIS cho Windows x64 | P1 |
| 2 | Trên runner của từng nền, lõi qua bài kiểm chạy mọi lệnh (dịch PDF có chữ, scan, trang ảnh; glossary, ocr, annotate, assist, check) trong môi trường sạch | P1 |
| 3 | App Rust và giao diện chạy đúng trên Windows: dừng dịch dừng cả cây tiến trình, đường dẫn Windows, không có đường nào phụ thuộc `/dev/null`, symlink hay quyền Unix | P1 |
| 4 | Người nhận có hướng dẫn mở app không ký (macOS: Privacy & Security, Open Anyway; Windows: SmartScreen, More info, Run anyway) | P2 |

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Bài kiểm lõi đa nền](./phase-01-bai-kiem-loi-da-nen.md) | Completed |
| 2 | [Script dựng lõi đa nền](./phase-02-script-dung-loi-da-nen.md) | Completed |
| 3 | [Lõi Python trên Windows](./phase-03-loi-python-tren-windows.md) | Completed |
| 4 | [App Rust và giao diện trên Windows](./phase-04-app-rust-va-giao-dien-tren-windows.md) | Completed |
| 5 | [Repo GitHub và workflow build](./phase-05-repo-github-va-workflow-build.md) | Completed |
| 6 | [Chạy CI, sửa lỗi theo nền, hướng dẫn cài](./phase-06-chay-ci-sua-loi-va-huong-dan-cai.md) | Completed |

Phụ thuộc: 1 trước 2 (script dựng lõi được kiểm bằng bài kiểm mới); 3 và 4 sau 2 và độc lập nhau về file (3: `src/pdf_translate`; 4: `app/src-tauri/src`, `app/src`); 5 sau 1-4; 6 sau 5. Phase 1-4 kiểm được trên Mac này; Windows chỉ kiểm được thật ở phase 6.

## Không làm trong plan này

- Bản Mac Intel (ghi chú cách làm ở Overview), Windows ARM, app Linux.
- Ký Developer ID, notarize, ký mã Windows, tự cập nhật, trang tải công khai.
- Bỏ litellm, tách lõi tải riêng, nén DMG LZMA.

## Success Criteria

- [x] Workflow chạy xanh trên `macos-15` và `windows-latest` cùng một commit, artifact có hai file cài.
- [x] Trên mỗi runner, bài kiểm lõi đạt với lõi vừa dựng, trước khi đóng file cài.
- [x] `cargo test` và `npm test` đạt trên macOS và Windows.
- [~] Trên Mac này, bài kiểm lõi đóng gói vẫn đạt, kích thước lõi không tăng quá 5% so với 674 MB, và bản DMG cài từ file có quarantine dịch được qua giao diện.
- [x] README có mục cài cho người nhận trên từng nền.

## Rủi ro chính

- **Windows chỉ kiểm được trên runner**: không có máy Windows thật để thử giao diện; phase 6 chạy bài kiểm lõi, `cargo test`, `npm test` trên runner, giao diện nhờ người nhận thử theo danh sách ngắn.
- **Phút chạy GitHub Actions của repo private**: macOS tính gấp 10, Windows gấp 2 trong 2.000 phút miễn phí mỗi tháng; workflow chỉ chạy khi đẩy tag hoặc bấm tay, có cache.
- **Lệnh khởi chạy bằng Python** thay shell script phải giữ đúng cách tiến trình con spawn tìm module chính: phase 2 thử trước khi viết script.

## Validation Log

### Session 1 — 2026-11-26
**Trigger:** cổng kiểm định sau khi soạn plan
**Questions asked:** 3

1. **[Phạm vi]** Repo public hay private (public: CI miễn phí, có link tải; private: tốn phút CI, gửi file tay)?
   - Options: Public | Private
   - **Answer:** "tạm thời bỏ qua mac intel đi, dùng github private"
2. **[Phạm vi]** macOS tối thiểu cho bản Intel?
   - Options: macOS 13 | macOS 14 | macOS 15
   - **Answer:** không chọn (Intel đã gác lại ở câu 1)
3. **[Đặt tên]** Tên repo?
   - Options: pdf-translate | pdf-translate-vi
   - **Answer:** pdf-translate

#### Confirmed Decisions
- Nền: chỉ macOS chip Apple và Windows x64; Mac Intel gác lại.
- Repo private `pdf-translate` trên tài khoản đang đăng nhập; file cài lấy từ artifact rồi gửi tay.

#### Impact on Phases
- Bỏ phase ghim thư viện cho Mac Intel; đánh số lại; workflow hai nền; bỏ bước thử Rosetta và Release công khai.

<!-- slug: dong-goi-app-mac-windows -->

## Kết quả

Xem [báo cáo](../reports/cook-261127-1030-dong-goi-app-mac-windows.md). Tiêu chí cài DMG có quarantine và dịch qua giao diện chỉ đạt một phần: đã kiểm chữ ký, Gatekeeper (`rejected`, không phải "bị hỏng"), app khởi động và lõi trong app qua mọi đường; chưa bấm Vẫn mở và dịch qua giao diện.
