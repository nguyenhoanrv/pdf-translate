# Brainstorm: thêm nguồn tiếng Nhật (Nhật → Việt)

Ngày 2026-11-27. Người dùng đã chọn: tài liệu kỹ thuật chữ ngang; tên riêng viết romaji; app tự nhận ngôn ngữ nguồn và cho sửa tay; tìm PDF tiếng Nhật giấy phép mở làm mẫu.

## Kết quả mong muốn

Người dùng mở một PDF kỹ thuật tiếng Nhật (có lớp chữ hoặc bản scan) trong app, app tự nhận là tiếng Nhật, dịch ra tiếng Việt giữ bố cục như đường tiếng Anh hiện nay, và mọi tính năng đọc (đọc song song, tô sáng chéo, thanh chọn chữ, Giải thích, chat, ghi chú, sửa và dựng lại, sách dài nhiều phần, thư viện và đồng bộ) chạy được với bản gốc tiếng Nhật.

## Ràng buộc

- Một đường xử lý duy nhất, tham số theo ngôn ngữ nguồn (`en`, `ja`); đường tiếng Anh giữ nguyên hành vi và kết quả.
- Vẫn dựa trên BabelDOC/pdf2zh_next (`--lang-in ja`), RapidOCR PP-OCRv6 cho scan, BYOK, không backend dịch.
- Kích thước gói lõi tăng có đo đạc (hiện 674 MB, đã cắt font Nhật); Windows và macOS cùng có tính năng.
- Dùng thư viện chuẩn khi có (nhận diện chữ, romaji…), mã tự viết chỉ cho logic riêng của app.

## Ngoài phạm vi

- Chữ dọc (tategaki), manga, furigana trình bày lại.
- Nguồn Trung, Hàn hay ngôn ngữ khác; đích khác tiếng Việt.
- Giao diện app bằng tiếng Nhật.
- PDF trộn Anh và Nhật được xử lý như một ngôn ngữ chính (theo kết quả nhận diện), không dịch theo từng đoạn.

## Những chỗ đang cứng tiếng Anh (đã kiểm trong mã)

| Chỗ | Bằng chứng | Việc cần làm |
|---|---|---|
| Gọi BabelDOC | `src/pdf_translate/pipeline.py:449` truyền `--lang-in en` | Truyền theo ngôn ngữ nguồn |
| Font lõi | `babeldoc_fonts.py` `KEEP_FONTS` cắt font Nhật (docstring đã dự kiến `JP_FONT_FAMILY`) | Giữ font Nhật cần thiết, đo gói, sửa `app/scripts/build-core.py` theo |
| OCR | `ocr.py:63`, `cli.py:96` từ chối mọi `lang` khác `eng`; `rapid_engine.py`, `imagepage/rapid.py` lọc bỏ chữ CJK | Cho `jpn`, giữ chữ Nhật khi nguồn là Nhật |
| Prompt | `prompts/system-vi.txt`, `chat-vi.txt`, `explain-vi.txt`, `image-page-vi.txt`, prompt trong `glossary.py`, `review.py`, `imagepage/translate.py` đều nói "bản gốc tiếng Anh" và luật giữ tiếng Anh | Bộ prompt theo ngôn ngữ nguồn; luật Nhật: tên riêng romaji, katakana mượn dịch sang thuật ngữ Việt, tên sản phẩm giữ dạng Latin chính thức |
| Bảng thuật ngữ ngành | `data/ai-vi.csv` chỉ có nguồn Anh | Bảng `ja` cho ngành (dựng từ bảng Anh qua cầu nối, có soát) |
| Luật đoán của glossary và review | `glossary.py:98,113,195` (nối gạch nối, tiêu đề Appendix, chữ hoa = tên riêng); `review.py:72-75` (mẫu tác giả, hội nghị, từ chức năng tiếng Anh) | Nhánh cho tiếng Nhật (参考文献, 付録, mẫu trích dẫn Nhật) |
| Trang mục lục | `tocpage/detect.py:27` chỉ nhận "contents"; `ALNUM_RE` không có chữ Nhật; `render.py` so khớp theo khoảng trắng | Thêm 目次, 図目次, 表目次; so khớp không dựa khoảng trắng |
| Trang ảnh (scan dựng lại) | `imagepage/layout.py`, `render.py` dựa vào "từ" cách nhau bằng khoảng trắng của nguồn | Kiểm với khung chữ Nhật của RapidOCR, sửa chỗ giả định từ |
| Trình đọc | `app/src/pdf/viewer.ts` không đặt `cMapUrl`/`standardFontDataUrl` cho pdfjs-dist 6.5 | Đóng gói cMaps để PDF Nhật dùng CMap Adobe hiện đúng |
| Nhãn ô | `app/src/reader/pane-head.tsx:26` cứng "EN" | Lấy từ ngôn ngữ nguồn của tài liệu |
| Chạy lõi từ app | `app/src-tauri/src/translate.rs:289-325` không truyền ngôn ngữ | Truyền ngôn ngữ đã nhận/đã sửa; lưu vào mục thư viện (và đồng bộ D1) |

## Phương án đã so sánh

**A. Tham số hoá ngôn ngữ nguồn suốt đường dịch (chọn).** Một cờ `--source-lang auto|en|ja` ở CLI, lõi nhận diện khi `auto`, mỗi thành phần ở bảng trên chọn prompt, bảng thuật ngữ, font và luật đoán theo ngôn ngữ. Dựa vào giả định BabelDOC tách đoạn và dựng lại PDF Nhật chữ ngang đủ tốt; hỏng đầu tiên nếu bước dựng lại làm vỡ bố cục trang Nhật dày chữ (cần kiểm sớm bằng spike trước khi làm phần còn lại).

**B. Dịch bắc cầu Nhật → Anh → Việt.** Dùng lại toàn bộ đường tiếng Anh. Dựa vào giả định chất lượng qua hai lần dịch vẫn chấp nhận được; hỏng đầu tiên ở thuật ngữ và tên riêng (mất ngữ cảnh Nhật, katakana bị dịch hai lần), chi phí gần gấp đôi, PDF dựng lại hai lần. Loại.

Better approaches: none — phương án được yêu cầu (dịch thẳng Nhật→Việt) chính là phương án A; B chỉ rẻ công lúc đầu nhưng kém ở mọi tiêu chí chất lượng và chi phí.

## Tiêu chí nghiệm thu

1. Spike: một PDF kỹ thuật tiếng Nhật có lớp chữ dịch qua BabelDOC `--lang-in ja` cho bố cục chấp nhận được (người dùng xem và đồng ý) trước khi làm tiếp.
2. CLI: `pdf-translate translate <pdf Nhật>` tự nhận `ja`, ra bản Việt; bản dịch không còn chữ Nhật trừ chỗ luật cho phép; tên người viết romaji.
3. Scan tiếng Nhật: OCR bằng RapidOCR giữ chữ Nhật, dịch được, trang ảnh dựng lại không vỡ.
4. Bảng thuật ngữ rút từ tài liệu Nhật có cặp Nhật→Việt hợp lý; bảng ngành `ja` được áp.
5. Trang 目次 được nhận và vẽ lại như trang Contents.
6. App: hộp thoại dịch hiện ngôn ngữ đoán được và cho đổi; ô bản gốc hiện "JA" và chữ Nhật đúng (kể cả PDF dùng CMap Adobe); tô sáng chéo, chọn chữ → Giải thích/chat, ghi chú, sửa và dựng lại, thêm phần sách chạy với nguồn Nhật.
7. Đường tiếng Anh: toàn bộ test hiện có qua; một lần dịch tiếng Anh thật cho kết quả như trước.
8. Gói lõi macOS và Windows có tính năng; mức tăng kích thước được đo và ghi lại.
9. Có ít nhất một PDF Nhật giấy phép mở trong `samples/` (ghi nguồn và giấy phép).

## Rủi ro còn mở

- Chất lượng dựng lại của BabelDOC với trang Nhật dày chữ chưa đo (tiêu chí 1 kiểm sớm).
- Bản Việt dài hơn bản Nhật nhiều (chữ Nhật đặc), dễ tràn khung và phải co chữ nhỏ.
- Tăng kích thước gói do font Nhật (Source Han/Noto Sans JP khoảng 10–20 MB mỗi kiểu).
- Chi phí dịch thử thật: đề xuất giữ trần 1 USD như kế hoạch sách dài.
