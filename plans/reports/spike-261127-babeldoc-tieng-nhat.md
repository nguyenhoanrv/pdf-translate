# Spike phase 1: BabelDOC với nguồn tiếng Nhật

Ngày 2026-11-27. Plan: `plans/261127-0641-dich-nhat-sang-viet/` (phase 1). Mã spike: `spike/tieng-nhat/` (`run-spike.py`, `measure.py`, `term-check.py`, `pdfjs-text-check.mjs`, bảng thuật ngữ viết tay `glossary-*.csv`, `system-ja-draft.txt`). Đầu ra thô: `spike/out/tieng-nhat/` (không commit).

## Kết luận

**BabelDOC dựng lại được PDF kỹ thuật tiếng Nhật chữ ngang với bố cục tốt.** Cả hai mẫu (hai cột, có hình, có trang bìa song ngữ) ra bản Việt giữ đúng cột, hình, chú thích, chú thích cuối trang; không có chữ nào tràn ra ngoài trang; cỡ chữ trung bình co 4% (hai mẫu có một trang co 21%, xem dưới). Plan đi tiếp được **nếu người dùng duyệt bằng mắt** (Gate chưa đóng, xem mục "Cần người dùng quyết").

Ba điều đo được mà plan chưa biết hoặc đã đoán thiếu:

1. **Lượt 0 hiện tại cho bảng thuật ngữ không có một thuật ngữ Nhật nào** (0 trên 131 dòng, toàn tiếng Anh lấy từ bảng ngành) nên BabelDOC không bao giờ khớp thuật ngữ trong văn bản Nhật. Phase 3 phải đổi lượt 0 để nguồn là chữ Nhật.
2. **Ngưỡng tỉ lệ độ dài 0,5–1,7 của lượt soát chặn 14 trên 36 lần sửa** (39%). Bản dịch Việt dài gấp 1,8 đến 2,4 lần chữ Nhật; bản sửa gần như bằng bản nháp (0,91–1,18 lần) nhưng bị coi là quá dài so với nguồn.
3. **Chi phí thật gấp khoảng năm lần ước tính của plan** (0,52 USD cho cả spike thay vì dưới 0,1; xem mục chi phí). Cần tính khi dành trần 1 USD cho phase 7.

## Mẫu và cách chạy

sha256 (script từ chối chạy nếu khác):

| Tệp | sha256 |
|---|---|
| `jxiv-932.pdf` | `66fb49ca22e9171ef749a6b43f8c362bf8a7df06e9bf4b2155cdd9034f77a5d8` |
| `jxiv-936.pdf` | `9920821a203715890b870c1c1aedec38c02cdbbbc8992cdfe8f6f0ca8e54dda4` |
| `jxiv-1746.pdf` | `7a67a6d3783b2072596893bf2511068dd0b44a4057991982b54356ae9292fd14` |
| `digital-guidebook.pdf` | `4e374786cb30ac3b25cf0c476b2e5c81b21fba3c062fbdf9661a7bb2bd19a8a2` |

`run-spike.py` chạy `pipeline.translate` thật trong cùng tiến trình, tham số thêm `--lang-in ja --min-text-length 1 --custom-system-prompt <nháp>` (tham số sau thắng `--lang-in en` cứng, đã chạy thật). `ProxyState` được thay bằng lớp con (không sửa `src/`) để ghi `dump.jsonl`, ghi nguyên văn mọi request vào `requests.jsonl` và (tùy chọn) chuẩn hóa request. Model: `openrouter/deepseek/deepseek-chat` cho cả dịch, soát và lượt 0.

| Lần chạy | Nội dung | Trang |
|---|---|---|
| `base` | không chuẩn hóa, lượt 0 tự rút | 932 |
| `g-base` | không chuẩn hóa, bảng thuật ngữ Nhật viết tay (14–16 dòng) | 932, 936 |
| `g-norm` | xóa dấu cách lạc giữa chữ CJK trong đoạn nguồn gửi LLM | 932, 936 |
| `g-inject` | chuẩn hóa + chèn thêm vào glossary các thuật ngữ BabelDOC bỏ sót | 932, 936 |
| `font-cur / jp / jp-bold` | ba cấu hình font | 1746, trang 1, 20, 25 |

Lưu ý khi đọc: `g-norm` và `g-inject` là lần chạy riêng của một LLM không tất định, nên chênh nhỏ giữa các lần là nhiễu. Bảng thuật ngữ viết tay chỉ để đo việc khớp thuật ngữ, không phải bảng ngành của phase 3.

## Định dạng request BabelDOC gửi tới proxy (cho phase 3)

Tất cả là một message `user`. Từ trên xuống: prompt tùy biến ghép vào đầu, rồi luật cố định của BabelDOC.

- **Request lô** (mảng JSON, `review.py:59` `BATCH_MARKER`): sau `## Contextual Hints for Better Translation` (dòng `1. First title in full text: ...`, tiêu đề gần nhất có thể còn dấu cách lạc, vd `1. はじめ に`) là, **chỉ khi BabelDOC khớp được thuật ngữ**:
  ```
  ## Glossary Tables

  ### Glossary: <tên csv>

  | Source Term | Target Term |
  |-------------|-------------|
  | 著作権 | bản quyền |
  ```
  rồi `## Here is the input:` và mảng `[{"id", "input", "layout_label"}]` (thụt hai dấu cách). Khi không khớp: **không có mục glossary**. 38 trong 65 request dịch (lô và đơn) của `jxiv-936` không có mục này.
- **Request đơn** (`SINGLE_MARKER`): glossary nằm trong mục `## Glossary` (có câu luật "Always use the glossary's Target Term ... broken across lines") và `### Glossary: <tên>` cùng bảng như trên, đứng trước `## Context / Hints` và `## Output`; đoạn nguồn nằm sau `Now translate the following text:`.
- Lời gọi thử `Hello` (`machine translation engine`) vẫn có ở đầu và cuối.

Đủ rõ để chèn: tìm `| Source Term | Target Term |\n|---|` thì thêm dòng ngay sau tiêu đề bảng; không có thì tạo mục mới trước `## Here is the input:` (lô) hoặc trước `## Context / Hints` (đơn). `run-spike.py` làm đúng thế và 59/59 (932) và 94/97 (936) lần xuất hiện thuật ngữ được áp trong bản dịch.

## Số đo theo từng mục của Gate

Đo bằng `measure.py` trên `paragraphs.json` (1 đoạn = 1 bản ghi), bỏ phần trong ngoặc và mục tham khảo (mọi đoạn sau tiêu đề 文献/参考文献).

### Chữ Nhật còn sót ở đoạn thân bài

| Mẫu | Đoạn thân bài | Còn chữ Nhật |
|---|---|---|
| 932 | 36 | 1 (2,8%), ở cả bốn lần chạy |
| 936 | 121 | 0 |

Đoạn duy nhất của 932 là mục "(2) Việc sử dụng thuật ngữ..." giữ nguyên ví dụ trích dẫn **「先発登板する」** và **「(第1) 項」**: đó là câu ví dụ tiếng Nhật mà bài đang bàn tới, giữ nguyên là đúng. Chặt theo chữ thì 932 vượt ngưỡng 2% của Gate (1/36); gộp hai mẫu là 1/157 (0,6%). **Đề xuất:** phép đo coi chữ nằm trong 「」 và “” là chữ trích dẫn được phép.

### Dấu cách lạc giữa hai chữ CJK

| Mẫu | `paragraphs.json` | request thô BabelDOC | gửi LLM, có chuẩn hóa |
|---|---|---|---|
| 932 | 31/42 đoạn | 28/38 | **0/37** |
| 936 | 57/172 đoạn | 55/170 | **0/167** |

Mỗi chỗ xuống dòng trong PDF Nhật thành một dấu cách giữa hai chữ (`機械 翻訳`, `用い た`, `深 層`). Quy tắc proxy (chỉ sửa giá trị `input` của mảng lô và phần đoạn nguồn của request đơn, `request_text` gốc vẫn dùng cho khóa) xóa sạch. Bản dịch của đoạn sau chuẩn hóa không còn hỏng; không có đoạn nào bị bỏ hay lệch id.

### Thuật ngữ trong glossary

| Mẫu | Thuật ngữ Nhật trong bảng | Có trong nguồn sau bỏ dấu cách | Thiếu trong request (chỗ đáng lẽ phải có) | Được áp trong bản dịch |
|---|---|---|---|---|
| 932 `g-base` | 14 | 14 | 2 trong 47 lần xuất hiện | 58/59 (miss: mục tham khảo, đúng luật) |
| 932 `g-inject` | | | 0 | 59/59 |
| 936 `g-base` | 13 | 11 | 10 trong 82 lần xuất hiện | 89/97 |
| 936 `g-inject` | | | 0 | 94/97 (ba chỗ còn lại là "minh bạch" thay "tính minh bạch", "Captioner") |

Chèn glossary có ích nhưng ít, và chênh giữa hai lần chạy một phần là nhiễu LLM. Chi phí chèn gần bằng không. Vẫn đáng làm vì lỗi ở đây là thuật ngữ không nhất quán trong cả cuốn sách.

Đo lại bảng tự rút (lượt 0 gốc, lần `base`): **0 thuật ngữ Nhật trên 131 dòng**; lượt 0 viết tiếng Anh và trộn bảng ngành Anh, nên BabelDOC chỉ khớp được `GPT-4`, `LLM`, `Treviso`, `xTower`.

### Tỉ lệ độ dài và ngưỡng của lượt soát

Tỉ lệ (bản dịch / nguồn, đếm ký tự, đoạn thân bài), tính theo từng lần chạy:

| Mẫu | p5 | p50 | p95 | ngoài 0,5–1,7 |
|---|---|---|---|---|
| 932 | 1,20–1,26 | 2,17–2,37 | 3,50–3,52 | 31–32/36 |
| 936 | 0,94–0,96 | 1,80 | 3,04–3,13 | 67–69/121 |

Trong mười lần chạy, lượt soát có 36 lần sửa đáng xét; `acceptable()` (`review.py:110-113`) **từ chối 14** vì tỉ lệ so với nguồn là 1,73–3,20, mà tỉ lệ bản sửa / bản nháp của chính các lần đó là 0,91–1,18 (thực chất không sửa dài ra). 22 lần được nhận đều có tỉ lệ ≤ 1,67 (đoạn ngắn). Chưa tính các lần bị chặn vì lý do khác (placeholder, số).

**Đề xuất cho nguồn Nhật:** so độ dài bản sửa với **bản nháp** (cùng khoảng 0,5–1,7 hiện nay, kiểm đủ chặn bản sửa cụt hoặc phình), không so với nguồn; giữ thêm một cận dưới rộng so với nguồn (≥ 0,5) để chặn bản sửa rỗng. Với nguồn Anh không đổi.

### Tràn khung và cỡ chữ

Không có chữ nào ra ngoài trang (`spans_outside_page = 0`). Cỡ chữ trung bình (có trọng số số ký tự) bản dịch / bản gốc: 932 từ 8,42/8,21/7,98/7,97 xuống 8,05/7,82/7,84/7,57 (khoảng −4%). 936 co nhiều ở trang 5 (7,79 → 6,17, −21%): trang hình có chú thích và ô chữ dài trong bảng; còn lại −1% đến −10%. Đáng nhìn bằng mắt ở Gate.

### Thời gian và chi phí (cho ước tính mặc định ở phase 6)

| Mẫu | Trang | Chi phí | USD/trang | USD/1000 ký tự nguồn | Thời gian |
|---|---|---|---|---|---|
| 932 (lượt 0 tự rút) | 4 | 0,058 | 0,0145 | 0,0045 | 129 s |
| 932 (glossary viết tay) | 4 | 0,043–0,045 | 0,011 | 0,0033 | 89–103 s |
| 936 (glossary viết tay) | 7 | 0,086–0,090 | 0,0123–0,0129 | 0,0039–0,0041 | 112–128 s |

Dùng **0,013 USD/trang** (lượt 0 + dịch + soát), hay khoảng 0,004 USD cho mỗi 1000 ký tự nguồn, làm số đo cho ước tính; khoảng 30 s/trang hai cột ở qps 8. Tổng chi cả spike (mười lần chạy): **0,516 USD**, vượt ước tính dưới 0,1 USD của plan vì chạy thêm các biến thể để đo chuẩn hóa và chèn thuật ngữ (cùng một lần chạy lại khi cache BabelDOC trúng không tốn gì; `--ignore-cache` bắt buộc khi so chuẩn hóa).

## Font: ba lựa chọn (cần người dùng chọn)

Ảnh: `assets-261127-spike-tieng-nhat/font-glyph-compare.png` (cùng chuỗi kanji ở năm font) và `font-compare-p25.png` (trang tham khảo của `jxiv-1746` dựng ba lần).

Phát hiện: `GoNotoKurrent-Regular` và `-Bold` đã có sẵn **cả kana lẫn kanji**, nên chữ Nhật còn lại trong bản dịch (tên, trích dẫn, mục tham khảo) không bị mất chữ ở cấu hình hiện có. Chỗ khác nhau là **dáng chữ**: font hiện có vẽ kanji theo dạng Trung Quốc (直 có nét giữa nối, 令, 刃, 骨 theo kiểu giản), còn `SourceHanSansJP` vẽ dạng Nhật. Trên ba trang của 1746 chỉ có khoảng 70 ký tự Nhật được vẽ bằng font của lõi (phần còn lại dùng font nhúng sẵn của PDF), và không có chữ Nhật đậm nào.

| Lựa chọn | Thêm vào lõi | Kết quả đo |
|---|---|---|
| **A.** Giữ nguyên | 0 MB | Đủ chữ, kanji dáng Trung Quốc, cả chữ đậm (qua GoNotoKurrent-Bold) |
| **B.** Thêm `SourceHanSansJP-Regular` | 5,7 MB | Chữ thường dáng Nhật; chữ đậm vẫn dáng Trung Quốc (lẫn dáng trong cùng một từ) |
| **C.** Thêm `-Regular` và `-Bold` | 11,3 MB (≈1,7% của 674 MB) | Dáng Nhật cho cả chữ thường và chữ đậm |

Cách thử: bản vá ở đầu `run-spike.py` đặt font JP trước `SourceHanSansCN-Regular` trong danh sách "normal" (nơi `FontMapper` tìm đầu tiên cho chữ thường) và trước `GoNotoKurrent` trong "fallback"; chạy xác nhận `Source Han Sans JP Regul` được dùng (66–75 ký tự). Chưa kiểm chữ đậm Nhật thật trong PDF dịch vì mẫu không có.

**Đề xuất C**: chênh 5,6 MB so với B không đáng kể so với gói 674 MB, và tránh dáng lẫn lộn giữa chữ thường và chữ đậm. Quyết định thuộc người dùng.

## Hiện trạng ô bản gốc trong app (chưa sửa app)

Chưa mở app GUI. Đo thay bằng cùng pdfjs-dist 6.5 của app, đọc chữ CJK của sáu trang đầu, `getDocument({data})` như `viewer.ts:75` (không `cMapUrl`) so với có `cMapUrl`:

| PDF | không `cMapUrl` | có `cMapUrl` | PyMuPDF (chuẩn) |
|---|---|---|---|
| `jxiv-932` | **0** chữ Nhật trên cả 4 trang | 1775, 2394, 975, 0 | 1775, 2394, 975, 0 |
| `jxiv-936` | **0** | khớp chuẩn | khớp |
| `jxiv-1746` | **0** | khớp chuẩn | khớp |
| `digital-guidebook` | khớp chuẩn (nhưng cảnh báo thiếu `standardFontDataUrl`) | khớp | |

Hiện trạng: lớp chữ, chọn chữ và tìm kiếm trong ô bản gốc trả về rỗng với ba trong bốn PDF Nhật mẫu, và chỉ đúng khi có `cMapUrl` (đúng như phase 6 dự kiến; xác nhận phần cứng cần `cMapUrl`). Chọn chữ trong GUI chưa kiểm vì không mở app; kết quả suy ra từ engine đọc chữ giống hệt.

## Bố cục (mắt người)

Ảnh trong `assets-261127-spike-tieng-nhat/` (trái gốc, phải bản dịch, lần `g-inject`): `932-inject-p1.png`, `932-inject-p2.png`, `936-inject-p1.png`, `936-inject-p5.png`. PDF: `spike/out/tieng-nhat/jxiv-932-g-inject/jxiv-932.vi.mono.pdf`, `spike/out/tieng-nhat/jxiv-936-g-inject/jxiv-936.vi.mono.pdf` (cả bản `.dual.pdf`).

Điểm tốt: giữ hai cột và thứ tự đọc, tiêu đề dựng lại gọn, chú thích cuối trang đúng vị trí, trang bìa song ngữ của 936 giữ bố cục, công thức và hình không vỡ, tên người viết romaji (`Higashiyama Shohei`, `Yasunori Ozaki`).

Điểm không hoàn hảo (tôi thấy khi xem, không phải do tiếng Nhật riêng): thiếu dấu cách sau một số tiêu đề đứng liền thân bài ("Tóm tắtNghiên cứu...", "Từ khóaTạo ảnh"), `CommonArt β` mất ký tự β ở một chỗ ở trang bìa, chữ trong ô bảng nằm trong ảnh không dịch được (đúng), một cụm tiêu đề trang đầu bị ghép sai ("BánTHE INSTITUTE..."), tiêu đề mục "3." bị xuống dòng thành hai khối. Phần lớn có thể là điểm của BabelDOC với mọi ngôn ngữ nguồn; chưa so với đường tiếng Anh.

Bản nháp prompt chưa đạt hai luật: tên người ở dòng tác giả không có chữ gốc trong ngoặc ("Higashiyama Shohei ∗" thiếu `(東山翔平)`) và nhiều thuật ngữ không kèm gốc tiếng Anh lần đầu. Việc của phase 3.

## Gate

| Điều kiện | Kết quả |
|---|---|
| Bố cục hai mẫu được người dùng chấp nhận | **Chờ người dùng** xem ảnh/PDF ở trên |
| Sau chuẩn hóa: ≤ 2% đoạn thân bài còn chữ Nhật | 936: 0%. 932: 1/36 = 2,8% (câu ví dụ 「…」 cần giữ); gộp 1/157 = 0,6%. Đề xuất sửa phép đo (loại chữ trong 「」, “”) |
| Không đoạn nào gửi LLM còn dấu cách lạc | **Đạt**: 0/37, 0/42, 0/160, 0/167 |
| Người dùng chọn một trong ba lựa chọn font | **Chờ người dùng**; đề xuất C |
| Báo cáo có định dạng request, ngưỡng tỉ lệ độ dài, chi phí mỗi trang | **Đạt**: các mục trên |

Nếu bố cục không đạt: dừng plan theo mục Gate của phase 1.

## Cần người dùng quyết

1. Bố cục bản dịch có chấp nhận không (xem ảnh và PDF trên). Đây là điều kiện để làm phase 2 trở đi.
2. Font: A, B hay C (đề xuất C).
3. Chấp nhận sửa phép đo "đoạn còn chữ Nhật" để loại chữ trong 「」 và “” (932 đang 2,8% theo phép đo chặt).
4. Chi phí thật 0,013 USD/trang cao hơn ước tính 0,1 USD/spike của plan; trần 1 USD cho phase 7 còn đủ cho khoảng 75 trang nếu chạy một lần, ít hơn nếu chạy lại. Có nâng trần hay giảm số trang mẫu của phase 7 không.

## Câu hỏi còn mở

- GUI app chưa mở: hiện trạng chọn chữ, tô sáng và tìm kiếm trong ô bản gốc chỉ suy ra từ pdfjs-dist ở Node.
- Chưa so với cùng trang đường tiếng Anh nên chưa biết lỗi ghép tiêu đề ở trên là riêng tiếng Nhật hay chung.
- Bảng thuật ngữ viết tay chỉ 14–16 dòng; hiệu quả chèn glossary với bảng ngành đầy đủ (hàng trăm dòng, nhiều thuật ngữ trùng chuỗi con như 翻訳 và 機械翻訳) chưa đo.
- `digital-guidebook.pdf` (mục lục 目次, scan) chưa chạy trong spike; thuộc phase 4.
