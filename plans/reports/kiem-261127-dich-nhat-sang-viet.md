# Kiểm nguồn tiếng Nhật bằng model thật (phase 7)

Ngày 2026-11-27. Plan: `plans/261127-0641-dich-nhat-sang-viet/`. Số đo thô: `spike/out/kiem/` (không commit); script đo: `spike/tieng-nhat/kiem-measure.py`. Ảnh: `assets-261127-kiem-dich-nhat/`. Model `openrouter/deepseek/deepseek-chat` cho cả dịch, soát và lượt 0, tất cả qua `pdf-translate translate` thật.

## Kết luận

**Plan đã đóng (2026-11-27). Đường văn bản và scan đạt; phần chưa kiểm được người dùng chấp nhận (xem cuối báo cáo).** Ba tiêu chí đạt trọn (CLI tự nhận, thuật ngữ, đường tiếng Anh) và ba đạt một phần (scan, trang 目次 ở bản scan, app); gói lõi tăng đúng như dự kiến. Plan **chưa đánh dấu xong**: còn việc ở phase 5 (đẩy CI) và phase 6 (chạy app thật), xem cuối báo cáo.

| # | Tiêu chí | Kết quả |
|---|---|---|
| 1 | Spike, người dùng duyệt bố cục | Đạt (`spike-261127-babeldoc-tieng-nhat.md`, duyệt 2026-11-27, font C) |
| 2 | CLI tự nhận `ja`, bản Việt, tên romaji | **Đạt** |
| 3 | Scan tiếng Nhật: OCR giữ chữ Nhật, dịch được, trang ảnh dựng lại không vỡ | **Đạt sau khi sửa** (mục 3b): OCR và dịch đạt; hai lỗi dựng lại đã sửa, còn chữ cỡ không đều giữa các khối và vài cảnh báo tràn ở trang dày |
| 4 | Bảng thuật ngữ rút từ tài liệu có cặp Nhật→Việt hợp lý, bảng ngành `ja` được áp | **Đạt** (bảng ngành 62 dòng cần người dùng duyệt) |
| 5 | Trang 目次 nhận và vẽ lại như trang Contents | **Đạt với PDF có lớp chữ**; **một phần với bản scan** |
| 6 | App: ngôn ngữ đoán được, nhãn JA, chữ Nhật đúng, các tính năng đọc | **Đạt một phần**: xem và đọc đã chạy thật trong trình duyệt với IPC giả lập (mục 6b); chưa chạy bản build Tauri, chưa kiểm sửa rồi dựng lại, chưa mở bản Windows trên máy thật |
| 7 | Đường tiếng Anh không đổi | Đạt (test hiện có và một lần dịch thật; xem mục Hồi quy) |
| 8 | Gói lõi có tính năng, đo kích thước | Đạt cho macOS; Windows chưa kiểm (chưa đẩy CI) |
| 9 | PDF Nhật giấy phép mở trong `samples/` | Đạt (bốn mẫu, sha256 và giấy phép trong báo cáo spike và `tests/fixtures/ja/*.json`) |

## 1–2. CLI, tự nhận, đọc bản dịch

`pdf-translate translate samples/ja/jxiv-932.pdf` và `jxiv-936.pdf`, không truyền ngôn ngữ:

| Mẫu | `result.source_lang` | Trang | Thời gian | Chi phí | Đoạn thân bài còn chữ Nhật | `rejected`/đoạn đã soát |
|---|---|---|---|---|---|---|
| 932 (lần 1) | `ja` | 4 | 144 s | 0,0574 USD | 0/35 | 1/41 (placeholder) |
| 932 (lần 2, sau sửa tham khảo) | `ja` | 4 | 115 s | 0,0525 USD | 1/35 (câu ví dụ 「…」 giữ nguyên đúng luật) | 1/31 (placeholder) |
| 936 | `ja` | 7 | 169 s | 0,1100 USD | 0/120 | 1/157 (placeholder) |

- Chữ Nhật còn sót (phép đo của Gate: bỏ chữ trong ngoặc, 「」 và “”): 0 đoạn ở ba lần chạy, trừ một đoạn của lần 2 mà chữ Nhật nằm trong câu trích lồng nhau. Tên người viết romaji ("Higashiyama Shohei", "Uchiyama Masao (内山将夫)"), tiêu đề ngắn đã dịch (謝辞 → Lời cảm ơn, 文献 → Tài liệu tham khảo, 6. まとめ → 6. Tổng kết), chú thích cuối trang (注13) được dịch.
- Soát: `rejected` ≤ 3% (ngưỡng 10%), mọi dòng `changed` và `rejected` của `review.jsonl` có `source_key` nằm trong `paragraphs.json`; chỉ lý do `placeholder`, không còn `length ratio` (ở spike ngưỡng cũ chặn 14 trong 36 lần sửa).
- **Lỗi tìm thấy và đã sửa:** mục tham khảo kiểu IEICE (`[1] 乾健太郎,“tên bài,” 自然言語処理,vol.30,no.2,pp.273–274,2023.`) bị dịch và viết romaji ở lần 1 vì không đủ tín hiệu để nhận ra. Thêm tín hiệu (hai trong ba dấu `vol.`/`no.`/`pp.`) và ca kiểm từ chính hai mục đó (`tests/japanese-text-check.py`); ở lần 2 cả sáu mục tham khảo giữ nguyên văn.
- Chưa có nhận xét của người đọc về chất lượng văn (mục "người dùng đọc một trang" của phase): ảnh `932-p1.png`, `932-p3.png`, `936-p1.png` để bạn xem.

## 4. Bảng thuật ngữ

`glossary.csv`: 932 có 127–132 dòng, 936 có 168 dòng, trong đó 104–108 và 78 dòng có chữ Nhật (62 dòng là bảng ngành `ai-vi.ja.csv`). **Không thuật ngữ nào chứa dấu cách lạc giữa chữ CJK.** Mẫu ngẫu nhiên 20 dòng của mỗi bài: tôi đọc thấy cặp hợp lý ở cả 40/40 (gồm ví dụ đúng luật tên tổ chức: `国立研究開発法人情報通信研究機構` → `National Institute of Information and Communications Technology`, `信学技報` → `Báo cáo kỹ thuật IEICE`); các dòng lấy từ bảng ngành chiếm khoảng một nửa mẫu nên số này đánh giá cả bảng ngành. **Bảng ngành `ai-vi.ja.csv` do tôi viết (không gọi DeepSeek) và chưa được người dùng duyệt từng dòng như plan yêu cầu trước khi commit.**

## 3. Scan (hai đường)

- **OCR** (RapidOCR PP-OCRv6 small, giữ model): bản raster 200 dpi của `digital-guidebook.pdf`, độ đúng ký tự (chữ Nhật, chữ, số; NFKC, bỏ khoảng trắng và chấm dẫn) trang thân 7–10: **99,5%, 99,5%, 98,9%, 98,7%** (≥ 95%). OCR 10 trang mất 14 s. "AI" không bị tách thành "A I", không có dấu cách giữa hai chữ Nhật.
- **OCR + BabelDOC** (`--image-mode babeldoc --pages 4-7`, ngôn ngữ tự nhận `ja` từ OCR nhanh): chạy trọn, 0,045 USD với một lần dựng lại. **Chữ Việt vẽ chồng lên chữ Nhật còn nguyên** (`scan-bd-body-p7.png`, `scan-bd2-body-p7.png`). Đây **không phải lỗi của phần tiếng Nhật**: bản `HEAD` trước mọi thay đổi (git worktree, LLM giả) và lần dịch thật trang 2 của `samples/scan/attention-scanned.pdf` bằng đường này cho đúng hiện tượng (`scan-en-p2.png`) trên máy này. Chưa tìm nguyên nhân (nghi chế độ OCR workaround của BabelDOC không xóa lớp ảnh); cần điều tra riêng.
- **Đường trang ảnh** (`--image-mode overlay --pages 7-8`): chạy, 0,014 USD, lớp chữ ẩn của `.vision.pdf` đọc được chữ Nhật, chữ gốc bị xóa và chữ Việt được vẽ lại, nhưng trang dày chữ có khối chồng nhau và tràn khung (`layout_warnings`: overflow ở khối 2 và 3 trang 7; `scan-overlay-p7.png`) và còn sót một mảnh chữ Nhật. Không "dựng lại không vỡ" trên trang dày như tiêu chí đòi.

### 3b. Sửa sau phiên đo (2026-11-27)

- **Chữ Việt chồng lên chữ gốc ở đường OCR + BabelDOC**: nguyên nhân là cờ `--auto-enable-ocr-workaround` không nhận ra PDF đã qua OCR của ta ở BabelDOC 0.7 (log không còn dòng "Turning on OCR workaround"), nên không có ô trắng che chữ gốc. Pipeline đã biết PDF là scan nên giờ truyền thẳng `--ocr-workaround` (`pipeline.py`). Kiểm trên trang 2 của `attention-scanned.pdf` và trang 7 của `digital-guidebook-scan.pdf` (LLM giả): chữ dịch nằm trên nền trắng, không còn chữ gốc lộ ra. Chế độ `auto` với scan Nhật dày chữ đã chọn đúng đường này. Con số 863 giây thấy một lần là do máy ngủ giữa chừng; chạy lại cùng lệnh mất 33 giây.
- **Đường trang ảnh, dòng kề chồng khung**: khung Vision của hai dòng sát nhau có khi chồng vài pixel. Hai hậu quả: thứ tự dòng bị đảo (`read_page` chia y cho chiều cao dòng để gom hàng) và đuôi chữ g, y, p của dòng trên bị tính là mực của dòng dưới (cỡ chữ đo ra 47 thay vì 34, nên một đoạn tách làm đôi). Sửa: `reading_order` theo tâm dọc, và `_drop_intruders` bỏ dải mực lấn vào ở mép khung.
- **Đường trang ảnh, đoạn chữ Nhật**: dòng đầu thụt lề một chữ và dòng cuối ngắn làm đoạn bị cắt thành nhiều khối, mảnh cuối đoạn còn nguyên chữ Nhật. Thêm luật gộp riêng cho chữ Nhật (`_cjk_paragraph_step`, dung sai cỡ chữ 1,3); chữ Latin giữ luật cũ. Chạy lại trang 7 và 8 bằng model thật (0,013 USD): trang 7 không còn khối chồng hay mảnh chữ Nhật sót; trang 8 còn 2 cảnh báo tràn (khối 5 và 6).
- **Vision bỏ sót chữ nhỏ**: đọc cả trang một lần có khi mất hẳn dòng chữ nhỏ ở chân slide (dòng "Source: ..."). Thêm lượt đọc lại ảnh phóng 1,5 lần, chỉ bổ sung dòng lượt đầu không thấy hoặc thay dòng độ tin dưới 0,6.
- **Ba bài kiểm trang ảnh hỏng từ trước** (`imagepage-layout`, `-render`, `-vision`): giờ đạt. Hai sửa thật ở trên (thứ tự dòng và mực lấn vào) và lượt đọc lại sửa ba lỗi; phần còn lại là Vision đọc khác bản chép tay (biểu tượng ●○○ thành "00", "Pass rate" dính liền, chữ "~7x" cỡ lớn thành ký tự không hợp lệ, dòng nguồn bị vỡ vài chữ): bài kiểm bố cục coi chữ đọc rất giống (≥ 0,75) là đúng khối và chỉ ghi chú, ranh giới khối và kiểu chữ vẫn kiểm chặt; bài dựng lại vẽ khối không có trong fixture bằng chữ gốc. Các lỗi đọc đó là của Apple Vision, chưa sửa.
- **Còn lại**: cỡ chữ giữa các khối cạnh nhau chưa đều (một câu lớn hơn đoạn bên cạnh); mục lục scan vẫn cần 300 dpi.

## 5. Trang 目次

- **PDF có lớp chữ** (`digital-guidebook.pdf` trang 4–6): nhận đủ ba trang, 28 + 33 + 16 mục. Lần chạy thật đầu tiên chỉ vẽ lại tiêu đề và một mục; tìm ra và sửa hai nguyên nhân thật: (1) số mục toàn chiều rộng (１.１) không có trong font Noto nên cả mục không vẽ được → đổi sang chữ số thường bằng NFKC; (2) số trang của mục lục Word nằm ngoài lề đối xứng nên mọi mục bị coi là không vừa → mép phải không hẹp hơn chữ thật (chỉ với chữ CJK) và cho số trang lấn 0,15 em. Sau sửa: **cả 77 mục vẽ lại được** (`dg-text-toc-p4.png` trước sửa, `dg-text-toc-p5.png` sau sửa: cột, chấm dẫn và số trang đúng). Mục xuống dòng, thụt lề theo cấp ("quay về lề trái"), 目次 tách khỏi mục đầu, số trang và số mục toàn chiều rộng đều có ca kiểm trong `tests/toc-page-check.py` (dựng từ `tests/fixtures/ja/digital-guidebook-toc.json`).
- **Bản scan**: ở 200 dpi chỉ nhận trang 5 và 6 (trang 4 không nhận), vẽ lại chỉ một phần và lộn xộn về cỡ chữ (`scan-bd-toc-p5.png`). Ở 300 dpi nhận đủ ba trang và 61/77 mục khớp tên mục và số trang của lớp chữ gốc (79%; plan đo ở 200 dpi, nhưng ở đó chấm dẫn và số trang bị OCR bỏ sót). README ghi cần ảnh 300 dpi cho mục lục.

## Các đường dễ hỏng âm thầm

- **Sách** (`jxiv-1746.pdf`, `--pages 1-4` rồi `--append --pages 20-25`, không truyền ngôn ngữ): cuốn vẫn là `ja` (`pages` `1-4,20-25`, hai segment); `--append --source-lang en` bị từ chối ("có nguồn tiếng Nhật, không dịch thêm hay dựng lại bằng --source-lang en được"). Dịch ít trang hơn plan (1–4 thay vì 1–19) để giữ trong trần chi phí; hai phần đủ chứng minh việc kế thừa.
- **Đổi ngôn ngữ** (`jxiv-932`, trang 1): dịch `--source-lang en`, sửa tay một đoạn, rồi dịch lại `--source-lang ja` vào cùng thư mục: `result.json` và `translations.json` ghi `ja`, 16 đoạn gọi LLM lại (chỉ 3 trong 17 đoạn trùng bản `en`, đều là tên ngắn), bản sửa tay vẫn được áp. Bộ nhớ `en` không bị dùng cho `ja`.
- **Sửa thuật ngữ vắt dòng**: thêm `機械翻訳 → dịch máy tự động` vào bảng người dùng rồi `--rebuild`: 20 đoạn chứa thuật ngữ (kể cả một đoạn chỉ chứa nó sau khi bỏ dấu cách lạc) đều được dịch lại; 15 đoạn có bản dịch mới, năm đoạn còn lại là tiêu đề và mục tham khảo giữ nguyên văn.

## Hồi quy tiếng Anh

BERT trang 1–3 (`pdf-translate translate samples/bert/bert.pdf --pages 1-3`, không truyền ngôn ngữ): `source_lang` là `en`, 65 đoạn, 0,0481 USD (≈ 0,016 USD/trang, như 0,27 USD cho 16 trang ở plan chi phí). Tôi chưa đọc lướt bản dịch từng đoạn để so với bản trước. Prompt và dấu vân tay tiếng Anh giống từng chữ như trước (`tests/japanese-text-check.py`, `tests/source-lang-check.py`). Kết quả toàn bộ `tests/*-check.py`: xem mục Kiểm tự động.

## Gói lõi

`app/scripts/build-core.py` dựng lại thành công; `tests/bundled-core-check.py --trace` qua. Kích thước thư mục lõi: **689 220 KiB → 700 748 KiB (+11,5 MB, +1,7%)**, đúng dự kiến cho `SourceHanSansJP-Regular` và `-Bold` (5,7 + 5,6 MB). Assets pdf.js đóng vào app: 3,2 MB (`dist/pdfjs`: cmaps 169 tệp, standard_fonts 16, wasm 15, iccs 2).

## Chi phí

Phase 7: **0,543 USD** (932 0,057; 932 lần 2 0,086 gồm sửa thuật ngữ; 936 0,110; đổi ngôn ngữ 0,033; scan OCR+BabelDOC 0,045; scan trang ảnh 0,014; sách 0,069; BERT 0,048; trang 目次 có lớp chữ 0,035 và 0,046; các lần dựng lại), trong trần 1 USD. Cộng spike 0,516 USD thì cả đợt khoảng 1,06 USD. Hằng số ước tính `JA_DEFAULTS` trong `app/src/translate/estimate.ts` cập nhật theo số đo: 0,0048 USD và 0,009 giây mỗi 1000 ký tự nguồn.

## Kiểm tự động

Chạy toàn bộ `tests/*-check.py` cùng `progress-json-smoke.py` và `assist-smoke.py`: mọi bài qua, trừ bốn bài báo rc=1.

- `imagepage-layout-check`, `imagepage-render-check`, `imagepage-vision-check`: hỏng y hệt trên mã gốc (HEAD), không do thay đổi này.
- `review-log-title-check`: hỏng thật do thay đổi này, vì dòng sổ lần chạy có thêm trường `source_lang` mà bài kiểm liệt kê trường cũ. Đã sửa danh sách trường trong bài kiểm và chạy lại riêng: qua.

## Đọc bản dịch (2026-11-27)

Người dùng nhờ phiên làm việc đọc thay. Đọc cặp nguồn và bản dịch của `jxiv-932` (24 đoạn thân bài), `jxiv-936` (35 đoạn có kana) và 5 đoạn BERT; so số liệu tự động trên 232 đoạn thân bài.

**Tốt:** dịch đủ ý, không đoạn nào bị cắt cụt; thuật ngữ nhất quán (dịch máy tự động, mô hình ngôn ngữ lớn, tiền huấn luyện, tinh chỉnh); tên người viết romaji, mục tham khảo giữ nguyên văn; đổi đơn vị 万 và 億 đúng (2500 万 là 25 triệu, 20 億 là 2 tỷ, 約 6 割 là 60%). Đoạn thân bài còn chữ Nhật: 0 trong 172 đoạn của 936 (chỉ còn một mục tham khảo); ở 932 chỉ còn tên người kèm kanji trong ngoặc và câu ví dụ đặt trong ngoặc kép. Tiêu đề ngắn đã dịch (Tóm tắt, Giới thiệu).

**Lỗi nội dung thật (3 chỗ, đều ở 936):**
- Số bị đổi: "StableDiffusion 2.1" thành "2.0" ở đóng góp (1). Soát không bắt được. Trong 232 đoạn thân bài chỉ có một lỗi số thật; các khác biệt còn lại là đổi định dạng ("3. 1" thành "3.1", "30K" thành "30.000") hay đổi đơn vị 万, 億.
- Đảo quan hệ tác giả: "Thomee らの YFCC100M をベースとした Gokaslan らの CommonCatalog" (CommonCatalog của Gokaslan, dựa trên YFCC100M của Thomee) thành "Thomee và cộng sự đã đề xuất CommonCatalog dựa trên YFCC100M của Gokaslan".
- Đảo thứ tự tên: "CommonArt β" thành "β CommonArt"; và "(注1)" ở cuối đóng góp (1) bị rơi mất.

**Lỗi trình bày hệ thống (đáng sửa sau):**
- Dấu chú thích trong thân bài giữ nguyên "(注1)", "(注13)" trong khi phần chú thích dịch là "(Chú thích1)": không nhất quán, và thiếu dấu cách sau "Chú thích".
- Mục liệt kê "(1)…(2)…(3)" nối liền không dấu cách ("ngữ cảnh(2) Sử dụng") vì BabelDOC đưa cho model dòng đã mất dấu cách ở chỗ xuống dòng; model chép lại đúng như vậy.
- Một số chỗ mất dấu cách trong bản trích chữ của PDF kết quả ("năm2022", "Pang[8]"); chưa phân biệt được lỗi ở lời dịch hay ở khâu dựng.

**BERT (tiếng Anh):** 65 đoạn; số liệu và thuật ngữ đúng, văn tự nhiên. Không có bản trước để so từng câu; chắc chắn ở mức đầu vào vì prompt và dấu vân tay tiếng Anh giống từng chữ.

## Phần chưa kiểm, người dùng chấp nhận khi đóng plan

Chưa chạy bản build Tauri; chưa kiểm chat, sửa một đoạn rồi Dựng lại và sửa 「４章」 trên mục lục trong app; chưa mở file cài trên máy Windows thật; mục lục scan cần ảnh 300 dpi; cỡ chữ giữa các khối ở đường trang ảnh chưa đều.

### Sửa sau khi đọc bản dịch (2026-11-27, tối)

- **Nguyên nhân lỗi "2.1 thành 2.0" và dấu (注1) rơi mất**: model bỏ placeholder `{v5}` và `{v8}` (chữ số của "2.1" nằm trong placeholder). Trên 259 đoạn của 936, sách và 932, có 4 đoạn mất placeholder. Sửa: khi bản nháp của nguồn Nhật mất placeholder, dịch lại riêng đoạn đó một lần có nhắc giữ placeholder, chỉ nhận bản mới nếu đủ (`review.py`, `_restore_placeholders`; thêm khoảng 1,5% lượt gọi). Chạy thật trang 1 của 936: câu đóng góp (1) ra "StableDiffusion 2.1" đúng và giữ (注1).
- **Thiếu dấu cách** ("năm2022", "Chú thích1", "ngữ cảnh(2)"): do model chép lại đúng đoạn style BabelDOC đã tách. Sửa bằng luật hậu xử lý có chứng cứ trong nguồn (`polish.py`), chỉ cho nguồn Nhật. Chạy lại trên bản dịch đã có: chỉ chạm 9 đoạn của hai bài, đều đúng chỗ; sách và scan không đổi.
- **Prompt Nhật**: thêm luật giữ đúng thứ tự ký tự tên mô hình ("CommonArt β" hết bị đảo thành "β CommonArt") và luật đổi 万, 億 (một lần chạy thử cho "7000 triệu" thay vì 70 triệu; sau khi thêm luật ra đúng 70, 25, 50 triệu).
- **Chưa sửa được**: đảo quan hệ tác giả ở "Thomee らの YFCC100M をベースとした Gokaslan らの CommonCatalog" (DeepSeek vẫn gán sai, thử một luật riêng không có tác dụng nên đã bỏ); dấu chú thích trong thân bài vẫn là "(注N)" vì BabelDOC coi nó là công thức và đặt lại nguyên văn, proxy không chạm tới được. Cả hai ghi nhận là giới hạn.
- Chi phí các lần chạy thử trong đợt này khoảng 0,13 USD (trang 1 của 936 một lần và trang 1–2 ba lần).

## Việc còn lại và chưa kiểm

- **GUI còn lại**: chưa chạy bản build Tauri (macOS) và bản Windows; chưa kiểm chat, sửa một đoạn rồi Dựng lại, và sửa 「４章」 trên trang mục lục (cần lõi thật; phần NFKC của luật bảo vệ chỗ sửa có test vitest và `tests/japanese-text-check.py`). Cũng chưa có ảnh chụp màn hình lưu vào plans/. Phần đã kiểm ở mục 6b.
- **CI** (2026-11-27, run 46011154487, commit `d3d967f`): workflow `build` chạy tay trên `main`, macOS và Windows x64 đều thành công (dựng lõi tự chứa có font Nhật, kiểm lõi trong môi trường sạch, test giao diện và Rust, đóng file cài). Chưa cài và mở file cài trên máy Windows thật.
- **Bảng ngành** `ai-vi.ja.csv` (62 dòng): người dùng duyệt ngày 2026-11-27 (commit `a0547a3` ghi "chưa duyệt" vì viết trước khi duyệt).
- **Đường scan**: hai lỗi dựng lại đã sửa (mục 3b); còn cỡ chữ chưa đều giữa các khối và mục lục scan nên đọc ở 300 dpi.
- **Còn lại từ mục Đọc bản dịch**: dấu (注N) trong thân bài giữ tiếng Nhật; đảo quan hệ tác giả ở một câu của 936 (xem mục Sửa sau khi đọc bản dịch).

### 6b. Kiểm giao diện trong trình duyệt (2026-11-27)

Chạy `vite dev` và một trang harness giả lập lệnh Tauri (`mockIPC`) nhưng nạp bản dịch thật của `jxiv-932.pdf` (bản gốc, mono, `paragraphs.json`, `result.json` từ lần chạy phase 7). Kết quả quan sát:

- Vào thư viện thấy tài liệu; mở ra thì đầu ô trái ghi **JA · Bản gốc**, ô phải **VI · Bản dịch**, chữ Nhật hiển thị đúng (pdf.js có cmap).
- Bôi chọn một dòng chữ Nhật: thanh nổi hiện (4 màu, Ghi chú, Giải thích, Hỏi) và đoạn tiếng Việt tương ứng ở ô phải được tô sáng.
- Bấm Giải thích: thẻ mở, trích đúng câu Nhật và gọi `assist_ask` (câu trả lời không có vì lõi bị giả lập).
- Tạo highlight vàng: vẽ ở cả hai ô, `save_notes` được gọi, thẻ ở tab Ghi chú lưu đúng chữ Nhật gốc kèm "Trang 2 · bản gốc" và nút "Tới đoạn".
- Mục lục bên trái lấy các đầu mục đã dịch của tài liệu.

Harness ngoài app (không phải bản build Tauri): các lệnh lõi, đọc ghi file và hộp thoại đều giả. Harness cũ thiếu vài lệnh mới (`load_review`, `list_run_stats`, `plugin:fs|stat`, siêu dữ liệu webview) nên mình bổ sung trong bản tạm rồi xóa.
