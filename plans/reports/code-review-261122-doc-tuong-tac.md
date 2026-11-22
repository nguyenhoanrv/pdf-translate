# Code review: Đọc tương tác (thay đổi chưa commit)

Ngày: 2026-11-22. Plan: `plans/261120-1648-doc-tuong-tac/`. Chỉ đọc mã. Không sửa file.

## Phạm vi

- 43 file sửa (+4245/−578) và khoảng 60 file mới.
- Rust: `sidecar_files.rs`, `assist.rs`, `export_notes.rs`, `translate.rs`, `core_locator.rs`, `env_check.rs`, `recents.rs`, `lib.rs`, capabilities, CSP.
- Python: `review.py`, `memory.py`, `edits.py`, `parmap.py`, `pipeline.py`, `assist.py`, `annotate.py`, `llm.py`, `config.py`, `cli.py`, `events.py`.
- TS: `state/{store,controller,queue,chat,write-queue,sidecar-list,answer}.ts`, `translate/assist.ts`, `ui/safe-markdown.tsx`, và lướt `notes.ts`, `edits.ts`, `pdf/overlay.ts`, `pdf/parmap.ts`.

**Đã chạy để xác nhận** (scratchpad, không đụng repo; dùng cổng 9961/9962, không trùng cổng cấm):

- Dịch BERT bằng stub với `--pages 3`, rồi đếm số trang trong `paragraphs.json` (phát hiện 1).
- Script ép race cho `TranslationMemory.save` (phát hiện 2).
- Script cho `ProxyState._handle_batch` với LLM bỏ sót một id (phát hiện 3).

**Không chạy lại** `npm test`, `cargo test` hay rebuild-check.

## Đánh giá chung

Lớp Rust kiểm webview khá chặt:

- Tên file cố định, struct có kiểu và `deny_unknown_fields`.
- Ghi nguyên tử, có giữ lại file hỏng.
- Assist không nhận chuỗi thô.
- Không có `innerHTML` nào trong `app/src`.
- CSP đã bật.

Lỗi thật nằm chủ yếu ở lõi Python, chỗ dữ liệu đi giữa BabelDOC, proxy và bộ nhớ dịch: số trang của bản đồ đoạn, race ghi bộ nhớ, lô thiếu id, cache BabelDOC che chỗ sửa. Ba lỗi đầu đã tái hiện được bằng chạy thật. Test hiện có không bắt được chúng: mọi test `--pages` đều bắt đầu từ trang 1, và không test nào ghi đồng thời.

## High

### 1. `paragraphs.json` gán sai số trang khi dịch không bắt đầu từ trang 1

- **Chỗ:** `src/pdf_translate/parmap.py:95,110`. Dùng `pi + 1` theo thứ tự trong mảng `il["page"]`.
- **Nguyên nhân:** BabelDOC chỉ đưa vào IL các trang được chọn (`high_level.py` truyền `"pages": [... should_translate_page ...]` cho parser).
- **Đã chạy:** `translate bert.pdf --pages 3`. Kết quả: `Counter({1: 42})`, đoạn đầu là "BERT BERT" (Hình 1, trang 3), trong khi bản mono có 16 trang và chữ dịch nằm ở trang 3.
- **Cùng lỗi ở đường trang ảnh:** `pipeline.py:436-439` chạy lượt bản đồ với `pages_spec(text_pages)`. Tài liệu có bìa là ảnh (trang 1) và trang chữ 2..N sẽ lệch một trang ở mọi đoạn.
- **Hậu quả:**
  - Làm sáng chéo, hit-test và highlight cả đoạn hiện sai trang.
  - `annotate` vẽ highlight cả đoạn sai trang.
  - `merge_records` bỏ nhầm đoạn trên các trang mục lục.
- **Sửa:** dùng `pg["page_number"] + 1` (IL `Page.page_number`, `il_version_1.py:1352`) cho `page` và cho `paragraph_id`. `dst_boxes` cũng phải khóa theo `page_number`. Thêm test với `--pages 3` và test với trang ảnh đứng đầu.

### 2. Race khi ghi bộ nhớ dịch: bản cũ đè bản mới, các mục bị mất khỏi `translations.json`

- **Chỗ:** `src/pdf_translate/memory.py:91-100`. `save()` chụp payload và đặt `_dirty=False` trong khóa, nhưng `atomic_write_text` chạy ngoài khóa. Proxy là `ThreadingHTTPServer`, và `ProxyState.handle` gọi `memory.save()` sau mỗi request (`review.py:395`), nên nhiều luồng gọi cùng lúc.
- **Kịch bản:**
  1. Luồng A chụp {a}.
  2. Luồng B put b, chụp {a, b}, ghi xong.
  3. A ghi sau cùng, nên trên đĩa chỉ còn {a}, và `_dirty` là False.
  4. Không có lần `save` nào sau đó nếu không còn `put`.
- **Đã chạy:** script chèn độ trễ ở lần ghi đầu cho kết quả `file: ['a'] dirty: False`.
- **Hậu quả:** lần dựng lại sau thiếu mục trong bộ nhớ, nên gọi LLM. Tiêu chí 3 (`llm_items == 0`, 0 USD) thất bại ngẫu nhiên theo lịch luồng, và chi phí âm thầm tăng.
- **Sửa:** giữ một khóa ghi riêng quanh cả lúc chụp lẫn lúc ghi (tuần tự hóa `save`). Hoặc đánh số thế hệ và bỏ lần ghi có thế hệ cũ hơn lần đã ghi. Lượt cuối của `_translate` nên `save` vô điều kiện.

### 3. Lô có mục trúng bộ nhớ hoặc chỗ sửa: id mà LLM bỏ sót bị trả bản dịch rỗng

- **Chỗ:** `src/pdf_translate/review.py:371-373`: `resolved.get(id, by_id.get(id, ""))`.
- **Đã chạy:** bộ nhớ có id 1, LLM chỉ trả id 2. Proxy trả `[{"id":1,"output":"một"},{"id":2,"output":"hai"},{"id":3,"output":""}]`.
- **Hậu quả:** BabelDOC nhận đủ id nên không thử lại. Đoạn 3 thành rỗng trong PDF, và bản đồ có `dst_text` rỗng. Lỗi này chỉ xảy ra khi lô có mục trúng chỗ sửa hoặc bộ nhớ, tức đúng lúc dựng lại hoặc khi có chỗ sửa. Nếu không có mục nào trúng, chuỗi gốc của LLM được trả nguyên và BabelDOC tự xử lý phần thiếu.
- **Sửa:** khi một id trong `missing` không có trong `by_id`, đừng ghép. Trả nguyên `final` để BabelDOC tự rơi về đường từng đoạn (đường đó tra được bộ nhớ), hoặc gọi lại riêng các id còn thiếu.

### 4. Chỗ sửa tay bị bỏ qua khi "Dịch" lại mà cache của BabelDOC trúng (chỉ đọc mã)

- **Chỗ:**
  - `pipeline.py:317-318`: cache chỉ tắt khi có `--ignore-cache`.
  - Controller truyền `ignoreCache: settings.ignoreCache`, mặc định là false (`controller.ts:337`, `store.ts:86`).
  - Chỗ sửa chỉ được áp trong proxy (`ProxyState.lookup`).
- **Kịch bản:**
  1. Người dùng sửa một đoạn, bấm Dựng lại. PDF đúng, vì dựng lại tự bật `ignore_cache=True` và `--ignore-cache` bỏ qua cả việc ghi cache.
  2. Sau đó người dùng "Dịch" lại bằng cùng model.
  3. Khóa cache của OpenAI translator chỉ gồm model và prompt (`translator_impl/openai.py:63-64`), còn chỗ sửa không nằm trong prompt. Vì vậy BabelDOC trả bản máy cũ và request không tới proxy. Lượt lấy bản đồ cũng trúng cache, nên `dst_raw` là bản máy.
- **Hậu quả:** trái với điều plan ghi "Chỗ sửa của người dùng được áp ở mọi lần chạy". PDF âm thầm quay về bản máy. Tiêu chí 8 chỉ thử với `--ignore-cache` hoặc với model khác, nên không bắt được.
- **Sửa:** trong `_translate`, nếu `overrides` khác rỗng thì ép `ignore_cache` cho lượt BabelDOC và trả từ bộ nhớ qua `replay`. Hoặc thêm một giá trị băm của `overrides.json` vào prompt hệ thống để khóa cache đổi theo.

### 5. "Dịch" lại tại chỗ ghi đè `translations.json` dần dần; lần chạy bị hủy hoặc hỏng thì mất bộ nhớ của bản tốt

- **Chỗ:**
  - `pipeline.py:530-532`: lần chạy thường tạo bộ nhớ rỗng, không `load`.
  - `review.py:395`: ghi `translations.json` sau mỗi request.
- **Kịch bản:**
  1. Đã có bản dịch tốt.
  2. Người dùng bấm Dịch, có thể với model khác, rồi Dừng ở 30%.
  3. `write_result` giữ `result.json` cũ (status ok) và ghi `last-run.json`. Nhưng `translations.json` lúc này chỉ còn 30% số mục của lần mới.
  4. Lần dựng lại sau gọi LLM cho khoảng 70% số đoạn, và trộn hai model.
- **Hậu quả:** tốn tiền bất ngờ. Mốc "đã khôi phục" trong `RebuildBaseline.memory` cũng sai.
- **Sửa:** lần chạy thường ghi bộ nhớ vào file tạm, chỉ đổi tên thành `translations.json` khi lần chạy thành công. Đó cũng là chỗ `edits.save_applied` đang chạy. Cách khác là nạp bộ nhớ cũ và chỉ thay khi xong.

## Medium

### 6. Dựng lại xong nhưng bước bản đồ hỏng: `paragraphs.json` cũ ở lại cạnh PDF mới

- **Chỗ:** `pipeline.py:457` chỉ xóa `paragraphs.json` trong thư mục tạm `work`. Vòng chuyển file ở `pipeline.py:248-257` chỉ chuyển những file có trong `work`, và `_rebuild` không coi `paragraph_map_error` là lỗi.
- **Hậu quả:** bản đồ cũ (khung và chữ dịch cũ) nằm cạnh mono mới. Highlight bám lại theo dữ liệu sai, trong khi mã lần chạy thường cố tránh đúng điều này.
- **Sửa:** khi `result` có `paragraph_map_error` thì xóa `out_dir/paragraphs.json` khi chuyển file, hoặc coi đó là lỗi dựng lại.

### 7. Bước đổi chỗ sau khi dựng lại không nguyên tử, và SIGTERM có thể ngắt giữa chừng

- **Chỗ:** `pipeline.py:248-257` gọi `os.replace` từng file. `cli.raise_on_sigterm` ném `KeyboardInterrupt` ở bất kỳ dòng nào. Khối `finally` xóa `work` (`rmtree`), nên các file chưa chuyển bị mất.
- **Kịch bản:** người dùng bấm Dừng đúng lúc tiến độ ở 100%.
- **Hậu quả:** mono mới đi với `paragraphs.json` hoặc `translations.json` cũ, trong khi `result.json` vẫn là bản cũ. Cửa sổ thời gian hẹp, nhưng sửa rẻ.
- **Sửa:** chặn tín hiệu (hoặc chỉ đặt cờ `cancel_requested`) trong lúc chuyển file. Chuyển `paragraphs.json` và `translations.json` trước, `result.json` sau cùng (đang làm đúng thứ tự này).

### 8. `assist.rs` giữ khóa `inner` trong lúc chờ `ready`, có thể tới 60 giây

- **Chỗ:** `assist.rs:415`. `spawn_locked` được gọi khi đang giữ `self.0.inner.lock().await`, và `try_spawn` chờ `READY_TIMEOUT` (`assist.rs:501`). `restart()` (`assist.rs:607-611`) cũng vậy.
- **Hậu quả:** trong lúc lõi khởi động (lần đầu `uv run` đồng bộ môi trường có thể lâu), các lệnh `assist_cancel`, `assist_configure` và câu hỏi thứ hai đều kẹt. Nút Dừng không có tác dụng, và đổi file env trong Cài đặt bị treo. Không deadlock, vì luồng đọc stdout không cần khóa cho sự kiện `ready`, nhưng giao diện bị đơ.
- **Sửa:** spawn ngoài khóa. Đặt trạng thái `Starting` kèm một `Notify` hoặc `watch` cho các lệnh hỏi đến sau cùng chờ. `cancel` và `configure` không cần chờ.

### 9. Danh sách thư mục "đã biết" bị webview lách được

- **Chỗ:**
  - `recents.rs:136-141`: `add_recent` nhận `RecentEntry.out_dir` tùy ý từ webview và ghi vào `recents.json`. `sidecar_files::recent_dirs` coi đó là thư mục đã biết.
  - `translate.rs:411-417`: `start_translate` với `out` tùy ý cũng `remember`, và lõi sẽ ghi `result.json` (status ok) vào chính thư mục đó.
- **Hậu quả:** một webview bị chiếm (XSS) có thể biến một thư mục bất kỳ có `result.json` ok thành nơi ghi được. Mức ảnh hưởng có giới hạn: chỉ các tên file cố định (`notes.json`, `chat.json`, `overrides.json`, `glossary-user.csv`), có giữ bản `.bak`, và chỉ trong thư mục người dùng ghi được. Lời hứa "chỉ thư mục bản dịch đã biết" ở đầu `sidecar_files.rs` không đúng như mô tả.
- **Sửa:**
  - `add_recent` chỉ nhận `out_dir` bằng `expected_out_dir(pdf)` hoặc một thư mục đang có trong `KnownDirs`.
  - Hoặc Rust tự tính `out_dir` từ `pdf` khi ghi recents.
  - Chỉ `remember` thư mục của `start_translate` sau khi job kết thúc với status ok.
- **Liên quan:** `core_path` và `env_file` vẫn do webview chọn (`translate.rs:144`, `export_notes.rs:203`, `assist_configure`). Theo Validation Session 2, người dùng đã chấp nhận điều này, nên chỉ ghi lại ở đây.

### 10. Chỗ sửa khóa theo `source_key`: đoạn có chữ nguồn giống nhau bị sửa chung, và hai chỗ sửa khác nhau thì một cái thắng âm thầm

- **Chỗ:** `edits.py:39-44` (`accepted[key] = text`), `ProxyState.lookup`, và `state/edits.ts:185` (lấy đoạn đầu tiên theo key).
- **Kịch bản:** hai chú thích hoặc tiêu đề lặp lại (ví dụ "Table 1: …" hoặc dòng chân trang lặp). Người dùng sửa đoạn ở trang 2 thì đoạn ở trang 9 cũng đổi. Nếu sửa cả hai khác nhau, chỉ bản có mã đoạn đứng sau theo thứ tự `BTreeMap` được áp, trong khi giao diện vẫn hiện hai chỗ sửa.
- **Sửa:** khi lưu, phát hiện các mã đoạn có cùng `source_key`, rồi báo cho người dùng hoặc gộp thành một chỗ sửa.

### 11. Xuất ghi chú có thể đè lên bản gốc hoặc bản mono trên APFS (không phân biệt hoa thường và chuẩn Unicode) (chỉ đọc mã)

- **Chỗ:** `export_notes.rs:107-116`. `out_real = parent.join(name)` không chuẩn hóa thành phần tên file. Phép so `out_real == pdf_real`, phép so với bản gốc và `is_output_name` đều so chuỗi có phân biệt hoa thường.
- **Kịch bản:** bản gốc là `Paper.pdf`. Người dùng lưu thành `paper.pdf` hoặc `PAPER.PDF`, và hộp thoại hỏi Thay thế. Tên có dấu dạng NFD so với NFC cũng gặp đúng tình huống này. Phép kiểm vẫn qua, và `annotate` thay bản gốc hoặc bản mono bằng bản có annotation (`tmp.replace(out)`).
- **Sửa:** nếu `out_real` đã tồn tại thì `canonicalize` nó, và so bằng `(dev, ino)` qua `std::os::unix::fs::MetadataExt` với bản gốc và với các file `*.vi.*.pdf` trong `out_dir`.

## Low

### 12. TOCTOU symlink ở `read_limited`

- **Chỗ:** `sidecar_files.rs:115-126`. `symlink_metadata` rồi mới `fs::read`, và `fs::read` thì đi theo symlink.
- **Hậu quả:** chỉ là vấn đề khi có kẻ tấn công cục bộ thay file giữa hai lời gọi. Mức thấp.
- **Sửa:** mở bằng `O_NOFOLLOW` (`OpenOptionsExt::custom_flags(libc::O_NOFOLLOW)`) rồi `fstat` trên chính file đã mở.

### 13. Giới hạn 8 MB của file cạnh bản dịch nhỏ hơn giới hạn phía TS

- **Chỗ:**
  - `chat.ts:16`: `MAX_KEPT` 1000 tin × 8000 ký tự, câu trả lời của trợ lý không giới hạn.
  - `notes.ts:19-25`: 5000 highlight × ghi chú 20000 ký tự, mỗi highlight tối đa 500 hình chữ nhật.
  - `to_string_pretty` ghi mỗi số trên một dòng, nên một highlight 500 hình chữ nhật đã vượt 40 KB.
- **Hậu quả:** quá 8 MB thì mọi lần lưu sau bị từ chối (`sidecar_files.rs:140`), và người dùng chỉ thấy thông báo lỗi lặp lại.
- **Sửa:** cắt phía TS theo kích thước byte trước khi lưu, hoặc dùng `to_string` (không pretty) cho `notes.json`.

### 14. `WriteQueue` không thử lại sau lỗi

- **Chỗ:** `write-queue.ts:44-48`.
- **Hậu quả:** sau một lỗi tạm thời (ví dụ ổ ngoài vừa ngủ), dữ liệu chỉ còn trong bộ nhớ. Nếu người dùng không sửa gì thêm rồi đóng app hoặc đổi tài liệu, thay đổi đó mất. Vẫn có thông báo lỗi.
- **Sửa:** thử lại có giãn cách, hoặc `flush` và báo trước khi đóng tài liệu.

### 15. Trợ lý đọc `paragraphs.json` (tối đa 64 MB) đồng bộ trong event loop ở mỗi câu hỏi

- **Chỗ:** `assist.py:80,160`.
- **Hậu quả:** với sách dày, mọi stream khác và lệnh dừng phải chờ trong lúc đọc.
- **Sửa:** chạy `build_messages` bằng `asyncio.to_thread`, hoặc cache bản đồ theo `mtime`.

### 16. Thư viện không giới hạn số mục, và `list_recents` dò từng mục đồng bộ

- **Chỗ:** `recents.rs:108-133`. Lệnh sync chạy trên luồng chính, và `probe` mỗi mục đọc `result.json` (không giới hạn kích thước) cùng các PDF.
- **Hậu quả:** khi có ổ mạng hoặc ổ ngoài đang ngủ, cửa sổ đơ.
- **Sửa:** chuyển thành `async` + `spawn_blocking`.

### 17. `ids_by_key` đọc lại `overrides.json` hai lần cho mỗi chỗ sửa bị từ chối

- **Chỗ:** `pipeline.py:561`. Độ phức tạp O(n²) theo số chỗ sửa bị từ chối.
- **Sửa:** gọi `edits.ids_by_key(out_dir)` một lần rồi dùng lại kết quả.

### 18. `redact` chạy trên mọi delta của câu trả lời

- **Chỗ:** `assist.py:225`, `config.py:34`.
- **Hậu quả:** chữ hợp lệ dạng `sk-…` hay `Bearer xxxxx…` trong câu trả lời (ví dụ giải thích một đoạn mã) bị thay bằng `***`. Ngoài ra, một key chứa ký tự mà JSON phải thoát sẽ không bị che, vì `redact` chạy trên chuỗi đã `json.dumps`.
- **Sửa:** chỉ che giá trị key thật đang có trong môi trường. Với delta, che trên chữ trước khi `json.dumps`.

### 19. Dựng lại đòi `<tên>.glossary.csv` trong thư mục bản dịch

- **Chỗ:** `pipeline.py:224-226`.
- **Hậu quả:** bản dịch làm với `--glossary` riêng (lệnh dòng lệnh) không dựng lại được. Báo lỗi rõ ràng, không mất dữ liệu.
- **Sửa:** dùng `old["glossary"]` nếu file đó còn tồn tại.

### 20. Vệ sinh phạm vi thay đổi

- `r.pdf`, `r2.pdf`, `r3.pdf` (khoảng 0,7 MB mỗi file, ngày 2026-11-20) nằm ở gốc repo, chưa được theo dõi.
- `.claude/` cũng chưa được theo dõi.
- Không nên đưa các file này vào commit của plan.

## Edge case đã soát và thấy ổn

- Webview gửi `job_id` lạ, hoặc sự kiện đến muộn: Rust lọc theo ô job, TS lọc bằng `isActivePhase`.
- Hủy trước khi Rust giữ ô job: controller gửi lại `cancelTranslate` sau khi `startTranslate` trả về (`controller.ts:344`).
- Chèn lệnh vào stdin của assist: `serde_json` thoát ký tự xuống dòng, có `finish_line`, và test `content_with_newlines…` đã kiểm.
- XSS: `SafeMarkdown` chỉ dựng phần tử React, không có thẻ `<a>` hay `<img>`. Trong `app/src` không có `innerHTML` hay `dangerouslySetInnerHTML`.
- Trang xoay: `pdf/parmap.ts` và `pdf/overlay.ts` có `rotateBox`/`unrotateBox` giữa khung chưa xoay của bản đồ và khung hiển thị. `annotate._to_page` cũng tách hai khung.
- File hỏng: được dời sang `.hong-*.bak` trước khi ghi, và ở chiều đọc thì không bị ghi đè (`SidecarList` chuyển sang trạng thái `broken`).
- Dựng lại hỏng: `result.json` và các PDF cũ còn nguyên. `last-run.json` được ghi.

## Việc nên làm, theo thứ tự

1. Sửa số trang của bản đồ (1), thêm test `--pages 3` và test tài liệu có bìa là ảnh.
2. Tuần tự hóa `TranslationMemory.save` (2).
3. Sửa phần ghép lô khi LLM thiếu id (3).
4. Ép bỏ cache, hoặc đưa băm của chỗ sửa vào khóa cache, khi có chỗ sửa (4). Ghi bộ nhớ của lần chạy thường vào file tạm (5).
5. Xử lý bản đồ cũ khi dựng lại và chặn SIGTERM lúc đổi chỗ (6, 7).
6. Spawn assist ngoài khóa (8). Siết `add_recent` và chỉ `remember` sau khi job xong (9).
7. Các mục còn lại theo khả năng.

## Câu hỏi chưa giải quyết

- Mục 10: người dùng có muốn chỗ sửa áp cho mọi đoạn trùng chữ nguồn (ví dụ dòng chân trang lặp lại) không? Đây là lựa chọn về sản phẩm.
- Hàng của trang ảnh và mục lục (`records_from_rows`, gồm `bbox_pt`, `page_w`, `page_h`): là khung đã xoay hay chưa xoay? `overlay.ts` xoay mọi khung của bản đồ. Nếu `scan.page_w` và `bbox_pt` là khung hiển thị, trang ảnh có /Rotate sẽ bị xoay hai lần. Chưa kiểm được trong phiên này.

Status: DONE_WITH_CONCERNS
Summary: Đã tái hiện bằng chạy thật 3 lỗi High ở lõi Python: bản đồ đoạn sai số trang khi `--pages` không bắt đầu từ trang 1, race ghi `translations.json`, lô thiếu id trả về chuỗi rỗng. Thêm 2 lỗi High chỉ đọc mã (cache BabelDOC che chỗ sửa, lần dịch lại bị hủy làm mất bộ nhớ dịch), cùng 15 mục Medium/Low. Lớp kiểm webview của Rust chắc chắn, chỉ có chỗ lách danh sách thư mục đã biết qua `add_recent`.
Concerns/Blockers: Không chạy lại bộ test dài. Mục 4 và mục 11 chưa tái hiện bằng chạy.
