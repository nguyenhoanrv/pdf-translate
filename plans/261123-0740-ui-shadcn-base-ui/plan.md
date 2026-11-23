---
title: "Dựng lại toàn bộ UI của app bằng shadcn/ui (Base UI) và thư viện chuẩn"
description: "Thay giao diện tự viết của app đọc PDF song song bằng shadcn/ui mặc định trên Base UI và Tailwind v4, đồng thời đổi các đoạn code tự viết sang thư viện chuẩn, dùng phiên bản mới nhất của mọi gói."
status: done
priority: P1
effort: 54h
branch: feat/ui-shadcn-base-ui
tags: [frontend, refactor, tech-debt]
blockedBy: []
blocks: []
created: 2026-11-23
---

# Dựng lại toàn bộ UI bằng shadcn/ui (Base UI)

## Tổng quan

App `app/` (Tauri 2 + Vite 8 + React 19) hiện có 1.196 dòng `App.css` và khoảng 3.900 dòng TSX tự dựng, gồm dialog, popover, toolbar nổi, parser markdown và parser CSV viết tay. Đợt này dựng lại **toàn bộ giao diện bằng component mặc định của shadcn/ui**, không tùy biến thiết kế, vì anh sẽ redesign lại sau đợt này. Cùng lúc, các đoạn code tự viết có thư viện chuẩn được đổi sang thư viện. Mọi gói dùng **phiên bản mới nhất** (đã tra npm ngày 2026-11-23, xem bảng dưới).

## Đã chốt với anh

- Nền: **shadcn/ui, Base UI mặc định**, Tailwind v4, lucide-react. Dựng lại một lượt trên nhánh riêng `feat/ui-shadcn-base-ui`, **một commit cho mỗi màn hoặc khối**.
- **Chỉ dùng component mặc định của shadcn.** Không viết CSS thiết kế. JSX chỉ dùng tiện ích Tailwind cho bố cục (flex, gap, padding). Hai file CSS được phép tồn tại: `src/index.css` (token shadcn, do CLI sinh) và `src/pdf/pdf-layer.css` (lớp chữ và highlight trên trang PDF, tối thiểu).
- Thay bằng thư viện: `react-markdown` + `remark-gfm` + `remark-breaks` (thay `safe-markdown.tsx`, có danh sách thẻ cho phép), **Papa Parse** (thay `glossary-csv.ts`), **Zod** (thay các kiểm kiểu thủ công khi nạp settings, notes, chat, overrides, thuật ngữ), **Message Scroller và bộ Chat của shadcn** (tab Chat), **Base UI Popover với anchor ảo** (toolbar nổi), **React Hook Form + `@hookform/resolvers` (zodResolver) cùng shadcn `Field`/`FieldError` cho mọi form** (quy tắc 10), **shadcn Alert/Field/Tabs/Dialog/Input Group**, **shadcn Resizable** (thanh chia kéo được giữa hai khung PDF, **thêm mới theo yêu cầu của anh**, vì hiện hai khung chia đôi cố định), **lucide-react**. Toast **không dùng**: `NoticeBanner` là thông báo bền có nút đóng (giữ dạng `Alert`).
- Ảnh trong câu trả lời hiện **chữ thay thế (alt)**; link hiện nhãn như chữ thường; HTML thô hiện thành chữ.
- Giữ code riêng: `state/queue.ts`, `state/write-queue.ts`, `pdf/sync-scroll.ts`, `pdf/text-locate.ts`, `pdf/parmap.ts`, `state/controller.ts`, `state/store.ts`, bộ viewer pdf.js.
- **Ngoài phạm vi:** redesign, tính năng mới ngoài thanh chia kéo được, đóng gói `.app`, đổi logic ở `src/pdf`, `src/state`, `src/translate` ngoài các thay thế nêu trên. **Hai ngoại lệ đã được anh duyệt:** thêm `Reader.relayout()` vào `pdf/reader.ts` (phase 4, cho thanh chia kéo được) và thêm gói `remark-breaks` (phase 3, giữ xuống dòng đơn trong câu trả lời). Thanh chia chỉ kéo được trong phiên, **không lưu tỉ lệ** giữa các lần mở.

## Phiên bản (tra npm 2026-11-23, cài `@latest` khi làm)

| Gói | Bản | Gói | Bản |
|---|---|---|---|
| typescript | 7.0.2 (đang 6.0.3) | zod | 4.6.7 |
| tailwindcss, @tailwindcss/vite | 4.3.5 | papaparse / @types/papaparse | 5.7.1 / 5.5.2 |
| shadcn (CLI, **ghim đúng bản này**) | 4.23.0 | react-markdown / remark-gfm / remark-breaks | 10.1.0 / 4.0.1 / tra khi cài |
| @base-ui/react | 1.9.0 | lucide-react | 1.78.0 |
| @shadcn/react | 0.3.1 | class-variance-authority, clsx, tailwind-merge, tw-animate-css | 0.7.1, 2.1.1, 3.7.1, 1.4.0 |
| react-hook-form | 7.92.0 | @hookform/resolvers (peer: zod ^3.25 hoặc ^4) | 7.0.8 |

React 19.3.1, Vite 8.3.8, Vitest 5.1.1, pdfjs-dist 6.5.438 và các gói Tauri đã ở bản mới nhất theo dải `^` hiện tại. Quy tắc: trước mỗi lần cài chạy `npm view <gói> version`, cuối plan `npm outdated` phải rỗng.

## Các phase

| # | Phase | Trạng thái |
|---|-------|-----------|
| 1 | [Chuẩn bị và nâng phiên bản](./phase-01-chuan-bi.md) | Done |
| 2 | [Nền tảng shadcn và Tailwind](./phase-02-nen-tang.md) | Done |
| 3 | [Thay code tự viết bằng thư viện](./phase-03-thay-code-tu-viet.md) | Done |
| 4 | [Vỏ ứng dụng](./phase-04-vo-ung-dung.md) | Done |
| 5 | [Màn Thư viện](./phase-05-man-thu-vien.md) | Done |
| 6 | [Thanh bên](./phase-06-thanh-ben.md) | Done |
| 7 | [Ghi chú và Chat](./phase-07-ghi-chu-va-chat.md) | Done |
| 8 | [Thanh công cụ nổi](./phase-08-thanh-cong-cu-noi.md) | Done |
| 9 | [Hộp thoại](./phase-09-hop-thoai.md) | Done |
| 10 | [Rà soát CSS cuối](./phase-10-don-css-va-lop-pdf.md) | Done |
| 11 | [Nghiệm thu](./phase-11-nghiem-thu.md) | Done (còn mục chưa kiểm được, xem `reports/acceptance.md`) |

Mười một phase là cần thiết: mỗi màn là một commit theo yêu cầu, các phase 4 đến 9 chạm file khác nhau và có thể dừng ở bất kỳ ranh giới nào mà app vẫn chạy.

## Quy tắc xuyên suốt

1. **Test không bị yếu đi.** Giữ mọi test hiện có và mọi điều chúng khẳng định. Chỉ được sửa test trong các loại ngoại lệ có chủ ý sau, và ca đã sửa phải kiểm **cùng nội dung hoặc cùng trạng thái** với ca cũ:
   - (a) truy vấn theo class CSS cũ;
   - (b) gọi thẳng hàm nội bộ bị thay (`parseInline`, `parseMarkdown`);
   - (c) khẳng định HTML tĩnh theo thẻ của code cũ (`safe-markdown.test.tsx` ca "renders the supported markdown", `info-bar.test.tsx` ca `<details` và `<dt>`): đổi sang kiểm theo role và chữ; panel của `Collapsible` cần `keepMounted` nếu phải kiểm nội dung khi đang đóng;
   - (d) đọc `.checked` hoặc `.disabled` trên `<input>` (`translate-options.test.tsx:57,138`, `library-glossary-export.test.tsx:16,189-208`): đổi sang `aria-checked` và `aria-disabled`;
   - (e) truy vấn qua `container` cho phần tử nằm trong portal (`reading-tabs`, `explain-card`, `note-composer`): đổi sang `screen`; ca "không vẽ gì" (`container.firstChild` là null) viết lại bằng `screen.queryByRole(...)` là null;
   - (f) ảnh thành chữ alt;
   - (h) test bấm gửi rồi kiểm ngay (đồng bộ) trên form: RHF kiểm hợp lệ bất đồng bộ nên phải `await` (`findBy...`, `waitFor`, `await act`), cùng nội dung được kiểm;
   - (g) xóa ba nhóm test của hàm tính vị trí tự viết (11 ca: `toolbarPosition`, `composerPosition`, `cardPosition`) cùng hàm. happy-dom không có bố cục nên **đúng vị trí chỉ được xác nhận bằng mắt trong app** (phase 8 và 11).

   **Các ca an toàn của markdown (`safe-markdown.test.tsx` dòng 8–35) không được đổi một ký tự.** Mỗi ngoại lệ ghi vào `reports/test-changes.md` (file, lý do, ca cũ và ca mới).
2. **Lớp `pt-ui`.** [overlay.ts](../../app/src/pdf/overlay.ts) (dòng 133) bỏ qua `pointerup` nằm trong `.pt-ui` để không xóa vùng chọn. Mọi phần tử trên trang mà người dùng có thể bấm hoặc thả chuột vào phải nằm trong `.pt-ui`: nội dung popover **và Positioner**, nội dung dialog **và Overlay/Backdrop**, `ResizableHandle`. Có test: `pointerup` trên Backdrop không phát `onSelect`.
3. **Không giật vùng chọn.** Toolbar nổi không lấy focus khi mở: `initialFocus={false}` (kiểm tên prop trong docs), `finalFocus={false}`, giữ `onMouseDown` ngăn mặc định. Điều kiện đạt: ngay sau khi toolbar hiện, `window.getSelection().toString()` vẫn khác rỗng và màu bôi đen còn (kiểm trong app thật, không phải happy-dom).
4. **Sidecar không bị đè.** Zod chỉ thay phần kiểm kiểu. `sanitize` chạy **ngoài** `try` của `SidecarList.load` (`sidecar-list.ts:107`) nên **không bao giờ được ném** (chỉ dùng `safeParse`): nếu ném thì `load()` bị reject, trạng thái kẹt ở `loading` và thay đổi của người dùng không bao giờ được ghi. `broken` chỉ phát sinh khi `opts.load` (đọc file, serde bên Rust) ném lỗi. Giữ các bất biến nằm ngoài schema: khử trùng `id`, lọc từng rect rồi `slice`, `slice(-MAX_KEPT)`, overrides dạng record, `pyStrip`.
5. **CSP của Tauri** (`style-src 'self' 'unsafe-inline'`, `font-src 'self' data: blob:`). Không tải font hay script từ ngoài; font phải đi qua gói npm. **Không đổi CSP và không bật `dangerousDisableAssetCspModification` khi chưa hỏi anh.** Kiểm console ở **cả** `npm run tauri dev` **và** bản build debug (`npm run tauri build -- --debug`), vì bản build thêm nonce vào `style-src` nên `<style>` chèn lúc chạy có thể bị chặn.
6. **Mỗi commit:** `npm test` và `npm run build` đều qua; commit theo chuẩn conventional, không kèm file `.env`, `r*.pdf`, `.claude/`.
7. **Chuỗi cung ứng.** Gói mới chạy trong WebView có quyền đọc `$HOME/**` (`fs:allow-read-file`, `fs:allow-read-text-file`) và `opener:default` (xem `app/src-tauri/capabilities/default.json`). Mọi lần cài: ghim CLI `shadcn@4.23.0` (bản mới nhất đã tra), chạy `npm audit` và `npm audit signatures`, đọc diff `package-lock.json`, đọc **mọi** file sinh ra trong `components/ui/`, thử `npm i --ignore-scripts` (nếu gói cần script thì ghi lý do), ghi gói mới kèm ngày phát hành vào `reports/dependencies.md`; gói phát hành dưới 7 ngày thì hỏi anh trước khi dùng.
8. **`App.css` bị xóa ngay ở phase 2.** Không giữ CSS cũ song song (anh yêu cầu bỏ CSS thừa và sẽ redesign sau). Ở phase 2: chép các quy tắc lớp PDF (`pt-*`) sang `src/pdf/pdf-layer.css`, dựng khung tối thiểu bằng tiện ích Tailwind để còn xem được PDF (gốc `App.tsx` và `Panes`), rồi `git rm app/src/App.css` và bỏ `import "./App.css"`. Hệ quả chấp nhận: từ phase 2 đến khi từng màn được dựng lại, màn chưa đổi nhìn thô (preflight, không còn kiểu cũ), còn toolbar nổi, ghi chú nổi và thẻ Explain hiện không đúng chỗ (CSS `position: fixed` cũ đã mất) cho tới phase 8. Cấm khai báo `--accent`, `--background`, `--foreground` hay bất kỳ token shadcn nào trên `:root` trong `pdf-layer.css`; biến của lớp PDF dùng tiền tố `--pt-`.
9. **Theme có một nguồn.** Một hiệu ứng nhỏ trong `src/components/theme-provider.tsx` đặt class `dark` trên `<html>` theo `matchMedia("(prefers-color-scheme: dark)")` (lúc mount và khi đổi), gỡ listener khi cleanup, **không lưu `localStorage`** (app đã có `settings.json` cho cấu hình, và không có nút chọn theme). `color-scheme` đặt trong `index.css` (`:root` light, `.dark` dark) để thanh cuộn gốc của khung PDF theo đúng theme. Mọi quy tắc tối của `pdf-layer.css` viết theo `.dark`.
10. **Form dùng React Hook Form và shadcn.** Mọi chỗ nhập dữ liệu (ô văn bản, textarea, checkbox, radio) đi qua `useForm` + `Controller` + shadcn `Field`, `FieldLabel`, `FieldError` theo mẫu chính thức của shadcn (`Field data-invalid={fieldState.invalid}`, control nhận `{...field}` và `aria-invalid`, lỗi qua `<FieldError errors={[fieldState.error]} />`). Kiểm hợp lệ bằng `zodResolver` từ `@hookform/resolvers/zod` với schema Zod (tái dùng schema của phase 3 khi có, ví dụ `settingsSchema.pick(...)`).
    - **Ngoại lệ có chủ ý:** nút hoặc công tắc điều khiển trực tiếp `Reader` hoặc store và không phải dữ liệu nhập (checkbox "Cuộn đồng bộ", đổi chế độ xem, chọn tab thanh bên) **không** là form; nếu anh muốn đưa vào thì nói.
    - Schema có `.default()` hoặc `z.coerce` làm kiểu vào khác kiểu ra: khai báo `useForm<z.input<S>, unknown, z.output<S>>`; ưu tiên trường chuỗi kèm `superRefine` hoặc `transform` thay cho `z.coerce`.
    - Form áp dụng ngay (Cài đặt, ô trang và "Bỏ qua bộ nhớ đệm" của Tùy chọn dịch): dùng prop `values` lấy từ store (RHF so sánh sâu và reset khi đổi; có `resetOptions: { keepDirtyValues: true }`), và bọc `field.onChange` để gọi `onChange(patch)` của store; **không** dùng `subscribe` kèm `values` vì dễ lặp vòng.
    - IME tiếng Việt: giữ kiểm `isComposing` trong `onKeyDown` riêng, đặt cạnh `{...field}`. Không có form nào được submit native: luôn qua `handleSubmit` (nó tự `preventDefault`).
    - Chỉ tách một wrapper (`src/ui/fields.tsx`) nếu khối `Controller` + `Field` + `FieldError` lặp từ ba lần trở lên giống hệt.

## Mở rộng đã duyệt sau nghiệm thu (2026-11-23)

Ngoài phạm vi ban đầu, anh yêu cầu và duyệt trong phiên (qua plan mode): ô "Bản dịch (thô)" của `EditParagraph` đổi từ `Textarea` sang **CodeMirror 6** (`ui/token-editor.tsx`, gói `@codemirror/state|view|commands`), hiện thẻ và placeholder của lõi thành chip, giữ giá trị là chuỗi thô. Hai gói phụ dưới 7 ngày tuổi (`@lezer/common`, `style-mod`) do anh duyệt. Test của ô này đổi theo ngoại lệ **(i)** (ghi ở `reports/test-changes.md`). Plate không dùng. Chi tiết: `reports/verification.md`, `reports/dependencies.md`.

## Rủi ro chính

- Xóa `App.css` ở phase 2 làm màn chưa đổi nhìn thô và các thành phần nổi lệch chỗ cho tới phase 8 (chấp nhận); khung tối thiểu ở phase 2 đủ để kiểm PDF.
- Form: RHF kiểm hợp lệ bất đồng bộ nên nhiều test phải `await`; form áp dụng ngay (Cài đặt) cần tránh vòng giữa `values` và `onChange`; Enter trong Chat phải giữ nguyên xử lý IME.
- Preflight hoặc kiểu mặc định ảnh hưởng chữ trên trang PDF: kiểm bằng mắt ở cuối phase 2.
- Popover anchor ảo, focus và vùng chọn: làm thử ở phase 8 trước khi viết phần còn lại, với điều kiện đạt ở quy tắc 3.
- Thanh chia kéo được: cần cả hai phần tử luôn tồn tại, thứ tự thu mở panel, giữ zoom số và `Reader.relayout()`; làm thử ở phase 4 (xem gate a đến f).
- Dữ liệu người dùng: Zod sai ngữ nghĩa có thể làm mất ghi chú (quy tắc 4); có test so sánh cũ và mới.
- Chuỗi cung ứng và CSP bản build (quy tắc 5 và 7).
- Test dưới happy-dom với Base UI và Message Scroller có thể cần polyfill; polyfill phải có điều kiện `typeof window !== "undefined"` vì 19 file test chạy môi trường node (phase 2 và 7).
- TypeScript 7 mới: nếu một gói chặn lại, dừng và hỏi anh trước khi giữ bản cũ.

## Tiêu chí hoàn thành

- [x] `App.css` bị xóa (từ phase 2); chỉ còn `src/index.css` và `src/pdf/pdf-layer.css`.
- [x] Mọi form nhập dữ liệu dùng React Hook Form + shadcn `Field` (trừ các công tắc điều khiển `Reader` đã nêu).
- [x] Không còn `safe-markdown.tsx` tự viết, `glossary-csv.ts` tự viết, kiểm kiểu thủ công ở các loader sidecar.
- [x] `npm test`, `npm run build` qua; `npm outdated` rỗng; `tsc --noEmit` sạch trên TypeScript 7.
- [~] Chạy thử app thật: mở PDF đã dịch, bôi đen, highlight, ghi chú, chat (giao diện), sửa đoạn, đổi sáng/tối, không lỗi CSP trong console. (một phần: xem reports/acceptance.md, mục "Chưa kiểm được")

## Chưa kiểm chứng

- shadcn `init` có chạy sạch trên dự án Vite có sẵn không (lệnh `-t vite` là để tạo dự án mới, nên dùng `init -b base`, kiểm bằng `--help`).
- Message Scroller (`@shadcn/react` bản 0.x) trong WebView Tauri và happy-dom.
- Tên prop `initialFocus` của Base UI Popover.Popup (docs đã đọc xác nhận `finalFocus`).
- pdf.js có tự quan sát đổi kích thước khung hay không, và tên prop thật của `react-resizable-panels` bản 4.x (không có trên Context7; reviewer không đọc được `node_modules`).
- `values` của RHF trong form áp dụng ngay (Cài đặt) có lặp vòng với store không (chưa chạy thử; plan chọn bọc `field.onChange` để tránh).
- Danh sách thẻ cho phép của `react-markdown` loại đúng footnote, task list và `id` (chưa chạy thực tế).
- Nonce của Tauri trong `style-src` ở bản build (theo docs mà reviewer đọc, chưa tự kiểm).
- Zod 4 `.catch` nhận hàm hay chỉ giá trị.
- `Papa.parse` xử lý BOM đầu file hay không (nếu không, tự bỏ `﻿`).

## Đối chiếu với code (red-team nội bộ, 2026-11-23)

Đã so từng giả định của plan với source và test hiện có, sửa sáu chỗ:

1. `parseCsv` được test trực tiếp ở `pdf/reader-logic.test.ts`, không chỉ qua Sidebar: phase 3 giữ các ca đó không sửa.
2. `safe-markdown.test.tsx` gọi thẳng `parseInline` và `parseMarkdown`: phase 3 viết lại các ca đó bằng cách render.
3. `NoticeBanner` là thông báo bền có nút đóng, không tự mất: giữ `Alert`, không dùng Toast.
4. Ba hàm vị trí tự viết có 11 ca test (`reading-tabs`, `note-composer`, `explain-card`): xóa cùng hàm, vị trí thật kiểm bằng mắt.
5. Hiện chưa có cấu hình Vitest; môi trường chọn bằng chú thích từng file test: polyfill khai báo qua `test.setupFiles` trong `vite.config.ts`.
6. Thanh chia kéo được không tồn tại hôm nay: là tính năng mới theo yêu cầu, có gate ở phase 4.

Sau lượt này, bốn reviewer đối kháng độc lập đã chạy (xem mục Red Team Review bên dưới).

## Validation Log

### Phiên 1 (2026-11-23)

| Câu hỏi | Trả lời | Ảnh hưởng |
|---|---|---|
| Bỏ Toast và Resizable vì chưa có chỗ dùng? | **Giữ Resizable, thêm thanh chia kéo được giữa hai khung**; bỏ Toast | Phase 2 thêm `resizable`; phase 4 viết lại bước Panes kèm gate; phase 11 kiểm kéo thanh; plan thêm 2h |
| Chấp nhận xóa 11 ca test hàm vị trí, kiểm vị trí bằng mắt? | Chấp nhận | Quy tắc 1 và phase 8 ghi rõ ngoại lệ |

## Red Team Review

### Phiên 1 (2026-11-23)

**Findings:** 15 sau khi gộp trùng (15 chấp nhận, 0 bác; #12 và #13 chấp nhận có sửa đổi). **Mức độ:** 7 High, 8 Medium, 0 Critical. Bốn reviewer độc lập (Security Adversary, Failure Mode Analyst, Assumption Destroyer, Scope & Complexity Critic), mọi finding có bằng chứng `file:line`; các điểm chính đã được đối chiếu lại trực tiếp với code (`use-reading.ts:101`, `sidecar-list.ts:107`, `safe-markdown.test.tsx:37-48`, `info-bar.test.tsx:14-19`, `capabilities/default.json`).

| # | Finding | Mức | Đã áp dụng vào |
|---|---|---|---|
| 1 | `App.css` không nằm trong layer đè shadcn; `--accent` trùng token; nút `.pt-banner` và `color-scheme` mất khi xóa | High | Giải quyết triệt để bằng quyết định của anh: **xóa `App.css` ngay ở phase 2** (quy tắc 8, phase 2); kiểu nút `.pt-banner` và `color-scheme` chuyển sang `pdf-layer.css` và `index.css` |
| 2 | Quy tắc "chỉ sửa test theo class" không đủ: `<details`/`<dt>`, `.checked`/`.disabled`, truy vấn qua `container` trong portal, ca test ma, thiếu file test trong danh sách | High | Quy tắc 1, phase 4 (bước 6), 5, 6, 7, 8 (bước 9), 9 |
| 3 | Test "supported markdown" so HTML cũ; tiêu đề `<h1>` giả; xuống dòng đơn | High | Phase 3 (3c), thêm `remark-breaks` |
| 4 | GFM mở rộng bề mặt render (footnote, task list, `id`) | Medium | Phase 3 (3c: allowlist, loại `id`) |
| 5 | Zod: `sanitize` ngoài `try`, mất bất biến, ca `broken` sai | High | Quy tắc 4, phase 3 (3a) |
| 6 | Theme: `localStorage` thừa, listener ngoài provider, ba nguồn dark mode | Medium | Quy tắc 9, phase 2 (bước 5 và 8), phase 10 (bước 4) |
| 7 | Thanh chia: `Reader.relayout()`, thứ tự thu mở panel, zoom số, `minSize`, một khung về hai khung | High | Phase 4 (bước 3, gate a đến f), phạm vi ở đầu plan |
| 8 | Popover lấy focus lúc mở có thể xóa vùng chọn | High | Quy tắc 3, phase 8 (gate f) |
| 9 | Explain không được đóng khi Esc hay `focus-out`; bộ lọc Esc ở `use-reading.ts:101` dựa vào `<dialog>` | Medium | Phase 8 (bước 7), phase 9 (bước 5) |
| 10 | Thẻ Explain lật trên/dưới khi câu trả lời dài ra | Medium | Phase 8 (bước 7) |
| 11 | `pt-ui` thiếu ở Positioner, Backdrop, `ResizableHandle` | Medium | Quy tắc 2, phase 4, 8, 9 |
| 12 | Kiểm kê sai (`NotesTab` cũng dùng `SafeMarkdown`; icon chỉ `ClickToolbar` dùng), Todo Toaster, `kbd`/`separator` thừa, `Switch`, `<form>` trong Chat | Medium | Phase 2 (bước 8), 3, 4, 7, 8, 9 |
| 13 | Chuỗi cung ứng: `@latest` không ghim, cài từ registry, quyền `fs` và `opener` của WebView | High | Quy tắc 7, phase 1 (bước 6), phase 2 (bước 3, 4), phase 11 |
| 14 | CSP chỉ kiểm ở `tauri dev`, bản build thêm nonce | Medium | Quy tắc 5, phase 2 (bước 12), phase 11 |
| 15 | Polyfill `setupFiles` chạy cả trong 19 file test môi trường node | Medium | Phase 2 (bước 10) |

**Sửa đổi so với đề xuất của reviewer:** (#13) không chặn gói phát hành dưới vài ngày vì trái yêu cầu "mới nhất": chỉ ghi ngày và hỏi anh nếu dưới 7 ngày; (#12) không đổi logic IME khi chưa có bằng chứng, chỉ đặt tiêu chí kiểm và hỏi anh trước khi thêm `keyCode === 229`.

**Hai ngoại lệ phạm vi đã được anh duyệt:** `Reader.relayout()` (#7) và gói `remark-breaks` (#3).

### Whole-Plan Consistency Sweep
- Files reread: plan.md và 11 phase-*.md (sau khi áp dụng)
- Decision deltas checked: 15 (xóa `App.css` ở phase 2 thay cho layer `legacy`; React Hook Form cho mọi form; quy tắc 1 mở rộng; allowlist markdown; Zod bất biến; theme không `localStorage`; `Reader.relayout()`; `initialFocus`; hợp đồng đóng Explain; `[role='dialog']`; `pt-ui` mở rộng; kiểm kê; chuỗi cung ứng; CSP build; polyfill; effort)
- Reconciled stale references: 6 (Toaster trong todo phase 4, "Không dùng Resizable", icon của `NotesTab`, `import "./App.css"` ở `App.tsx` (nay xóa hẳn ở phase 2), `ThemeProvider` có `localStorage`, "chỉ sửa duy nhất ca ảnh"); `effort` tổng 46h khớp tổng 11 phase.
- Tìm lại các từ khóa cũ (`Toaster`, `kbd`, `separator`, `localStorage`, `defaultTheme`, `38h`): chỉ còn trong mô tả quy tắc mới hoặc bảng finding.
- Unresolved contradictions: 0. `ak plan validate`: hợp lệ.

## Validation Log, phiên 2 (2026-11-23, sau red team)

| Quyết định của anh | Ảnh hưởng |
|---|---|
| Bỏ `App.css` cũ đi (không giữ trong layer `legacy`) | Phase 2 xóa `App.css` và chép lớp PDF sang `pdf-layer.css`; bỏ layer `legacy`, bỏ đổi tên `--accent`, bỏ chỉnh `font-size`; phase 10 chỉ còn rà soát; red team #1 được giải quyết bằng cách xóa |
| Form dùng React Hook Form, kết hợp shadcn | Quy tắc 10; thêm `react-hook-form` 7.92.0 và `@hookform/resolvers` 7.0.8; sửa phase 2, 4, 5, 6, 7, 8, 9, 11; quy tắc 1 thêm ngoại lệ (h); effort 46h lên 54h |
