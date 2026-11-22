# Sửa các phát hiện Rust/TS của review đọc tương tác

Ngày: 2026-11-22. Nguồn: `plans/reports/code-review-261122-doc-tuong-tac.md`, các mục 8, 9, 10, 11, 12, 13, 14, 16.
Không đụng `src/pdf_translate/**`. Không commit.

## Kết quả kiểm

| Lệnh | Kết quả |
|------|---------|
| `cd app && npm test` | 23 file, 297 test, tất cả qua |
| `npx tsc --noEmit` | sạch |
| `npm run build` | qua (chỉ có cảnh báo cỡ chunk, có từ trước) |
| `cargo test` | 82 qua, 15 bỏ qua (là các test tích hợp `#[ignore]`) |
| `ASSIST_TEST_PORT_OFFSET=50 cargo test --lib assist_integration -- --ignored --test-threads=1` | 6/6 qua trên cổng 9971–9977, khoảng 40 giây |
| `cargo clippy` | không chạy được: toolchain chưa cài clippy |

Không chạy test tích hợp dịch (`translate_integration_tests`). Chúng chạy cả pipeline dịch của Python, và `run_job` mà chúng gọi không đổi. Sau khi chạy không còn stub hay tiến trình trợ lý nào sống.

## Từng phát hiện

### 8. `assist.rs` giữ khóa trong lúc chờ `ready`: đã sửa

- Đã xác minh: `spawn_locked` chạy khi còn giữ `inner` cho tới 60 giây, nên `cancel` và `configure` phải xếp hàng chờ khóa đó.
- Cách sửa:
  - Việc khởi động chạy trong một task riêng (`begin_start` → `try_spawn` → `finish_start`) và không giữ khóa.
  - `Inner.starting` giữ thế hệ, một `watch::Receiver` cho kết quả và một `oneshot::Sender` để hủy.
  - Câu hỏi đến sau cùng chờ một lần khởi động đó. Các id đang chờ nằm trong `waiting`, được tính vào kiểm id trùng và `MAX_PENDING`.
  - `cancel` một id đang chờ thì báo `cancelled` ngay và câu đó không được gửi cho lõi.
  - `configure` bỏ `Starting`, nên task giết tiến trình đang khởi động và các câu đang chờ nhận lỗi "Cấu hình… đã đổi" ngay.
  - Thêm cờ `exited`: tiến trình chết sau `ready` mà trước lúc được gắn vào `Inner` thì không được gắn.
  - `restart()` dùng chung đường khởi động này.
- Phần TS (`translate/assist.ts`): trước đây `cancel()` và vòng đọc sự kiện chờ `assist_ask` trả về, nên nút Dừng vẫn vô tác dụng dù Rust đã thôi kẹt. Giờ chúng chỉ chờ đăng ký nghe sự kiện, và lệnh dừng được gửi lại một lần sau khi `assist_ask` trả về, phòng trường hợp lệnh dừng tới trước câu hỏi.
- Test:
  - `slow_start_does_not_block_cancel_or_a_second_question`: lõi giả là script shell ngủ 1,5 giây. Hai câu hỏi dùng chung một tiến trình, `cancel` và `configure` xong dưới 200 ms.
  - `configure_during_a_slow_start_aborts_it_at_once`: lõi giả ngủ 30 giây. Câu hỏi đang chờ nhận lỗi ngay và process group bị giết.
  - `translate/assist.test.ts`: lệnh dừng được gửi trước khi `assist_ask` trả về.
- Test tích hợp trợ lý dùng cổng cố định 9921–9927 (cổng cấm). Tôi thêm biến `ASSIST_TEST_PORT_OFFSET`, chỉ có trong test; mặc định là 0 nên không đổi hành vi.

### 9. Webview lách được danh sách thư mục đã biết: đã sửa

- `recents::check_recent_entry`: `out_dir` phải là `expected_out_dir(pdf)` hoặc một thư mục trong `KnownDirs` của phiên này. Không tính chính `recents.json`, để một mục đã bị chèn không tự hợp thức hóa. Hai đường dẫn được so sau `canonicalize` vì lõi ghi `out_dir` đã `resolve()` (`/tmp` thành `/private/tmp`).
- `start_translate` không còn `remember` thư mục ngay khi bắt đầu. Nơi nhận sự kiện được bọc bằng `RememberWhenOk`: chỉ khi có sự kiện `done` (trước lúc chuyển nó lên giao diện) hoặc lúc job thoát, VÀ `result.json` báo ok (`sidecar_files::result_ok`), thì thư mục mới được nhớ. Lõi ghi `result.json` trước khi phát `done` (`pipeline.translate` và `_rebuild`), nên giao diện mở được các file cạnh bản dịch ngay khi nhận `done`.
- Đã soát các luồng:
  - Mở thư viện và mở PDF: `probe` vẫn `remember`.
  - Dựng lại: `validate_rebuild` vẫn kiểm `KnownDirs` cộng recents.
  - Hàng đợi: job xong thì gọi `add_recent` với `result.out_dir`, chính là thư mục suy ra từ `pdf`.
  - Export: dùng `check_out_dir` như cũ.
- Test:
  - `recent_entry_only_accepts_the_derived_or_a_known_out_dir`: từ chối thư mục tùy ý có `result.json` ok, từ chối `/` và đường dẫn tương đối; nhận thư mục suy ra (kể cả viết khác) và thư mục đã biết.
  - `out_dir_becomes_known_only_after_an_ok_finish`.
- Còn lại:
  - Thư mục bị dời đi (`result.out_dir` cũ) giờ không vào được thư viện. Trước đây nó vào với một đường dẫn không còn dùng được, và các phần khác của app (file cạnh bản dịch, dựng lại) vốn đã hỏng với thư mục bị dời.
  - Các mục đã có trong `recents.json` từ trước vẫn được tin. Chúng do chính app ghi trước khi có lỗ hổng này, nên tôi không lọc.

### 16. `list_recents` đồng bộ: đã sửa

- `probe_translation`, `list_recents`, `add_recent` và `remove_recent` giờ là `async` và chạy đĩa bằng `spawn_blocking`. Hợp đồng JSON với TS không đổi (`Result<Option<Probe>>` vẫn ra `null` hoặc object).
- Các lệnh giờ có thể chạy song song, nên phần đọc-sửa-ghi `recents.json` đi qua một khóa `RECENTS_LOCK`. Không có khóa thì hai lần ghi có thể làm mất mục hoặc dùng chung file tạm.
- Test: `concurrent_updates_do_not_lose_entries` (16 luồng).

### 11. Xuất ghi chú đè bản gốc hoặc bản dịch trên APFS: đã sửa

- Đã xác minh: chọn tên `BÀI BÁO.PDF` cho bản gốc `bài báo.pdf` vẫn qua phép kiểm cũ.
- Cách sửa (`clobbers_protected`):
  - So tên bằng `to_lowercase()` với bản gốc, file đang xuất và mọi `*.vi.mono.pdf` / `*.vi.dual.pdf` trong `out_dir`. `is_output_name` cũng không còn phân biệt hoa thường.
  - Nếu file đích đã tồn tại, so `(dev, ino)` với các file trên. Cách này bắt được tên dạng NFD và cả hard link.
- Không thêm crate chuẩn hóa Unicode. Một tên NFD chỉ đè được file khi nó trỏ tới file đã có, và khi đó phép so inode bắt được. Nếu nó không trỏ tới file nào thì app chỉ tạo file mới.
- Test: `rejects_the_original_or_outputs_under_another_case_unicode_form_or_hard_link`. Test này kiểm khác hoa thường, tên NFD (tùy ổ đĩa) và hard link, và kiểm rằng file thường khác của người dùng vẫn đè được.

### 12. TOCTOU symlink ở `read_limited`: đã sửa

- File được mở bằng `O_NOFOLLOW | O_NONBLOCK`, rồi kiểm loại và cỡ bằng `fstat` trên chính file đã mở. Đọc tối đa `limit + 1` byte qua `take`.
- `O_NONBLOCK` cần thiết vì không còn `symlink_metadata` đứng trước: không có nó, một FIFO đặt ở đó sẽ làm treo lúc mở.
- Test: `read_limited_refuses_symlinks_fifos_and_oversized_files_without_hanging`.

### 13. Giới hạn 8 MB: đã sửa (cả hai phía)

- Rust: `save_json` ghi JSON gọn (`to_string`) thay cho pretty-print. Python đọc bằng `json.load`, nên định dạng không quan trọng.
- Chỉ ghi gọn thì chưa đủ an toàn: 5000 highlight × 20000 ký tự vẫn vượt 8 MB. Vì vậy phía TS có thêm ngân sách `MAX_SAVE_BYTES = 7 MB`, đo bằng byte UTF-8 của `JSON.stringify` (chừa 1 MB cho khác biệt nhỏ với serde).
  - Ghi chú: thay đổi nào làm `notes.json` vượt ngân sách thì bị từ chối kèm thông báo. Xóa hoặc rút ngắn luôn được nhận, nên dữ liệu không bị cắt âm thầm.
  - Chat: lúc ghi thì bỏ các tin cũ nhất (`keepNewestWithin`), vì câu trả lời của trợ lý không giới hạn độ dài.
- Test:
  - Rust: `notes_are_written_compactly_so_many_rects_stay_small`.
  - TS: từ chối khi vượt ngân sách nhưng vẫn cho xóa (`notes.test.ts`); cắt tin cũ và câu trả lời 3 MB (`chat.test.ts`).

### 14. `WriteQueue` không thử lại: đã sửa

- Ghi lỗi thì thử lại sau 0,5 / 2 / 5 giây, mỗi lần lấy bản mới nhất. Hết số lần thử mới báo `onError`, và chỉ báo một lần.
- Đổi hoặc đóng tài liệu: controller giữ lời hứa `flush` của bộ cũ theo `outDir`. Mở lại đúng bản dịch đó thì bộ mới chỉ nạp sau khi các lần ghi cũ (kể cả lần thử lại) xong. Trước đây bộ mới có thể nạp bản cũ trên đĩa rồi ghi đè mất thay đổi cuối.
- Test: hai test thử lại của `WriteQueue`, và một test controller (đóng rồi mở lại trong lúc `save_notes` còn treo). Ba test lỗi ghi có sẵn được chỉnh để chạy với fake timers.
- Chưa làm: flush lúc thoát app (Cmd+Q, đóng cửa sổ). Việc này cần quyền `core:window:allow-destroy` trong capability hoặc xử lý `RunEvent::ExitRequested` để chờ webview, tức là đổi cấu hình bảo mật nằm ngoài phạm vi được giao. Lần ghi vẫn chạy nốt nếu app còn sống; khi thoát giữa chừng, thay đổi chưa ghi có thể mất.

### 10. Chỗ sửa khóa theo `source_key`: chỉ ghi nhận (đúng yêu cầu)

- `sameSourceCount(map, paragraph)` (trong `state/edits.ts`) đếm các đoạn khác có cùng `source_key`.
- Khi số đó lớn hơn 0, `EditParagraph` hiện cảnh báo "Có N đoạn khác cùng chữ nguồn sẽ đổi theo." `App.tsx` truyền số này qua prop `sameSource`.
- Logic lưu không đổi.
- Test: trong `edit-paragraph.test.tsx`.

## File đã sửa

- Rust: `app/src-tauri/src/{assist.rs, assist_integration_tests.rs, recents.rs, translate.rs, export_notes.rs, sidecar_files.rs}`
- TS:
  - `app/src/translate/assist.ts`, `app/src/translate/assist.test.ts` (mới)
  - `app/src/state/{write-queue.ts, sidecar-list.ts, notes.ts, chat.ts, controller.ts, edits.ts}`
  - `app/src/state/{notes.test.ts, chat.test.ts, controller.test.tsx}`
  - `app/src/ui/EditParagraph.tsx`, `app/src/ui/edit-paragraph.test.tsx`, `app/src/App.tsx`

## Câu hỏi chưa giải quyết

- Có muốn flush khi thoát app không? Việc này cần thêm quyền cửa sổ vào capability.
- Có lọc các mục cũ trong `recents.json` (chỉ giữ thư mục suy ra từ `pdf`) như một lớp phòng thủ thêm không?

Status: DONE_WITH_CONCERNS
Summary: Đã sửa các mục 8, 9, 11, 12, 13, 14, 16 và thêm cảnh báo cho mục 10, kèm test. npm test (297), tsc, build, cargo test (82) và 6 test tích hợp trợ lý đều xanh.
Concerns/Blockers: Chưa flush lúc thoát app (cần đổi capability). Không chạy được clippy. Thư mục bản dịch bị dời giờ không vào được thư viện.


## Cập nhật sau đó (2026-11-22)

- Flush lúc thoát app: đã làm không cần thêm quyền cửa sổ. Rust bắt `ExitRequested` và `CloseRequested` của cửa sổ chính, giữ app lại, phát `app://exit-requested`; controller ghi nốt mọi bộ đang mở và các lần ghi của bộ đã đóng rồi gọi `exit_after_flush`. Sau 4 giây giao diện không trả lời thì Rust vẫn thoát. Test: `ExitGate` (Rust) và hai test controller.
- Mục cũ trong `recents.json`: `list_recents` giờ lọc bằng phép kiểm như lúc thêm; mục không đạt bị ẩn, file không bị sửa.
- Clippy đã cài, chạy sạch (sửa các cảnh báo kiểu và đánh dấu `too_many_arguments` cho lệnh `export_notes`).
- Thư mục bản dịch đã dời vẫn không vào được thư viện: giữ nguyên, vì các phần khác của app cũng không dùng được thư mục đó.
