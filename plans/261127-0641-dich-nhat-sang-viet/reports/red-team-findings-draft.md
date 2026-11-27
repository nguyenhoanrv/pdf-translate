# Red team (nháp, chưa phân xử) — 2026-11-27

Đã có kết quả đủ 4 người duyệt (Phạm vi, Bảo mật, Tình huống hỏng, Giả định sai). Đã kiểm đúng: tham số sau `--` thắng `--lang-in en` (`pipeline.py:466`, argparse), `--min-text-length` có thật, luật kana chạy được trên chữ PyMuPDF của cả bốn mẫu, Vision có `ja-JP`. Danh sách dưới đã gộp trùng, chưa hỏi người dùng, chưa áp vào phase.

## High

1. **Sai header CSV bảng ngành** (Phase 3): thật là `source,target,tgt_lng` (`data/ai-vi.csv:1`, `glossary.py:168-170`); viết `src,tgt` thì `load_core` trả `{}` mà không báo. Thêm test `load_core(ai-vi.ja.csv)` khác rỗng; duyệt cả 56 dòng (bảng chỉ có 56 dòng); chặn ô có xuống dòng, `|`, dài quá 60 ký tự.
2. **Đường bảng ngành mặc định cứng ở ba chỗ** (Phase 3): `cli.py:137`, `pipeline.py:421`, `pipeline.py:637` (+ `tests/imagepage-translate-check.py:74`). Một hàm `core_table(source_lang)` dùng ở cả ba.
3. **`--append` với `auto` dò lại ngôn ngữ trên trang mới** (Phase 2, 6): trang 20–25 của jxiv-1746 (tham khảo) ra `en`, `open_book` từ chối nhầm. Append và rebuild luôn kế thừa `source_lang` của bản cũ, chỉ lỗi khi cờ truyền rõ mâu thuẫn; Rust không gửi `--source-lang` khi append/rebuild; ghi `source_lang` trong `_commit` từ `book.old`, bỏ thay đổi `FIRST_RUN_KEYS`.
4. **`--ocr-lang` mặc định `"eng"`** (Phase 2): không phân biệt được "không truyền" (`cli.py:222`, `pipeline.py:38`). Bỏ `TranslateOptions.ocr_lang`, suy mã OCR và Vision từ một bảng trong `source_lang.py`; `--ocr-lang` thành bí danh cũ hoặc bỏ (sửa `README.md:71`, `tests/ocr-rapid-check.py:110-111`).
5. **Nhận ngôn ngữ cho scan quá muộn** (Phase 2, 4): nhánh trang ảnh đọc trang bằng Vision `en-US` ở `pipeline.py:697` trước khi tới OCR ở 714; resume fingerprint ở 670. Giải `source_lang` trong `translate()` trước 670, truyền vào `read_lines`/`read_page` (tham số `languages` đã có, `vision.py:268`); lấy mẫu tới 200 chữ hoặc 10 trang; `None` trên scan thì báo rõ, không âm thầm dùng `en`.
6. **Rút thuật ngữ vẫn chèn dấu cách ở chỗ xuống dòng** (Phase 3): `glossary.py:101-104` (`flatten`); jxiv-932 trang 1 có 49, trang 2 có 71 chỗ. Chạy `strip_cjk_spaces` trong `page_texts`/`flatten` trước tách đoạn, đếm và tra bảng ngành.
7. **Luật câu và tiêu đề không khớp mẫu** (Phase 3): jxiv-932 có 0 "。", 75 "．"; hai bài Jxiv đặt tiêu đề tham khảo là "文 献". Tách câu theo `[。．！？]`; thêm 文献; test bằng chữ thật của mẫu.
8. **`\b`/`(?<!\w)` không bao giờ khớp trong chữ Nhật** (Phase 3): `YEAR_RE` không khớp `2023年`; `BODY_RE` với từ Nhật luôn rỗng (`review.py:73-75`); `relevant_terms` của trang ảnh không khớp thuật ngữ Nhật (`imagepage/translate.py:107`). Dùng lookaround chỉ loại chữ số; khớp chuỗi con cho CJK.
9. **Luật nhận mục tham khảo Nhật làm đoạn thân bài không được dịch** (Phase 3): 「」 và năm có khắp thân bài; `is_reference_entry` trả nguyên văn (`review.py:78-84, 296-301, 324-329`). Chỉ nhận dưới tiêu đề 参考文献/文献 hoặc cần ít nhất hai tín hiệu trích dẫn mạnh; không tính 「」; đo trên mọi đoạn thân bài của bốn mẫu, dương tính giả bằng 0.
10. **Ngưỡng tỉ lệ độ dài của soát loại mọi sửa với nguồn Nhật** (Phase 3, plan chưa nhắc): `review.py:111-113` chặn ngoài 0,5–1,7; Nhật→Việt thường 2–3 lần. Ngưỡng theo ngôn ngữ hoặc so với bản nháp; test bằng cặp thật.
11. **Bộ nhớ dịch và cache trang ảnh không mang ngôn ngữ** (Phase 2): dịch lại sau khi đổi `en`→`ja` có chỗ sửa thì `replay` trả bản cũ (`pipeline.py:725-735`, `memory.py:82-94`); `imagepage/translate.py:164-165` khóa không gồm prompt. Ghi `source_lang` trong `translations.json` và từ chối khi khác; thêm ngôn ngữ vào `PageTranslator._key`; truyền `source_lang` vào cả hai chỗ gọi `fingerprint()` (`glossary.py:419`, `pipeline.py:422`).
12. **Proxy chuẩn hóa và chèn glossary chưa có quy tắc** (Phase 1, 3): `review.py:430` gộp mọi message thành `request_text`, soát và khóa `review.jsonl` lấy từ đó (`review.py:285-313`); tab Báo cáo nối theo `source_key` (`report-tab.tsx:38-41`). Chỉ sửa giá trị `input` trong mảng JSON (dùng `split_batch`/`_with_batch_items`) và phần sau `SINGLE_MARKER`; giữ `request_text` gốc cho khóa và log; thuật ngữ chèn phải bỏ `|`, xuống dòng, `#`, giới hạn độ dài; quy định cách tạo mục glossary khi request không có; `edits.pending_keys` và `memory.drop_matching/count_matching` (`edits.py:136-138`, `memory.py:61-75`) so khớp sau `strip_cjk_spaces`.
13. **Lệnh `detect_source_lang` của app** (Phase 6): hộp thoại hàng loạt chạy song song mọi file (`batch-translate-dialog.tsx:69-75`) → hàng chục tiến trình lõi; thiếu `validate_pages`, giới hạn kích thước, `prepare_core_child`, timeout; `source_lang` chưa có danh sách cho phép trong `validate_options` (`translate.rs:223-235`). Phương án khác (cần người dùng chọn): tính tỉ lệ kana ngay trong `countPdfChars` của pdf.js (`pdf-chars.ts:21-30`), lõi `auto` vẫn quyết định lúc chạy.
14. **`runs.jsonl` có `source_lang` nhưng app không đọc** (Phase 6): `RunRecord` Rust (`sidecar_files.rs:703-729`) và TS (`sidecar.ts:145-166`) không có trường. Thêm `#[serde(default)]` và vào `learnable()` (`estimate.ts:81-82`).
15. **Giao thức trợ lý thêm `source_lang` từ webview** (Phase 3, 6): `assist.py` đã đọc `out_dir/result.json` (`assist.py:58`), nên tự lấy ngôn ngữ, giữ nguyên giao thức; prompt chọn bằng tra dict, lỗi khi giá trị lạ; test rằng prompt `ja/` còn câu chống chèn lệnh (`explain-vi.txt:10`, `chat-vi.txt:8`).

## Medium

16. Font: thêm `SourceHanSansJP-Regular` trước GoNoto không áp cho chữ đậm vì `GoNotoKurrent-Bold` khớp cờ đậm trước (`babeldoc_fonts.py:33-35, 50-53`); giữ thêm bản Bold (+5,6 MB) hoặc bỏ GoNoto-Bold khỏi fallback; test chữ đậm.
17. Spike đo request qua `dump_path` mà pipeline không truyền (`pipeline.py:757`, chỉ `cli.py:153`); spike tự dựng `ProxyState` với dump trong `spike/out/` (đã ignore).
18. Test phụ thuộc mẫu tải về không có checksum, CI không có `samples/` (`.gitignore:4`); ghi sha256, đưa chuỗi tham khảo và dòng 目次 trích ra vào fixture commit (CC BY, PDL1.0 cho phép kèm ghi nguồn), test thiếu file thì in "skip".
19. `cjk.py` nên là chỗ duy nhất định nghĩa chữ CJK bằng `regex` `\p{Script=Han|Hiragana|Katakana}` (đã là phụ thuộc); dải tự viết bỏ sót 々, 〆, Ext A, 﨑; `rapid_engine.py:109`, `tocpage/detect.py:33`, `source_lang.py` cùng dùng.
20. Prompt: chỉ tách `system-vi.txt` (`image-page-vi.txt` không có luật tiếng Anh); chọn bằng `resource_path("prompts", f"system-vi.{lang}.txt")` cho giống `ai-vi.ja.csv`; chat/explain dùng biến `{source_name}` thay vì chép file; danh sách chỗ đọc đúng là `pipeline.py:455, 514`, `assist.py:145`, `imagepage/translate.py:114`.
21. Nhánh không cần: `singular`, `is_proper_like`, nối gạch nối đã đúng với chữ Nhật; `strip_cjk_spaces` không cần cổng `ja` trong proxy và `parmap` (bỏ được việc truyền `source_lang` vào `ProxyState`, 9 chỗ gọi).
22. Không thêm `RecentEntry.source_lang`; ô bản gốc đọc từ `translation.result` (`store.ts:13`).

## Thêm từ người duyệt Giả định sai

23. **High: lớp chữ ẩn của trang ảnh vẽ bằng NotoSans-Regular, không có kana/kanji** (Phase 4): `imagepage/vision.py:285`, `pipeline.py:705-707`; chữ Nhật thành NUL, lượt 0 không thấy chữ Nhật. Dùng font CJK đã đóng gói (GoNotoKurrent/SourceHanSansCN) khi `ja`; test đọc lại trong `imagepage-vision-check.py`.
24. **Medium: số đo nghiệm thu đo nhầm thứ** (Phase 1, 4, 7): chấm dẫn chiếm 30,9% ký tự trang 4–6 của sách hướng dẫn nên ngưỡng OCR 95% trượt dù chữ Nhật đúng; 目次 kéo dài trang 4–6, không phải 4–5; luật "lần đầu kèm chữ gốc trong ngoặc" làm tăng đếm "còn chữ Nhật". Tính CER chỉ trên chữ CJK và chữ số ở trang thân 7–10; chấm mục lục theo mục và số trang; test 目次 trang 4–6; bỏ phần trong ngoặc khi đếm; định nghĩa "đoạn" là bản ghi `paragraphs.json`.
25. **Medium: mẫu scan chỉ chạy được một trong hai đường** (Phase 7): `pipeline.py:699-703` chọn đường OCR+BabelDOC hoặc trang ảnh theo số trang dày chữ; mục lục chỉ chạy khi không có trang ảnh (`pipeline.py:772`). Hai lần chạy: sách hướng dẫn cho đường BabelDOC và 目次; một mẫu trang thưa (slide) hoặc `--image-mode overlay` cho đường trang ảnh; ghi đường đã đi.
26. **Medium: ước tính tiếng Nhật theo token nguồn là đoán** (Phase 6): nguồn chỉ khoảng 7% token đã tính trong lần BERT; lấy chi phí mỗi trang và mỗi ký tự đo ở spike phase 1 làm mặc định; `IMAGE_PAGE_CHARS` cũng cần giá trị Nhật.
27. Thêm vào mục 15: `ProxyState` chưa có trường glossary nên chèn thuật ngữ cần trạng thái mới và mọi chỗ khởi tạo (`cli.py:153`, `pipeline.py:757`, các test); phase 1 phải ghi định dạng thật của mục glossary trong request trước khi quyết định chèn.

## Câu hỏi mở cho người dùng

- Nhận ngôn ngữ trong hộp thoại: lệnh lõi `detect-lang` riêng hay tính từ chữ pdf.js đã đọc (mục 13)?
- Chữ số toàn chiều rộng trong chỗ sửa trang ảnh/mục lục (「４章」 → "Chương 4" bị `override_problem` từ chối, `review.py:128-130`): có trong phạm vi không?
