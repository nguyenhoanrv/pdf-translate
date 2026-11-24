# Kiểm chứng giả định kỹ thuật của plan "Áp bản redesign vào app"

Ngày: 2026-11-24. Phạm vi: 10 giả định do người lập plan nêu. Không sửa file nào của dự án; file nháp nằm trong scratchpad `verify/`.

**Cách lấy bằng chứng.** Hook `scout-block` của máy chặn đọc trực tiếp `node_modules/`, `.venv/` và đường dẫn có chữ `dist`, nên:
- Phiên bản gói đã cài lấy từ `app/package-lock.json`.
- Định nghĩa và mã nguồn thư viện JS lấy từ unpkg, hoặc từ tag GitHub đúng phiên bản (`react-resizable-panels@4.24.1`).
- Mã Python của `pdf2zh_next` và `babeldoc` đọc qua `uv run python -c "inspect.getsource(...)"`.
- Registry shadcn lấy từ `https://ui.shadcn.com/r/styles/base-nova/<tên>.json`. Đã đối chiếu với `npx shadcn@4.23.0 view` và hai nguồn khớp nhau.

## Bảng tóm tắt

| # | Giả định | Kết luận | Plan cần đổi |
|---|---|---|---|
| 1 | 13 component có trong base-nova | ĐÚNG | sonner kéo theo `next-themes`; chart ghim `recharts@3.8.0`; sidebar có phím ⌘B và các hằng số riêng |
| 2 | resizable 25–75 %, phím, bấm đúp về 50 % | ĐÚNG | Bấm đúp trả về `defaultSize`; hiện tại `defaultSize` là 100 %/0 %, nên phải đặt 50 % |
| 3 | Hai gói font có trên npm, có tiếng Việt | ĐÚNG | Không |
| 4 | `title`/`title_vi` lấy từ bộ nhớ dịch, không gọi LLM thêm | MỘT PHẦN | Chọn tiêu đề theo `layout_label` của BabelDOC trong `paragraphs.json`, bỏ cách lấy "dòng chữ lớn nhất" |
| 5 | Chạy lại sau lỗi hoặc hủy thì dịch tiếp | MỘT PHẦN | Câu "lõi tự dùng bộ nhớ bản dịch nên chạy tiếp" ở phase 5 sai cơ chế, và có nhiều trường hợp không dịch tiếp được |
| 6 | Đọc `cost_usd` cộng dồn giữa lúc chạy | ĐÚNG, kèm điều kiện | Đọc không khóa; đặt hàm đọc trong `_translate`; dùng đúng công thức tổng cuối |
| 7 | Mục lục tự tạo theo cỡ chữ PDF.js | MỘT PHẦN | Ưu tiên `layout_label` "title" của BabelDOC; cỡ chữ chỉ làm dự phòng |
| 8 | Nối `review.jsonl` với đoạn qua `source_key` | MỘT PHẦN | Cần chỉ mục theo khóa (một khóa ứng với nhiều đoạn), lọc trùng giữa các lần chạy, và thêm `source_key` vào lõi |
| 9 | Có chỗ nghe đổi trang để lưu `last_page` | ĐÚNG | Không |
| 10 | Tauri 2 có `minWidth` | ĐÚNG | Không |

---

## 1. Component shadcn của base-nova: ĐÚNG

Cả 13 URL `https://ui.shadcn.com/r/styles/base-nova/{sonner,toggle-group,toggle,sidebar,sheet,drawer,switch,card,dropdown-menu,skeleton,kbd,chart,hover-card}.json` đều trả HTTP 200. `npx shadcn@4.23.0 view drawer chart sonner` (chạy trong `app/`) ra đúng các phụ thuộc như bảng dưới.

| Component | Gói npm | registryDependencies | Primitive | React 19 |
|---|---|---|---|---|
| sonner | `sonner`, **`next-themes`** | không | `sonner` | sonner 2.0.8 peer `^18 \|\| ^19`; next-themes 0.4.6 peer `^16.8…^19` |
| toggle-group | `cn` | toggle | `@base-ui/react/toggle-group` | có |
| toggle | `cn` | không | `@base-ui/react/toggle` | có |
| sidebar | `cn` | button, input, separator, sheet, skeleton, tooltip, use-mobile | `merge-props`, `use-render` | có |
| sheet | `cn` | button | `@base-ui/react/dialog` | có |
| drawer | `cn`, `@base-ui/react` | không | **`@base-ui/react/drawer`** (không dùng `vaul`) | có |
| switch, card, skeleton, kbd | `cn` | không | Base UI hoặc thẻ HTML | có |
| dropdown-menu | `cn` | không | `@base-ui/react/menu` | có |
| hover-card | `cn` | không | `@base-ui/react/preview-card` | có |
| chart | `cn`, **`recharts@3.8.0`** | card | `recharts` | recharts 3.8.0 peer `react ^16.8…^19`, cần thêm `react-is` (npm 11 tự cài peer) |

- Bản `@base-ui/react` đã cài là 1.9.0 (theo `package-lock.json`). `npm view @base-ui/react@1.9.0 exports` có đủ `./drawer`, `./preview-card`, `./toggle-group`, `./toggle`, `./switch`, `./menu`, `./merge-props`, `./use-render`.
- `IconPlaceholder` trong file registry được CLI đổi sang lucide (`components.json` có `iconLibrary: "lucide"`). Các file đã cài như `src/components/ui/dialog.tsx` đều import `lucide-react`, nên không còn `IconPlaceholder` nào.

**Plan cần đổi**

- **sonner**: `sonner.tsx` gọi `useTheme` của `next-themes`. App dùng `ThemeProvider` tự viết (`src/components/theme-provider.tsx`) và không có provider của `next-themes`. Vì vậy `theme` luôn mặc định là `"system"`. Khi người dùng chọn Tối mà hệ thống đang Sáng, toast vẫn sáng. Phase 1 hoặc 3 cần sửa `components/ui/sonner.tsx` để đọc `settings.theme` của app, rồi gỡ `next-themes` khỏi `package.json`.
- **chart**: CLI ghim `recharts@3.8.0`, trong khi bản mới nhất là 3.11.1 (`npm view recharts version`). Tiêu chí ở phase 13 "`npm outdated` không còn gói mới thêm bị cũ" sẽ không đạt. Cần nâng `recharts` lên bản mới nhất ngay sau `shadcn add chart`.
- **sidebar**: các hằng số trong file là `SIDEBAR_KEYBOARD_SHORTCUT = "b"` (⌘B), `SIDEBAR_COOKIE_NAME` (ghi `document.cookie`) và `SIDEBAR_WIDTH = "16rem"`. Hook `use-mobile` dùng mốc 768px, không khớp các mốc 900/760/560 của design. Nếu giữ `sidebar`, phải đổi phím thành ⌘\ và bỏ cookie. Điều này củng cố rủi ro mà phase 1 đã ghi.
- **Thứ tự cài**: `sidebar` kéo theo `button`, `input`, `separator`, `tooltip`, đều là file đã có. Hãy cài mọi component trước khi sửa `button.tsx`, hoặc trả lời "không" khi CLI hỏi ghi đè. Nếu không, phần tùy biến của bước 4 có thể bị mất.

## 2. react-resizable-panels 4.24.1: ĐÚNG

Bản đã cài là 4.24.1 (`package-lock.json`). Bằng chứng lấy từ README của gói (unpkg) và mã nguồn ở tag `4.24.1` trên GitHub.

- **Kích thước theo phần trăm**: README dòng 602–603 và 650–666 ghi rằng chuỗi không có đơn vị, hoặc có `%`, là phần trăm (`minSize="25%"`, `maxSize="75%"`); còn số là pixel. App đang dùng dạng này (`src/ui/Panes.tsx:103,110`).
- **Phím**: `lib/global/event-handlers/onDocumentKeyDown.ts` ở tag 4.24.1 xử lý như sau.
  - Mũi tên trái/phải đổi `adjustLayout(∓5)` (dòng 46–61), tức đúng 5 %. Bước này cố định, không chỉnh được.
  - `Home` gọi `adjustLayout(-100)` (dòng 150–157) và `End` gọi `adjustLayout(100)` (dòng 70–77), nên bị chặn đúng ở min/max, tức 25/75.
  - Có thêm `Enter` (thu gọn hoặc mở lại khung) và `F6` (sang vạch chia kế).
- **Bấm đúp có sẵn**: `onDocumentDoubleClick.ts` dòng 16–31 gọi `api.resize(defaultSize)` cho khung đầu tiên của vạch chia có `defaultSize`. Prop `disableDoubleClick` của `Separator` (README dòng 756–757) tắt hành vi này.
- **API mệnh lệnh**: `panelRef` có `resize(size)`, `collapse()`, `expand()`, `getSize()` (README dòng 682–691); `groupRef` có `getLayout()` và `setLayout(layout)` (dòng 470–476).

**Plan cần đổi**

- Bỏ rủi ro "có thể không cho bấm đúp sẵn" ở phase 4.
- Bấm đúp trả về `defaultSize`, không phải 50 %. `Panes.tsx:103,110` hiện đặt `defaultSize="100%"` cho khung trái và `"0%"` cho khung phải (cách thu khung phải khi chỉ có một khung). Nếu giữ như vậy, bấm đúp sẽ đẩy khung trái lên 100 % và làm mất khung phải. Phase 4 phải chọn một trong hai cách:
  - đặt `defaultSize="50%"` cho cả hai khung, và chỉ render vạch chia cùng khung phải khi có bản dịch;
  - hoặc đặt `disableDoubleClick` rồi tự gọi `groupRef.setLayout({left: 50, right: 50})` khi bấm đúp.
- Đổi `minSize` và `maxSize` từ 20/80 sang 25/75. Ở chế độ hai khung, `collapsible` của khung phải phải tắt, nếu không thì `Enter` sẽ thu gọn khung đó.

## 3. Font: ĐÚNG

| Gói | `npm view … version` | License | File tiếng Việt |
|---|---|---|---|
| `@fontsource-variable/geist-mono` | 5.3.0 | OFL-1.1 | `files/geist-mono-vietnamese-wght-{normal,italic}.woff2` |
| `@fontsource-variable/source-serif-4` | 5.3.1 | OFL-1.1 | `files/source-serif-4-vietnamese-{wght,opsz,standard}-{normal,italic}.woff2` |
| `@fontsource-variable/geist` (đã cài) | 5.3.0 | OFL-1.1 | `files/geist-vietnamese-wght-*.woff2` |

- `index.css` của Source Serif 4 có `@font-face` tiếng Việt với `unicode-range: U+0102-0103, U+0110-0111, …, U+1EA0-1EF9, U+20AB` và `font-weight: 200 900`. Geist Mono cũng có khối `/* geist-mono-vietnamese-wght-normal */`.
- Tên `font-family` phải ghi trong `--font-mono` và `--font-serif` là `'Geist Mono Variable'` và `'Source Serif 4 Variable'`.
- `index.css` mặc định chỉ dùng trục `wght`. Muốn dùng trục cỡ quang học thì phải import thêm `opsz.css`.
- CSP `font-src 'self' data: blob:` không chặn font đã được Vite đóng gói.

## 4. `title` và `title_vi` lấy từ bộ nhớ dịch: MỘT PHẦN

**Bộ nhớ dịch được khóa thế nào.** `memory.py:17-19` tính `source_key(text) = sha1(text.strip())[:16]`, trong đó `text` là chữ nguồn đúng như BabelDOC gửi (`memory.py:4-5`, có placeholder `{vN}` và thẻ `<style>`).

- Mỗi khóa ứng với **một đoạn của BabelDOC** (một mục `input` trong request theo lô; `review.py:350`, `review.py:370`), không ứng với một dòng PDF.
- `paragraphs.json` dùng cùng khóa: `parmap.py:144` ghi `source_key(item["input"])`.

**Đo trên PDF thật** (script `verify/scripts/title_probe.py`, PyMuPDF):

| PDF | metadata `title` | Dòng chữ lớn nhất trang 1 | Ghi chú |
|---|---|---|---|
| BERT | rỗng | `arXiv:1810.04805v2 [cs.CL] 24 May 2019`, cỡ 20pt, **dòng xoay dọc** | Bỏ dòng không nằm ngang thì còn tiêu đề cỡ 14.35pt, **trải 2 dòng** |
| Attention | rỗng | Dấu arXiv xoay dọc, cỡ 20pt | Bỏ dòng xoay thì còn `Attention Is All You Need` (17.2pt, một dòng) |
| Opus-5.5-Effort-Levels (slide) | `'Opus-5.5-Effort-Levels'`, tức tên file | Trang 1 không có lớp chữ (0 ký tự) | Đi đường trang ảnh |

**Khóa có trúng không.** Đối chiếu với cache `~/.cache/pdf2zh_next/cache.v1.db`:

- Mục lô của BERT có `input = "BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding"` và `layout_label: "title"`.
- Khóa của mục này là `255ef495020f9b51`, **trùng** khóa của hai dòng 14.35pt ghép lại bằng dấu cách.
- Khóa của riêng dòng lớn nhất (`b18f75b7db1b0b82`) **không trúng**.
- Với bài slide, `paragraphs.json` trang 1 có bản ghi `kind: image` "Optimising Opus 5.5" → "Tối ưu Opus 5.5".

**Kết luận.** Lấy được mà không gọi LLM thêm, nhưng cách "dòng chữ lớn nhất trang 1" trong plan sẽ sai ở cả hai bài arXiv:
- lấy nhầm dấu arXiv;
- hoặc chỉ lấy nửa tiêu đề, nên tra bộ nhớ trượt.

Nếu đoạn tiêu đề có chữ nghiêng, đậm hay công thức, `input` sẽ mang thẻ `<style>` hoặc `{vN}`, nên khóa tính từ chữ PDF không bao giờ trùng. Ngoài ra, `out` trong bộ nhớ là chuỗi thô còn placeholder.

**Cần làm (phase 2)**

1. Trong `parmap.read_il_paragraphs` (`parmap.py:137-146`), ghi thêm `layout_label` vào mỗi bản ghi. `PdfParagraph` của BabelDOC IL có sẵn hai trường `layout_label` và `pdf_style.font_size` (đã kiểm bằng `dataclasses.fields`). Làm tương tự với `label` của khối trang ảnh (`imagepage/__init__.py:107-110`; `b.label` đã có, xem `imagepage/translate.py:197`).
2. Sau `_paragraph_map_step` (`pipeline.py:678`), chọn bản ghi trang 1 có `layout_label == "title"` (nếu nhiều thì lấy bản ghi trên cùng hoặc cỡ chữ lớn nhất). Gán `title = src_text`, `title_vi = dst_text`; `dst_text` đã được làm sạch, không còn placeholder.
3. Dùng metadata PDF khi nó khác tên file và có trang 1 chưa dịch. `title_vi = null` khi trang 1 không nằm trong `--pages` hoặc có `paragraph_map_error`.
4. Nếu buộc phải dò bằng PyMuPDF, bỏ dòng có `dir != (1, 0)` và ghép các dòng liền nhau cùng cỡ chữ.

## 5. Chạy lại sau lỗi hoặc hủy thì dịch tiếp: MỘT PHẦN

**Cơ chế thật.** Lần dịch thường **không dùng** `translations.json`:

- `use_memory = opts.replay_memory or bypass` (`pipeline.py:618-621`). Bộ nhớ chỉ được nạp khi dựng lại, hoặc khi có chỗ sửa tay (`pipeline.py:622-625`).
- `ProxyState.lookup` chỉ tra bộ nhớ khi `replay` bật (`review.py:218-221`).
- Bộ nhớ của lần chạy hỏng nằm ở `.translations.new.json`. File này bị xóa khi lần chạy kết thúc (`pipeline.py:208`) và cả lúc bắt đầu lần sau (`pipeline.py:197`).

Phần "dịch tiếp" thật ra đến từ **cache SQLite của pdf2zh_next** (`~/.cache/pdf2zh_next/cache.v1.db`, theo `pdf2zh_next/translator/cache.py`):
- `BaseTranslator.llm_translate` ghi cache ngay sau mỗi lô thành công.
- Khóa gồm tên engine, `{lang_in, lang_out, model, prompt hệ thống, temperature…}` (`translator_impl/openai.py:52-74`) và **toàn văn request**, tức cả các dòng thuật ngữ của lô và gợi ý ngữ cảnh.
- Cổng và token của proxy không nằm trong khóa. Vì vậy comment ở `pipeline.py:381` ("cổng bận … cache sẽ không trúng") có vẻ không còn đúng.

**Dịch tiếp được khi**: cùng model, cùng `--pages`, bảng thuật ngữ được dùng lại (cùng fingerprint), không có chỗ sửa tay, và `ignore_cache` tắt. Trang ảnh dịch tiếp theo từng trang, vì `imagepage-cache.json` được lưu sau mỗi trang (`imagepage/translate.py:217-220`).

**Không dịch tiếp được khi:**

1. Bật `ignoreCache` ("Dịch lại từ đầu"). Đây là **cài đặt được lưu lại** (`app/src/state/settings.ts:16`, `controller.ts:385`, `translate.rs:316-317`), nên "Thử lại cùng lựa chọn" sẽ bỏ cache một lần nữa. Lượt 0 cũng không được dùng lại (`pipeline.py:360`).
2. Có chỗ sửa tay. Khi đó `bypass_cache` thêm `--ignore-cache` (`pipeline.py:400-401`): cache không đọc và cũng không ghi. Bộ nhớ của lần hỏng đã bị xóa, nên mọi đoạn dịch từ lần thành công trước tới nay đều phải trả tiền lại.
3. **Dịch dần theo chương** (`--append`): `ignore_cache=True` và chỉ nạp `translations.json` cũ (`book.py:201-203`). Thư mục tạm bị xóa (`book.py:225`). Kết quả là các trang đã dịch trước lúc hủy phải dịch lại, và lượt 0 cho các trang thêm luôn bị rút lại (`pipeline.py:360` có điều kiện `not opts.appending`).
4. Hủy trong lúc rút thuật ngữ: `report.json` chỉ được ghi khi rút xong (`glossary.py:411-412`), nên lần sau rút lại từ đầu.
5. Đổi trang, đổi model, đổi prompt, hoặc bảng thuật ngữ khác đi: chữ của lô đổi theo, nên cache trượt.

Thêm nữa, đoạn trúng cache không đi qua proxy, nên không có dòng nào trong `review.jsonl` (xem mục 8).

**Plan cần đổi**

- Phase 5, yêu cầu 6: sửa câu giải thích thành "dùng lại phần đã dịch trong cache của pdf2zh_next khi cùng model và cùng trang".
- "Thử lại" phải ép `ignoreCache = false`.
- Nếu muốn dịch tiếp được cả với chỗ sửa tay và chế độ theo chương, phải thêm việc ở lõi: giữ `.translations.new.json` khi hủy hoặc lỗi, rồi nạp nó (cùng model) ở lần chạy sau. Việc này nằm ngoài phạm vi hiện tại và cần anh quyết định.

## 6. Đọc `cost_usd` giữa lúc chạy: ĐÚNG, kèm điều kiện

**An toàn luồng.**
- Mọi chỗ cộng vào `usage` đều nằm trong `self._lock` (`llm.py:107-114`, `llm.py:138-145`). Tiền được làm tròn 6 chữ số sau mỗi lần cộng.
- `usage_report()` (`llm.py:159-164`) đọc mà không khóa. Dưới GIL, `dict(self.usage)` và việc đọc một số thực đều nguyên tử, nên chỉ có thể trễ một lần gọi, không bị hỏng số.
- **Không được** lấy `self._lock` để đọc, vì `_throttle` vừa giữ khóa vừa `sleep` (`llm.py:40-45`). Với LLM lượt 0 (`qps > 0`), sự kiện tiến độ sẽ bị chặn theo.

**Chỗ gắn hàm đọc.**
- Ba đối tượng `LLM` được tạo bên trong `_translate` (`pipeline.py:549-552`).
- `Progress` do nơi gọi tạo, rồi dùng chung cho dựng lại và dịch thêm (`book.py:207`, `book.py:341`).
- Vì vậy hàm đọc tiền phải được gắn vào `progress` **trong** `_translate` và gỡ ra khi xong, không truyền lúc dựng `Progress`.

**Giá trị cuối có khớp không.** Hàm đọc phải dùng đúng công thức của `pipeline.py:663-669`: chỉ cộng lượt có `calls > 0`, và trả `None` nếu có lượt không biết giá. Sự kiện cuối trước `done` là `progress("translate", 100, "Dựng bản đồ đoạn")` ở `pipeline.py:526`. Nó đến sau bước mục lục, bước còn gọi `state.llm` và `review_batch` (`tocpage/translate.py:82-86`, chạy ở `pipeline.py:662`). Lượt lấy bản đồ không gọi LLM, nên giá trị cuối khớp `result.cost_usd`.

**Proxy trong giai đoạn dịch.**
- pdf2zh_next nhận `--openai-compatible-base-url proxy.base_url`, cả cho engine thuật ngữ (`pipeline.py:384-390`). `OpenAICompatibleSettings.transform()` chuyển sang `OpenAISettings(openai_base_url=…)` (`translate_engine_model.py:778-782`).
- Proxy là một `ThreadingHTTPServer` chạy trong tiến trình lõi (`review.py:452-463`) và gọi `draft_llm` cùng `review_llm` (`review.py:293`, `244`, `282`).
- Vậy tiền nháp và soát tăng dần trong giai đoạn `translate`. Lời gọi thử "Hello" của pdf2zh_next cũng tính tiền khi không ở chế độ replay (`review.py:388-392`).

**Giai đoạn OCR không tốn tiền LLM.** `ocr_pdf` chạy `ocrmypdf` (tesseract) trong tiến trình con (`ocr.py:42`). Apple Vision chạy tại máy. Không có lời gọi LLM nào trong `ocr.py` hay `imagepage/vision.py`. Trong giai đoạn này `cost_usd` là 0.

## 7. Mục lục tự tạo theo cỡ chữ PDF.js: MỘT PHẦN

**Hiện trạng.**
- `outline.ts:65-68` chỉ đọc `doc.getOutline()`. `chapters.ts:39-65` dựng chương từ `OutlineNode`.
- Chưa có cách dò nào. PDF không có outline (BERT có 0 mục, Attention có 22 mục) thì không có mục lục và không có chương.

**Dữ liệu PDF.js.** `TextItem` có `transform`, `width`, `height`, `fontName`. App đã tính cỡ chữ bằng `Math.hypot(c, d)` ở `pdf/text-locate.ts:94-97`. Không có cờ đậm (chỉ có `fontName`), và một dòng thường bị tách thành nhiều item.

**Đo bằng PyMuPDF** (`verify/scripts/heading_probe.py`, lớp chữ tương đương):
- BERT có thân bài 10.9pt. Tiêu đề mục cấp 1 là 12pt đậm, nhưng số và chữ là hai item riêng ("1" và "Introduction").
- Mục cấp 2 ("2.1", "3.1"…) **cùng cỡ thân bài**, chỉ khác ở chỗ đậm, nên dò theo cỡ chữ sẽ bỏ sót.
- Tên tác giả cỡ 12pt gây báo nhầm, và dấu arXiv xoay dọc cỡ 20pt.

**Nguồn tốt hơn đã có sẵn.** BabelDOC gán `layout_label: "title"` cho 36 đoạn của BERT, gồm cả mục con: `1 Introduction`, `2.1 Unsupervised Feature-basedApproaches`, `A.1 …`, `B.1 …` (đếm từ cache). Có báo nhầm như `{v1}Learning rate (Adam)…`, lọc được bằng việc chuỗi có placeholder.

**Plan cần đổi (phase 6, yêu cầu 6)**
- Với trang đã dịch: dựng mục lục từ `paragraphs.json` theo `layout_label == "title"` (cần thay đổi lõi như mục 4). Mỗi mục có tên tiếng Việt (`dst_text`), trang và `src_box`.
- Dò cỡ chữ bằng PDF.js chỉ làm dự phòng cho trang chưa dịch. Khi đó phải ghép item theo đường cơ sở và bỏ chữ xoay; chỉ tin được cấp 1.
- Danh sách chương của chế độ dịch dần áp cho sách **chưa dịch**, nên vẫn cần cách dò PDF.js. Phải ghi rõ chất lượng ở mức thấp.

## 8. Nối `review.jsonl` với trang và đoạn qua `source_key`: MỘT PHẦN

**Phần đã có.**
- `paragraphs.json` có `source_key` ở mọi loại bản ghi: body (`parmap.py:144`), toc và image (`parmap.py:199`, nguồn ở `imagepage/__init__.py:108`).
- App đọc trường này (`app/src/pdf/parmap.ts:118`). Bản ghi thật trong `app/harness-data/paragraphs.json` có `source_key`.
- Hai bên dùng cùng chuỗi `input` của mục lô, nên khóa trùng nhau.

**Phần còn thiếu.**
1. `review.jsonl` **chưa có** `source_key`, ở cả bốn chỗ ghi: `review.py:255` (giữ nguyên văn tài liệu tham khảo), `268` (changed, theo lô), `270` (rejected, theo lô), `287` (rejected, một đoạn) và `304` (changed, một đoạn). Chữ nguồn có sẵn ngay tại đó: `src` ở `review.py:252`, `source_of_single(request_text)` ở `review.py:279`. Phase 2 thêm được dễ dàng.
2. `ParagraphMap` chỉ có chỉ mục theo `id` và theo trang (`parmap.ts:150-176`). Cần thêm chỉ mục theo khóa, và một khóa có thể ứng với **nhiều** đoạn (ví dụ đầu trang lặp lại).
3. `review.jsonl` chỉ được ghi nối thêm, không bao giờ cắt bớt: mở bằng `"a"` (`review.py:231`), và dịch thêm thì ghép file cũ với file mới (`book.py:265-268`). Vì thế file chứa dòng của các lần chạy cũ hoặc bị hủy. Cần lọc trùng theo `source_key`, lấy `ts` mới nhất, và bỏ khóa không còn trong `paragraphs.json` hiện tại.
4. Đoạn trúng cache pdf2zh_next không có dòng nào (mục 5). Vì vậy hộp thoại phải ghi là "các chỗ sửa trong những lần lõi thực sự gọi LLM", không được coi là đầy đủ.
5. Chưa có lệnh Rust nào đọc `review.jsonl` (`grep` không ra). Phase 3 đã dự kiến thêm.

## 9. Lưu `last_page` khi đổi trang: ĐÚNG

- `Reader` nghe `pagechanging` của khung trái (`app/src/pdf/reader.ts:52`). Hàm `refresh()` (`reader.ts:57-61`) cập nhật `snap.page` và báo cho người nghe.
- `subscribe` và `getSnapshot` (`reader.ts:63-68`) được dùng qua `useSyncExternalStore` (`ui/use-reader.ts:10`).
- `openLeft(bytes, page)` đã hỗ trợ mở ở một trang (`reader.ts:77-81`).
- `RecentEntry` chưa có `last_page` (`app/src-tauri/src/recents.rs:23-35`), phase 3 thêm.
- Lưu ý: số trang là của khung trái. Ở chế độ song ngữ, khung trái là bản dual, và app đang giữ số trang 1:1 khi đổi chế độ (`ui/Panes.tsx:62`). Gộp ghi qua `write-queue.ts` như plan.

## 10. Tauri 2 `minWidth`: ĐÚNG

- Schema `https://schema.tauri.app/config/2` (khớp `$schema` ở `tauri.conf.json:2`) có `WindowConfig.properties.minWidth` và `minHeight`, kiểu `number | null`, đơn vị pixel logic. Bản 2.12.6 của schema cũng có `minWidth`.
- Mã Rust: `tauri-utils-2.10.4/src/config.rs:2010-2013` có `pub min_width: Option<f64>` và `pub min_height: Option<f64>`.
- Bản đang dùng: crate `tauri` 2.12.7 (`Cargo.lock`), `@tauri-apps/cli` 2.12.6 (`package-lock.json`).
- `tauri.conf.json:13-19` hiện chưa có `minWidth`.

## Câu hỏi còn mở

1. Có muốn lõi giữ bộ nhớ dở dang khi hủy hoặc lỗi, để "Thử lại" dịch tiếp được cả với chỗ sửa tay và chế độ theo chương (mục 5) không? Việc này là thay đổi lõi ngoài phạm vi plan hiện tại.
2. Mục lục tự tạo: anh có chấp nhận chỉ cấp 1 cho trang chưa dịch, còn đủ cấp (theo `layout_label`) cho trang đã dịch (mục 7) không?
