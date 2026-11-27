---
phase: 2
title: "Ngôn ngữ nguồn trong lõi"
status: completed
priority: P1
effort: "2d"
dependencies: [1]
---

# Phase 2: Ngôn ngữ nguồn trong lõi

## Goal

Lõi nhận `--source-lang auto|en|ja`, giải ngôn ngữ một lần ở đầu lần dịch (kể cả bản scan), truyền đúng cho BabelDOC và OCR, ghi ngôn ngữ vào kết quả và mọi cache, và dựng lại hay dịch thêm phần sách luôn dùng ngôn ngữ của bản dịch đã có.

## Files to Create / Modify

- Create: `src/pdf_translate/cjk.py` (định nghĩa chữ CJK duy nhất; `strip_cjk_spaces`, `join_cjk`)
- Create: `src/pdf_translate/source_lang.py` (`SOURCE_LANGS`, bảng mã OCR/Vision, `detect`, `detect_pdf`, `resolve`)
- Create: `app/src/translate/fixtures/source-lang-cases.json` (ca kiểm dùng chung cho Python và TypeScript, phase 6 dùng lại)
- Create: `tests/source-lang-check.py`
- Modify: `src/pdf_translate/cli.py` (`--source-lang` ở `translate` 215-235 với `choices`; `--ocr-lang` 221-222 và `_ocr_lang` 94-97; lệnh `glossary` 128-138; lệnh `ocr --lang` 251)
- Modify: `src/pdf_translate/pipeline.py` (`TranslateOptions` 30-53: thêm `source_lang`, bỏ `ocr_lang`; `translate()` 175; `--lang-in` 449; `_rebuild` 337; `_resume_fingerprint` 632-640; `_translate` 670, 697, 713-714; `ProxyState` 757; memory 725-735)
- Modify: `src/pdf_translate/glossary.py` (`fingerprint` 273-279 và lời gọi thứ hai ở 419; `extract_glossary` nhận `source_lang`)
- Modify: `src/pdf_translate/memory.py` (`translations.json` ghi `source_lang`; `load` 82-94 từ chối khi khác)
- Modify: `src/pdf_translate/imagepage/translate.py` (`PageTranslator._key` 164-165 thêm ngôn ngữ)
- Modify: `src/pdf_translate/runs.py` (`record` 65-80 đọc `source_lang` từ `self.result`)
- Modify: `src/pdf_translate/book.py` (`open_book` 126-168, `run_append` 186-209, `_commit` 286-310, `rebuild_pages` 314-342)
- Modify: `rapid_engine.py:109` và `tocpage/detect.py:33` chuyển sang lớp chữ của `cjk.py` (chưa đổi hành vi)
- Modify: `README.md:71` (`--ocr-lang`), `tests/ocr-rapid-check.py:103-111`, `tests/progress-json-smoke.py`, `tests/append-check.py`, `tests/rebuild-check.py`, `tests/runs-ledger-check.py`

## Tasks & Steps

- [x] <!-- Red team: một định nghĩa chữ CJK -->`cjk.py`: lớp chữ bằng thư viện `regex` (đã là phụ thuộc, `pyproject.toml:19`): `\p{Script=Han}`, `\p{Script=Hiragana}`, `\p{Script=Katakana}`, cộng 々, 〆, ー và dấu câu toàn chiều rộng (`。．，、！？「」『』（）・`). Phủ cả kanji Ext A và kanji tương thích (﨑). `strip_cjk_spaces(text)` xóa khoảng trắng nằm giữa hai ký tự CJK ("API の 設計" thành "API の設計", "我 々" thành "我々"); `join_cjk(parts)` nối không dấu cách khi chỗ nối có ký tự CJK ở một bên, giữa hai mảnh Latin hay số thì một dấu cách. `rapid_engine.py`, `tocpage/detect.py`, `source_lang.py`, proxy và `parmap` chỉ dùng định nghĩa này.
- [x] `source_lang.py`:
  - `detect(text) -> "ja" | "en" | None`: đếm kana, kanji, chữ Latin; `ja` khi kana ≥ 5% và kana + kanji ≥ 20% số chữ (đúng trên cả bốn mẫu với chữ PyMuPDF: kana 19–59%); dưới 200 chữ thì `None`. Không thêm thư viện.
  - `detect_pdf(path, pages)`: đọc lớp chữ của các trang có chữ trong dải đã chọn, tới khi đủ 200 chữ hoặc hết 10 trang.
  - <!-- Red team: ocr_lang trùng source_lang -->Một bảng duy nhất `{"en": ("eng", ("en-US",)), "ja": ("jpn", ("ja-JP", "en-US"))}` cho mã OCRmyPDF và Vision.
  - Ca kiểm trong `app/src/translate/fixtures/source-lang-cases.json` (chuỗi, kết quả mong đợi); Python và TypeScript (phase 6) cùng chạy.
- [x] <!-- Red team: giải ngôn ngữ quá muộn với scan -->Giải ngôn ngữ trong `pipeline.translate()` (dòng 175), trước khi tạo `Run` (181), `ResumeStore` (670) và trước khi đọc trang ảnh (697):
  - có lớp chữ: `detect_pdf`;
  - scan: OCR nhanh bằng `rapid_engine.raw_lines(..., lang="ja")` (giữ chữ CJK) các trang tới khi đủ 200 chữ hoặc hết 10 trang, rồi `detect`;
  - kết quả `None` với scan: dừng với thông báo rõ yêu cầu chọn `--source-lang` (app hiện lỗi này và cho chọn), không âm thầm dùng `en`; với PDF có chữ mà quá ít chữ: dùng `en` và ghi log.
  - Sau bước này `TranslateOptions.source_lang` chỉ còn `en` hoặc `ja`; mọi chỗ sau đọc từ đó.
- [x] <!-- Red team: append dò lại ngôn ngữ -->Dựng lại và sách: khi người dùng không truyền `--source-lang` (tức `auto`), `_rebuild`, `run_append` và `rebuild_pages` lấy `old.get("source_lang", "en")` và không dò; chỉ báo lỗi khi cờ truyền rõ khác ngôn ngữ của bản cũ. `_commit` chép `source_lang` ở cấp cao nhất như `source_sha256` (`book.py:305`); không đổi `FIRST_RUN_KEYS`.
- [x] <!-- Red team: --ocr-lang mặc định eng -->CLI: `--source-lang` với `choices=["auto", "en", "ja"]`, mặc định `auto`. Bỏ `TranslateOptions.ocr_lang`; nơi gọi `ocr_pdf` (713-714) lấy mã từ bảng. `--ocr-lang` giữ làm bí danh cũ, ẩn, mặc định `None`: `eng` tương đương `--source-lang en`, `jpn` tương đương `ja`, truyền cả hai mà khác nhau thì lỗi. Lệnh `ocr --lang` nhận `eng`, `jpn`. Sửa `README.md:71` và `tests/ocr-rapid-check.py`.
- [x] Pipeline: `--lang-in` lấy từ `source_lang`; với `ja` thêm `--min-text-length` theo giá trị spike chọn. Ghi `source_lang` vào `result.json` (sự kiện `done` đã mang cả `result`, `events.py:126`, không cần sự kiện mới); `runs.jsonl` lấy từ `self.result` trong `Run.record`. Phát `stage` detail "Ngôn ngữ nguồn: tiếng Nhật (tự nhận)". <!-- `--min-text-length 1` (spike). -->
- [x] <!-- Red team: cache không mang ngôn ngữ -->Khóa cache:
  - `glossary.fingerprint` thêm `source_lang`; cả hai chỗ gọi (`glossary.py:419` ghi báo cáo, `pipeline.py:422` so) và mọi chỗ gọi `extract_glossary` (`pipeline.py:431`, `cli.py:137`, `tests/imagepage-translate-check.py:74`, `tests/review-log-title-check.py:169,175`) truyền ngôn ngữ;
  - `_resume_fingerprint` thêm `source_lang`;
  - `translations.json` ghi `source_lang`; `TranslationMemory.load` từ chối file khác ngôn ngữ như đang từ chối khác model (file cũ không có khóa = `en`);
  - `PageTranslator._key` thêm `source_lang`.

## Verification

- `uv run python tests/source-lang-check.py`: `cjk.py` trên ca CJK/Latin/số/dấu câu toàn chiều rộng/々/﨑; mọi ca trong `source-lang-cases.json`; `detect_pdf` trên bốn mẫu `samples/ja/` (so sha256, thiếu thì "skip") và một PDF tiếng Anh có trong repo; scan quá ít chữ báo lỗi rõ.
- `tests/progress-json-smoke.py`, `tests/rebuild-check.py`, `tests/append-check.py`, `tests/runs-ledger-check.py`, `tests/ocr-rapid-check.py` qua, có ca mới: dựng lại giữ `ja`; append với `auto` kế thừa `ja` dù trang mới toàn chữ Latin; append với `--source-lang en` trên cuốn `ja` bị từ chối; `result.json` và `translations.json` cũ không có khóa vẫn chạy như `en`; bộ nhớ dịch `en` không được dùng lại cho lần chạy `ja`.
- Toàn bộ `tests/*-check.py` hiện có vẫn qua (đường `en` không đổi).

## Risk Assessment

- PDF trộn (tài liệu tiếng Anh có vài trang tiếng Nhật): luật chọn một ngôn ngữ; người dùng sửa tay trong app (phase 6).
- Ngưỡng nhận diện sai với loại tài liệu mới: tín hiệu là app hoặc lõi đoán sai; chỉnh ngưỡng trong `source_lang.py`, thêm ca vào file dùng chung.
- OCR nhanh để nhận ngôn ngữ làm bản scan chậm thêm vài giây: chấp nhận; chỉ chạy khi `auto` và không có lớp chữ.
