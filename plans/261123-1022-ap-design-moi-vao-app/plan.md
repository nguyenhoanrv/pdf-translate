---
title: "Áp bản redesign trong design/ vào app"
description: "Dựng lại giao diện app đọc PDF song song theo prototype trong design/, làm đủ chức năng prototype có mà app chưa có, và thiết kế lại theo cùng hệ thống những phần app có mà prototype chưa vẽ."
status: completed
priority: P1
effort: 134h
branch: feat/redesign-app
tags: [frontend, feature, refactor]
blockedBy: []
blocks: []
created: 2026-11-23
---

# Áp bản redesign trong design/ vào app

## Tổng quan

Prototype HTML trong `design/` (`index.html`, `app.js`, `styles.css`, `redesign-report.md`) là chuẩn giao diện mới. Plan này đưa nó vào app Tauri hiện có (React 19, shadcn/ui trên Base UI, Tailwind 4). Mọi số liệu lấy từ dữ liệu thật của lõi. Hợp đồng đã chốt: [brainstorm-261123-1715-ap-design-moi-vao-app.md](../reports/brainstorm-261123-1715-ap-design-moi-vao-app.md). Chế độ lập plan: **deep**. Từng bước nhỏ của mỗi phase được chốt bằng một lượt dò code ngay trước khi làm phase đó.

## Đã chốt với anh

2026-11-23:
- Lõi báo chi phí trong lúc dịch. Highlight 4 màu xuất ra PDF đúng màu. Màn chào tự hiện khi thiếu file cấu hình, key hoặc lõi. Màn Thống kê dùng số liệu thật.
- Style chỉ viết bằng class Tailwind. CSS thuần chỉ ở `src/index.css` (theme) và `src/pdf/pdf-layer.css` (lớp DOM của PDF.js). Dùng tối đa component shadcn.
- Xóa giao diện cũ trong `app/src/ui/` và dựng lại; bỏ mọi nhánh tương thích phiên bản cũ; không giữ dữ liệu thử nghiệm cũ.
- Token theo mục 7 của `design/redesign-report.md`.
- "Cần kiểm tra" chỉ dùng dữ liệu đang có. Lõi ghi tên bài tiếng Việt. Commit `design/` vào repo.

2026-11-24 (sau lượt phản biện):
- Lõi ghi sổ `runs.jsonl` cho mọi lần chạy; Thống kê, ước tính và thời gian còn lại đọc từ đó.
- Người chưa có lịch sử: giữ hệ số đo từ bài BERT, ghi "ước tính thô".
- Thả hoặc chọn nhiều PDF chỉ thêm vào Thư viện; mọi lần dịch đi qua hộp thoại Dịch có ước tính (trừ "Thử lại").
- Lõi giữ phần đã dịch khi lỗi hoặc hủy để "Thử lại" không trả tiền hai lần.
- Thẻ Giải thích và Ghi chú: Esc đóng, bấm ra ngoài không đóng.
- Thanh bôi chọn có 4 ô màu highlight, phím H dùng màu gần nhất.
- Cài đặt áp khi bấm Lưu (chủ đề xem trước ngay).
- Bấm bất kỳ đoạn nào bên bản dịch đều có Sửa bản dịch.

## Phase

| # | Phase | Status |
|---|-------|--------|
| 1 | [Nền: token, font, component shadcn, chủ đề](./phase-01-nen-tang.md) | Pending |
| 2 | [Lõi: sổ lần chạy, chi phí trực tiếp, nhật ký soát, tiêu đề, dịch tiếp](./phase-02-loi-bao-chi-phi-va-khoa-soat.md) | Pending |
| 3 | [Dữ liệu Rust và state theo định dạng mới](./phase-03-du-lieu-rust-va-state.md) | Pending |
| 4 | [Khung ứng dụng](./phase-04-khung-ung-dung.md) | Completed |
| 5 | [Thư viện và hàng đợi](./phase-05-thu-vien-va-hang-doi.md) | Completed |
| 6 | [Trình đọc](./phase-06-trinh-doc.md) | Completed |
| 7 | [Thanh bên](./phase-07-thanh-ben.md) | Completed |
| 8 | [Thanh nổi và highlight](./phase-08-thanh-noi-va-highlight.md) | Completed |
| 9 | [Sửa bản dịch và dựng lại](./phase-09-sua-va-dung-lai.md) | Completed |
| 10 | [Hộp thoại Dịch và Cài đặt](./phase-10-hop-thoai-dich-va-cai-dat.md) | Completed |
| 11 | [Thống kê](./phase-11-thong-ke.md) | Completed |
| 12 | [Màn chào](./phase-12-man-chao.md) | Completed |
| 13 | [Nghiệm thu](./phase-13-nghiem-thu.md) | Completed |

## Phụ thuộc

- Phase 1 và 2 độc lập. Phase 3 cần 2. Phase 4 cần 1 và 3.
- Phase 5, 6, 10, 11 cần 3 và 4. Phase 7 và 8 cần thêm 6. Phase 9 cần 8. Phase 12 cần 10.
- Phase 13 chạy cuối. Luật xóa file cũ và bảng `reports/test-map.md` nằm ở phase 4.

## Cách làm việc

- Nhánh `feat/redesign-app`, một commit cho mỗi phase hoặc khối trong phase, theo conventional commit.
- Mỗi phase xong phải qua `npm test` và `npm run build` trong `app/`; phase đụng Python chạy `uv run pytest`; phase đụng Rust chạy `cargo test` trong `app/src-tauri`.
- Mọi bước dịch thật đều báo anh số tiền ước tính trước khi chạy.
- Mở prototype để đối chiếu: `python3 -m http.server 8765 --bind 127.0.0.1` trong `design/`, tắt server khi xong.

## Tiêu chí nghiệm thu chung

Theo mục "Tiêu chí nghiệm thu" của hợp đồng (7 mục), kiểm ở phase 13.

## Validation Log

### Session 1 (2026-11-23)

**Verification Results**
- **Tier:** Full (13 phase), kiểm mẫu theo đường dẫn và ký hiệu được trích.
- **Verified:** 13 đường dẫn trong các phase tồn tại (`pdf/outline.ts`, `pdf/chapters.ts`, `state/write-queue.ts`, `state/sidecar-list.ts`, các fixture, `test/fake-assist.ts`, `ui/use-reader.ts`, `ui/run-cost.ts`, `ui/use-book-plan.ts`, `app/README.md`, `components/theme-provider.tsx`); `events.py` hợp đồng sự kiện; ba `LLM` ở `pipeline.py:549-552` và `usage` gộp ở `pipeline.py:663`; `source_key` ở `memory.py:17` và dùng trong `review.py`; `RecentEntry` ở `recents.rs:23`; `.env.example` có ở gốc repo.
- **Failed → đã sửa:** plan nháp ghi `export_notes.rs` vẽ màu chú thích, thực tế việc xuất do lõi `annotate.py` (PyMuPDF) làm và đọc `notes.json` `version: 1`. Đã chuyển việc tô màu sang phase 2 và liệt kê đủ nơi dùng `notes.json` (`annotate.py`, `tests/annotate-check.py`, `sidecar_files.rs`, `translate_integration_tests.rs`, `sidecar.ts`, `notes.ts`, `notes.test.ts`, `controller.test.tsx`, `write-queue.ts`, `sidecar-list.ts`, `parmap.ts`, `use-reading.ts`).
- **Failed → đã sửa:** rủi ro "bản soát ra tiếng Anh" ở phase 2 là sai; `review.py:255` cố ý giữ nguyên văn tài liệu tham khảo. Đã đổi thành yêu cầu hiện lý do trong hộp thoại phase 9.
- **Failed còn lại:** 0.

**Câu hỏi và quyết định**
1. Danh sách "Cần kiểm tra": chỉ dùng dữ liệu đang có (chỗ sửa tay bị từ chối, chỗ lượt soát bị chốt chặn từ chối). Áp vào phase 7.
2. Tên bài tiếng Việt: lõi ghi `title`, `title_vi` vào `result.json`. Áp vào phase 2, 3, 5.
3. Thư mục `design/`: commit vào repo ở commit đầu của nhánh. Áp vào phase 1.

**Rà soát toàn plan**
- Phụ thuộc khớp giữa frontmatter các phase và mục Phụ thuộc.
- Tổng effort các phase là 102h, khớp frontmatter.
- Không phase nào còn nhắc `export_notes.rs` vẽ màu; không còn hằng số ước tính trong yêu cầu nào.
- Kết luận: sẵn sàng làm.


### Session 2 (2026-11-24): quyết định sau phản biện

8 câu hỏi, 8 quyết định (ghi ở mục "Đã chốt với anh", ngày 2026-11-24). Áp vào: phase 2 (sổ lần chạy, dịch tiếp), 3 (ước tính, kéo thả, hàng đợi), 4 (kéo thả), 8 (đóng thẻ, ô màu, bấm đoạn), 10 (một cửa dịch, Cài đặt áp khi Lưu), 12 (ước tính thô).

## Red Team Review

### Session — 2026-11-24

Sáu agent độc lập, mỗi agent đọc code thật: bốn góc phản biện (Assumption Destroyer, Failure Mode Analyst, Security Adversary, Scope & Complexity Critic), một agent so 85 thao tác của prototype với plan, một agent kiểm 10 giả định kỹ thuật. Báo cáo gốc trong `reports/`: `red-team-assumption-destroyer.md`, `red-team-failure-mode.md`, `red-team-security.md`, `red-team-scope-contracts.md`, `coverage-prototype-to-plan.md`, `assumption-verification.md`.

**Phát hiện:** 40 từ phản biện (sau gộp trùng còn 24), 40 chỗ hở so với prototype, 10 giả định kiểm thực tế. Các phát hiện nặng nhất được kiểm lại trực tiếp trong code (`recents.rs:109-112`, `controller.ts:118-127,325`, `pipeline.py:306-314,330-336`, `review.py:227-232`, `overlay.ts:133`, `estimate.ts:6-17`).

| # | Phát hiện | Mức | Xử lý | Áp vào |
|---|---|---|---|---|
| 1 | Thống kê đọc các trường của lần chạy cuối trong `result.json`, bị ghi đè khi dựng lại hoặc dịch thêm; lần lỗi mất tiền | Critical | Chấp nhận: sổ `runs.jsonl` | 2, 3, 5, 7, 11 |
| 2 | `last_page` bị `upsert` xóa mỗi lần mở bài; đổi kiểu làm thư viện trống | Critical | Chấp nhận: `set_last_page`, `upsert` giữ trường, `serde(default)`, debounce | 3, 6 |
| 3 | Hàm đọc chi phí gắn vào `Progress` trước khi có `LLM`; dịch thêm phát sự kiện sau `_run` | High | Chấp nhận: setter theo lần chạy, chốt tổng | 2 |
| 4 | Thời gian còn lại tính từ phần trăm của từng bước | High | Chấp nhận: tính theo từng bước từ `timing` | 3, 5 |
| 5 | Plan bỏ quên `translate/estimate.ts`, tạo bộ ước tính thứ hai | High | Chấp nhận: `estimate.ts` là nguồn duy nhất | 3, 9, 10, 12 |
| 6 | `review.jsonl` chỉ ghi nối, năm chỗ ghi, không mã lần chạy | High | Chấp nhận: `run_id`, `run_ids`, đủ năm chỗ | 2, 3, 9 |
| 7 | `changed / reviewed` chia hai đơn vị khác nhau | High | Chấp nhận: `reviewed_items`, `changed_items` | 2, 7, 11 |
| 8 | "Thử lại chạy tiếp từ chỗ dừng" sai; job không giữ lựa chọn | High | Chấp nhận: lõi giữ phần dở, job chụp lựa chọn, `retry` | 2, 3, 5 |
| 9 | Thiếu `paragraphs.json` do lỗi lúc chạy bị coi là bản cũ | High | Chấp nhận: trạng thái hợp lệ, báo lý do | 3, 6 |
| 10 | Xóa `ui/` làm hỏng import của test logic, mất ca test | High | Chấp nhận: chuyển logic trước, `test-map.md` | 3, 4, 7, 8, 9, 13 |
| 11 | Component nổi mới thiếu lớp `pt-ui` | High | Chấp nhận | 1, 4, 6, 8 |
| 12 | "Tạo từ file mẫu" làm key bị ghi vào `.env.example` trong git | High | Chấp nhận: sao chép ra chỗ khác, quyền `0600` | 3, 12 |
| 13 | Mở file mẫu bằng opener buộc nới capability | High | Chấp nhận: lệnh Rust cố định, bỏ quyền thừa | 1, 3, 12 |
| 14 | Dịch thử ở Màn chào không có số tiền | High | Chấp nhận: hệ số BERT ghi "ước tính thô", tên model, báo khi không biết giá | 3, 10, 12 |
| 15 | Kéo thả, Thử lại, Dịch lại đi vòng qua hộp thoại có ước tính | High | Chấp nhận một phần: mọi đường qua hộp thoại, trừ Thử lại (đã đồng ý, không trả tiền lại) | 4, 5, 6, 10 |
| 16 | `set_last_page` chưa đặc tả có thể mở rộng thư mục được phép ghi | High | Chấp nhận: chữ ký cố định, `recent_dirs` qua `trusted` | 3 |
| 17 | Closure Hoàn tác sống lâu hơn store của tài liệu | High | Chấp nhận: toast có phạm vi, trả `boolean`, khóa khi dựng lại | 3, 6, 9 |
| 18 | Lệnh đọc mới không bắt dùng hàng rào sẵn có | Medium | Chấp nhận | 3 |
| 19 | `result.json` cài sẵn ảnh hưởng ước tính, tên bài, khóa `ChartConfig` | Medium | Chấp nhận một phần: làm sạch tên, khóa chỉ số; ước tính vẫn đọc mọi bài trong Thư viện | 3, 11 |
| 20 | "Kiểm tra kết nối" không kết nối; lỗi từ Rust không được che | Medium | Chấp nhận: lệnh `pdf-translate check` ở lõi | 2, 3, 12 |
| 21 | Gói kéo theo (`next-themes`, `recharts` ghim), tiêu chí `npm outdated` | Medium | Chấp nhận: gỡ `next-themes`, ghim bản, `audit` thay `outdated` | 1, 13 |
| 22 | Dựng bìa mọi PDF có thể treo màn đầu tiên | Medium | Chấp nhận: giới hạn cỡ, ảnh, hạn giờ, nhớ lỗi | 5, 7 |
| 23 | `notes.json` v2 bị chặn bởi kiểm phiên bản dùng chung | Medium | Chấp nhận: hằng phiên bản riêng | 3 |
| 24 | `theme` cần bản settings thứ hai; phím một chữ chạy khi đang gõ; mục lục tự tạo đổi `Chapter.id`; `sidebar`, `hover-card`, file nhỏ thừa | Medium | Chấp nhận | 1, 4, 6 |
| — | Trần chi phí `--max-cost-usd` cho lõi | Medium | Không làm: ngoài yêu cầu; bước dịch thử có số ước tính và cần bấm xác nhận | — |
| — | `title_vi` từ dòng chữ lớn nhất trang 1 | — | Thay bằng đoạn `layout_label: "title"` (kiểm trên BERT và Attention) | 2 |

**Chỗ hở so với prototype:** 40 mục trong `coverage-prototype-to-plan.md` đã được đưa vào yêu cầu của các phase 4–12. Năm mục cần quyết định đã hỏi anh ở Session 2.

**Rà soát toàn plan sau khi sửa**
- Phụ thuộc trong frontmatter khớp mục Phụ thuộc.
- Tổng effort 134h khớp frontmatter (tăng từ 102h, chủ yếu ở phase 2, 3, 4).
- Không phase nào còn nhắc tạo bộ ước tính mới ngoài `estimate.ts`, còn đọc `samples/` trong test, còn cài `sidebar` hay `hover-card`, còn mở `.env.example` bằng opener.
- Mỗi file trong `app/src/ui/` có phase xóa hoặc chuyển: Toolbar, Notices, ProgressBar, LogPanel, shortcuts, use-reader, Panes, safe-markdown (4); Library, run-cost (3, 5); Sidebar, NotesTab, ChatTab (7); SelectionToolbar, ClickToolbar, NoteComposer, ExplainCard, floating, use-reading (8); EditParagraph, ChangesBar, token-editor (9); TranslateOptions, SettingsDialog, use-book-plan (10).
- Kết luận: sẵn sàng làm.
