---
title: "Dịch Nhật sang Việt"
description: "Thêm tiếng Nhật làm ngôn ngữ nguồn: lõi tự nhận ngôn ngữ, dịch PDF kỹ thuật chữ ngang tiếng Nhật ra tiếng Việt giữ bố cục, và mọi tính năng đọc của app chạy với bản gốc tiếng Nhật."
status: completed
priority: P1
effort: 12d
branch: main
tags: [feature, backend, frontend]
blockedBy: []
blocks: []
created: 2026-11-27
---

# Dịch Nhật sang Việt

## Overview

Bản chốt (kết quả, ràng buộc, ngoài phạm vi, tiêu chí nghiệm thu) nằm ở `plans/reports/brainstorm-261127-1337-dich-nhat-sang-viet.md`. Người dùng chọn: tài liệu kỹ thuật chữ ngang; tên riêng viết romaji; lõi tự nhận ngôn ngữ, app cho sửa tay; dùng PDF tiếng Nhật giấy phép mở làm mẫu. Cách làm: một đường dịch có tham số ngôn ngữ nguồn (`en`, `ja`), không dịch bắc cầu qua tiếng Anh.

Sự thật đã kiểm khi lập plan (chi tiết ở `research/`):

- BabelDOC 0.7.1 gần như bỏ qua `--lang-in`; mọi bước dựng lại chỉ nhìn `lang_out`, nên Nhật→Việt chạy như Anh→Việt. Hai lỗi đã biết: chèn dấu cách ở mỗi chỗ xuống dòng kể cả giữa chữ CJK (làm thuật ngữ vắt dòng không vào prompt), và bỏ qua đoạn dưới 5 ký tự (`--min-text-length`). Lõi Rust không vá được lúc chạy; proxy soát của repo (`review.py`, `ProxyState`) thấy mọi request nên chuẩn hóa ở đó.
- Font đã cắt (`GoNotoKurrent` + `SourceHanSansCN-Regular`) phủ đủ kana và kanji JIS X 0208; chỉ thiếu dáng chữ Nhật (`SourceHanSansJP-Regular` và `-Bold`, khoảng 11,3 MB, nếu cần).
- Nhiều chỗ của repo ngầm dựa vào tiếng Anh ngoài các chỗ đã biết (red team): ngưỡng tỉ lệ độ dài của lượt soát (`review.py:110-113`), `\b` trong regex không khớp giữa chữ Nhật, `flatten` của lượt 0 chèn dấu cách khi xuống dòng, bộ nhớ dịch và cache trang ảnh không mang ngôn ngữ, lớp chữ ẩn của trang ảnh vẽ bằng font không có chữ Nhật.
- Model PP-OCRv6 small đang dùng đọc được tiếng Nhật; repo tự lọc bỏ ở `rapid_engine.py:109,120` và cứng `eng` ở `ocr.py:62`, `ocr_rapid.py:121,155`. RapidOCR trả mỗi ký tự một khung khi dòng có kanji, nên phải gom lại theo hệ chữ.
- Nhận diện Anh/Nhật bằng tỉ lệ kana không cần thư viện (đúng trên cả bốn mẫu với chữ PyMuPDF); hộp thoại của app tính cùng luật từ chữ pdf.js đã đọc, lõi nhận lại lúc chạy. Tên romaji để prompt lo (không cần pykakasi).
- pdf.js 6.5 cần `cMapUrl` để lớp chữ tiếng Nhật đúng; CSP ở `tauri.conf.json:23` thiếu `'self'` trong `connect-src`.
- Chưa có mã backend đồng bộ (Cloudflare) trong repo, nên plan không có phần đồng bộ; khi viết backend, `source_lang` là cột mặc định `'en'`.

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Spike BabelDOC với nguồn tiếng Nhật](./phase-01-spike-babeldoc-tieng-nhat.md) | Completed (Gate duyệt, font C) |
| 2 | [Ngôn ngữ nguồn trong lõi](./phase-02-ngon-ngu-nguon-trong-loi.md) | Completed |
| 3 | [Prompt, thuật ngữ và soát cho nguồn Nhật](./phase-03-prompt-thuat-ngu-va-soat.md) | Completed (người dùng duyệt bảng ngành) |
| 4 | [OCR, trang ảnh và trang mục lục tiếng Nhật](./phase-04-ocr-trang-anh-va-muc-luc.md) | Completed (lỗi dựng lại scan đã sửa, xem báo cáo kiểm) |
| 5 | [Font và đóng gói](./phase-05-font-va-dong-goi.md) | Completed (CI macOS và Windows xanh; chưa mở trên máy Windows thật) |
| 6 | [App: nhận ngôn ngữ, đọc và trợ lý](./phase-06-app-tieng-nhat.md) | Completed (kiểm trong trình duyệt; bản build Tauri chưa chạy, người dùng chấp nhận) |
| 7 | [Kiểm bằng model thật](./phase-07-kiem-bang-model-that.md) | Completed |

**Thứ tự:** phase 1 là cổng do người dùng duyệt; trượt thì dừng plan. Phase 2 cần phase 1. Phase 3 và 4 cần phase 2 (cả hai dùng `cjk.py` do phase 2 tạo); không sửa chung file nhưng người dùng chọn làm tuần tự trong một phiên. Phase 5 chỉ cần phase 1. Phase 6 cần hợp đồng CLI và file ca kiểm nhận diện của phase 2, và `result.json` có `source_lang`. Phase 7 cuối cùng.

## Dependencies

- Không phụ thuộc plan khác. Không import nội bộ BabelDOC; không vá lõi Rust.
- Thêm một gói dev cho app: `vite-plugin-static-copy`.

## Success Criteria

Chín tiêu chí nghiệm thu của `plans/reports/brainstorm-261127-1337-dich-nhat-sang-viet.md`; phase 7 đo các tiêu chí cần model thật, trong trần 1 USD. Đường tiếng Anh không đổi hành vi: mọi test hiện có qua và một lần dịch tiếng Anh thật cho kết quả như trước.

## Không làm

Chữ dọc, manga, furigana; nguồn Trung, Hàn hay ngôn ngữ khác; đích khác tiếng Việt; giao diện app tiếng Nhật; dịch theo từng đoạn khi PDF trộn hai ngôn ngữ; phần đồng bộ (chưa có backend); cài đặt ngôn ngữ mặc định trong Cài đặt.

## Validation Log

### Session 1 — 2026-11-27

Kiểm khi lập plan: mọi số dòng trong phase lấy từ `research/scout-01-source-lang-touchpoints.md` và hai báo cáo nghiên cứu; bốn PDF mẫu đã có trong `samples/ja/` (không bị commit). Không có khẳng định nào còn đánh dấu chưa kiểm, trừ những điều phase 1 đo (bố cục BabelDOC với trang tiếng Nhật, hiệu quả chuẩn hóa trong proxy, lựa chọn font).

Bốn câu hỏi, cả bốn khớp với plan, không phải sửa phase:

1. Bảng ngành Nhật→Việt: LLM dựng từ `ai-vi.csv`, người dùng duyệt mẫu trước khi commit (phase 3). <!-- Updated: Red team 2026-11-27 - duyệt đủ 56 dòng vì bảng chỉ có 56 dòng -->
2. Thuật ngữ Nhật dịch sang tiếng Việt, lần đầu kèm gốc tiếng Anh trong ngoặc (phase 3, luật prompt).
3. Mục tham khảo tiếng Nhật giữ nguyên văn (phase 3, luật prompt và `review.py`).
4. Triển khai tuần tự trong một phiên; phase 3 và 4 không chạy song song.

Rà toàn plan: bảy file phase có frontmatter và liên kết đúng; phụ thuộc giữa phase khớp mục Thứ tự; hàm nối chữ CJK chỉ do phase 2 tạo; `ak plan validate` báo hợp lệ.

## Red Team Review

### Session — 2026-11-27
**Findings:** 27 sau khi gộp khoảng 40 phát hiện của 4 người duyệt (27 accepted, 0 rejected)
**Severity breakdown:** 0 Critical, 15 High, 12 Medium

Người dùng chọn "Áp cả 27". Chi tiết từng phát hiện và bằng chứng: `reports/red-team-findings-draft.md`. Đã kiểm đúng: tham số sau `--` thắng `--lang-in en` cứng, `--min-text-length` có thật, luật kana chạy được trên chữ PyMuPDF của bốn mẫu, Vision có `ja-JP`.

| # | Finding | Severity | Disposition | Applied To |
|---|---------|----------|-------------|------------|
| 1 | Sai header CSV bảng ngành; duyệt đủ 56 dòng | High | Accept | Phase 3 |
| 2 | Đường bảng ngành mặc định cứng ở ba chỗ | High | Accept | Phase 3 |
| 3 | Append/rebuild với `auto` dò lại ngôn ngữ | High | Accept | Phase 2, 6, 7 |
| 4 | `--ocr-lang` mặc định `eng`, trùng `source_lang` | High | Accept | Phase 2 |
| 5 | Giải ngôn ngữ cho scan quá muộn | High | Accept | Phase 2, 4 |
| 6 | Lượt 0 vẫn chèn dấu cách khi xuống dòng | High | Accept | Phase 3 |
| 7 | Luật câu và tiêu đề không khớp mẫu ("．", "文 献") | High | Accept | Phase 3 |
| 8 | `\b`/`(?<!\w)` không khớp chữ Nhật | High | Accept | Phase 3 |
| 9 | Luật tham khảo làm thân bài không được dịch | High | Accept | Phase 3 |
| 10 | Ngưỡng tỉ lệ độ dài loại mọi sửa của lượt soát | High | Accept | Phase 1, 3, 7 |
| 11 | Bộ nhớ dịch và cache trang ảnh không mang ngôn ngữ | High | Accept | Phase 2, 7 |
| 12 | Quy tắc chuẩn hóa và chèn glossary trong proxy | High | Accept | Phase 1, 3, 7 |
| 13 | Lệnh nhận ngôn ngữ của app (người dùng chọn tính từ chữ pdf.js) | High | Accept | Phase 2, 6 |
| 14 | `runs.jsonl` có `source_lang` nhưng app không đọc | High | Accept | Phase 6 |
| 15 | Giao thức trợ lý trùng `result.json`; giữ câu chống chèn lệnh | High | Accept | Phase 3, 6 |
| 16 | Font Nhật không áp cho chữ đậm | Medium | Accept | Phase 1, 5 |
| 17 | Spike đo qua `dump_path` mà pipeline không có | Medium | Accept | Phase 1 |
| 18 | Mẫu không checksum, CI không có `samples/` | Medium | Accept | Phase 1, 3, 4 |
| 19 | Một định nghĩa chữ CJK bằng `regex` | Medium | Accept | Phase 2 |
| 20 | Chỉ tách `system-vi.txt`; danh sách chỗ đọc prompt | Medium | Accept | Phase 3 |
| 21 | Bỏ nhánh không cần và cổng `ja` thừa | Medium | Accept | Phase 3 |
| 22 | Không thêm `RecentEntry.source_lang` | Medium | Accept | Phase 6 |
| 23 | Lớp chữ ẩn trang ảnh không có font Nhật | High | Accept | Phase 4 |
| 24 | Số đo nghiệm thu đo nhầm (chấm dẫn, 目次 4–6, chữ trong ngoặc) | Medium | Accept | Phase 1, 4, 7 |
| 25 | Mẫu scan chỉ chạy một trong hai đường | Medium | Accept | Phase 7 |
| 26 | Ước tính theo token là đoán; dùng số đo spike | Medium | Accept | Phase 1, 6 |
| 27 | `ProxyState` chưa có trường glossary | Medium | Accept | Phase 3 |

Hai câu mở đã được người dùng trả lời: hộp thoại tính ngôn ngữ từ chữ pdf.js (không thêm lệnh `detect-lang`); chữ số toàn chiều rộng được chuẩn hóa NFKC trong chốt chặn chỗ sửa (phase 3).

### Whole-Plan Consistency Sweep
- Files reread: plan.md, phase-01 … phase-07.
- Decision deltas checked: 9 (bỏ lệnh `detect-lang`; bỏ `TranslateOptions.ocr_lang`; không đổi giao thức trợ lý; không thêm `RecentEntry.source_lang`; một prompt `system-vi.ja.txt` thay thư mục `prompts/ja/`; bỏ script `eval/build-ja-core-glossary.py`; 目次 trang 4–6; font Nhật gồm cả Bold; fixture `tests/fixtures/ja/`).
- Reconciled stale references: plan.md (font, nhận diện, thứ tự phase 6, câu duyệt 30 dòng); phase 4 (fixture do phase 4 tự tạo).
- Unresolved contradictions: 0.
