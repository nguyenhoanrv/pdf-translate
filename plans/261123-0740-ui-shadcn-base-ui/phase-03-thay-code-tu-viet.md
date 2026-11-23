---
title: "Phase 3: Thay code tự viết bằng thư viện"
status: todo
priority: P1
effort: 6h
dependencies: [2]
---

# Phase 3: Thay code tự viết bằng thư viện

## Mục tiêu

Bỏ ba phần code tự viết không phải giao diện: kiểm kiểu thủ công ở các loader sidecar (Zod), parser CSV ([glossary-csv.ts](../../app/src/pdf/glossary-csv.ts)) (Papa Parse) và parser markdown ([safe-markdown.tsx](../../app/src/ui/safe-markdown.tsx)) (react-markdown). Ba commit riêng. **Không có dữ liệu người dùng nào được mất và không có đường render nào của chữ không tin cậy được mở rộng.**

## Tài liệu đã đọc (Context7)

- **react-markdown 10.1.0:** `components` ánh xạ thẻ sang thành phần; `urlTransform(url, key, node)` trả `""` là bỏ URL (docs cảnh báo ghi đè thiếu an toàn là đường XSS, nên trả `""` cho mọi URL); `skipHtml` mặc định `false` nên HTML thô **hiện thành chữ**; `allowedElements` và `disallowedElements` không dùng chung; `unwrapDisallowed` giữ lại phần con của thẻ bị loại; `remarkPlugins={[remarkGfm]}` thêm bảng, gạch ngang, danh sách việc, autolink và footnote.
- **Papa Parse 5.7.1:** `Papa.parse(text, { skipEmptyLines: "greedy", delimitersToGuess })` trả `{ data, errors, meta }`. Docs không nói gì về BOM nên **giữ bước bỏ `﻿`**.
- **Zod 4.6.7:** `z.object` mặc định **bỏ khóa lạ**; `.default(x)` điền khi `undefined`; `.catch(x)` trả `x` khi sai kiểu; `z.infer`; `safeParse` không ném lỗi.

## File

- Sửa: `app/src/state/settings.ts`, `state/notes.ts`, `state/chat.ts`, `state/edits.ts`, `pdf/glossary-csv.ts`, `ui/safe-markdown.tsx` (đổi ruột, giữ tên `SafeMarkdown`), `ui/safe-markdown.test.tsx`, các test `settings`, `notes`, `chat`, `edits`, `pdf/reader-logic.test.ts`.
- Không đổi: `translate/sidecar.ts` (giữ nguyên các interface; 23 file import nó).
- Thêm gói: `zod`, `papaparse`, `@types/papaparse`, `react-markdown`, `remark-gfm`, `remark-breaks` (theo quy tắc 7: audit, lockfile, ghi `reports/dependencies.md`).

## Commit 3a: Zod cho sidecar và settings

**Hành vi nạp không đổi** (quy tắc 4). Hiện `SidecarList.load` gọi `opts.sanitize(raw)` **ngoài** `try` (`state/sidecar-list.ts:107`), và `broken` chỉ phát sinh khi `opts.load` ném lỗi (`:95-104`).

1. Đọc nguyên văn các hàm hiện có và nơi gọi: `sanitizeSettings` và `KEY_TYPES` (`settings.ts`, dùng ở `loadSettings`), `sanitizeNotes` (`notes.ts:34-58`: `seen`, `isBox`, `clamp01`, `MAX_RECTS`, `offset` mặc định `-1`, `created_at` mặc định `new Date(0)`, `note` rỗng bị bỏ khóa, `needs_review`), `sanitizeChat` (`chat.ts:43-59`: `newEntryId()` khi `id` rỗng, `slice(-MAX_KEPT)`), `sanitizeOverrides`, `rejectedOverrides` và `sanitizeUserTerms` (`edits.ts:221-290`: overrides là **record** theo id, khóa rỗng bị loại, `pyStrip`). Gọi từ: `settings.test.ts`, `chat.test.ts`, `notes.test.ts`, `edits.test.ts`.
2. Schema Zod đặt cạnh loader (`highlightSchema`, `chatEntrySchema`, `overrideSchema`, `userTermSchema`, `settingsSchema`). Kiểu của interface giữ ở `translate/sidecar.ts`; kiểm tương thích bằng `satisfies z.ZodType<Highlight>` (không thay interface bằng `z.infer`).
3. **Schema chỉ làm phần kiểm kiểu từng trường.** Giữ **ngoài** schema các bất biến xuyên mục: tập `seen` khử trùng `id`; `rects` nhận `z.array(z.unknown())` rồi lọc từng hộp bằng schema hộp riêng (bỏ hộp sai, **giữ highlight**) trước khi `slice(0, MAX_RECTS)`; `slice(-MAX_KEPT)`; overrides duyệt bằng `Object.entries`; khóa settings lấy từ `settingsSchema.keyof().options`.
4. **Chỉ dùng `safeParse`**; `sanitize*` không bao giờ ném lỗi. `.catch` chỉ dùng cho trường tùy chọn, **không** dùng cho trường quyết định giữ hay bỏ mục (ví dụ `side` lạ phải bỏ mục chứ không đổi thành mục hợp lệ). Kiểm xem `.catch` có nhận hàm (cần cho `id` sinh mới) hay chỉ giá trị; nếu không, dùng `.transform`.
5. **Test so cũ và mới:** viết một test tạm chạy cùng bộ dữ liệu (kể cả `created_at` thiếu, `paragraph_id` sai kiểu, `note: ""`, rect có `NaN`, id trùng, record overrides, gốc là `null`) qua hàm cũ (chép sang file tạm) và hàm mới, kỳ vọng kết quả **giống hệt**; sau khi qua thì giữ phần dữ liệu đó làm test thường trực và xóa hàm cũ. Các test hiện có qua **không sửa**.
6b. **Dùng lại cho form (quy tắc 10):** xuất schema đủ để các phase sau lấy làm resolver của React Hook Form qua `zodResolver` (ví dụ `settingsSchema.pick({ model: true, noReview: true })`). Schema có `.default()` làm kiểu vào khác kiểu ra, nên form khai báo `useForm<z.input<S>, unknown, z.output<S>>`; ghi chú cho người làm các phase 4 đến 9.
6. **Không** thêm ca "file hỏng cấu trúc thì `broken`" ở mức `sanitize` (gốc sai dạng cho `[]` và `ready`, như `notes.test.ts:157`). Thêm ca "`sanitize` không bao giờ ném" cho mọi loại.
7. Commit: `refactor(app): dùng zod để làm sạch dữ liệu nạp từ file`.

## Commit 3b: Papa Parse

1. `parseCsv` hiện là parser RFC 4180 tự viết; `parseGlossary` bỏ BOM, đọc tiêu đề, lấy cột `source` và `target`. Thay ruột `parseCsv` bằng `Papa.parse<string[]>(text, { skipEmptyLines: "greedy" })`, lọc dòng trống như cũ; **giữ chữ ký `parseCsv` và `parseGlossary`** và kiểu `GlossaryRow` (còn được `state/edits.ts:7` dùng).
2. Giữ `text.replace(/^﻿/, "")`.
3. Nơi dùng đã đối chiếu: `parseGlossary` ở [Sidebar.tsx](../../app/src/ui/Sidebar.tsx) (dòng 201); `parseCsv` và `parseGlossary` được test trực tiếp ở `pdf/reader-logic.test.ts` (ngoặc kép lồng, xuống dòng trong ô, ô cuối rỗng như `z,`, BOM, `\r\n`, chuỗi rỗng). **Các ca này qua không sửa**; chú ý `Papa.parse` trả `["z", ""]` cho `x,z,`.
4. Commit: `refactor(app): dùng papa parse cho csv thuật ngữ`.

## Commit 3c: react-markdown (hợp đồng an toàn)

`SafeMarkdown` hiện được dùng ở **ba** nơi: `ChatTab.tsx` (dòng 87, 100), `ExplainCard.tsx:109` và `NotesTab.tsx:211` (ghi chú có thể là câu trả lời Explain đã lưu, tức chữ không tin cậy). Giữ chữ ký `SafeMarkdown({ text })`.

1. Ruột: `<Markdown remarkPlugins={[remarkGfm, remarkBreaks]} urlTransform={() => ""} allowedElements={[...]} unwrapDisallowed components={{...}}>{text}</Markdown>`.
   - **Danh sách thẻ cho phép**: `p`, `strong`, `em`, `del`, `code`, `pre`, `ul`, `ol`, `li`, `blockquote`, `br`, `table`, `thead`, `tbody`, `tr`, `th`, `td`, `span`. Các thẻ khác (`h1` đến `h6` được ánh xạ riêng bên dưới, `hr`, `input`, `section`, `sup`, `img`, `a`) không nằm trong danh sách; thẻ bị loại được `unwrapDisallowed` giữ lại phần chữ.
   - `a` → `<span>{children}</span>` (link chỉ hiện nhãn); `img` → `<span>{alt}</span>` (ảnh hiện chữ alt); không dùng `rehype-raw`, không bật `skipHtml` (HTML thô hiện thành chữ).
   - **Tiêu đề `h1` đến `h6` → `<p><strong>…</strong></p>`** như parser cũ (`safe-markdown.tsx:191-195`), để chữ do PDF cài không dựng được tiêu đề lớn giả dạng thông báo của app.
   - Loại mọi thuộc tính `id` khỏi các thẻ còn lại (footnote tạo `id="user-content-fn-…"` do chữ trong PDF chọn).
   - `remark-breaks` giữ xuống dòng đơn thành `<br>` như parser cũ.
2. Xóa `parseInline`, `parseMarkdown`, kiểu `Inline`, `Block` và toàn bộ parser; kiểm không còn nơi nào import chúng.
3. **Test** (`safe-markdown.test.tsx`):
   - Các ca an toàn (dòng 8–35: HTML thô hiện thành chữ, link chỉ hiện nhãn và không có `<a>`, HTML không ẩn được trong cấu trúc markdown, snake_case và dấu lẻ giữ nguyên, markdown chạy dở) **không đổi một ký tự**.
   - Ca ảnh (dòng 25) đổi có chủ ý: không có phần tử `<img>`, không có yêu cầu mạng, chữ alt hiện ra.
   - Ca "renders the supported markdown" (dòng 37–48) so HTML chính xác của parser cũ, nên đổi có chủ ý sang kiểm theo thẻ và chữ (`<strong>Tiêu đề</strong>` trong `<p>`, `<strong>đậm</strong>`, `<em>`, `<code>`, `<br>`, `<li>một</li>`, `<blockquote>`, `<pre>`), không còn kiểm chuỗi HTML nguyên văn. Ghi vào `reports/test-changes.md`.
   - Các ca gọi `parseInline`/`parseMarkdown` (dòng 51–57) viết lại bằng render `SafeMarkdown`.
   - Ca mới: bảng GFM; autolink thành chữ (không có `<a>`); `javascript:` không tạo `href`; footnote không sinh `id` nào; task list không sinh `<input>`; `hr` không xuất hiện; `h1` hiện dạng `<p><strong>`; câu trả lời chạy dở (`**đậm` nửa vời) không làm lỗi.
4. Kiểm bằng mắt đủ ba nơi: tab Chat, thẻ Explain, tab Ghi chú.
5. Commit: `refactor(app): dùng react-markdown cho câu trả lời của mô hình`.

## Kiểm chứng

`npm test && npm run build` sau mỗi commit. Cuối phase: `grep -rn "parseMarkdown\|parseInline" app/src` rỗng.

## Rủi ro và hoàn tác

- Zod ép giá trị khác code cũ ở chi tiết: chốt bằng test so sánh cũ và mới (3a bước 5).
- react-markdown ra HTML khác parser cũ ở chi tiết: chấp nhận khi test an toàn và test theo thẻ đều qua.
- Hoàn tác từng commit bằng `git revert`.

## Todo

- [ ] 3a Zod: schema, bất biến ngoài schema, test so cũ và mới, `sanitize` không ném
- [ ] 3b Papa Parse
- [ ] 3c react-markdown: allowlist, tiêu đề, `id`, `remark-breaks`
- [ ] Bộ test an toàn markdown qua, ba nơi dùng đã kiểm bằng mắt

## Tiêu chí hoàn thành

Không còn parser CSV, parser markdown, kiểm kiểu thủ công ở loader; test cũ qua trừ các ngoại lệ ghi trong `reports/test-changes.md`; hợp đồng an toàn nguyên vẹn.
