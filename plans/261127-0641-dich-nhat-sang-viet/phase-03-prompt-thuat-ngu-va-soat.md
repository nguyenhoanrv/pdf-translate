---
phase: 3
title: "Prompt, thuật ngữ và soát cho nguồn Nhật"
status: in-progress
priority: P1
effort: "2.5d"
dependencies: [2]
---

# Phase 3: Prompt, thuật ngữ và soát cho nguồn Nhật

## Goal

Mọi lời gọi LLM (dịch, rút và soát thuật ngữ, soát bản dịch, trang ảnh, trang mục lục, Giải thích, chat) dùng luật đúng cho nguồn Nhật; có bảng thuật ngữ ngành Nhật→Việt được áp thật; các luật đoán và chốt chặn đang dựa trên tiếng Anh (khoảng trắng, `\b`, tỉ lệ độ dài) hoạt động đúng với chữ Nhật.

## Files to Create / Modify

- Create: `src/pdf_translate/prompts/system-vi.ja.txt` (chỉ tách prompt này; `image-page-vi.txt` không có luật tiếng Anh nên dùng chung)
- Create: `src/pdf_translate/data/ai-vi.ja.csv` (header `source,target,tgt_lng`, như `ai-vi.csv:1`)
- Create: `tests/japanese-text-check.py`
- Create: `tests/fixtures/ja/` (chuỗi trích từ mẫu: mục tham khảo, đoạn thân bài, dòng 目次; mỗi file JSON có trường `source` và `license` ghi nguồn CC BY / PDL1.0)
- Modify: `src/pdf_translate/glossary.py` (thêm `core_table(source_lang)`; prompt 29-85; `raw_page_texts`/`flatten` 89-108; `trim_references` 109-130; `chunks_of` 133-146; `CHARS_PER_TOKEN` 25; `reference_block` 203-206; `load_core` 168-170)
- Modify: `src/pdf_translate/cli.py:137`, `src/pdf_translate/pipeline.py` (421, 455, 514, 637), `tests/imagepage-translate-check.py:74` (dùng `core_table`)
- Modify: `src/pdf_translate/review.py` (prompt 17-60; `acceptable` 110-113; `YEAR_RE`/`BODY_RE`/`VENUE_RE` 72-75; `is_reference_entry` 78-84; `override_problem` 128-130; proxy `handle` 427-437, `_handle_single` 377, `_handle_batch` 389, `ProxyState.__init__` 200)
- Modify: `src/pdf_translate/edits.py` (`pending_keys` 136-138), `src/pdf_translate/memory.py` (`drop_matching`/`count_matching` 61-75)
- Modify: `src/pdf_translate/assist.py` (58, 113-114, 132-145)
- Modify: `src/pdf_translate/prompts/chat-vi.txt`, `explain-vi.txt` (biến `{source_name}` thay cho "tiếng Anh")
- Modify: `src/pdf_translate/imagepage/translate.py` (`relevant_terms` 103-109, prompt 114-121)
- Modify: `src/pdf_translate/parmap.py` (`read_il_paragraphs` 135-145, `title_of` 241-255)
- Modify: `app/src/state/edits.ts:33-35` và `app/scripts/gen-override-guard-cases.py` (chữ số toàn chiều rộng)

## Tasks & Steps

- [x] Luật dịch cho nguồn Nhật (viết một lần trong `system-vi.ja.txt`, các prompt Python dùng cùng câu chữ):
  - tên người, địa danh: romaji có trong tài liệu; không có thì Hepburn, lần đầu kèm chữ gốc trong ngoặc;
  - tên công ty, sản phẩm: dạng Latin chính thức (富士通 → Fujitsu), không có thì romaji;
  - thuật ngữ katakana và kanji: thuật ngữ Việt thông dụng (データベース → cơ sở dữ liệu, 機械学習 → học máy), lần đầu kèm gốc tiếng Anh trong ngoặc nếu có; từ viết tắt giữ nguyên;
  - mục tham khảo: giữ nguyên văn (cả phần tiếng Nhật); tiêu đề, chú thích hình và bảng: dịch;
  - văn phong である/です・ます: văn kỹ thuật Việt trung tính.
- [x] <!-- Red team: tách prompt trùng lặp -->Chọn prompt bằng `resource_path("prompts", "system-vi.ja.txt")` khi `ja` (cùng kiểu hậu tố với `ai-vi.ja.csv`), qua một dict `{"en": "system-vi.txt", "ja": "system-vi.ja.txt"}`, giá trị lạ thì lỗi. Chỗ đọc: `pipeline.py:455`, `pipeline.py:514` (trang mục lục), `imagepage/translate.py:114`. `chat-vi.txt`, `explain-vi.txt` thay "tiếng Anh" bằng `{source_name}` ("tiếng Anh" hoặc "tiếng Nhật"); câu chống chèn lệnh (`explain-vi.txt:10`, `chat-vi.txt:8`) giữ nguyên. Prompt trong Python (`glossary.py`, `review.py`) thành mẫu có tên ngôn ngữ nguồn và khối luật theo ngôn ngữ; bản `en` ra đúng chuỗi như hiện nay.
- [x] <!-- Red team: giao thức trợ lý -->`assist.py` lấy `source_lang` từ `out_dir/result.json` (đã đọc ở dòng 58; thiếu khóa = `en`), không đổi giao thức với app; câu "bản gốc tiếng Anh" (113-114) theo ngôn ngữ.
- [ ] <!-- Red team: sai header CSV, đường bảng ngành ở ba chỗ -->Bảng ngành: <!-- Chưa xong: `ai-vi.ja.csv` (62 dòng) do phiên làm việc viết, người dùng chưa duyệt từng dòng; không commit khi chưa duyệt. -->
  - dựng `ai-vi.ja.csv` bằng một lệnh LLM một lần (ghi lệnh và chi phí vào báo cáo phase): mỗi dòng của `ai-vi.csv` (56 dòng) cho thuật ngữ Nhật chuẩn, giữ cột Việt; header `source,target,tgt_lng`; loại ô có xuống dòng, `|`, `#` hoặc dài quá 60 ký tự;
  - người dùng duyệt đủ 56 dòng trước khi commit;
  - `core_table(source_lang)` trong `glossary.py`, dùng ở `cli.py:137`, `pipeline.py:421`, `pipeline.py:637`, `tests/imagepage-translate-check.py:74`.
- [x] <!-- Red team: rút thuật ngữ còn dấu cách, luật câu không khớp mẫu -->`glossary.py`:
  - `strip_cjk_spaces` trong `raw_page_texts`/`flatten` trước khi cắt tham khảo, tách đoạn, đếm và tra bảng ngành (không cần cổng ngôn ngữ: chữ Anh không có khoảng trắng giữa hai chữ CJK);
  - `chunks_of` tách câu theo `[。．！？]` và `[.!?]\s+`; `CHARS_PER_TOKEN` của `ja` là 1;
  - `trim_references` nhận thêm 参考文献, 引用文献, 文献 (sau khi bỏ dấu cách, nên "文 献" khớp), 付録, 付録A;
  - prompt rút thuật ngữ: ví dụ và luật loại trừ bằng tiếng Nhật (không lấy 本研究, 提案手法, tiêu đề bảng);
  - không thêm nhánh cho `singular`, `is_proper_like` (đã đúng với chữ Nhật).
- [x] <!-- Red team: \b không khớp chữ Nhật; luật tham khảo làm thân bài không được dịch -->`review.py`, nhận mục tham khảo tiếng Nhật:
  - năm: `(?<!\d)(?:19|20)\d\d(?!\d)` (khớp "2023年");
  - từ thân bài Nhật trong `JA_BODY_RE` riêng, khớp chuỗi con, không `\b` (本研究, 我々, である, します, 提案);
  - đoạn Nhật chỉ là mục tham khảo khi nằm sau tiêu đề 参考文献/文献/引用文献 trong cùng tài liệu, hoặc có ít nhất hai tín hiệu mạnh (danh sách tác giả, `巻`/`号`/`pp.`/`Vol.`, tên hội nghị Latin); 「」 không phải tín hiệu;
  - kiểm trên mọi đoạn thân bài của bốn mẫu: dương tính giả bằng 0.
- [x] <!-- Red team: ngưỡng tỉ lệ độ dài -->`acceptable()`: ngưỡng theo ngôn ngữ nguồn, lấy từ phân vị đo ở spike (ví dụ `ja`: 1,0–6,0 so với nguồn); đường `en` giữ 0,5–1,7. <!-- Theo quyết định ở Gate phase 1: so bản sửa với bản nháp (0,5–1,7) và cận dưới 0,5 so với nguồn, không dùng 1,0–6,0. -->
- [x] <!-- Red team: quy tắc chuẩn hóa trong proxy -->Proxy:
  - chỉ sửa message gửi LLM: giá trị `input` trong mảng JSON (dùng `split_batch`/`_with_batch_items`) và phần đoạn nguồn sau `SINGLE_MARKER`, bằng `strip_cjk_spaces`; `request_text` gốc vẫn dùng cho `lookup`, `remember`, `review_single`/`review_batch` và mọi `source_key` trong `review.jsonl`;
  - chèn thuật ngữ thiếu chỉ khi spike đã ghi được định dạng mục glossary; thuật ngữ lấy từ `glossary.csv` của lần chạy, bỏ `|`, xuống dòng, `#`, cắt 60 ký tự; khi request không có mục glossary thì tạo theo đúng định dạng spike ghi; `ProxyState` nhận `glossary_terms` mặc định rỗng (chỉ `pipeline.py:757` truyền; `cli.py:153` và các test giữ mặc định);
  - test: trên một request mẫu tiếng Nhật, khóa trong `review.jsonl` bằng khóa trong `paragraphs.json`.
- [x] <!-- Red team: sửa thuật ngữ không bắt được đoạn vắt dòng -->`edits.pending_keys` (136-138) và `memory.drop_matching`/`count_matching` (61-75) so khớp sau `strip_cjk_spaces` ở cả hai phía.
- [x] `parmap.py`: `strip_cjk_spaces` trên `src_text` và `join_cjk` trong `title_of`, không cần cổng ngôn ngữ; `source_key` vẫn tính trên `input` gốc (145). Lần dịch đầu và lần dựng lại dùng cùng hàm nên `paragraph_id` giữ ổn định.
- [x] <!-- Red team: trang ảnh không khớp thuật ngữ Nhật -->`imagepage/translate.py` `relevant_terms`: thuật ngữ có chữ CJK khớp chuỗi con (như `tocpage/translate.py:36-38`), thuật ngữ Latin giữ ranh giới từ.
- [x] Chữ số toàn chiều rộng (người dùng chọn làm): `override_problem` (`review.py:128-130`) so chữ số sau NFKC, để 「４章」 → "Chương 4" được nhận; bản TypeScript `app/src/state/edits.ts:33-35` làm giống hệt; sinh lại fixture bằng `app/scripts/gen-override-guard-cases.py`.

## Verification

- `uv run python tests/japanese-text-check.py`:
  - chọn prompt; prompt `en` trùng chuỗi cũ; `system-vi.ja.txt`, `chat-vi.txt`, `explain-vi.txt` sau khi thay biến còn câu chống chèn lệnh;
  - `load_core(core_table("ja"))` có ít nhất 56 khóa;
  - `flatten` trên trang 1–2 của jxiv-932 không còn dấu cách giữa hai chữ CJK; `chunks_of` tách được câu kết bằng "．"; `trim_references` cắt ở "文 献" của jxiv-932 và jxiv-936, ở 参考文献 của jxiv-1746;
  - `is_reference_entry` đúng trên mục tham khảo thật và sai trên mọi đoạn thân bài trong `tests/fixtures/ja/`;
  - `acceptable` nhận các cặp Nhật→Việt thật đo ở spike;
  - `relevant_terms` khớp 機械学習 trong 機械学習の手法;
  - proxy giữ khóa `review.jsonl` bằng khóa `paragraphs.json`; thuật ngữ chèn đã làm sạch.
- `tests/glossary-trim-check.py`, `tests/review-log-title-check.py`, `tests/parmap-check.py`, `tests/imagepage-translate-check.py`, `tests/toc-page-check.py`, `tests/rebuild-check.py` vẫn qua.
- `cd app && npm test -- edits` qua sau khi sinh lại fixture.

## Risk Assessment

- Bảng ngành dựng bằng LLM có thuật ngữ Nhật không chuẩn: người dùng duyệt đủ 56 dòng.
- Spike không ghi được định dạng mục glossary: bỏ bước chèn thuật ngữ, chỉ chuẩn hóa nguồn; ghi vào báo cáo phase 7 tỉ lệ thuật ngữ bị bỏ sót.
- Luật tham khảo bỏ sót kiểu trích dẫn khác: tín hiệu là mục tham khảo bị dịch trong lần chạy thật ở phase 7; thêm mẫu và ca kiểm.
