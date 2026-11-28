# PDF Translate: trình đọc song song

Ứng dụng macOS và Windows (Tauri 2, PDF.js, React, TypeScript, shadcn/ui trên Base UI, Tailwind v4) cho `pdf-translate`. Cách cài và chạy nằm ở mục "Trình đọc song song" của [README gốc](../README.md). Giấy phép AGPL-3.0-or-later như phần còn lại của repo.

## Cấu trúc

| Thư mục | Nội dung |
|---|---|
| `src/pdf/` | `viewer.ts` bọc PDF.js; `sync-scroll.ts` đồng bộ cuộn theo (trang, phần lẻ trang); `reader.ts` điều phối hai khung, zoom chung, nhảy trang; `outline.ts`, `search.ts`, `glossary-csv.ts`; `page-set.ts` (tập trang dạng danh sách khoảng); `chapters.ts` (chương và dải trang từ mục lục của bản gốc); `overlay.ts` còn vẽ băng "chưa dịch" ở khung bản dịch |
| `src/translate/` | `client.ts`: nơi duy nhất định nghĩa hợp đồng với lõi (kiểu sự kiện JSONL, lệnh Rust, tên kênh sự kiện); `sidecar.ts` kiểu của file cạnh bản dịch (`result.json`, `runs.jsonl`, `review.jsonl`, `notes.json` phiên bản 2); `estimate.ts` là bộ ước tính duy nhất (hộp Dịch, dựng lại, Màn chào; hệ số từ sổ lần chạy, chưa có thì "ước tính thô" theo BERT); `assist.ts` hợp đồng trợ lý |
| `src/state/` | `store.ts` (reducer), `controller.ts` (luồng mở, thêm vào Thư viện, hàng đợi, dịch, Thử lại, dựng lại, hủy, xuất ghi chú, kiểm file cấu hình), `queue.ts` (hàng đợi dịch, máy trạng thái thuần), `edits.ts` (bản sửa đoạn, thuật ngữ người dùng, chốt chặn bản TS của lõi, đếm thay đổi chưa dựng lại), `notes.ts` (highlight 4 màu, Hoàn tác), `toasts.ts` (toast `sonner` có hành động và Hoàn tác), `run-cost.ts`, `run-stats.ts` (chi phí và thống kê từ `result.json`, `runs.jsonl`), `library.ts` (tìm không dấu), `settings.ts` (plugin store, luật model) |
| `src/components/` | `ui/` là component shadcn sinh bằng CLI (không viết tay, trừ các chỗ ghi ở mục "Giao diện"); `theme-provider.tsx` đặt class `dark` trên `<html>` theo chủ đề Hệ thống, Sáng hoặc Tối của Cài đặt |
| `src/shell/` | Khung app: `app-shell.tsx` (thanh tiêu đề ba cụm `title-bar.tsx`, kéo thả, toast), `status-button.tsx` ("Dựng lại · N", "N chỗ sửa bị từ chối"), `page-bar.tsx` (thanh trang nổi tự ẩn), `shortcuts.ts` và `shortcuts-dialog.tsx` (phím tắt, `ESC_OWNERS`), `log-dialog.tsx` (nhật ký lõi), `use-notice-toasts.ts` |
| `src/library/` | Màn Thư viện: lưới bìa (`doc-cover.ts` dựng bìa trang 1 bằng PDF.js, có giới hạn cỡ và hạn giờ), lọc, tìm, hàng Đọc tiếp, ô tóm tắt tháng, hàng đợi ba bước (`job-view.ts`, `queue-list.tsx`, `queue-item.tsx`), toast khi việc kết thúc |
| `src/reader/` | Trình đọc: hai khung song song hoặc song ngữ (`split-view.tsx`, `panes.tsx`), nhớ trang (`resume-reading.ts`), `use-reader.ts`, `use-reading.ts` (vùng chọn, phím H N E), `floating/` (thanh nổi, thẻ Ghi chú, thẻ Giải thích), `sidebar/` (cột icon: Mục lục, Tìm, Các trang, Bản dịch, Thuật ngữ, Ghi chú, Hỏi AI), `rejected-card.tsx`, `safe-markdown.tsx` |
| `src/dialogs/` | Hộp Dịch và hộp dịch gộp (ước tính, chương, ô trang), Cài đặt, Sửa bản dịch (`token-editor.tsx` là CodeMirror), xem trước Dựng lại, danh sách chỗ lượt soát đã sửa; `app-dialogs.tsx` là nơi duy nhất xếp lệnh dịch (trừ Thử lại của hàng đợi) |
| `src/stats/` | Màn Thống kê: chi phí theo tháng, theo lượt, so sánh model, bảng số (`chart` của shadcn trên Recharts), dữ liệu từ `list_run_stats` |
| `src/onboarding/` | Màn chào ba bước: file cấu hình, kiểm kết nối (`check_connection`), dịch thử trang 1 |
| `src-tauri/src/` | `core_locator.rs` tìm lõi (đường dẫn đặt tay, rồi lõi đóng gói trong app `Resources/core`, rồi `uv run` của repo, rồi bản cài trên PATH; phải có `--progress-json`, `assist` và `annotate`); `translate.rs` chạy lõi như tiến trình con trong cây tiến trình riêng (`proc_tree.rs`: process group trên macOS, Job Object trên Windows, để dừng là dừng cả cây), dọn môi trường và luôn truyền `--env-file`; `env_check.rs` kiểm file cấu hình có key cho model chưa (chỉ trả có hay không, không trả giá trị key); `recents.rs` dò bản dịch có sẵn và thư viện (`recents.json`, trang đang đọc qua `set_last_page`, không giới hạn số mục; mục có `out_dir` không phải thư mục suy ra từ PDF hay thư mục đã biết trong phiên thì bị ẩn khỏi thư viện, không bị xóa khỏi file); `export_notes.rs` xuất ghi chú qua `pdf-translate annotate`; `assist.rs` giữ tiến trình trợ lý `assist --stdio` (request có kiểu, bảng id đang chờ, khởi động lại có giãn cách); `sidecar_files.rs` là cách duy nhất để ghi file cạnh bản dịch, và đọc `review.jsonl` (`load_review`), `runs.jsonl` của các bài trong Thư viện (`list_run_stats`); `onboarding.rs` chép file cấu hình mẫu ra chỗ người dùng chọn (`copy_env_template`, quyền `0600` trên macOS) và chạy `pdf-translate check` (`check_connection`); `lib.rs` nối các lệnh và, khi thoát app (Cmd+Q hay đóng cửa sổ), giữ app lại tối đa 4 giây để giao diện ghi nốt ghi chú, chat và chỗ sửa rồi mới thoát |
| `scripts/` | Lõi Python tự chứa do `tools/build-core/build-core.py` (ở gốc repo) dựng vào `src-tauri/resources/core` trên macOS chip Apple hoặc Windows x64 (Python di động của uv, thư viện theo `uv.lock`, model RapidOCR, font và model BabelDOC, lệnh khởi chạy `launch.py` chép từ `tools/build-core/core-launch.py`; không commit); `install-local.sh`: dựng lõi, build bản release và cài vào `/Applications/PDF Translate.app` |

## Giao diện

Ngăn xếp: [shadcn/ui](https://ui.shadcn.com) bản **Base UI** (`components.json`, preset `base-nova`), Tailwind v4 qua `@tailwindcss/vite` (không có `tailwind.config`), icon `lucide-react`, font Geist, Geist Mono và Source Serif 4 qua gói npm `@fontsource-variable/*` (không nạp font từ ngoài, CSP giữ nguyên). Bố cục hai khung dùng `Resizable` (`react-resizable-panels`, kéo 25–75%, bấm đúp chia đều); thanh nổi, thẻ Ghi chú và thẻ Giải thích trên trang PDF là `Popover` của Base UI neo vào một `VirtualElement` lấy từ vùng chọn (`src/reader/floating/floating.tsx`), thành `Drawer` ở cửa sổ ≤560px; thanh bên thành `Sheet` ở ≤900px. Toast dùng `sonner`. Mọi ô nhập là form React Hook Form + Zod (`zodResolver`) trong `Field` của shadcn; các công tắc điều khiển `Reader` không phải form. Dữ liệu đọc từ file (`notes.json`, `chat.json`, `overrides.json`, cài đặt) đi qua schema Zod ở `src/state/`, và loader không bao giờ throw: trường sai bị bỏ hoặc đưa về mặc định. CSV thuật ngữ đọc bằng Papa Parse.

**Ô sửa bản dịch** (`dialogs/token-editor.tsx`, dùng trong hộp Sửa bản dịch `dialogs/edit-paragraph-dialog.tsx`) là CodeMirror 6 chứ không phải `Textarea`, vì chữ dịch thô còn thẻ và placeholder của lõi (`{v1}`, `<b>`, `<style id='2'>`) mà bản sửa phải giữ nguyên văn. Ô hiện mỗi thẻ thành chip nguyên khối (con trỏ nhảy qua, Backspace xóa cả chip) và chữ giữa `<b>` và `</b>` in đậm, còn **giá trị luôn là chuỗi thô**, nên chốt chặn `editProblem`/`tokenDiff` và `overrides.json` không đổi. Nhận diện thẻ dùng `tokenRanges` của `state/edits.ts` (cùng regex với chốt chặn). Cmd+Enter và Esc không bị CodeMirror bắt (nổi bọt lên hộp thoại); trang trí nằm trong `StateField` vì một thẻ có thể kéo qua nhiều dòng. CodeMirror chèn thẻ `<style>` lúc chạy, được `style-src 'unsafe-inline'` cho phép như PDF.js. Test ô này cần `stubRangeLayout()` (`dialogs/token-editor-test-utils.ts`) vì happy-dom không tính bố cục. Ghi chú, chat và câu hỏi vẫn dùng `Textarea` của shadcn.

**Thêm component.** Chạy `npx shadcn@4.23.0 add <tên>` (CLI là devDependency đã ghim bản; không dùng `@latest`). Đọc file sinh ra và `git diff` lockfile trước khi commit, rồi ghi gói mới vào `plans/.../reports/dependencies.md` nếu có. **Không chạy `add popover` hay `add dialog` kèm `--overwrite`**: hai file này có sửa tay (`popover.tsx` chuyển `anchor`, `collisionPadding`, `collisionAvoidance`, `positionerClassName` xuống Positioner; `dialog.tsx` gắn `pt-ui` cho overlay và content).

**Hai file CSS.** `src/index.css` giữ token shadcn (biến màu sáng/tối, `@theme inline`) và quy tắc `color-scheme` (cần độ đặc hiệu cao hơn `pdf_viewer.css`, vốn khai báo `color-scheme: light dark`). `src/pdf/pdf-layer.css` giữ các lớp `pt-*` do `pdf/overlay.ts` tạo bằng lệnh DOM trên trang PDF (highlight, vùng đang hover, băng "chưa dịch"); lớp này không thể là component shadcn. Biến trong đó chỉ có tiền tố `--pt-`, không đè token shadcn. Không thêm file CSS thứ ba.

**Lớp `pt-ui`.** Mọi overlay, popup, backdrop và thanh kéo nằm trên vùng đọc phải mang `pt-ui`: `overlay.ts` bỏ qua `pointerup` bên trong `.pt-ui`, nếu không bấm vào chúng sẽ chạy `readSelection()` và xóa vùng chọn. Esc trong `input`, `textarea`, `select`, `dialog`, `[role='dialog']` không xóa vùng chọn (`ESC_OWNERS` trong `shell/shortcuts.ts`). Thanh nổi không lấy focus (`initialFocus` tắt); thẻ Ghi chú thì lấy focus vì cần gõ. Thẻ Giải thích và Ghi chú đóng bằng Esc, bấm ra ngoài không đóng.

**Markdown an toàn.** Câu trả lời của LLM và ghi chú hiện bằng `reader/safe-markdown.tsx`, một lớp bọc mỏng quanh `react-markdown` + `remark-gfm` + `remark-breaks`: danh sách phần tử cho phép (`allowedElements`), mọi thuộc tính bị bỏ, `urlTransform` trả chuỗi rỗng, link và ảnh chỉ hiện dạng chữ, không `rehype-raw`. Test an toàn ở `reader/safe-markdown.test.tsx` và `reader/safe-markdown-depth.test.tsx` không được nới.

**Bundle.** Ngăn xếp này làm bundle JS tăng từ khoảng 997 kB lên 1,9 MB (chưa nén; CodeMirror chiếm khoảng 270 kB). Cảnh báo chunk lớn của Vite là có chủ đích; app tải từ đĩa nên chưa tách chunk.

## Phím tắt

Danh sách đầy đủ nằm trong `shell/shortcuts.ts` (ghi ở đầu `useShortcuts`) và hiện trong app bằng ⌘/ hoặc ?. Phím một chữ (F, H, N, E, mũi tên, Space) bị bỏ qua khi đang gõ trong ô nhập, khi bộ gõ tiếng Việt đang soạn chữ hoặc khi có hộp thoại mở.

Xem riêng một bên: nút ở đầu mỗi khung, hoặc ⇧⌘1 (chỉ bản gốc) và ⇧⌘2 (chỉ bản dịch), bấm lại, ⇧⌘0 hay Esc để về hai khung đúng tỉ lệ cũ. Ba phím này cũng bị bỏ qua khi đang gõ, khi bộ gõ đang soạn chữ hay khi có hộp thoại mở. Esc lần lượt đóng thanh nổi, thoát Tập trung, rồi mới về hai khung. Ở Song ngữ nút bị tắt; ở cửa sổ ≤760px không có nút, ⇧⌘1 và ⇧⌘2 chuyển khung.

## Hợp đồng với lõi

App chạy `pdf-translate translate <pdf> --progress-json --env-file <F hoặc /dev/null> [--model M] [--pages P] [--no-review] [--ignore-cache]` (dựng lại: `--rebuild --out <thư mục bản dịch>`, không kèm `--pages` hay `--ignore-cache`; lõi chỉ dựng lại các trang bị ảnh hưởng. Dịch thêm: `--append --pages <trang mới> --out <thư mục bản dịch>`, không kèm `--ignore-cache`; Rust từ chối `append` cùng `rebuild`, `pages` rỗng hay sai cú pháp, và `out` không phải thư mục bản dịch đã biết và đã dịch xong) với môi trường đã xóa các biến `*_API_KEY`, `*_API_BASE`, `*_BASE_URL`, `PDF_TRANSLATE_*`, `LITELLM_*`, `UV_ENV_FILE`, và đọc JSON mỗi dòng trên stdout: `stage`, `progress`, `done`, `error`. Mô tả đầy đủ ở README gốc và `packages/core/src/pdf_translate/events.py`. Rust chuyển sự kiện cho giao diện qua ba kênh, payload nào cũng mang `job_id` do giao diện đặt khi gọi `start_translate(jobId, input, options)`: `translate://event` (`{job_id, event}`), `translate://stderr` (`{job_id, line}`), `translate://exit` (`{job_id, code, cancelled}`). Mỗi lúc chỉ một lõi dịch chạy; `start_translate` từ chối khi đang có job khác, `cancel_translate(jobId)` chỉ dừng đúng job đó. Hàng đợi nằm ở webview (`state/queue.ts`), không giữ lại sau khi tắt app; sự kiện của job không còn chạy bị bỏ. Dựng lại và dịch thêm chỉ nhận thư mục bản dịch đã biết và đã dịch xong. Job dịch thêm mang dải trang chụp lúc xếp hàng (job dịch thường vẫn đọc Cài đặt lúc chạy); hai job dịch thêm đang chờ của cùng tài liệu được gộp, và dựng lại không bao giờ gộp vào job dịch thêm (`state/queue.ts`). `result.pages` và `recents.pages` là tập trang đã dịch của cả cuốn; `result.segments` cho ước tính (`translate/estimate.ts`); `result.book_rev` so với `book_rev` của `paragraphs.json` để báo hai file lệch lần commit.

Xuất ghi chú: `export_notes({pdf, outDir, side, outPath, corePath})` chạy `pdf-translate annotate <pdf> --notes <outDir>/notes.json --side src|dst --out <outPath>`; lõi tự ghi file và in `{annotations, skipped}`. `open_exported(path)` mở bằng Preview, chỉ với file vừa xuất trong phiên. Mốc để đếm thay đổi chưa dựng lại: `load_rebuild_baseline(outDir)` đọc (chỉ đọc) `glossary-user.applied.json` và `translations.json`.

Trợ lý đọc chạy `pdf-translate assist --stdio --env-file <F hoặc /dev/null>` với cùng môi trường đã dọn, ở lần hỏi đầu tiên. Lệnh `assist_ask(id, request)`, `assist_cancel(id)`, `assist_configure({envFile, corePath})`; sự kiện của lõi đi qua `assist://event`, trạng thái tiến trình (`starting`, `ready`, `restarting`, `failed`, `stopped`) qua `assist://state`. Hợp đồng kiểu ở `src/translate/assist.ts`.

- Giới hạn Rust kiểm trước khi gửi: id 1-100 ký tự, vùng chọn tối đa 20 000 ký tự, tối đa 200 tin nhắn (role `user` hoặc `assistant`, mỗi tin 20 000 ký tự), cả dòng JSON dưới 4 MB, tối đa 8 câu chạy cùng lúc, id đang chờ không dùng lại được.
- Tiến trình dừng bất ngờ: mọi id đang chờ nhận `error`, rồi khởi động lại sau 0,5, 1, 2 giây. Lần dừng thứ 4 trong 1 phút thì báo `failed`, và câu hỏi bị từ chối tới khi gọi `assist_configure` hoặc qua 1 phút.
- Đổi file env hoặc lõi thì tiến trình cũ dừng, lần hỏi sau chạy với cấu hình mới. Đổi model thì không cần, vì model đi kèm từng câu hỏi.

## Bảo mật

**File cạnh bản dịch.** Webview chỉ có quyền đọc file, không có `fs:write`; PDF có annotation do lõi ghi, nơi lưu đến từ hộp thoại lưu (`dialog:allow-save`) và được Rust kiểm (đuôi `.pdf`, thư mục có thật, không đè bản gốc hay bản dịch; PDF nguồn phải là bản gốc ghi trong `result.json` hoặc bản mono trong `outDir`). Mọi lần ghi đi qua lệnh Rust có kiểu trong `sidecar_files.rs` (`load_*`/`save_*` cho `notes.json`, `chat.json`, `overrides.json`, `glossary-user.csv`; `load_paragraph_map` chỉ đọc `paragraphs.json`).

- Tên file cố định, không lấy từ webview.
- Dữ liệu được Rust kiểm kiểu (trường lạ bị từ chối, `version` đúng phiên bản của từng file: `notes.json` là 2, các file khác là 1) rồi tự serialize.
- Ghi nguyên tử: file tạm cùng thư mục, rồi đổi tên.
- File lớn hơn 8 MB bị từ chối. Riêng `paragraphs.json` do lõi ghi được tới 64 MB.
- Đọc file hỏng thì báo lỗi và không sửa file. Lưu đè lên file hỏng thì file cũ được giữ lại thành `<tên>.hong-<giây>-<n>.bak`.

`out_dir` chỉ được nhận khi là thư mục bản dịch đã biết. So sánh sau `canonicalize`, nên symlink và `..` không lách được. Thư mục phải:

- trùng một thư mục app đã thấy trong phiên này (qua `probe_translation` có kết quả, hoặc qua `start_translate`), hoặc `out_dir` của một mục trong recents;
- có `result.json` là file thường với `status` là `ok` và có `finished_at`. Bản dịch không đúng định dạng hiện tại chỉ hiện "Cần dịch lại" trong Thư viện.

**CSP** (`tauri.conf.json`):

```
default-src 'self'; img-src 'self' blob: data:; connect-src ipc: http://ipc.localhost; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data: blob:
```

Câu trả lời của LLM chỉ được hiện dạng chữ, không qua `innerHTML`; CSP là lớp chặn thứ hai. Lý do của từng nguồn ngoài `'self'`, đã kiểm trong mã `pdfjs-dist` 6.5.438:

| Nguồn | Lý do |
|---|---|
| `connect-src ipc: http://ipc.localhost` | IPC của Tauri (lệnh Rust, plugin fs đọc PDF). PDF được đưa cho PDF.js dạng byte (`getDocument({ data })`), nên PDF.js không `fetch` gì. |
| `script-src 'wasm-unsafe-eval'` | Worker của PDF.js dùng `WebAssembly.instantiate` cho bộ giải mã JPX, JBIG2 và màu ICC (qcms). Không có `eval` hay `new Function` trong `pdf.mjs`, `pdf.worker.min.mjs`, `pdf_viewer.mjs`. |
| `worker-src blob:` | Worker được nạp từ file cùng nguồn (`'self'`). `getWorkerSrc` của PDF.js bọc worker khác nguồn trong một URL `blob:`; nguồn này giữ cho trường hợp đó. |
| `style-src 'unsafe-inline'` | PDF.js tạo stylesheet lúc chạy cho font nhúng (`#getStyleSheet`, `insertRule`); Vite ở chế độ dev cũng chèn CSS bằng thẻ `<style>`. Tauri chỉ thêm nonce vào `style-src` khi `index.html` có thẻ `<style>`; nếu có nonce, trình duyệt sẽ bỏ qua `'unsafe-inline'`. Vì vậy đừng thêm `<style>` vào `index.html`. |
| `font-src data: blob:` | Font nhúng trong PDF nạp bằng `FontFace` từ byte. Bước kiểm font của PDF.js dùng `@font-face` với `url(data:font/opentype;base64,...)`. |
| `img-src blob: data:` | `pdf_viewer.css` dùng ảnh SVG `data:`. Ảnh của annotation và XFA được PDF.js tạo bằng `URL.createObjectURL`. |

CSP chỉ áp cho bản build: Tauri gắn header vào tài nguyên trong `dist/`. `npm run tauri dev` nạp thẳng máy chủ Vite, nên không có CSP.

Quyền ngoài `core:default` (`capabilities/default.json`): `opener:default` (chỉ mở URL http/https/mailto/tel và hiện file trong Finder, không mở đường dẫn tùy ý), `dialog:allow-open`, `dialog:allow-save`, `fs` chỉ đọc (`read-file`, `read-text-file`, `exists`, `stat`) trong `$HOME/**` và `/Volumes/**`, `store:default`. Lệnh của app không cần khai báo quyền; `listen` sự kiện nằm trong `core:default`.

## Lệnh

```bash
npm install
npm run tauri dev      # chạy thử
npm test               # kiểm thử logic giao diện
(cd ../.. && uv run python apps/desktop/scripts/gen-override-guard-cases.py)   # sinh lại bộ ca đối chiếu chốt chặn bản sửa với lõi (packages/contracts/fixtures/override-guard-cases.json)
npm run tauri build    # tạo .app không ký để thử, không phân phối
(cd ../.. && uv run python tools/build-core/build-core.py)   # chỉ dựng lõi tự chứa (khoảng 670 MB, nén khoảng 290 MB; cần mạng lúc dựng; in kích thước từng phần)
(cd ../.. && uv run python tools/build-core/checks/bundled-core-check.py)   # chạy mọi lệnh của lõi đóng gói trong môi trường sạch, chặn mạng; --trace liệt kê gói không đường nào nạp
scripts/install-local.sh            # dựng lõi, build rồi cài vào /Applications; sau khi cài, bản `.app` trong thư mục build bị xóa để Launchpad không hiện nhiều biểu tượng
cd src-tauri && cargo test          # test Rust
cargo test translate_integration -- --ignored --nocapture --test-threads=1   # tích hợp với lõi thật và stub LLM (dịch, dựng lại, hàng đợi, hủy, xuất ghi chú), cổng 9931-9934, 9941-9943
cargo test assist_integration -- --ignored --nocapture --test-threads=1      # trợ lý với lõi thật và stub LLM, cổng 9921-9927
```
