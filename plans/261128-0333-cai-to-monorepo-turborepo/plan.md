---
title: "Cải tổ repo thành monorepo Turborepo"
description: "Cải tổ repo trong một đợt thành monorepo Turborepo (apps/desktop, packages/core, packages/contracts, tools, docs), có lưới test chạy ở mọi PR, schema chung sinh kiểu cho Python, Rust và TS, lõi điều phối tách bước, comment tiếng Anh, và hành vi dịch không đổi."
status: completed
priority: P1
effort: 22d
branch: refactor/monorepo-turborepo
tags: [refactor, infra, tech-debt, critical]
blockedBy: []
blocks: []
created: 2026-11-28
---

# Cải tổ repo thành monorepo Turborepo

## Overview

Đề bài và cách làm đã chốt trong phiên ak-advise ngày 2026-11-28 (memory `pdf-translate-restructure-decision`):
- Làm một đợt trên một nhánh, tạm dừng tính năng mới.
- Mỗi phase là một nhóm commit riêng, để bisect được.
- Hành vi dịch không đổi. Phase 1 chụp golden (đi qua proxy, lượt soát, dựng lại và dịch thêm). Từ phase 2 trở đi, một phase chỉ được đóng khi golden khớp.

Sự thật đã kiểm khi lập plan (2026-11-28) và khi phản biện:

- `pipeline.py` có `_translate` dài 164 dòng với 142 câu lệnh, và 71 chỗ `result[`. Ruff với `PLR0913` (tối đa 6 tham số) và `PLR0915` báo 24 lỗi trong `src/` (danh sách ở phase 7).
- Định dạng file trung gian được định nghĩa ở Python (bên ghi), ở Rust (`app/src-tauri/src/sidecar_files.rs`, 1 545 dòng), và hai lần ở TS (interface trong `app/src/translate/sidecar.ts` cộng zod trong `state/{notes,chat,edits}.ts`). Mỗi bên xử lý dữ liệu hỏng theo cách riêng: Rust chặt, TS sửa từng trường, Python bỏ từng mục.
- `tests/`:
  - Có 29 script kiểm và 7 file công cụ. Không file nào là pytest.
  - CI (`build.yml`, chỉ chạy khi đẩy tag) không chạy chúng.
  - Mọi test đầu-cuối của pipeline dùng `samples/bert/bert.pdf`, mà thư mục này bị gitignore.
- pdf2zh_next có cache dịch dùng chung cả máy (`~/.cache/pdf2zh_next/cache.v1.db`). Trúng cache thì proxy soát bị bỏ qua. Mọi lần chạy golden và test phải dùng `--ignore-cache`.
- Turborepo 2.11 có hỗ trợ uv và Cargo workspace, nhưng ở dạng experimental, nên plan bọc lệnh trong script `package.json`. typify hỗ trợ draft-07 tốt hơn 2020-12. TypeScript 7.0.2 trong app không có compiler API (`createSourceFile`).

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Chụp mốc và golden](./phase-01-chup-moc-golden.md) | Completed |
| 2 | [Chuyển test sang pytest](./phase-02-chuyen-test-sang-pytest.md) | Completed |
| 3 | [CI chạy ở mọi PR](./phase-03-ci-chay-moi-pr.md) | Completed |
| 4 | [Dời thư mục sang monorepo](./phase-04-doi-thu-muc-monorepo.md) | Completed (chưa kiểm GUI) |
| 4b | [Tăng tốc bộ test](./phase-04b-tang-toc-test.md) | Completed |
| 5 | [Turborepo và workspace](./phase-05-turborepo-va-workspace.md) | Completed |
| 6 | [Gói contracts và sinh mã](./phase-06-goi-contracts-sinh-ma.md) | Completed (một số struct giữ viết tay có lý do, chưa kiểm GUI) |
| 7 | [Tách pipeline lõi](./phase-07-tach-pipeline-loi.md) | Completed (chưa chạy thật bằng model trả tiền: chờ anh duyệt) |
| 8 | [Ruff và pyright](./phase-08-ruff-va-pyright.md) | Completed (kết quả CI ghi ở báo cáo của lần đẩy) |
| 9 | [Tiếng Anh và tách docs](./phase-09-tieng-anh-va-tach-docs.md) | Completed |
| 10 | [Dọn gốc và nghiệm thu](./phase-10-don-goc-va-nghiem-thu.md) | Completed, trừ phần kiểm GUI trên app đã đóng gói (chưa kiểm). Xem [reports/acceptance.md](./reports/acceptance.md) |

**Trạng thái plan (2026-11-29):** đã xong, trừ các việc chờ anh duyệt và phần kiểm GUI của app đã đóng gói. Bằng chứng ở [reports/acceptance.md](./reports/acceptance.md).

Các phase chạy tuần tự, và thứ tự này là cố ý:
1. Phase 1-3 dựng lưới an toàn trước.
2. Phase 4-5 mới dời chỗ.
3. Phase 6-8 sửa nội dung.
4. Phase 9 (dịch comment, đụng mọi file) để cuối, để nó không che các thay đổi thật.

## Success Criteria

- [x] `npx turbo run lint typecheck test` xanh ở máy và trong `ci.yml` (chạy ở mọi push/PR). Lệnh này chạy pytest, vitest và cargo test. Trên CI Linux, các test dựng lại, dịch thêm, sổ chạy và redact chạy thật trên fixture tổng hợp, không bị skip. *Nghiệm thu: CI không gọi nguyên lệnh này. Nó gọi các task turbo đã tách theo job (lint và typecheck của lõi, typecheck và test của desktop và contracts, `test:ci` của từng shard), để mỗi job dưới 15 phút.*
- [ ] Mỗi file `result.json`, `paragraphs.json`, `overrides.json`, `notes.json`, `chat.json`, `runs.jsonl`, `review.jsonl`, cùng 5 hợp đồng thêm (`translations.json`, `glossary-user.applied.json`, luồng `--progress-json`, giao thức `assist`, `recents.json`), có đúng một JSON Schema trong `packages/contracts`, và kiểu Python, Rust, TS được sinh từ đó.
  - `gen --check` thoát 0 trong CI.
  - `sidecar_files.rs` không còn struct viết tay cho các file này.
  - Lớp kiểm và lớp cứu dữ liệu viết tay của mỗi bên được giữ.
  - *Nghiệm thu: đạt một phần.* `sidecar_files.rs` vẫn còn các struct viết tay có chủ đích, mỗi struct có test đối chiếu với kiểu sinh ra: `RunRecord`, `PassUsage`, `RunKind`, `RunStatus`, `ReviewEntry`, `ReviewStatus` (cùng `RecentEntry` và `RecentView` ở `recents.rs`). Muốn bỏ ngoại lệ thì cần anh quyết (phase 6, bước B).
- [x] `pipeline.py` được tách thành `pipeline/steps/`, dùng `RunContext` (giữ `run: Run`) và `RunResult` có kiểu. Ruff (`F, E, W, I, PLR0913, PLR0915`, `max-args=6`) và pyright báo 0 lỗi.
- [x] Test Python là pytest và chạy được trên clone mới không cần `samples/`. Lượt kiểm và ngưỡng của từng script không ít hơn mốc ở phase 1.
- [x] `tools/golden` khớp với mốc `pre-restructure` ở mọi ca: dịch, dựng lại, dựng lại không đổi, dịch thêm. `baseline-darwin` kiểm ở máy dev, `baseline-linux` kiểm trong CI.
- [ ] `build.yml` chạy tay ra `.dmg` và `.exe`, chỉ cài phụ thuộc của desktop. `bundled-core-check --trace` qua. *Nghiệm thu: `bundled-core-check` và `.dmg` dựng ở máy đều qua. `build.yml` chưa chạy, chờ anh duyệt.*
- [x] Comment, docstring, README và docs viết bằng tiếng Anh. Chuỗi giao diện, thông báo CLI (kể cả docstring của `cli.py` dùng làm `--help`) và prompt LLM giữ nguyên tiếng Việt.
- [x] Cây git ở gốc chỉ còn `apps/`, `packages/`, `tools/`, `docs/`, `plans/`, `.github/` và các file cấu hình. Không file nào được commit có đường dẫn hay dữ liệu cá nhân (`tools/check-no-personal-data.py`).

## Điều kiện dừng

Người thực hiện tự quyết và làm tiếp mọi việc khác. Chỉ dừng để hỏi anh khi gặp một trong các điều sau:
- Golden hoặc test vỡ sau một bước mà không giải thích được.
- Sắp làm việc không đảo ngược được: xóa file chưa track, đẩy nhánh lên GitHub, mở PR, force-push, viết lại lịch sử đã đẩy.
- Một thay đổi buộc phải đổi định dạng của file trung gian, hoặc làm bên đọc chặt hơn hay lỏng hơn.
- Một lần chạy tốn tiền LLM thật (phase 7).
- Một quyết định còn mở trong Validation Log.

## Ngoài phạm vi

Backend đồng bộ (chỉ để sẵn chỗ `apps/sync`), tính năng mới, đổi định dạng file, thiết kế lại giao diện, thay pdf2zh_next, sửa các plan cũ trong `plans/`, ghim GitHub Action theo SHA, schema cho `glossary-user.csv` (là CSV), chạy test `samples` và `macos` trong CI.

## Red Team Review

### Session — 2026-11-28
**Findings:** 18 nhận vào bàn (sau khi gộp 38 phát hiện của 4 reviewer), 15 nhận, 3 không nhận. Anh duyệt "áp hết".
**Severity breakdown:** 1 Critical, 10 High, 4 Medium (trong số được nhận)

| # | Finding | Severity | Disposition | Applied To |
|---|---------|----------|-------------|------------|
| 1 | Golden trúng cache dịch, bất định, bỏ khóa app đọc, thiếu ca dựng lại và dịch thêm, nhận env của máy | Critical | Accept | Phase 1 |
| 2 | CI Linux skip mọi test pipeline vì cần `samples/` | High | Accept | Phase 1, 2, 3 |
| 3 | Mốc lượt kiểm mù với 7 script, đếm sai số script, stub cổng cứng, kịch bản tuần tự | High | Accept | Phase 1, 2 |
| 4 | Dời file sót nơi gọi (stub, bundled, install-local.sh, ssim, readme, `.gitignore`), grep không bắt nối `Path` | High | Accept | Phase 2, 4 |
| 5 | Job CI thiếu công cụ (test Rust cần uv, `gen` cần ba công cụ) | High | Accept | Phase 3, 5, 6 |
| 6 | Một schema xóa mất độ chặt riêng của từng bên; Rust đọc file của lõi; typify với 2020-12 | High | Accept | Phase 6 |
| 7 | Corpus và golden có thể lộ dữ liệu cá nhân | High | Accept | Phase 1, 3, 6 |
| 8 | Pydantic không giữ được chỗ null và chỗ vắng khóa, int và float, `k in model` | High | Accept | Phase 6, 7 |
| 9 | `RunContext` lặp lại state của `Run`; hơn 40 nơi gọi tên riêng và `ProxyState` | High | Accept | Phase 7 |
| 10 | [Dọn gốc và nghiệm thu](./phase-10-don-goc-va-nghiem-thu.md) | Completed, trừ phần kiểm GUI trên app đã đóng gói (chưa kiểm). Xem [reports/acceptance.md](./reports/acceptance.md) |
| 11 | Cổng "chỉ đổi comment" không dựng được; `__doc__` của CLI | High | Accept | Phase 9 |
| 12 | Job build file cài đặt cài cả công cụ sinh mã; ghim công cụ; telemetry | High | Accept | Phase 5, 6 |
| 13 | Mã sinh có dấu thời gian; `gen` bị cache | Medium | Accept | Phase 5, 6 |
| 14 | npm workspaces làm vỡ bước chép CMap của pdfjs | Medium | Accept | Phase 5 |
| 15 | `repo_root()` chạy cả ở bản release (lỗi có sẵn) | Medium | Accept | Phase 4 (commit riêng) |
| 16 | Ghim GitHub Action theo SHA | Medium | Reject | Rủi ro có sẵn ở `build.yml`, plan không làm tệ hơn, không thuộc phạm vi |
| 17 | Bỏ `ruff format` | Medium | Reject | Anh đã yêu cầu format (requirement 5 của đề bài) |
| 18 | Bỏ hẳn cổng kiểm comment | High | Reject | Phase 9 sửa mọi file trong 3 ngày nên cần cổng máy kiểm; đổi sang bản dựng trên thư viện |

### Whole-Plan Consistency Sweep
- Files reread: plan.md, phase-01 … phase-10
- Decision deltas checked: 12 (golden có `--ignore-cache` và ca dựng lại, 29 script, stub dạng factory, job desktop gộp, mã sinh được commit, draft-07, giữ lớp cứu dữ liệu, `RunContext` giữ `Run`, bộ luật ruff thu hẹp, esbuild cho TS, docstring của `cli.py` giữ tiếng Việt, `repo_root` chỉ ở bản debug)
- Reconciled stale references: 7 (77 thành 71 chỗ `result[`; 30 thành 29 script; `sidecar.ts:146` là `DocRun`; `turbo.json` bỏ `^gen`; job `app` và `rust` gộp thành `desktop`; `test:rust` gộp vào `test` của desktop; thêm mục "Điều kiện dừng" mà phase 3 nhắc tới)
- Unresolved contradictions: 0

## Validation Log

### Session 1 — 2026-11-28
**Trigger:** bước validate sau phản biện, trước khi triển khai.
**Questions asked:** 4

#### Verification Results
- **Tier:** Full (10 phase), do 4 reviewer phản biện thực hiện (Fact Checker, Flow Tracer, Scope Auditor, Contract Verifier)
- **Claims checked:** khoảng 60
- **Verified:** khoảng 50 | **Failed:** 9, đều đã sửa trong plan (71 chứ không phải 77 chỗ `result[`; 29 chứ không phải 30 script; `sidecar.ts:146` là `DocRun`; thiếu nơi gọi stub, build-core, `ProxyState`, `result`; job Rust cần uv) | **Unverified:** 2, đều đã giao cho phase 6 bước 1 (cách typify xử lý union có khóa `type`; công cụ sinh zod nào còn được bảo trì)

#### Questions & Answers

1. **[Scope]** Ngoài 7 file đã chốt, đưa thêm `translations.json`, `glossary-user.applied.json`, luồng `--progress-json`, giao thức `assist`, `recents.json` vào gói contracts không?
   - Options: Giữ 7 file (Recommended) | Thêm tất cả | Chỉ thêm progress + assist
   - **Answer:** Thêm tất cả
   - **Rationale:** cả 5 đều đang khai báo trùng ở nhiều ngôn ngữ, nên để ngoài thì lại thành nguồn lệch.
2. **[Tradeoffs]** Test cần bài thật trong `samples/` chạy ở đâu?
   - Options: Chỉ ở máy anh (Recommended) | Script tải + sha256
   - **Answer:** Chỉ ở máy anh
   - **Rationale:** CI đã có test pipeline trên fixture tự dựng.
3. **[Tradeoffs]** Test Apple Vision (marker `macos`) có chạy trong CI không?
   - Options: Chỉ ở máy anh (Recommended) | Job macOS bấm tay | Job macOS mỗi PR
   - **Answer:** Chỉ ở máy anh
   - **Rationale:** phút macOS của repo private tính gấp 10.
4. **[Risks]** Ước tính tăng lên khoảng 20 ngày, tính năng mới (kể cả backend đồng bộ) dừng suốt thời gian đó. Vẫn giữ một đợt lớn?
   - Options: Giữ một đợt | Merge sau phase 5
   - **Answer:** Giữ một đợt
   - **Rationale:** quyết định của anh từ phiên advise, nay xác nhận lại với con số mới.

#### Confirmed Decisions
- Gói contracts gồm 12 hợp đồng (7 file + 5 hợp đồng thêm), phase 6 tăng lên 6 ngày, tổng khoảng 22 ngày.
- Test `samples` và `macos` chỉ chạy ở máy anh và ở nghiệm thu phase 10. CI chạy trên Linux với fixture tự dựng.
- Giữ cách làm một đợt trên một nhánh, merge vào `main` ở phase 10.

#### Action Items
- [x] Phase 6: thêm mục "Năm hợp đồng thêm", thêm bước thử union có khóa `type`, nâng effort lên 6d
- [x] Phase 1: golden ghi luồng `--progress-json` đã chuẩn hóa
- [x] plan.md: Success Criteria, Ngoài phạm vi, effort 22d

#### Impact on Phases
- Phase 1: golden ghi thêm luồng sự kiện `--progress-json`.
- Phase 6: thêm 5 schema, các file Python, Rust, TS liên quan, và test hồi quy cho `assist`.

### Whole-Plan Consistency Sweep
- Files reread: plan.md, phase-01, phase-06 (các phase khác không đổi trong session này)
- Decision deltas checked: 3 (12 hợp đồng; samples và macos chỉ ở máy; giữ một đợt)
- Reconciled stale references: 2 (mục "Ngoài phạm vi" của phase 6 trước đây đẩy câu hỏi sang validate, nay đã thay; Success Criteria trước đây ghi 7 file)
- Unresolved contradictions: 0
