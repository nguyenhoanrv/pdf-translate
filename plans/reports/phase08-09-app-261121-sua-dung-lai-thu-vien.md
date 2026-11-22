# Phase 8 và 9, phần app (Rust + TS): sửa bản dịch, dựng lại, thư viện, hàng đợi, xuất ghi chú

Ngày 2026-11-21. Plan `plans/261120-1648-doc-tuong-tac/`. Chỉ phần app; lõi Python đã có từ trước và **không bị sửa**.

## Kết quả

Đã làm đủ phạm vi của hai phase phía app. Mọi bộ test đều xanh, kể cả 4 test tích hợp mới với lõi thật qua stub. Kiểm bằng ảnh trên Chrome headless (vite và shim Tauri) cho thấy ba lỗi; cả ba đã được sửa (xem mục "Lỗi tìm ra khi kiểm bằng ảnh").

| Lệnh | Kết quả |
|---|---|
| `cd app && npm test` | 22 file, **290/290** (trước đó 188; thêm 102) |
| `npx tsc --noEmit` | sạch |
| `npm run build` | sạch (cảnh báo chunk > 500 kB của pdf.js có từ trước) |
| `cargo test` (app/src-tauri) | **74 qua**, 15 bỏ qua (tích hợp); trước đó 57. `cargo build` không có cảnh báo |
| `cargo test translate_integration -- --ignored --test-threads=1` | **9/9**, 192 giây (5 test cũ, 4 test mới) |
| `uv run python tests/progress-json-smoke.py` | 45 ok, exit 0 |
| `tests/toc-page-check.py` | 175 ok |
| `tests/parmap-check.py` | 136 ok |
| `tests/redact-check.py` | 21 ok |
| `tests/assist-smoke.py` | 57 ok |
| `tests/annotate-check.py` | 27 ok |

`rebuild-check.py` không chạy lại vì lõi không đổi. `assist_integration` không chạy lại vì nó dùng cổng 9921–9927 mà brief yêu cầu tránh. Phần Rust của trợ lý không đổi; riêng `core_locator` có thêm bước kiểm `annotate`, và bước này đã được test đơn vị và các test tích hợp translate đi qua.

## Đã làm

### Rust

- **`translate.rs`**
  - `TranslateOptions.rebuild`: truyền `--rebuild` và bỏ `--pages`, `--ignore-cache` dù webview có gửi.
  - `validate_rebuild`: thư mục dựng lại phải đã biết và đã dịch xong (`check_out_dir`).
  - `start_translate(jobId, input, options)`, `cancel_translate(jobId)`. `job_id` được kiểm: chữ, số, `-`, `_`, tối đa 100 ký tự.
  - Mọi sự kiện mang `job_id`: `translate://event` là `{job_id, event}`, `translate://stderr` là `{job_id, line}`, `translate://exit` là `{job_id, code, cancelled}`.
  - Tách `run_job<S: EventSink>` khỏi `AppHandle`, để test đơn vị (lõi giả bằng shell) và test tích hợp chạy đúng đường của lệnh.
  - `JobState` giữ một ô. Job thứ hai bị từ chối; hủy hay trả ô bằng mã job khác không làm gì.
- **`export_notes.rs`** (mới)
  - `check_export` kiểm từng tham số:
    - `outDir` phải đã biết và có `notes.json` với ít nhất một highlight;
    - `side=src` thì `pdf` phải đúng bản gốc (`input` trong `result.json`), `side=dst` thì `pdf` phải là `*.vi.mono.pdf` nằm ngay trong `outDir`;
    - `outPath` phải tuyệt đối, đuôi `.pdf`, không bắt đầu bằng dấu chấm, có thư mục cha, không là symlink hay thư mục, không đè bản gốc, bản mono hay bản dual.
  - Spawn `annotate` qua `core_locator` và `prepare_core_child`, giới hạn 180 giây, đọc JSON `{annotations, skipped}`.
  - `open_exported(path)` mở bằng Preview, chỉ với file vừa xuất trong phiên này. Lý do: quyền `opener:allow-open-path` hiện không có scope, và tôi không muốn mở rộng quyền cho webview.
- **`core_locator.rs`**: lõi phải trả lời `annotate --help` (như `assist`). Lõi thiếu lệnh này bị bỏ qua, kèm lý do.
- **`recents.rs`**: bỏ `MAX_RECENTS`; test giữ 300 và 500 mục.
- **`sidecar_files.rs`**
  - Thêm `load_rebuild_baseline`, chỉ đọc. Nó trả `applied` từ `glossary-user.applied.json` và `memory` (source_key → bản dịch) từ `translations.json`. File hỏng hay thiếu thì trả `null`.
  - Sửa schema `notes.json` cho khớp TS: `offset` là `i64` từ -1, `paragraph_id` được để rỗng (xem mục "Sửa ngoài phạm vi").
- **`capabilities/default.json`**: thêm `dialog:allow-save`. **`lib.rs`**: đăng ký các lệnh mới, `ExportedFiles`, và `shutdown` mới.

### TS

- **`state/queue.ts`**: máy trạng thái thuần.
  - Các thao tác: thêm, chống trùng file, bỏ, hủy, bắt đầu, sự kiện, exit.
  - "Dựng lại" chen ngay sau job đang chạy, trước các file chờ, sau những lần dựng lại đã chen trước nó.
  - Gộp "Dựng lại" khi tài liệu đã có job chờ hoặc đang chạy.
  - Bỏ sự kiện của job không còn hoạt động.
  - Giữ tối đa 50 job đã kết thúc để xem lại.
- **`state/store.ts`**
  - `job` thay bằng `queue`. Selector `docJob`, `docWaiting`, `editsLocked`.
  - Job xong chỉ thay `translation` khi `job.pdf === doc.path`. Lỗi hay hủy của job nền không hiện thành lỗi của tài liệu đang đọc.
  - Dựng lại hỏng hay bị hủy: bản cũ giữ nguyên, có thông báo rõ.
  - Thêm `close_doc` (nút Thư viện).
- **`state/controller.ts`**
  - Chạy job kế khi rảnh. Kiểm file env lúc job bắt đầu, dùng Cài đặt tại thời điểm đó.
  - Đợi các lần ghi chỗ sửa đang xếp xong rồi mới spawn.
  - `addRecent` khi bất kỳ job nào xong (mỗi job một lần).
  - `openOrQueue`: một file khi rảnh thì mở; nhiều file, hoặc khi đang dịch, thì vào hàng đợi. Hộp thoại Mở cho chọn nhiều file.
  - Có `rebuild`, `cancelJob`, `removeJob`, `exportNotes` (hộp thoại lưu, flush `notes.json`, rồi `export_notes`).
  - Có các store `OverridesStore`, `UserGlossaryStore` và `baseline`, nạp lại sau mỗi lần dịch hay dựng lại.
- **`state/edits.ts`**
  - `overrideProblem` là bản TS của `review.override_problem`: `\p{Nd}` như `\d` của Python, `.` không qua xuống dòng, `strip` theo `str.isspace`. `editProblem` kiểm sau khi strip, như `edits.load_overrides`.
  - `tokenDiff` liệt kê placeholder thiếu hoặc thừa.
  - Thuật ngữ: `mergeGlossary`, `setTerm` (trùng bản của lượt 0 thì bỏ dòng người dùng), `removeTerm`, `changedTerms` (như lõi).
  - `pendingChanges`, `rejectedOverrides`.
  - Hai store dùng lại `SidecarList`, nên có sẵn ghi tuần tự, gộp lần ghi và xử lý file hỏng.
- **`state/library.ts`**: `foldText` (NFD, bỏ dấu kết hợp, đ/Đ thành d, chữ thường) và `filterLibrary` (lọc theo tên file, mọi từ phải có, xếp theo `opened_at`).
- **UI**
  - `EditParagraph.tsx`:
    - chữ gốc `src_text` chỉ đọc, ô sửa `dst_raw` thô;
    - danh sách placeholder phải giữ: cái còn thì có dấu ✓, cái thiếu tô đỏ và bấm để chèn lại tại con trỏ;
    - phần xem trước tô placeholder thành ô riêng;
    - lý do bị chặn hiện trên ô sửa, nút Lưu bị khóa;
    - có Lưu, Hủy, Khôi phục bản máy dịch, Cmd+Enter, Esc; khóa khi lõi đang chạy trên tài liệu này.
  - `ChangesBar.tsx` gồm hai phần:
    - thanh "Có N thay đổi chưa dựng lại (x đoạn sửa tay, y đoạn khôi phục, z thuật ngữ)" kèm nút Dựng lại;
    - `RejectedBanner` liệt kê bản sửa bị lõi từ chối, mỗi mục có Xem và Sửa.
  - Tab Thuật ngữ sửa tại chỗ (Enter lưu, Esc hủy), có nhãn đã sửa/đã thêm, nút ↺ quay về lượt 0, và ô thêm thuật ngữ.
  - `Library.tsx` thay `Home.tsx`, gồm hàng đợi (thanh tiến độ, Hủy, Bỏ, Mở) và thư viện (ô tìm, mục mờ khi mất file gốc, nút Quên).
  - Nút "Xuất ghi chú…" trong tab Ghi chú: chọn bên, hộp thoại lưu, kết quả (số annotation, số bị bỏ qua và lý do), nút "Mở trong Preview", lỗi hiện rõ.
  - Toolbar có nút "Thư viện · N". Kéo thả hoạt động cả khi đang dịch. Chi tiết lần chạy có dòng "Nguồn của đoạn" (`proxy_stats`).
- **Overlay**:
  - `onParagraphClick` hiện nút "Sửa đoạn" chỉ khi bấm ở bên dịch;
  - `setMarks` vẽ chấm nhỏ ở góc trên phải của đoạn đã sửa (cam) hoặc bị từ chối (đỏ).
- **README**: `app/README.md` (hợp đồng `job_id`, lệnh mới, quyền mới, cổng test) và mục "Trình đọc song song" của README gốc.

## Quyết định thiết kế

1. **Đếm "thay đổi chưa dựng lại"** so với những gì lõi ghi ở lần chạy thành công gần nhất. Cả ba điều kiện đã được kiểm trên dữ liệu thật trong test tích hợp `rebuild_through_the_job_runner…`.
   - **Đoạn sửa:** bản sửa hợp lệ mà `strip(translation) != strip(dst_raw)` của `paragraphs.json` mới nhất. Lõi ghi đúng bản sửa vào `dst_raw` sau khi áp.
   - **Đoạn khôi phục:** đoạn không còn bản sửa mà `dst_raw` khác `translations.json`. Lõi không ghi bản sửa vào bộ nhớ dịch.
   - **Thuật ngữ:** `glossary-user.csv` so với `glossary-user.applied.json`, đúng thuật toán `edits.changed_terms`.
   - Bản sửa không qua chốt chặn, hay không còn đoạn nào có `source_key` đó, thì không được đếm, vì dựng lại cũng không áp được chúng. Chúng hiện trong băng báo từ chối.
   - Lý do chọn cách này: ổn định qua lần mở lại app, không cần lưu trạng thái riêng của app, và tự về 0 sau mỗi lần dựng lại hay dịch lại.
2. **Hàng đợi nằm ở webview**, Rust chỉ giữ luật "mỗi lúc một lõi" và gắn `job_id`. Hàng đợi không được giữ sau khi tắt app, đúng yêu cầu. Lúc thoát app, `shutdown` giết job đang chạy.
3. **Thêm file đã có trong hàng đợi** (đang chờ hay đang chạy) không đổi gì và có thông báo. Thêm lại file đã xong hay lỗi thì lần mới thay lần cũ.
4. **Dựng lại khi tài liệu đã có job dịch chờ hoặc chạy** thì gộp, vì lần dịch nào lõi cũng áp chỗ sửa. Trong lúc lõi chạy trên tài liệu đó, việc sửa bị khóa.
5. **Dựng lại truyền `--out <out_dir>`** của bản dịch đang mở, và Rust kiểm thư mục đó đã biết.
6. **Bám lại highlight** dùng đường có sẵn trong `use-reading.ts`. Khi `paragraphs.json` có `run_started_at` mới, `rebindHighlights` chạy với **bản đồ cũ** (`parmap.previous`). Test `rebuild-rebind.test.ts` kiểm điều này trên bản đồ BERT thật.
7. **Mở lại đúng trang:** khung phải nạp lại trong khi đồng bộ cuộn tắt, rồi khung trái được trả về chỗ đang đọc. Ở chế độ dual, mở lại cùng file thì giữ trang hiện tại.

## Lỗi tìm ra khi kiểm bằng ảnh (đã sửa)

Kiểm trên Chrome headless với vite và shim, dùng cổng 1431, 9944 và 9945; cả ba tiến trình đã được dừng. Ảnh nằm ở `/private/tmp/claude-502/-Users-Pionero-hoannguyen-Documents-pdf-translate/b6f4e432-d4aa-4694-9e00-d985fe93d048/scratchpad/p89/shots/` (scratchpad của phiên, có thể bị dọn):

- ảnh 20–26: bấm đoạn, nút Sửa, hộp thoại, cảnh báo mất placeholder, đã lưu kèm thanh "Có 1/2 thay đổi" và dấu trên trang, sửa thuật ngữ, đang dựng lại, sau khi dựng lại;
- ảnh 10–15: thư viện, tìm không dấu, hàng đợi đang dịch, đọc tài liệu khác trong lúc dịch nền, một file xong, sau khi hủy.

Ba lỗi:

1. **`App.tsx` báo lỗi giả sau khi Lưu.** `overrides?.save(...) ?? "Chưa có bản dịch."` biến kết quả thành công (`null`) thành chuỗi lỗi, nên hộp thoại không đóng. Đã sửa; lần chạy ảnh sau xác nhận hộp thoại đóng.
2. **`LogPanel.tsx` làm sập React khi thanh tiến độ hiện.** Lỗi có từ trước và chỉ lộ ra khi chạy job. Effect trả kết quả của `scrollIntoView`; Chrome mới trả về Promise, nên React báo "destroy is not a function". Đã sửa.
3. **Dịch lại hoặc dựng lại làm cả hai khung nhảy về đầu tài liệu.** Lỗi này cũng có từ trước. Khung phải đóng rồi mở lại nên cuộn về đầu, và đồng bộ cuộn kéo khung trái theo; ngoài ra PDF.js giữ tỉ lệ cũ dù giá trị vẫn là "page-width". Đã sửa trong `reader.ts openRight`: tắt đồng bộ trong lúc nạp, áp lại tỉ lệ cho cả hai khung khi bố cục ổn định, trả khung trái về chỗ đang đọc, căn khung phải theo, rồi mới bật lại đồng bộ. Đo lại: trước khi dựng lại cả hai khung ở trang 2; sau khi dựng lại vẫn trang 2, cùng tỉ lệ, cùng vị trí.

Ngoài ra lớp `.gone` (mục thư viện mất file gốc) trước đây không có CSS. Tôi thêm kiểu mờ.

## Sửa ngoài phạm vi

- **Schema `notes.json` trong Rust** (`sidecar_files.rs`) không khớp TS. Highlight ngoài mọi đoạn, hoặc làm trên bản dịch chưa có bản đồ, được `state/notes.ts` lưu với `paragraph_id: ""` và `offset: -1`, nhưng Rust từ chối cả hai. Hậu quả là cả lần lưu `notes.json` hỏng, và những highlight đó không xuất được. Tôi sửa Rust (`offset: i64` từ -1, `paragraph_id` được rỗng) và thêm test. Lõi `annotate.py` đã xử lý được dạng này.
- **Lõi Python:** không sửa.

## Chưa kiểm bằng GUI thật hoặc còn hạn chế

- **Chưa chạy trong `.app` thật** (không được `tauri build`). Các phần sau cần kiểm khi build: hộp thoại lưu của macOS, Preview mở file vừa xuất, kéo thả nhiều file, Dựng lại với lõi thật từ giao diện. Đường Rust và lõi của Dựng lại đã được test tích hợp; giao diện mới chỉ được kiểm qua shim.
- **Nút "Sửa đoạn"** chỉ hiện khi bấm ở bên dịch, ở chế độ hai khung, khi có bản đồ đoạn. Bản dịch cũ chưa có bản đồ thì không sửa được đoạn; tab Thuật ngữ vẫn sửa được.
- **Lỗi có từ trước, chưa sửa:** đổi bề rộng khung (ví dụ mở thanh bên) không tính lại "page-width". Bản sửa ở trên chỉ áp lại tỉ lệ lúc khung phải nạp lại.
- **"Nguồn của đoạn"** chỉ hiện trong phần chi tiết của thanh thông tin (bấm vào phần chi phí), vì đó là chỗ hiển thị sẵn có.
- **Dấu trên đoạn** được vẽ theo trang PDF.js đã dựng. Trang ngoài màn hình sẽ có dấu khi được vẽ.
- **Kéo thả một file khi đang dịch** thì vào hàng đợi chứ không mở, đúng brief. Muốn đọc file đó ngay thì mở bằng hộp thoại Mở với một file, hoặc bấm Mở trong thư viện.
- **Cổng 9911** đang bị stub của phiên khác giữ (22 giờ). `progress-json-smoke` và `parmap-check` được viết để dùng chung stub đang có ở cổng đó, nên tôi không dừng nó.
- **Trạng thái phase trong plan** chưa được đánh dấu, theo luật dùng `ak plan`; việc này để người điều phối làm.

## Câu hỏi chưa giải

1. Có giữ cách "kéo thả một file khi đang dịch thì vào hàng đợi" không? Hay muốn mở file đó để đọc nếu nó đã có bản dịch?
2. Giữ `open_exported` (Rust mở bằng Preview) hay muốn cấp scope cho `opener:allow-open-path`?
3. Có muốn sửa luôn việc không tính lại "page-width" khi đổi bề rộng khung (lỗi có từ trước) không?

Status: DONE_WITH_CONCERNS
Summary: Đã làm đủ phần app của phase 8 và 9: sửa đoạn có chốt chặn đối chiếu Python, sửa thuật ngữ, thanh thay đổi và Dựng lại, hàng đợi với job_id, thư viện tìm không dấu, xuất ghi chú. 290 test TS, 74 test Rust, 9/9 test tích hợp và 6 test Python đều xanh; kiểm bằng ảnh tìm và sửa được 3 lỗi.
Concerns/Blockers: Chưa kiểm trong `.app` thật (hộp thoại lưu, Preview, kéo thả, Dựng lại với lõi thật từ giao diện). Có sửa schema `notes.json` phía Rust ngoài phạm vi để khớp TS.
