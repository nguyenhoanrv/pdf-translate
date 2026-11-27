---
phase: 1
title: "Spike BabelDOC với nguồn tiếng Nhật"
status: completed
priority: P1
effort: "1.5d"
dependencies: []
---

# Phase 1: Spike BabelDOC với nguồn tiếng Nhật

## Goal

Chứng minh bằng bản dịch thật rằng BabelDOC dựng lại được PDF kỹ thuật tiếng Nhật chữ ngang với bố cục chấp nhận được, đo các lỗi đã biết từ mã nguồn, ghi định dạng thật của request mà proxy nhận, và để người dùng duyệt bằng mắt trước khi làm các phase sau.

## Bối cảnh đã kiểm (research/researcher-01, red team)

- BabelDOC 0.7.1 gần như bỏ qua `--lang-in`: chỉ dùng làm khóa cache; dò đoạn, ghép dòng, dàn chữ và chọn font chỉ nhìn `lang_out`. Nên `--lang-in ja --lang-out vi` chạy như EN→VI.
- Tham số sau `--` thắng tham số cứng: `opts.extra_args` được nối sau ở `pipeline.py:466`, và `ConfigManager` của pdf2zh_next dùng argparse thường (giá trị cuối thắng). `--min-text-length` là cờ thật (`pdf2zh_next/config/model.py:85`).
- Mỗi chỗ xuống dòng trong đoạn bị chèn một dấu cách, kể cả giữa hai chữ CJK (`rust/p2_stages/src/shared/layout_helper.rs:661-720`). Thuật ngữ vắt qua dòng không được BabelDOC đưa vào prompt.
- Đoạn dưới 5 ký tự không được dịch (`min_text_length=5`): tiêu đề như 概要, はじめに còn nguyên.
- Font đã cắt (`GoNotoKurrent` + `SourceHanSansCN-Regular`) phủ đủ kana và kanji JIS X 0208, nhưng kanji mang dáng Trung Quốc.
- Proxy của pipeline không có `dump_path` (`pipeline.py:757`; chỉ lệnh `proxy` riêng có, `cli.py:153`).

## Files to Create / Modify

- Create: `spike/tieng-nhat/run-spike.py` (script thử, không vào package)
- Create: `spike/tieng-nhat/system-ja-draft.txt` (prompt nháp cho spike)
- Create: `plans/reports/spike-261127-babeldoc-tieng-nhat.md`
- Mọi đầu ra của spike (PDF, dump, ảnh) nằm dưới `spike/out/tieng-nhat/` (`.gitignore:3` đã bỏ qua `spike/out/`).
- Local, không commit (`samples/` nằm trong `.gitignore:4`): `samples/ja/` chứa các PDF mẫu bên dưới.

## PDF mẫu (đã tải về và kiểm giấy phép, research/researcher-02)

| Tên trong `samples/ja/` | Nguồn | Giấy phép | Trang | Dùng cho |
|---|---|---|---|---|
| `jxiv-932.pdf` | `https://jxiv.jst.go.jp/index.php/jxiv/preprint/download/932/2623` | CC BY 4.0 | 4, hai cột | Mẫu chính; câu kết bằng "．", tiêu đề tham khảo "文 献" |
| `jxiv-936.pdf` | `https://jxiv.jst.go.jp/index.php/jxiv/preprint/download/936/2635` | CC BY 4.0 (tác giả khai) | 7, hai cột, có hình | Mẫu thứ hai |
| `jxiv-1746.pdf` | `https://jxiv.jst.go.jp/index.php/jxiv/preprint/download/1746/4548` | CC BY 4.0 | 25, một cột; trang 20–25 là tham khảo | Sách nhiều phần (`--append`) |
| `digital-guidebook.pdf` | `https://www.digital.go.jp/assets/contents/node/basic_page/field_ref_resources/c1959599-efad-472e-a640-97ae67617219/fe843dc6/20240610_resources_generalitve-ai-guidebook_01.pdf` | PDL1.0 | 59, có 目次 trang 4–6 | Trang mục lục, bản scan |

Bốn file đã được chép vào `samples/ja/` khi lập plan (2026-11-27, `git check-ignore` xác nhận không bị commit). Không commit PDF nào vào repo.

## Tasks & Steps

- [x] <!-- Red team: mẫu không có checksum -->Ghi sha256 của bốn file vào báo cáo spike; script và test sau này so sha256 trước khi dùng và in "skip" khi thiếu hoặc khác.
- [x] Viết `system-ja-draft.txt`: bản sao `prompts/system-vi.txt` đổi luật "giữ tiếng Anh" thành luật cho nguồn Nhật (tên người theo romaji của tài liệu, không có thì Hepburn, lần đầu kèm chữ gốc; thuật ngữ katakana và kanji dịch sang thuật ngữ Việt, lần đầu kèm gốc tiếng Anh trong ngoặc; mục tham khảo giữ nguyên văn; tiêu đề, chú thích dịch).
- [x] `run-spike.py` chạy pipeline thật trong cùng tiến trình trên `jxiv-932.pdf` và `jxiv-936.pdf` với tham số thêm sau `--`: `--lang-in ja --min-text-length 1 --custom-system-prompt <nháp>`. <!-- Red team: pipeline không có dump_path -->Để có dump request, script thay `pdf_translate.review.ProxyState` bằng lớp con đặt `dump_path` dưới `spike/out/tieng-nhat/` (proxy chạy trong tiến trình chính); không sửa `pipeline.py`.
- [x] <!-- Red team: định dạng glossary trong request -->Ghi vào báo cáo định dạng thật của request BabelDOC gửi tới proxy: request đơn và request lô, vị trí và tiêu đề mục glossary (có hay không khi BabelDOC không khớp thuật ngữ nào), chỗ chứa đoạn nguồn (`input` trong mảng JSON, phần sau `SINGLE_MARKER`, `review.py:59-60`). Phase 3 chỉ chèn thuật ngữ nếu định dạng này đủ rõ.
- [x] Đo và ghi vào báo cáo, theo từng trang. <!-- Red team: định nghĩa số đo -->"Đoạn" là một bản ghi của `paragraphs.json`; khi đếm chữ Nhật còn sót, bỏ phần trong ngoặc (chữ gốc kèm theo luật) và các mục tham khảo.
  - số đoạn thân bài còn chữ Nhật trong bản mono;
  - số đoạn có dấu cách lạc giữa hai chữ CJK trong `paragraphs.json` và trong request gửi LLM (dump);
  - số thuật ngữ của bảng thuật ngữ xuất hiện trong nguồn (sau khi bỏ dấu cách lạc) so với số được BabelDOC đưa vào prompt;
  - <!-- Red team: ngưỡng tỉ lệ độ dài -->tỉ lệ độ dài bản dịch / nguồn của mọi đoạn (phân vị 5, 50, 95) và số sửa của lượt soát bị `acceptable()` chặn (`review.py:110-113`, ngưỡng 0,5–1,7);
  - tràn khung và cỡ chữ bị co (so cỡ chữ trung bình bản dịch với bản gốc);
  - <!-- Red team: ước tính -->thời gian, chi phí mỗi trang và mỗi ký tự nguồn (dùng cho ước tính mặc định ở phase 6).
- [x] Thử cách giảm lỗi dấu cách lạc trong proxy theo đúng quy tắc phase 3 sẽ dùng: chỉ sửa giá trị `input` trong mảng JSON của request lô và phần đoạn nguồn của request đơn, xóa dấu cách giữa hai chữ CJK; chèn thêm vào mục glossary những thuật ngữ khớp với nguồn đã chuẩn hóa mà BabelDOC bỏ sót. `request_text` gốc vẫn dùng cho khóa và log. Đo lại hai số dấu cách và thuật ngữ.
- [x] <!-- Red team: chữ đậm không đổi font -->Dựng ba bản của một trang có tên người, tiêu đề đậm và mục tham khảo tiếng Nhật: font hiện có; thêm `SourceHanSansJP-Regular`; thêm `SourceHanSansJP-Regular` và `-Bold`, cả hai đặt trước `GoNotoKurrent` trong danh sách fallback. Chụp ảnh cho người dùng so, ghi tên font thật được dùng cho chữ thường và chữ đậm. <!-- Chưa làm: không mở GUI. Đo thay bằng pdfjs-dist 6.5 trong Node (`spike/tieng-nhat/pdfjs-text-check.mjs`): không `cMapUrl` thì 3/4 mẫu đọc 0 chữ Nhật; chọn chữ trong GUI chưa kiểm. --> <!-- Làm trên `jxiv-1746` trang 1, 20, 25 (mẫu 932/936 không có chữ Nhật đậm còn lại trong bản dịch): ảnh `font-compare-p25.png`, `font-glyph-compare.png`; chữ đậm Nhật thật chưa được dùng nên chỉ chứng minh bằng bảng glyph. -->
- [ ] Mở bản gốc và bản dịch trong app (chưa sửa app) để ghi lại hiện trạng ô bản gốc: chữ, chọn chữ, tìm kiếm. <!-- Chưa làm: không mở GUI. Đo thay bằng pdfjs-dist 6.5 trong Node (`spike/tieng-nhat/pdfjs-text-check.mjs`): không `cMapUrl` thì 3/4 mẫu đọc 0 chữ Nhật; chọn chữ trong GUI chưa kiểm. -->

## Gate (người dùng duyệt)

- Bố cục bản dịch của hai mẫu được người dùng chấp nhận sau khi xem.
- Sau khi chuẩn hóa trong proxy: không quá 2% đoạn thân bài còn chữ Nhật; không đoạn nào gửi LLM còn dấu cách lạc giữa chữ CJK.
- Người dùng chọn một trong ba lựa chọn font.
- Báo cáo có định dạng request, ngưỡng tỉ lệ độ dài đề xuất cho nguồn Nhật, và chi phí mỗi trang.

Nếu bố cục không đạt: dừng plan, báo người dùng kèm ảnh, chọn giữa đợi BabelDOC sửa phía Rust và hạ phạm vi xuống bản song ngữ dạng chữ (không dựng lại PDF).

## Kết quả (2026-11-27)

Bố cục tốt; Gate chờ người dùng duyệt bằng mắt và chọn font. Báo cáo, số đo, ảnh: `plans/reports/spike-261127-babeldoc-tieng-nhat.md`. Spike tốn 0,516 USD (ước tính ban đầu dưới 0,1).

Người dùng duyệt Gate ngày 2026-11-27: bố cục chấp nhận; chọn font **C** (thêm `SourceHanSansJP-Regular` và `-Bold`, cả hai đặt trước `SourceHanSansCN-Regular` ở danh sách "normal" và trước `GoNotoKurrent` ở "fallback"); phép đo "chữ Nhật còn sót" loại chữ trong 「」 và “”; trần 1 USD của phase 7 giữ nguyên. Ngưỡng độ dài lượt soát cho nguồn Nhật: so bản sửa với bản nháp (0,5–1,7), không so với nguồn.

## Verification

- `uv run python spike/tieng-nhat/run-spike.py samples/ja/jxiv-932.pdf samples/ja/jxiv-936.pdf` in từng số đo của Gate.
- Báo cáo `plans/reports/spike-261127-babeldoc-tieng-nhat.md` ghi sha256, số đo, định dạng request, ảnh so font, quyết định của người dùng.

## Risk Assessment

- Chi phí: hai mẫu 11 trang, ước dưới 0,1 USD; trần của cả plan là 1 USD cho lần chạy model thật.
- Dump chứa toàn văn: chỉ ghi dưới `spike/out/`, không chạy spike trên PDF riêng tư.
- Mô hình bố cục của BabelDOC nhận vùng chữ Nhật kém (chưa đo được từ mã): đây chính là điều Gate kiểm.
