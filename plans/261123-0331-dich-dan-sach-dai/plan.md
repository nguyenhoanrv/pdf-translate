---
title: "Dịch dần sách dài theo chương"
description: "Cho phép chọn chương hoặc dải trang của một cuốn sách, xem ước tính rồi dịch, và ghép phần mới vào cùng một bản dịch của cả cuốn mà không đụng phần đã dịch, highlight, ghi chú hay chỗ sửa."
status: completed
priority: P1
effort: 12.5d
branch: main
tags: [feature, backend, frontend]
blockedBy: []
blocks: []
created: 2026-11-23
---

# Dịch dần sách dài theo chương

## Overview

Hợp đồng (outcome, constraints, non-goals, acceptance criteria) và lựa chọn của người dùng nằm ở `plans/reports/brainstorm-261123-1022-dich-dan-sach-dai.md`; người dùng chọn cách B (ghép từng phần) ngày 2026-11-23. Mỗi lần "dịch thêm" chạy pipeline hiện có trên các trang mới trong một thư mục tạm, rồi ghép kết quả vào bản dịch của cả cuốn và đổi chỗ nguyên tử, giống cách dựng lại đang làm.

Sự thật đã kiểm khi lập plan:

- Một lần dịch với `--pages` cho ra PDF mono và dual đủ số trang của bản gốc; trang không chọn giữ tiếng Anh. Dual của `optimization.pdf` có 634 trang, tức hai trang đặt cạnh nhau trên một trang rộng gấp đôi (`tocpage/render.py:311` còn hỗ trợ kiểu xen kẽ trang).
- Lần dịch thường bắt đầu với bộ nhớ dịch trống và thay `translations.json` khi xong (`pipeline.py:550-564`, `617`); `write_map` ghi đè `paragraphs.json` (`parmap.py:210`); dấu vân tay lượt 0 có `pages` nên bảng thuật ngữ bị rút lại và ghi đè (`glossary.py:236`, `pipeline.py:298-305`).
- Tiền lệ ghép trang: `tocpage/render.py` `apply_to_mono` (298) và `apply_to_dual` (307) thay trang bằng `delete_page` + `insert_pdf` rồi gắn lại link (`restore_links`, 260). `parmap.merge_records(body, extra, replace_pages)` (204) đã gộp bản ghi theo trang.
- Dựng lại chạy trong thư mục tạm cạnh `out_dir`, chặn SIGTERM khi đổi chỗ, giữ file của app (`REBUILD_KEEP`, `pipeline.py:211-285`) và dùng lại `pages` của lần trước.
- Phía app: `settings.pages` là cài đặt chung, được đọc lúc job bắt đầu chứ không lúc xếp hàng (`controller.ts:365`); `result.pages` và `recents.pages` chỉ giữ dải của lần chạy cuối; lệnh Rust bỏ `--pages` khi `rebuild` (`translate.rs:271-279`). Mục lục có sẵn dạng cây `{title, page, children}` (`pdf/outline.ts:3-8`).
- Hai trang của `optimization.pdf` tốn 0,026 USD và 102 giây; sách có 249 mục lục, 29 mục cấp 1.

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Spike ghép trang](./phase-01-spike-ghep-trang.md) | Completed |
| 2 | [Dịch thêm trong lõi](./phase-02-dich-them-trong-loi.md) | Completed |
| 3 | [Dựng lại theo trang bị ảnh hưởng](./phase-03-dung-lai-theo-phan.md) | Completed |
| 4 | [Job dịch thêm trong app](./phase-04-job-dich-them-trong-app.md) | Completed |
| 5 | [Chọn chương và ước tính](./phase-05-chon-chuong-va-uoc-tinh.md) | Completed |
| 6 | [Băng báo trang chưa dịch](./phase-06-bang-bao-trang-chua-dich.md) | Completed |
| 7 | [Kiểm bằng model thật](./phase-07-kiem-bang-model-that.md) | Completed |

**Thứ tự:** phase 1 là cổng; nếu spike trượt tiêu chí, lùi về cách A (dịch lại cộng dồn qua đường dựng lại) và phase 2–3 đổi theo, còn phase 4–6 giữ nguyên. Phase 3 cần phase 2. Phase 4 cần hợp đồng CLI của phase 2. Phase 5 và 6 cần phase 4. Phase 7 cuối cùng.

## Dependencies

- Không phụ thuộc plan khác. Xây trên pipeline hiện có; không import nội bộ BabelDOC.

## Success Criteria

Tám tiêu chí chấp nhận của `plans/reports/brainstorm-261123-1022-dich-dan-sach-dai.md` (mục "Acceptance criteria"); phase 7 đo các tiêu chí cần model thật.

## Không làm

Tự dịch chương kế, dịch cả cuốn chạy nền, bảng thuật ngữ dùng chung giữa nhiều cuốn, gộp nhiều PDF, ngưỡng chi phí phải xác nhận, dịch lại riêng một chương đã dịch, đổi luồng "Dịch lại" toàn bộ.

## Red Team Review

### Session — 2026-11-23
**Findings:** 15 sau khi gộp 35 phát hiện của 4 người duyệt (15 accepted, 0 rejected)
**Severity breakdown:** 1 Critical, 9 High, 5 Medium
Người dùng chọn "Áp cả 15".

| # | Finding | Severity | Disposition | Applied To |
|---|---------|----------|-------------|------------|
| 1 | Dịch thêm dùng hết chỗ sửa thuật ngữ đang chờ (`pipeline.py:566-570,615`) và xóa mục bộ nhớ của chương cũ | Critical | Accept | Phase 2 bước 5, Phase 3 bước 1–3 |
| 2 | `delete_page` của PyMuPDF xóa mục lục và link trỏ tới trang bị thay; app đọc mục lục của bản dịch trước (`Sidebar.tsx:68`) | High | Accept | Phase 1 bước 2–3 và Gate, Phase 2 bước 8, Phase 5 bước 1 |
| 3 | Bước bảng thuật ngữ tự mâu thuẫn: có `opts.glossary` thì lượt 0 bị bỏ (`pipeline.py:291-292`); stub không bắt được lỗi này | High | Accept | Phase 2 bước 4, stub có thuật ngữ và mã mỗi lần chạy |
| 4 | Hàng đợi gộp `rebuild` vào job đang chờ và bỏ `add` trùng (`queue.ts:141-147`), nên nuốt lần dựng lại hay chương thứ hai | High | Accept | Phase 4 bước 3, Phase 6 bước 3 |
| 5 | Dựng lại theo cả phần có thể chạy lại hàng trăm trang; chỗ sửa cũ và chỗ khôi phục không được tính đúng | High | Accept | Phase 3 (đơn vị là trang, cùng quy tắc với `pendingChanges`) |
| 6 | Không kiểm PDF đưa vào có đúng là cuốn sách (`translate.rs:332-337` chỉ kiểm `out_dir`) | High | Accept | Phase 2 bước 1, Phase 4 bước 5 |
| 7 | `--pages` rỗng thành dịch cả cuốn (`pages.py:6-7`, `translate.rs:273-275`), khoảng 8 USD | High | Accept | Phase 2 bước 1, Phase 4 bước 5 |
| 8 | Dịch lại thường ghi đè cuốn đã dịch dần (`pipeline.py:471,617`) | High | Accept | Phase 2 bước 2, Phase 4 bước 4 |
| 9 | Trang có request lỗi vẫn bị coi là đã dịch (`pipeline.py:609-613`) | High | Accept | Phase 2 bước 7 |
| 10 | Dùng lại vòng đổi chỗ của dựng lại xóa `paragraphs.json` khi bản đồ mới lỗi và thay `review.jsonl`, `imagepage-cache.json`; bộ nhớ có thể không được nạp khi đổi model | High | Accept | Phase 2 bảng vòng đời và bước 6 |
| 11 | SIGKILL của app (`translate.rs:29,456-471`) giữa lúc đổi chỗ để lại file lệch nhau; thư mục tạm còn sót | Medium | Accept | Phase 2 bước 9 (`book_rev`, dọn thư mục tạm) |
| 12 | Bản dịch cũ `optimization-vi` không có bộ nhớ và bản đồ | Medium | Accept | Phase 2 bước 1, Phase 7 bước 1 |
| 13 | Ước tính dùng hai bộ đếm chữ, tính trùng phần cố định, không xử lý giá `null`; `book_cost_usd` và dòng tổng trên InfoBar không được yêu cầu | Medium | Accept | Phase 2 (`segments`), Phase 4 bước 8, Phase 5 bước 3 |
| 14 | Dải trang chỉ được kiểm ở webview và không giới hạn (`pages.py:17`, `outline.ts:22`) | Medium | Accept | Phase 2 Files, Phase 4 bước 5–7, Phase 5 bước 1 |
| 15 | Mục cấp 2 bắt đầu giữa trang cho dải rỗng; trang trước mục đầu tiên không thuộc chương nào | Medium | Accept | Phase 1 bước 5, Phase 5 bước 1 |

Gộp thêm vào các mục trên: kích thước file sau 29 chương (vào 2), `docs/cli.md` không tồn tại và các chỗ ghi hợp đồng thật (vào 6), chỉ job dịch thêm chụp dải trang và không sửa `recents.rs` (vào 4 và 13), vòng đời trạng thái của băng và cache ước tính (vào 13).

### Whole-Plan Consistency Sweep
- Files reread: plan.md, phase-01 … phase-07
- Decision deltas checked: 9 (đơn vị dựng lại là trang; bỏ `book_cost_usd` và `chars` trong `segments`; mục lục đọc từ bản gốc; đổi tên phase 3; không sửa `recents.rs`; bỏ `docs/cli.md`; chỉ job dịch thêm chụp dải trang; bảng vòng đời file; quy tắc hàng đợi)
- Reconciled stale references: 4 (tên phase 3 trong bảng, effort tổng 12,5d, phase 7 bước 1, tham chiếu `docs/cli.md`)
- Unresolved contradictions: 0

## Validation Log

### Session 1 — 2026-11-23

#### Verification Results
- **Tier:** Full (7 phases), do 4 người duyệt red team chạy đủ bốn vai
- **Claims checked:** khoảng 40 đường dẫn, ký hiệu và hành vi
- **Verified:** tất cả trừ hai | **Failed:** 2, đã sửa trong plan | **Unverified:** 0
- Failed 1: "mục lục PDF còn nguyên" sau khi ghép bằng cách của tocpage là sai (PyMuPDF 1.28.2 xóa mục lục trỏ tới trang bị xóa); plan đã đổi ở phase 1 bước 2.
- Failed 2: "stub đếm request theo chữ" là sai (stub chỉ ghi log, `tests/stub-llm.py:45,95`); phase 2 đã đổi sang đọc log của stub.

#### Câu hỏi và trả lời
1. Mức trần chi phí cho các lần thử bằng model thật: **1 USD** cho cả plan. Đưa vào phase 7.
2. Bản dịch cũ `~/Documents/optimization-vi` (không có bộ nhớ và bản đồ): **từ chối dịch thêm kèm lời nhắn dịch lại**. Đã có ở phase 2 bước 1 và phase 7 bước 1.
3. "Dịch lại cả bản" trên cuốn dịch một phần: **chỉ dịch lại các trang đã dịch**, có ước tính trước. Đã có ở phase 4 bước 4.

#### Whole-Plan Consistency Sweep
- Files reread: plan.md, phase-04, phase-07
- Decision deltas checked: 3
- Reconciled stale references: 1 (phase 7 ghi mức trần cụ thể)
- Unresolved contradictions: 0

Khuyến nghị: plan sẵn sàng để làm, bắt đầu từ phase 1 (spike là cổng).

## Kết quả thực hiện (2026-11-23)

- Phase 1 chọn cách B (thay nội dung tại chỗ rồi gộp font): `plans/reports/spike-261123-ghep-trang.md`.
- Phase 2–6 đã làm và có test (`tests/append-check.py`, `tests/rebuild-check.py`, vitest, cargo). Khác plan: mỗi trang dựng lại được dựng cùng hai trang liền kề đã dịch, và quy tắc "đã khôi phục/đã sửa" tính theo mọi đoạn cùng chữ nguồn (cả lõi lẫn app), vì phase 7 cho thấy hai điểm này sai trên dữ liệu thật.
- Phase 7: `plans/reports/eval-261123-dich-dan-sach-dai.md`, tổng chi phí khoảng 0,36 USD. Chưa xem băng "chưa dịch" và hộp Dịch trên giao diện thật.
