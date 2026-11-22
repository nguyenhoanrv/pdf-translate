---
title: "Đọc tương tác trong trình đọc song song"
description: "Thêm 8 tính năng đọc tương tác (làm sáng chéo theo đoạn, thanh công cụ bôi đen, thẻ Explain, chat sidebar, highlight và ghi chú, sửa bản dịch rồi dựng lại, cài đặt và .app trên máy này, thư viện) dựa trên một bản đồ đoạn chung."
status: completed
priority: P1
effort: 21d
branch: main
tags: [feature, frontend, backend]
blockedBy: []
blocks: []
created: 2026-11-20
---

# Đọc tương tác trong trình đọc song song

## Overview

Phạm vi được chốt trong buổi /ak-advise ngày 2026-11-20 (người dùng: "làm tất đi"). Trình đọc Tauri trong `app/` hiện chỉ dịch rồi cho xem hai bên. Plan này thêm việc tương tác với chữ trong lúc đọc. Mọi tính năng dựa trên một **bản đồ đoạn** do lõi ghi ra (`<out>/paragraphs.json`). Bản đồ lưu cho mỗi đoạn: khung trên trang gốc và trang dịch, chữ gốc, chữ dịch, và khóa nối với chữ nguồn mà proxy nhận.

Sự thật đã kiểm khi lập plan và khi rà soát:

- **Chế độ debug của BabelDOC:**
  - pdf2zh_next có cờ `debug: bool` (`pdf2zh_next/config/model.py:45`).
  - Khi bật, BabelDOC ghi `il_translated.json`, `typsetting.json` và các file khác (`babeldoc/format/pdf/high_level.py:1011-1017`).
  - Nó cũng đổi tên kết quả thành `*.debug.vi.*.pdf` (`high_level.py:945-962`).
  - Thư mục làm việc là `~/.cache/babeldoc/working/<tên file>`, không bao giờ bị xóa (`translation_config.py:311-317`).
- **Cache của BabelDOC:** khóa theo cả prompt gửi LLM (`translator.py:148-150`). `--ignore-cache` bỏ qua cả đọc lẫn ghi cache.
- **Proxy soát (`review.py`):** nhận chữ nguồn có placeholder `{vN}` và thẻ `<style>`, rồi tách theo id (`sources_of_batch`).
- **Trang mục lục không đi qua proxy:** `tocpage/translate.py:63` gọi `state.llm.complete` thẳng.
- **Tóm tắt và ngành của tài liệu** đã được lượt 0 lưu sẵn trong `<bảng thuật ngữ>.report.json` (`glossary.py:367-375`).
- **Thời gian khởi động:** nạp `litellm` mất khoảng 2 giây. Vì vậy trợ lý chạy thường trực để kịp mốc chữ đầu tiên trong 3 giây.
- **Tìm lõi khi chạy từ /Applications:**
  - `core_locator::repo_root()` lấy gốc repo từ `CARGO_MANIFEST_DIR` lúc biên dịch, nhưng một `pdf-translate` có trên PATH được thử trước (`core_locator.rs:140-156`).
  - Lõi tự nạp `.env` ở thư mục làm việc (`cli.py:23`).
- **Phía webview:**
  - Webview chỉ có quyền đọc file (`capabilities/default.json`).
  - CSP đang tắt (`tauri.conf.json:21`).
  - App giữ một ô job duy nhất, gắn với tài liệu đang mở (`store.ts:105,134-140`).

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Spike bản đồ đoạn và dựng lại](./phase-01-spike-ban-do-doan-va-dung-lai.md) | Completed |
| 2 | [Cài đặt và .app](./phase-02-cai-dat-va-app.md) | Completed |
| 3 | [Bản đồ đoạn và làm sáng chéo](./phase-03-ban-do-doan-va-lam-sang-cheo.md) | Completed |
| 4 | [Trợ lý assist trong lõi](./phase-04-tro-ly-assist-trong-loi.md) | Completed |
| 5 | [Thanh công cụ, Explain, highlight và ghi chú](./phase-05-thanh-cong-cu-explain-va-ghi-chu.md) | Completed |
| 6 | [Đọc thử một bài thật](./phase-06-doc-thu-mot-bai-that.md) | Skipped (cần người dùng) |
| 7 | [Chat ở sidebar](./phase-07-chat-o-sidebar.md) | Completed |
| 8 | [Sửa bản dịch và dựng lại](./phase-08-sua-ban-dich-va-dung-lai.md) | Completed |
| 9 | [Thư viện, hàng đợi và xuất annotation](./phase-09-thu-vien-hang-doi-va-xuat-annotation.md) | Completed |

**Thứ tự giữa các phase:**

- Phase 1 là cổng. Nó quyết định nguồn của bản đồ đoạn, khóa nối với proxy (`source_key`) và cách dựng lại.
- Phase 2 và phase 4 không phụ thuộc phase 1, nên làm song song được.
- Phase 6 là điểm dừng: người dùng đọc thật một tài liệu trước khi làm phase 7–9.
- Phase 8 cần bước bám lại highlight và lệnh ghi file của phase 5.
- Phase 9 cần cách xếp lần "Dựng lại" vào hàng đợi của phase 8.

Plan có chín phase vì mỗi tính năng có cách kiểm riêng; gộp lại thì không biết hỏng ở đâu.

## Thiết kế chung

**Lõi Python** (`src/pdf_translate/`):

- `parmap.py` ghi `paragraphs.json` sau khi dịch.
- `memory.py` giữ bộ nhớ dịch `translations.json`. Bộ nhớ thuộc quyền proxy, được ghi dưới khóa và theo kiểu nguyên tử.
- `ProxyState.lookup` là hàm tra cứu dùng chung cho đường BabelDOC, trang ảnh và trang mục lục. Nó tra lần lượt chỗ người dùng sửa, bộ nhớ dịch, rồi mới gọi LLM.
- `assist.py` là lệnh `pdf-translate assist --stdio`: tiến trình thường trực, bất đồng bộ, nhận request JSONL qua stdin và stream sự kiện JSONL ra stdout.
- `annotate.py` là lệnh `pdf-translate annotate`, dùng PyMuPDF.
- Hợp đồng `--progress-json` và ba stage `ocr | glossary | translate` giữ nguyên.

**App Rust** (`app/src-tauri/src/`). Webview là phía không tin cậy.

- `translate.rs` dọn môi trường của lõi, truyền `--env-file` (file người dùng chọn) và `--model` rõ ràng, gắn `job_id` vào sự kiện.
- `assist.rs` giữ tiến trình trợ lý, nhận request có kiểu, khởi động lại có giãn cách.
- `sidecar_files.rs` là cách duy nhất để ghi file cạnh bản dịch: tên file cố định, `out_dir` đã được kiểm, ghi nguyên tử.

**App TS** (`app/src/`):

- `pdf/parmap.ts`: lớp sáng chéo theo đoạn.
- `ui/SelectionToolbar.tsx`, `ui/ExplainCard.tsx`: thanh công cụ bôi đen và thẻ Explain. Câu trả lời của LLM hiển thị dạng chữ thường hoặc markdown an toàn, có CSP chặt.
- Sidebar thêm tab Ghi chú và tab Chat.
- `ui/SettingsDialog.tsx`, `ui/EditParagraph.tsx`: cài đặt và sửa đoạn.
- `state/notes.ts`, `state/chat.ts`, `state/queue.ts`: ghi chú, chat, hàng đợi.
- Home thành thư viện.

**File cạnh bản dịch** (`<tên>-vi/`):

| File | Ai ghi | Nội dung |
|---|---|---|
| `paragraphs.json` | lõi | bản đồ đoạn |
| `translations.json` | lõi | bộ nhớ dịch |
| `overrides.json` | app | các đoạn người dùng sửa tay |
| `glossary-user.csv` | app | các thuật ngữ người dùng sửa |
| `notes.json` | app | highlight và ghi chú |
| `chat.json` | app | lịch sử chat |

Chỗ sửa của người dùng được áp ở mọi lần chạy. Ghi chú và chat không nằm trong PDF, nên dựng lại không làm mất chúng.

## Tiêu chí chấp nhận

1. Làm sáng chéo đúng ít nhất 95% trên 40 đoạn chọn ngẫu nhiên của BERT, theo cả hai chiều (phase 3).
2. Chữ đầu tiên của Explain hiện ra trong vòng 3 giây kể từ lúc bấm, tính trung vị của 5 lần đo với model mặc định (phase 5).
3. Sửa tay một đoạn rồi dựng lại BERT mất tối đa 2 phút, và `proxy_stats.llm_items` bằng 0 (chi phí 0 USD). Tài liệu có trang mục lục cũng đạt điều này (phase 8).
4. Sửa một thuật ngữ rồi dựng lại thì `proxy_stats.llm_items` bằng số đoạn chứa thuật ngữ đó (phase 8).
5. Dùng một key sai thì key không lộ ra qua log hay sự kiện. Một file `.env` nằm cạnh PDF hoặc ở gốc repo không đổi được nơi gửi key hay model đang dùng (phase 2).
6. Mở `PDF Translate.app` từ /Applications, dịch, đọc và hỏi được mà không cần terminal (phase 2; kiểm lại ở phase 6).
7. Highlight, ghi chú và chat còn nguyên sau khi đóng rồi mở lại app, và sau khi dựng lại. Highlight bên dịch trong đoạn đã sửa nằm đúng chữ, hoặc được đánh dấu "cần xem lại" (phase 5, 7, 8).
8. Chỗ sửa đoạn và thuật ngữ còn nguyên sau khi "Dịch lại" với `--ignore-cache` hoặc với model khác (phase 8).
9. Đọc một tài liệu trong lúc hàng đợi dịch tài liệu khác: khung dịch đang đọc không bị thay, và file dịch nền xong thì hiện trong thư viện (phase 9).
10. Các test hiện có vẫn qua: `cd app && npm test`, `cargo test`, `uv run python tests/progress-json-smoke.py`, `uv run python tests/toc-page-check.py`.

## Không làm

- .dmg, ký, notarize.
- Keychain và ô nhập key trong app (người dùng bỏ ngày 2026-11-21).
- Ánh xạ mức dòng hoặc từ.
- Chọn model hay ghim trong thẻ Explain.
- Ô model soát riêng.
- Thư mục, nhãn, iCloud.
- RAG trên cả tài liệu.
- Nút "dùng làm bản dịch" trong Explain.
- Nhiều luồng chat cho một tài liệu.
- Lưu câu trả lời chat thành ghi chú.
- Tab "Đã sửa".
- Màu highlight.
- Sắp xếp thư viện theo tên.
- Thư viện tự quét bản dịch làm bằng dòng lệnh.

## Ràng buộc

- LLM chỉ được gọi qua lõi Python (LiteLLM), không gọi từ Rust.
- Key nằm trong file env do người dùng chọn, như hiện nay. App không đọc giá trị key và không đưa key qua webview.
- Webview không có quyền ghi file.
- Không import nội bộ BabelDOC, ngoài các file IL mà BabelDOC ghi ra.
- AGPL-3.0-or-later.

## Kết quả thực hiện

Ngày 2026-11-22. Chín phase đã làm, trừ phase 6 (đọc thử bằng tay) vì cần người dùng. Số đo theo từng tiêu chí chấp nhận: `plans/reports/eval-261122-doc-tuong-tac.md`. Review mã và các lỗi đã sửa: `plans/reports/code-review-261122-doc-tuong-tac.md`. Hai phép đo cần model thật (tiêu chí 2 và phần dùng thật của tiêu chí 6) chưa làm.

## Red Team Review

### Session — 2026-11-21

**Findings:** 39 gốc từ 4 agent, gộp còn 15 (nhận 15, bỏ 0).
**Severity breakdown:** 2 Critical, 11 High, 2 Medium.

| # | Finding | Severity | Disposition | Applied To |
|---|---------|----------|-------------|------------|
| 1 | Một file `.env` ở thư mục làm việc đổi được nơi gửi key và ghi đè cấu hình của app | Critical | Accept | Phase 2 |
| 2 | Webview chọn chương trình và tên biến nhận key | High | Accept | Phase 2 |
| 3 | Ô nhà cung cấp là thừa, và chỉ một key được truyền cho lõi | High | Accept | Phase 2 |
| 4 | Ghi file từ webview không có quy tắc đường dẫn | Critical | Accept | Phase 5, 7, 8, 9 |
| 5 | Lệnh độc nhét trong PDF có thể lọt vào prompt; câu trả lời hiển thị khi CSP đang tắt | High | Accept | Phase 4, 5, 7 |
| 6 | Trợ lý chạy đồng bộ (Stop không dừng được), tiến trình mồ côi, đổi key hay model không có hiệu lực | High | Accept | Phase 4, 5 |
| 7 | Bật debug đổi tên file kết quả và ghi IL vào `~/.cache` theo tên file | High | Accept | Phase 1, 3 |
| 8 | Chưa có khóa nối giữa đoạn trong bản đồ và chữ nguồn proxy nhận; mã đoạn có thể trùng | High | Accept | Phase 1, 3, 8 |
| 9 | Trang mục lục bỏ qua proxy, nên dựng lại vẫn gọi LLM và mất chỗ sửa | High | Accept | Phase 8 |
| 10 | Chỗ sửa của người dùng bị mất khi lượt 0 chạy lại hoặc khi không dùng `--rebuild` | High | Accept | Phase 8 |
| 11 | Highlight bên dịch lệch chỗ sau khi dựng lại | High | Accept | Phase 5, 8 |
| 12 | Hàng đợi dùng chung ô job với tài liệu đang mở | High | Accept | Phase 8, 9 |
| 13 | Proxy không có xác thực, nên bộ nhớ dịch có thể bị đầu độc | Medium | Accept | Phase 8 |
| 14 | Plan ghi sai vài chỗ hoặc thiếu nơi dùng: `docs/cli.md` không tồn tại, tóm tắt đã được lưu, patch trang ảnh là thừa, nên đếm bằng `proxy_stats`, thiếu `controller.ts`/`client.ts`/test Rust, dựng lại hỏng phải giữ bản cũ | High | Accept | Phase 2, 3, 4, 8, 9 |
| 15 | Plan tự thêm thứ người dùng không yêu cầu (nhiều luồng chat, lưu chat thành ghi chú, popup trên highlight, tab "Đã sửa", màu, sắp xếp theo tên, đếm ghi chú, file thống kê chi phí) | Medium | Accept | Phase 4, 5, 7, 8, 9 |

Người dùng chọn "Áp cả 15" (2026-11-21).

### Whole-Plan Consistency Sweep
- Files reread: plan.md, phase-01 … phase-09
- Decision deltas checked: 18 (15 finding cộng 3 quyết định)
- Reconciled stale references: `docs/cli.md` thay bằng `README.md` ở phase 3, 4, 8, 9. Bỏ bước lưu tóm tắt ở phase 4. Thêm dependency phase 8 → 5 và phase 9 → 8. Bỏ `imagepage/translate.py` khỏi phase 8. Thay `review.jsonl` bằng `proxy_stats`.
- Unresolved contradictions: 0

## Validation Log

### Session 1 — 2026-11-21

| Câu hỏi | Quyết định |
|---|---|
| Thư viện có gồm cả bản dịch làm bằng dòng lệnh không? | Không. Chỉ tài liệu đã dịch hoặc đã mở trong app (phase 9). |
| Có ô "model soát" riêng trong Cài đặt không? | Không. Một model dùng cho cả dịch và soát (phase 2). |
| Bấm "Dựng lại" khi hàng đợi đang dịch file khác thì sao? | Lần dựng lại chen lên đầu hàng đợi (phase 8, 9). |

Đã cập nhật vào các phase 2, 8 và 9.

### Session 2 — 2026-11-21

Người dùng bỏ Keychain "tạm thời". Key vẫn nằm trong file env mà người dùng chọn trong app. Phase 2 đổi tên thành "Cài đặt và .app" (từ 2,5 xuống 1,5 ngày); bỏ `keychain.rs`, ô nhập key và bảng nhà cung cấp trong Rust. Các phần vẫn giữ: dọn môi trường của lõi, luôn truyền `--env-file`, kiểm `assist` khi chọn lõi, che key trong log. Red team finding 2 và 3 không còn áp dụng, vì không còn ô nhập key và ô nhà cung cấp.

<!-- slug: doc-tuong-tac -->
