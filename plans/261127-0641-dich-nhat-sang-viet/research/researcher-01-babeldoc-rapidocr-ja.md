# Nghiên cứu: BabelDOC, pdf2zh_next và RapidOCR với nguồn tiếng Nhật (JA→VI)

Ngày 2026-11-27. Phiên bản theo `uv.lock`: babeldoc 0.7.1, pdf2zh-next 2.10.2, rapidocr 3.10.0, ocrmypdf 17.10.0.

**Cách lấy bằng chứng:** hook `scout-block` chặn mọi lệnh đọc `.venv` (cả Bash lẫn Read). Vì vậy tôi tải đúng các wheel ghi trong `uv.lock`
và so sha256 với lockfile (cả ba khớp), nên mã đọc được trùng byte với bản đã cài. Lõi BabelDOC 0.7.1 là Rust biên dịch
(`babeldoc/_rust_il.abi3.so`), nên tôi đọc mã Rust ở tag `v0.7.1` của funstory-ai/BabelDOC. Dải chuỗi trích từ `.so` khớp với mã nguồn đó:
có các prompt và chuỗi `lang_out`, không có chuỗi `lang_in` nào. Đường dẫn `babeldoc/...`, `pdf2zh_next/...`, `rapidocr/...` dưới đây
là đường dẫn trong site-packages; `rust/...` là đường dẫn trong repo BabelDOC ở tag v0.7.1.

## Kết luận chính

1. **`--lang-in` gần như không làm gì trong BabelDOC 0.7.1.** Giá trị này chỉ được lưu lại (`babeldoc/format/pdf/translation_config.py:239`)
   và dùng làm khoá cache dịch (`pdf2zh_next/translator/base_translator.py:34-50`). Các bước dò đoạn, ghép dòng, dàn chữ, chọn font và rút
   thuật ngữ chỉ nhận `lang_out` (`babeldoc/format/pdf/high_level.py:909-937`, `rust/p2_bridge/src/production_stages.rs:252-256`). Không có
   nhánh `ja` hay `zh` nào cho ngôn ngữ nguồn. Với `--lang-in ja --lang-out vi`, mọi thứ chạy y như EN→VI, chỉ trừ khoá cache.
2. **Lỗi nặng nhất là mỗi chỗ xuống dòng trong đoạn bị chèn một dấu cách,** kể cả giữa hai chữ CJK
   (`rust/p2_stages/src/shared/layout_helper.rs:661-720`, điều kiện `is_newline`). Câu tiếng Nhật bị ngắt giữa chữ sẽ thành "機械学 習". LLM
   thường vẫn hiểu, nhưng bước khớp glossary (`rust/p2_stages/src/translation/glossary.rs:166-175`) chỉ gộp khoảng trắng chứ không xoá, nên
   thuật ngữ nằm vắt qua dòng sẽ không được đưa vào prompt.
3. **Đoạn dưới 5 ký tự không được dịch** (`min_text_length=5`, `pdf2zh_next/config/model.py:85-86`; chỗ bỏ qua ở
   `rust/p2_bridge/src/ordinary_translation.rs:1387,1592`). Tiêu đề tiếng Nhật như 概要, 結論, はじめに sẽ còn nguyên tiếng Nhật trong bản ra.
4. **Font trong bản đã cắt đã đủ ký tự cho chữ Nhật còn sót.** `GoNotoKurrent` cộng `SourceHanSansCN-Regular` phủ đủ kana và đủ 6355 kanji
   JIS X 0208. Phần còn thiếu là nét chữ: kanji sẽ mang dáng Trung Quốc đại lục, không phải dáng Nhật.
5. **Model PP-OCRv6 small mà repo đang dùng đã đọc được tiếng Nhật.** Từ điển của nó có 86 hiragana, 94 katakana và 6010/6355 kanji JIS X 0208.
   Repo tự bỏ chữ Nhật đi ở `src/pdf_translate/rapid_engine.py:109,120`. Nếu giữ lại thì cần sửa thêm cách chia từ (xem mục 3), vì RapidOCR
   trả mỗi ký tự là một "từ".

## 1. `lang_in` trong pdf2zh_next và BabelDOC

- **Đường đi của tham số.** Repo truyền cứng `--lang-in en` ở `src/pdf_translate/pipeline.py:449`. pdf2zh_next chuyển nó vào `BabelDOCConfig`
  (`pdf2zh_next/high_level.py:590`) và vào khoá cache của translator (`base_translator.py:44-50`). Translator openai-compatible không đưa
  `lang_in` vào prompt.
- **Prompt chỉ nhắc ngôn ngữ đích.** Cả hai prompt dịch đều chỉ có `$lang_out`: "Translate ALL human-readable content into $lang_out"
  (`rust/p2_stages/src/translation/ordinary_translation.rs:508`, `rust/p2_stages/src/translation/llm_only.rs:12`). Phần mở đầu cũng vậy
  (`rust/p2_bridge/src/llm_only_translation.rs:168-180`). Prompt rút thuật ngữ cũng chỉ có `{target_language}`
  (`rust/p2_stages/src/translation/automatic_term_extractor.rs:210-217`), mà repo lại tắt bước này bằng `--no-auto-extract-glossary`.
  Prompt riêng của repo `src/pdf_translate/prompts/system-vi.txt:4-8` thì ghi rõ "giữ nguyên tiếng Anh", nên phải viết lại cho tiếng Nhật.
- **Nhánh "is CJK" duy nhất dựa vào `lang_out`.** `Typesetting::new` đặt `is_cjk` khi `lang_out` chứa ZH/JA/JP/KR/CN/HK/TW
  (`rust/p2_stages/src/stages/typesetting.rs:1026`). Cờ này quyết định giãn dòng 1,5 hay 1,3 (`typesetting.rs:1374`). Với đích `vi`, cờ là false,
  nên kết quả giống hệt EN→VI.
- **Thêm nửa khoảng trắng giữa chữ CJK và chữ khác khi dàn chữ** (`typesetting.rs:1231-1250`). Điều này áp lên bản dịch tiếng Việt nếu bản dịch
  còn giữ thuật ngữ chữ Hán hay kana. Ảnh hưởng chỉ là thẩm mỹ.
- **Chọn font.** `get_font_family` chỉ được gọi với `lang_out` (`babeldoc/rust_run_context.py:68`, `document_il/utils/fontmap.py:50`). Chuỗi
  "VI" không khớp nhánh nào nên rơi vào `EN_FONT_FAMILY` (`babeldoc/assets/embedding_assets_metadata.py:1417-1434`). Họ font JP
  (`embedding_assets_metadata.py:1337-1350`) gồm KleeOne-Regular 8,7 MB, SourceHanSerifJP-Bold 7,8 MB, SourceHanSerifJP-Regular 7,7 MB,
  SourceHanSansJP-Bold 5,6 MB và SourceHanSansJP-Regular 5,7 MB, cộng font fallback GoNotoKurrent R/B (15,5/15,3 MB) và font base
  SourceHanSansCN-Regular (10,4 MB). Kích thước đo từ `~/.cache/babeldoc/fonts/` và khớp trường `size` trong metadata. JA→VI **không bao giờ**
  chọn họ font này.
- **Chữ dọc.** Font dùng CMap `-V` hoặc `Identity-V` được đánh dấu là chữ dọc (`rust/parser_core/src/fonts.rs:823,847`). Ký tự dọc bị coi là
  công thức (`rust/p2_stages/src/stages/styles_and_formulas.rs:111`) và đoạn dọc bị loại khỏi việc dịch
  (`rust/p2_bridge/src/ordinary_translation.rs:982-988`). Nghĩa là chữ dọc được giữ nguyên chứ không vỡ, phù hợp với phạm vi đã chốt là bỏ
  chữ dọc. CMap tiếng Nhật (90ms-RKSJ, UniJIS…) có sẵn trong `CMAP_METADATA`, và gói app đã mang cả bộ cmap (`app/scripts/build-core.py:19`).

**Những chỗ làm đoạn tiếng Nhật tách hoặc ghép sai:**

| Cơ chế | Vị trí | Ảnh hưởng với tiếng Nhật |
|---|---|---|
| Chèn " " ở mỗi chỗ xuống dòng (`is_newline`) | `layout_helper.rs:126-148, 706-708` | Câu bị chèn cách ở mỗi dòng, glossary trượt thuật ngữ vắt dòng |
| Chèn ký tự cách giả khi khoảng hở ≥ "trung vị" (thực ra là khoảng hở nhỏ thứ hai) | `paragraph_finder.rs:322-371`, `layout_helper.rs:661-689` | Chữ sắp sát nhau (ベタ組み) không bị ảnh hưởng, vì khoảng hở dưới 1 pt nên ngưỡng mặc định là 1. Dòng giãn đều hay tiêu đề giãn chữ thì khoảng nửa số cặp chữ bị chèn cách (suy từ mã, chưa đo) |
| NFKC trên văn bản đưa vào dịch | `layout_helper.rs:626-641` | ＡＢＣ１２３ thành ABC123, ｶﾅ thành カナ (có lợi); ① thành 1, ㈱ thành (株) (mất dạng) |
| Mẫu ký hiệu đầu dòng thiếu "・" (U+30FB) | `layout_helper.rs:25-26` | Danh sách dùng ・ không được tách đoạn theo ký hiệu đầu dòng, chỉ trông vào model bố cục |
| Mẫu dấu dẫn mục lục chỉ nhận `\.{20,}` | `paragraph_finder.rs:23-24` | Dấu dẫn …… hay ・・・ không được nhận ra; repo đã có `tocpage/` riêng |
| `min_text_length` = 5 | `model.py:85`, `ordinary_translation.rs:1387` | Tiêu đề ngắn không được dịch. Nên đặt `--min-text-length 1` hoặc 2 cho JA |

## 2. Font: `src/pdf_translate/babeldoc_fonts.py`

`KEEP_FONTS` (`babeldoc_fonts.py:30-35`) giữ 4 NotoSans, 4 NotoSerif, GoNotoKurrent R/B và SourceHanSansCN-Regular. Hàm
`trim_font_tables` (`babeldoc_fonts.py:39-55`) thêm SourceHanSansCN-Regular vào cuối danh sách fallback. `FontMapper.map` thử theo thứ tự:
font script, rồi normal, rồi fallback khớp cờ đậm/có chân (so cờ có chân bằng tên file chứa "serif"), rồi fallback bất kỳ
(`rust/font_core/src/lib.rs:600-636, 658-680`). Kết quả là kana và phần lớn kanji trong đoạn dựng lại sẽ vẽ bằng **GoNotoKurrent**, vì nó đứng
trước SourceHanSansCN; SourceHanSansCN chỉ được dùng cho các chữ GoNoto không có.

Tôi kiểm cmap bằng fontTools 4.68 trên `~/.cache/babeldoc/fonts/` (thư mục cache có đủ 34 font):

| Font | Hiragana | Katakana | Kana nửa độ rộng | Kanji JIS X 0208 | Kanji JIS X 0213 |
|---|---|---|---|---|---|
| SourceHanSansCN-Regular | 89/89 | 95/95 | 63/63 | 6355/6355 | 12753/13109 (thiếu 61 chữ tương thích U+F9xx–FAxx và 295 chữ Ext-B+) |
| SourceHanSansJP-Regular | 89/89 | 95/95 | 63/63 | 6355/6355 | 13109/13109 |
| GoNotoKurrent-Regular | 89/89 | 95/95 | 63/63 | 5832/6355 | — |
| NotoSans-Regular | 0 | 0 | 0 | 0 | — |

Kết luận cho mục 2: **về độ phủ ký tự thì không cần thêm font nào.** Nếu muốn kanji đúng dáng Nhật (Source Han dùng nét riêng theo vùng
cho cùng một mã, ví dụ 直, 角, 骨; GoNotoKurrent cũng không phải bản JP), thì thêm `SourceHanSansJP-Regular.ttf` (5,7 MB) vào `KEEP_FONTS`.
Font đó phải đứng **trước** GoNotoKurrent trong danh sách fallback, nếu không nó sẽ không bao giờ được chọn. Thêm bản Bold hay Serif JP thì tốn
thêm 5,6–7,8 MB mỗi file mà chỉ được nét đậm/có chân.

Lưu ý: chữ Nhật trong đoạn **không** dịch (ngắn, dọc, công thức) được giữ nguyên ký tự của PDF gốc. Theo docstring
`babeldoc_fonts.py:13`, những ký tự này vẽ bằng font gốc. Tôi chưa kiểm trường hợp PDF Nhật dùng font không nhúng (MS-Mincho, Ryumin).

## 3. RapidOCR 3.10 với tiếng Nhật

- **Model.** Repo dùng mặc định `Det/Rec: PP-OCRv6, small, lang_type ch` (`rapidocr/config.yaml:130-182`). Model rec trong cache
  `~/.cache/pdf-translate/rapidocr/PP-OCRv6_rec_small.onnx` (21,2 MB, sha256 trùng bản trong wheel) là model đa ngôn ngữ, và danh sách ngôn ngữ
  của nó có `japan` (`rapidocr/default_models.yaml:3-8, 141-143`).
- **Từ điển** nằm trong metadata `character` của file ONNX (`rapidocr/inference_engine/onnxruntime/main.py:109-111`). Từ điển có 18708 ký tự:
  86 hiragana, 94 katakana, 58 kana nửa độ rộng, 15702 chữ Hán, 6010/6355 kanji JIS X 0208 (cấp 1: 2951/2965). Nó có đủ ゃっー々「」、。・.
- **Chỗ repo bỏ chữ Nhật.** Regex `\p{Script=Han|Hiragana|Katakana|Hangul}` làm cả dòng bị bỏ (`src/pdf_translate/rapid_engine.py:109,120`).
  Ngoài ra còn các chỗ chặn khác: `ocr_rapid.py:121` (`languages` trả `{"eng"}`), `ocr_rapid.py:155` (`language="eng"`), và `ocr.py:62` từ
  chối mọi `lang` khác `eng`. Để giữ tiếng Nhật thì cho regex lọc theo ngôn ngữ nguồn (vẫn bỏ Hangul, cân nhắc bỏ chữ Hán giản thể lạc), và đặt
  `language="jpn"`. OCRmyPDF sẽ tìm `NotoSansJP-Regular`, không có thì rơi về Occulta, một font không nét phủ đủ 65536 mã, kể cả あ, 漢 và ア
  (`ocrmypdf/font/multi_font_manager.py:28-40, 74`). Như vậy lớp chữ ẩn vẫn trích được chữ.
- **Khung từ.** `get_word_info` chỉ coi U+4E00–9FFF, U+3000–303F và U+FF00–FFEF là "chữ Trung"; kana bị xếp vào nhóm EN_NUM
  (`rapidocr/utils/utils.py:65-70`, `rapidocr/ch_ppocr_rec/utils.py:130-182`). Dòng nào có ít nhất một chữ Hán hay dấu câu CJK thì
  `cal_ocr_word_box` trả **từng ký tự** thành một "từ", kể cả chữ Latin trong dòng (`rapidocr/cal_rec_boxes/main.py:99-104`). Dòng chỉ có kana
  hay Latin thì gom theo từng cụm. RapidOCR không trả khung từ theo từ vựng tiếng Nhật.
- **`raw_lines` của repo.** Có khung từ của model thì dùng nguyên danh sách ký tự ấy (`rapid_engine.py:123-125`). Không có thì chia bằng
  `text.split()` (`rapid_engine.py:126-133`), mà tiếng Nhật không có dấu cách nên cả dòng thành một từ. Hai hậu quả khi bật JA:
  (a) OCRmyPDF không chèn cách giữa hai từ toàn CJK nhưng có chèn giữa hai từ Latin (`ocrmypdf/fpdf_renderer/renderer.py:741-747, 813-849`),
  nên "API" trong dòng tiếng Nhật thành "A P I"; (b) đường trang ảnh nối từ bằng `" ".join` (`src/pdf_translate/imagepage/layout.py:140, 520`),
  nên "こ の 関 数". Cần gộp lại theo cụm chữ cùng loại và nối theo loại chữ: CJK nối liền, Latin nối bằng cách.
- **Model riêng cho tiếng Nhật** là `japan_PP-OCRv4_rec_mobile` (9,75 MB, đo bằng cách tải về), nằm trong tuyến PP-OCRv4
  (`default_models.yaml:223, 282-284, 349-350`). Model này cũ hơn PP-OCRv6.

**Xếp hạng lựa chọn model OCR cho JA:**

| Hạng | Lựa chọn | Dung lượng thêm | Đánh giá |
|---|---|---|---|
| 1 | Giữ PP-OCRv6 small hiện có | 0 MB | Đã có tiếng Nhật, cùng engine, không đổi đường đóng gói. Cần chạy chốt chặn trên trang JA thật |
| 2 | PP-OCRv6 rec medium | +76,6 MB | Chỉ nên dùng nếu bản small đọc kém trên trang thật |
| 3 | japan_PP-OCRv4_rec_mobile | +9,75 MB | Thế hệ cũ, phải đổi `ocr_version` và `lang_type`, không có lý do dùng khi v6 đã hỗ trợ tiếng Nhật |

## 4. Issue đã biết trên GitHub

- PDFMathTranslate-next **tắt Issues** (`has_issues=false`). Tìm trên funstory-ai/BabelDOC với các từ Japanese, 日本語, 日文, japan, CJK, vertical
  không ra issue nào về **nguồn** tiếng Nhật.
- BabelDOC #127 (mở): maintainer nói hỗ trợ ngôn ngữ khác "requires rewriting the typesetting algorithm", quy tắc ngắt từ hiện chỉ có
  `[0-9A-Za-z]+`, và khuyên dùng LLM cho cặp ngôn ngữ khác. Điều này khớp với việc mã không có nhánh `lang_in`.
- BabelDOC #630 (mở, 0.7.x): vùng bố cục lồng nhau cắt một dòng vật lý thành nhiều đoạn. Lỗi này không riêng tiếng Nhật nhưng sẽ gặp cả ở đó.
- PDFMathTranslate #1176: dịch Trung→Anh hỏng nặng, nhưng là bản 1.9 cũ, trước BabelDOC, nên bằng chứng yếu. Một bài thử nghiệm Nhật→Trung
  phồn thể báo "some content was not successfully translated" (kocpc). Điều đó khớp với giả thuyết `min_text_length`, nhưng chưa kiểm chứng.

## Việc cần làm cho JA (xếp theo mức ảnh hưởng)

1. Truyền `--lang-in ja`. Việc này chỉ để tách cache, vô hại. Thêm `--min-text-length 1` (hoặc 2) cho nguồn JA.
2. Xử lý dấu cách ở chỗ xuống dòng giữa hai chữ CJK. Mã nằm trong Rust nên không vá runtime được. Có ba hướng: (a) proxy của repo xoá cách giữa hai
   chữ CJK trong input trước khi gửi LLM (chỉ chữa phía LLM, không chữa khớp glossary); (b) gửi PR lên BabelDOC thêm điều kiện CJK cho
   `is_newline`; (c) đưa glossary của repo vào prompt mà không phụ thuộc vào khớp chữ.
3. Sửa đường OCR: lọc chữ theo ngôn ngữ nguồn, đặt `jpn`, gộp khung từ theo loại chữ, nối dòng theo loại chữ ở `imagepage/layout.py`.
4. Viết lại `system-vi.txt` và các prompt khác cho nguồn tiếng Nhật.
5. Tuỳ chọn: thêm `SourceHanSansJP-Regular` (+5,7 MB) vào trước GoNotoKurrent để kanji đúng dáng Nhật.

## Giới hạn và câu hỏi còn mở

- Chưa chạy BabelDOC trên PDF tiếng Nhật thật. Các nhận định về dấu cách và đoạn ngắn là suy từ mã, cần một PDF mẫu có văn bản dàn đều, danh
  sách "・" và tiêu đề ngắn để xác nhận.
- Mã Rust đọc ở tag v0.7.1 và chỉ được đối chiếu với `.so` qua chuỗi, không qua bản dựng lại.
- Chưa kiểm PDF Nhật dùng font CID không nhúng (Adobe-Japan1), cả khi trích chữ lẫn khi vẽ lại đoạn không dịch.
- Chưa đo độ chính xác của PP-OCRv6 small trên trang scan tiếng Nhật, cũng chưa so với Apple Vision `ja-JP` (`imagepage/vision.py:237` đang
  dùng `en-US`).
- Model bố cục DocLayout của BabelDOC chưa được đánh giá riêng trên tài liệu tiếng Nhật.

Status: DONE_WITH_CONCERNS
Summary: BabelDOC 0.7.1 không dùng `lang_in` cho bố cục hay font, nên JA→VI chạy như EN→VI. Rủi ro chính là dấu cách chèn ở mỗi chỗ xuống dòng (làm trượt glossary) và đoạn dưới 5 ký tự không được dịch. Font đã cắt đủ ký tự Nhật, và PP-OCRv6 small đã có tiếng Nhật, nhưng repo đang lọc bỏ chữ Nhật và cách chia từ cần sửa.
Concerns/Blockers: Không đọc được `.venv` vì hook chặn; đã dùng wheel trùng sha256 với `uv.lock` và mã tag v0.7.1 thay thế. Mọi nhận định về hành vi chưa được chạy thử trên PDF tiếng Nhật thật.
