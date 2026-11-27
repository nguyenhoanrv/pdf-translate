# Nghiên cứu 02: pdf.js cho PDF tiếng Nhật, nhận diện ngôn ngữ nguồn, romaji, file mẫu, quy ước thuật ngữ

Ngày: 2026-11-27. Phạm vi: chỉ nghiên cứu, không sửa code.

## Khuyến nghị (xếp hạng, đọc phần này là đủ để lập kế hoạch)

1. **pdf.js:** Nên chép bốn thư mục `cmaps`, `standard_fonts`, `wasm`, `iccs` của pdfjs-dist vào `dist/pdfjs/` bằng `vite-plugin-static-copy`. Sau đó truyền cùng một hằng số tùy chọn vào cả ba chỗ gọi `getDocument`. Đồng thời phải **thêm `'self'` vào `connect-src`** trong CSP của Tauri; nếu thiếu bước này thì trên macOS các file CMap bị chặn và lỗi không hiện ra.
2. **Nhận diện ngôn ngữ:** Không cần thư viện. Chỉ cần đếm tỉ lệ ký tự kana trên tổng số chữ cái (kana, Hán tự và Latin) trong text lấy từ PyMuPDF. Nếu kana chiếm từ 5% trở lên thì coi là `ja`. Không được dùng quy tắc "Latin chiếm đa số thì là EN", vì bài báo tiếng Nhật có tới 52–71% ký tự Latin (đã đo, xem mục 2).
3. **Romaji:** Không viết code. Để prompt LLM xử lý tên riêng, kèm quy tắc ưu tiên romaji mà chính tài liệu đã ghi. Không thêm pykakasi hay cutlet.
4. **File mẫu:** Dùng Jxiv 932 (4 trang) làm mẫu chính và Jxiv 936 (7 trang) làm mẫu phụ, cả hai đều CC BY 4.0, chữ ngang, hai cột. Mẫu có 目次 và dùng để thử bản scan là sách hướng dẫn của デジタル庁 (giấy phép PDL1.0, tương thích CC BY 4.0). Sách này dài 59 trang nên chỉ cắt khoảng trang 1–15.
5. **Thuật ngữ:** Dịch theo nghĩa sang thuật ngữ tiếng Việt đã chuẩn hóa. Ghi gốc tiếng Anh trong ngoặc ở lần xuất hiện đầu tiên. Từ viết tắt giữ nguyên.

## 1. pdfjs-dist 6.5 (bản khóa 6.5.438, `app/package-lock.json:6458`)

**Tùy chọn có sẵn** (trích từ `types/src/display/api.d.ts:69-110` trong tarball 6.5.438):
- `cMapUrl` và `cMapPacked`: `cMapPacked` mặc định là `true`.
- `standardFontDataUrl`.
- `wasmUrl`: tùy chọn mới, dùng cho các bộ giải mã openjpeg (ảnh JPX), jbig2 và qcms.
- `iccUrl`: tùy chọn mới, trỏ tới hồ sơ màu CMYK.
- `useSystemFonts`: mặc định là `true` trên web.

Mọi URL đều phải kết thúc bằng `/`. Nếu thiếu, pdf.js ném lỗi "Invalid factory url" (`src/display/api_utils.js:97-105`).

**Vì sao CMap quyết định cả text layer.** Cả ba bài Jxiv dưới đây đều dùng font CID `HaranoAji…-Identity-H` mà **không có ToUnicode** (đã kiểm bằng `pdffonts`, cột `uni` = `no`). Với loại font này, pdf.js lấy Unicode bằng cách dựng tên `Adobe-Japan1-UCS2` rồi tải file `.bcmap` tương ứng (`src/core/evaluator.js:4003-4024`, tag v6.5.438). Nếu không có `cMapUrl`, phần chữ vẫn được vẽ (vì font đã nhúng), nhưng text layer, tìm kiếm và bôi đen sẽ ra ký tự sai. Các CMap định sẵn như `UniJIS-UCS2-H` và `90ms-RKSJ-H` cũng nằm trong `cmaps/`, thư mục này có 169 file.

**Font CJK không nhúng.** pdf.js 6.5 đã có sẵn bảng thay thế (`src/core/font_substitutions.js:371-430`): `HeiseiMin-W3`, `HeiseiKakuGo-W5` và `KozMin*`/`KozGo*` được ánh xạ sang font cài sẵn trên máy, cụ thể là Hiragino và Yu trên macOS, Yu, Meiryo và MS trên Windows. Vì vậy không cần đóng gói font CJK. `standard_fonts` chỉ chứa font Latin (Foxit/Liberation), cần cho trường hợp như `ArialMT` không nhúng trong file của デジタル庁.

**Chỗ cần đặt tùy chọn.** Có ba chỗ gọi `getDocument` và nên dùng chung một hằng số (DRY):
- `app/src/pdf/viewer.ts:75`, tức `getDocument({ data })`.
- `app/src/library/doc-cover.ts:130`, chỗ vẽ ảnh bìa.
- `app/src/dialogs/pdf-chars.ts:21`, chỗ đếm chữ. Chỗ này cần CMap thì mới đếm đúng.

`workerSrc` đang được gán lặp lại ở cả ba file. Có thể chuyển cả nó vào cùng module mới:

```ts
const base = new URL(`${import.meta.env.BASE_URL}pdfjs/`, location.href).href;
export const PDFJS_ASSETS = { cMapUrl: `${base}cmaps/`, cMapPacked: true, standardFontDataUrl: `${base}standard_fonts/`,
  wasmUrl: `${base}wasm/`, iccUrl: `${base}iccs/` } as const;   // getDocument({ data, ...PDFJS_ASSETS })
```

Fixture Node `app/src/pdf/fixtures/tiny-pdf.ts:26` (bản legacy, `useWorkerFetch: false`) chỉ cần các tùy chọn này nếu viết test cho tiếng Nhật. Khi đó truyền đường dẫn file có `/` ở cuối. Phần này chưa thử.

**CSP: đây là bẫy chính.** Hiện tại `app/src-tauri/tauri.conf.json:23` có `connect-src ipc: http://ipc.localhost`, tức là không có `'self'`. Theo `src/display/api.js:316-349`, pdf.js chỉ tải file từ worker khi URL dùng giao thức http(s) (`dom_utils.js:197-204`).
- **macOS:** origin là `tauri://localhost`, nên pdf.js chuyển sang `DOMBinaryDataFactory` trên luồng chính và dùng XHR (`dom_utils.js:27-52`). XHR chịu ràng buộc của `connect-src`, nên sẽ bị chặn.
- **Windows:** origin là `http://tauri.localhost`, nên worker tự `fetch`.

Cách sửa: dùng `connect-src 'self' ipc: http://ipc.localhost`. CSP đã có sẵn `'wasm-unsafe-eval'`. Sau khi sửa cần chạy thử trên cả hai hệ điều hành, cả bản build lẫn `tauri dev`.

**Cách chép file, xếp hạng.**
1. **`vite-plugin-static-copy` 4.1.1** (MIT, khoảng 3,1 triệu lượt tải mỗi tuần, hỗ trợ Vite 6–8, cần Node từ 22; CI đang dùng Node 22 ở `.github/workflows/build.yml:51`, máy local là Node 24). Plugin phục vụ file trực tiếp khi chạy dev và chép file khi build. Cấu hình: `viteStaticCopy({ targets: [{ src: "node_modules/pdfjs-dist/{cmaps,standard_fonts,wasm,iccs}/*", dest: "pdfjs", rename: { stripBase: 2 } }] })`. Từ bản v4 plugin luôn giữ nguyên cấu trúc thư mục, nên phải dùng `stripBase` (theo CHANGELOG 4.0.0). Sau khi build lần đầu cần kiểm cây `dist/pdfjs/`.
2. **Thư mục `public/`** (hiện đang trống): phải commit khoảng 3,8 MB file nhị phân của thư viện bên ngoài. Khi nâng pdfjs-dist mà quên chép lại thì file wasm sẽ lệch phiên bản với worker. Chỉ chọn cách này nếu không muốn thêm devDependency.

**Kích thước** (đo trên tarball 6.5.438): `cmaps` 1,6 MB, `standard_fonts` 816 KB, `wasm` 1,4 MB, `iccs` 20 KB. Tổng khoảng 3,8 MB trước khi nén, không đáng kể so với gói lõi 674 MB.

## 2. Nhận diện ngôn ngữ nguồn

| Phương án | Kích thước | Giấy phép, so với AGPL | EN và JA | Ghi chú |
|---|---|---|---|---|
| **Đếm tỉ lệ ký tự theo dải Unicode (stdlib `re`)** | 0 | Không có vấn đề | Gần như tất định | Hán tự nhiều mà không có kana thì báo "zh?" (không hỗ trợ) |
| fast-langdetect 1.2.0 | wheel 774 KB, RAM 45–60 MB (model lite) | Code MIT; model fastText CC BY-SA 3.0, phải ghi công | Tốt | Model full 126 MB phải tải từ mạng, mâu thuẫn với chủ trương không backend |
| lingua-language-detector 2.2.0 | **wheel 168 MB** | Apache-2.0, tương thích | Rất tốt | Quá nặng so với công sức đã bỏ để giảm kích thước gói |
| langdetect 1.0.9 | 969 KB | Apache-2.0 | Tạm được | Bản phát hành cuối năm 2021, kết quả ngẫu nhiên nếu không đặt seed |

**Đã đo thử** bằng `pdftotext` và stdlib `re`, đếm theo các dải kana `぀-ヿ`, Hán tự `一-鿿` và Latin (kèm dải có dấu tiếng Việt):
- Ba bài Jxiv: kana chiếm 19–29% nhưng **Latin chiếm 52–71%**, do có tài liệu tham khảo, công thức và tên mô hình.
- Sách của デジタル庁: kana 60%.
- Bài Jxiv 682 (viết bằng tiếng Anh) và style guide tiếng Việt của Microsoft: kana 0%.

Quy tắc `kana ≥ 5% và (kana + Hán) ≥ 20%` cho kết quả đúng ở cả 12 lần thử (6 file, mỗi file chạy với toàn văn và với riêng trang 1). Nên lấy mẫu vài trang đầu bằng PyMuPDF `page.get_text()`. Gói `regex` vốn có trong `uv.lock` (hỗ trợ `\p{Hiragana}`), nhưng dải Unicode của stdlib đã đủ dùng. Lưu ý thêm: `src/pdf_translate/pipeline.py:449` đang ghi cứng `--lang-in en`.

## 3. Romaji cho tên người Nhật

Không cần code. Hai lý do:
- Tên viết bằng Hán tự có nhiều cách đọc (ví dụ 和子 có thể là Kazuko hoặc Wako). Cả bộ đọc theo từ điển lẫn LLM đều chỉ đoán.
- Bài báo tiếng Nhật thường đã ghi sẵn romaji của tên tác giả trong phần tiếng Anh hoặc email, ví dụ `shohei.higashiyama@…` của bài Jxiv 932.

Đề xuất quy tắc cho prompt: ưu tiên romaji đã có trong tài liệu; nếu không có thì phiên âm theo kiểu Hepburn và ghi chữ Hán gốc trong ngoặc ở lần đầu. Bảng thuật ngữ mà BabelDOC tự rút ra (`--term-openaicompatible`) sẽ giữ cách viết thống nhất trong cả tài liệu.

Nếu sau này cần kiểm tra glossary bằng code:

| Thư viện | Giấy phép | Kích thước và phụ thuộc |
|---|---|---|
| pykakasi 2.3.0 | GPL-3.0-or-later, kết hợp được với AGPL-3.0 | wheel 2,3 MB, kèm jaconv và deprecated; bản phát hành gần nhất là 2024-06 |
| cutlet 0.5.2 | MIT | Kéo theo fugashi (MeCab), cộng thêm `unidic-lite` khoảng **250 MB** sau khi cài, hoặc `unidic` 770 MB |

Nếu bắt buộc phải chọn thì chọn pykakasi. cutlet chỉ đáng dùng nếu cần ghép theo cách phân tách từ của MeCab.

## 4. File mẫu có giấy phép mở (đã tải về và kiểm bằng poppler)

| # | Tên, đường dẫn | Giấy phép | Số trang và đặc điểm |
|---|---|---|---|
| A | 東山翔平「大規模言語モデル時代の機械翻訳の展望」 — PDF: https://jxiv.jst.go.jp/index.php/jxiv/preprint/download/932/2623 (trang giới thiệu: /preprint/view/932) | CC BY 4.0, ghi trên trang view, liên kết tới https://creativecommons.org/licenses/by/4.0/ | 4 trang, hai cột, LaTeX qua dvipdfmx, HaranoAji Identity-H không có ToUnicode, nên là bài thử chuẩn cho CMap |
| B | 尾崎安範 ほか「CommonArt β: 国産大規模言語モデルによる透明性の高い画像生成用拡散トランスフォーマー」 — PDF: https://jxiv.jst.go.jp/index.php/jxiv/preprint/download/936/2635 | CC BY 4.0 (trang view/936) | 7 trang, hai cột, có ảnh (2,8 MB), định dạng 信学技報 |
| C | 新美潤一郎「大規模言語モデルの構造的問題としてのハルシネーションの不可避性についての一考察」 — PDF: https://jxiv.jst.go.jp/index.php/jxiv/preprint/download/1746/4548 | CC BY 4.0 (trang view/1746) | 25 trang, một cột, dài hơn mức 20 trang |
| D | デジタル庁「テキスト生成AI利活用におけるリスクへの対策ガイドブック（α版）」 — PDF: https://www.digital.go.jp/assets/contents/node/basic_page/field_ref_resources/c1959599-efad-472e-a640-97ae67617219/fe843dc6/20240610_resources_generalitve-ai-guidebook_01.pdf | PDL1.0: https://www.digital.go.jp/copyright-policy, tương thích CC BY 4.0 theo https://www.digital.go.jp/resources/open_data/public_data_license_v1.0 ; nếu chỉnh sửa hay cắt trang thì phải ghi rõ | 59 trang, xuất từ Word, A4, một cột, **có 目次 kèm dấu chấm dẫn ở trang 4–5 của PDF**, có ArialMT không nhúng |

- Không bài Jxiv nào có 目次.
- **Bản scan:** nên rasterize trang 1–10 của D, gồm bìa, 目次 và phần thân một cột chữ sạch. Bài A hợp làm mẫu scan hai cột.
- Chưa tìm được file có giấy phép mở dùng CMap `90ms-RKSJ-H`/`UniJIS-UCS2-H` với font **không nhúng**. Nên tự tạo fixture nhỏ theo kiểu `tiny-pdf.ts`, dùng Type0 + `/Encoding /UniJIS-UCS2-H` + `HeiseiMin-W3` không nhúng.
- Bài Jxiv 682 (CC BY-SA) viết bằng tiếng Anh nên loại. Bài 1268 (BY-NC-ND) và 2676 (BY-NC-SA) cũng loại vì không cho phép dùng thương mại hoặc cấm chỉnh sửa.

## 5. Quy ước dịch thuật ngữ IT từ tiếng Nhật sang tiếng Việt

- **Từ mượn viết bằng katakana:** dịch về thuật ngữ tiếng Việt tương ứng với từ tiếng Anh gốc, ví dụ データベース thành "cơ sở dữ liệu", アルゴリズム thành "thuật toán". Không phiên âm katakana.
- **Thuật ngữ viết bằng Hán tự:** dùng thuật ngữ tiếng Việt đã chuẩn hóa, ví dụ 機械学習 thành "học máy", 深層学習 thành "học sâu". Đây là tên các bài trên Wikipedia tiếng Việt. Không đọc theo âm Hán Việt kiểu "cơ giới học tập".
- **Ghi gốc tiếng Anh:** văn bản kỹ thuật tiếng Việt thường ghi từ gốc tiếng Anh trong ngoặc ở lần xuất hiện đầu tiên, ví dụ "học máy (machine learning)". Từ viết tắt (RPC, HTML, TCP/IP, LLM) giữ nguyên như bản tiếng Anh. Phần trong ngoặc chỉ để chú thích, bỏ đi thì nghĩa câu không đổi. Nguồn: Microsoft Vietnamese Style Guide, các mục "Unlocalized acronyms" và "Parentheses" (https://download.microsoft.com/download/b/f/e/bfecb1b4-21ab-48fd-a48c-c2471b026f8f/vie-vnm-StyleGuide.pdf); hướng dẫn tiếng Việt của Gengo và Proton cũng quy định ghi trong ngoặc ở lần đầu.

Cần lưu ý khi viết prompt: nguồn tiếng Nhật thường không có từ tiếng Anh, nên LLM phải tự suy ra từ gốc tiếng Anh của katakana. Vì vậy chỉ nên ghi từ gốc trong ngoặc khi chắc chắn.

## Độ tin cậy nguồn và giới hạn

- **Nguồn chính:** mã nguồn pdf.js tại tag `v6.5.438` trên GitHub và file type trong tarball npm cùng phiên bản (độ tin cậy cao nhất). Context7 không có trong phiên này nên không dùng; hook chặn đọc `node_modules/`, nên tôi tải tarball riêng để đọc.
- **Chưa chạy thực tế trong app:** việc thay CSP, cây thư mục do `stripBase` tạo ra, và cách Tauri trên Windows gắn CSP cho worker.
- Kích thước và giấy phép thư viện Python lấy từ PyPI JSON.
- Giấy phép Jxiv lấy từ liên kết CC trên từng trang preprint.

## Câu hỏi còn mở

1. Sách D có nội dung của bên thứ ba (trích điều khoản của OpenAI). PDL1.0 loại trừ những phần mang ghi chú quyền riêng. Có chấp nhận dùng D làm fixture công khai không, hay chỉ dùng nội bộ?
2. Bài B mang tiêu đề 信学技報 (IEICE). Giấy phép CC BY trên Jxiv do tác giả tự khai. Có cần xác minh thêm với IEICE trước khi commit file vào repo không?
3. Có bỏ `iccs` (20 KB) theo YAGNI không? Tôi đề xuất giữ lại, vì cùng một glob chép và không tốn công thêm.

Status: DONE_WITH_CONCERNS
Summary: pdf.js cần cmaps/standard_fonts/wasm/iccs (khoảng 3,8 MB), chép bằng vite-plugin-static-copy, truyền vào 3 chỗ gọi getDocument, và CSP phải thêm 'self' vào connect-src. Nhận diện EN/JA bằng tỉ lệ kana (đã đo trên 6 file), romaji để prompt xử lý, có 3 bài Jxiv CC BY và 1 tài liệu デジタル庁 PDL1.0 có 目次.
Concerns/Blockers: Chưa chạy thử trong app các phần CSP, stripBase và worker trên Windows; chưa có file mẫu thật dùng font CJK không nhúng với CMap định sẵn, nên cần tự tạo fixture.
