# Phase 5, phần Rust: trợ lý, file cạnh bản dịch, CSP

Ngày 2026-11-21. Plan `plans/261120-1648-doc-tuong-tac/`, phase 5, Steps 1, 2, 8 (phần cấu hình CSP).

## Kết quả

Đã xong cả ba phần: `sidecar_files.rs`, `assist.rs` và CSP. Hai file hợp đồng TS (`app/src/translate/assist.ts`, `app/src/translate/sidecar.ts`) giữ nguyên. Tên lệnh, tham số và kênh sự kiện của Rust khớp đúng hai file đó.

Tauri tự đổi tham số snake_case thành camelCase, nên `out_dir` nhận được `outDir`. Struct `AskRequest` và `AssistConfig` dùng `rename_all = "camelCase"`.

## File

| File | Việc |
|---|---|
| `app/src-tauri/src/sidecar_files.rs` (mới) | `KnownDirs`, `check_out_dir`, ghi nguyên tử, kiểu dữ liệu, CSV, 9 lệnh `load_*`/`save_*`, 15 test |
| `app/src-tauri/src/assist.rs` (mới) | `AskRequest`, `prepare_ask`, `AssistHost` (tiến trình, bảng id đang chờ, khởi động lại có giãn cách), 3 lệnh, `shutdown`, 9 test |
| `app/src-tauri/src/assist_integration_tests.rs` (mới) | 6 test tích hợp với lõi thật và stub LLM, cổng 9921-9927 |
| `app/src-tauri/src/translate.rs` | Tách `prepare_core_child` (dọn môi trường, PATH, process group, `kill_on_drop`) và `validate_env_file` để dùng chung với trợ lý. Thêm `expected_out_dir`. `start_translate` ghi nhớ thư mục kết quả. Thêm 1 test. |
| `app/src-tauri/src/recents.rs` | `probe_translation` ghi nhớ thư mục tìm được; `recents_path` thành `pub(crate)` |
| `app/src-tauri/src/translate_integration_tests.rs` | Các hàm phụ (stub, settings, `ParentEnv`) thành `pub(crate)` để test trợ lý dùng lại |
| `app/src-tauri/src/lib.rs` | Đăng ký lệnh mới, `KnownDirs`, `AssistHost` (trong `setup`), gọi `assist::shutdown` ở `RunEvent::Exit` |
| `app/src-tauri/tauri.conf.json` | CSP |
| `app/README.md` | Cấu trúc, hợp đồng trợ lý, mục "Bảo mật" (quy tắc file cạnh bản dịch, lý do từng nguồn CSP), lệnh test |

Không sửa `capabilities/default.json` và `Cargo.toml`: không cần quyền hay dependency mới.

## Test

Chạy trong `app/src-tauri`:

- `cargo test`: 57 test qua, 11 bỏ qua (test tích hợp). Có 25 test mới: 15 của sidecar, 9 của assist và 1 của translate.
- `cargo test assist_integration -- --ignored --nocapture --test-threads=1`: 6/6 qua, khoảng 45 giây.
- Chạy lại `translate_integration_tests::only_the_chosen_env_file_and_model_decide_where_requests_go` để kiểm phần tách hàm trong `translate.rs`: qua.
- `cargo build`: không có cảnh báo.
- Clippy chưa cài trên toolchain nên không chạy được.

Sau khi chạy test, không còn tiến trình stub hay `assist --stdio` nào, và các cổng 9921-9927 đều trống. Tôi không đụng tới 9911 và 9915.

**Các ca test đã phủ:**

- **Sidecar:**
  - đọc rồi ghi lại đúng nguyên dạng cho cả bốn file;
  - file thiếu thì trả bản rỗng;
  - file hỏng thì báo lỗi và nội dung không bị đổi;
  - JSON sai dạng bị từ chối: trường lạ, sai kiểu, `offset` âm, `version` 2, trang 0, id rỗng;
  - quá 8 MB bị từ chối khi ghi và khi đọc;
  - `out_dir` lạ bị từ chối: `/etc`, thư mục không có `result.json`, thư mục có `result.json` mà app chưa từng thấy, symlink trỏ ra ngoài, `..` thoát ra ngoài, đường dẫn tương đối, `status: error`, `result.json` hỏng hoặc là symlink;
  - symlink tới thư mục đã biết thì được nhận sau `canonicalize`;
  - file cạnh bản dịch là symlink thì không đi theo;
  - CSV có dấu phẩy, ngoặc kép, xuống dòng, tiếng Việt, BOM; cột xếp thứ tự khác; dòng cuối không có ký tự xuống dòng; ngoặc kép không đóng; file không phải UTF-8;
  - không để lại file tạm, kể cả khi đổi tên thất bại;
  - hai luồng mỗi luồng ghi 40 lần: file luôn đọc được và cuối cùng là bản đầy đủ của một trong hai luồng.
- **Assist (đơn vị):**
  - payload khớp hợp đồng TS và từ chối mode, role, side lạ hoặc trường thừa;
  - dòng gửi lõi có đủ trường; `out_dir` gửi đi là đường dẫn đã kiểm;
  - nội dung có `\n`, `\r`, NUL, ESC, U+2028, JSON lồng hay id có ngoặc kép vẫn ra đúng một dòng và đọc lại được nguyên;
  - từng giới hạn đúng ở biên (100 hay 101 ký tự, 20 000 hay 20 001, 200 hay 201), dòng tổng quá 4 MB bị chặn;
  - giới hạn được kiểm trước khi đụng tới đĩa;
  - cách đếm lần dừng trong 1 phút và mốc giãn cách 0,5 / 1 / 2 giây, lần thứ 4 thì `failed`;
  - id trùng và quá 8 id đang chờ bị từ chối;
  - `failed` bị gỡ khi gọi `assist_configure`;
  - lệnh tạo ra có `--env-file`, môi trường đã dọn, thư mục chạy đúng.
- **Assist (tích hợp):**
  - hỏi thì nhận delta rồi done;
  - một explain và một chat chạy song song;
  - id đang chờ thì bị từ chối;
  - cancel trả `cancelled` và không còn delta sau đó;
  - `kill -9` tiến trình con giữa lúc trả lời: cả hai id đang chờ nhận `error`, không có `cancelled` giả, state chuyển `restarting` rồi `ready` với pid mới, câu hỏi sau vẫn chạy;
  - giết 4 lần trong 1 phút: state `failed`, câu hỏi bị từ chối ngay (dưới 1 giây) và tiến trình không tự chạy lại; `assist_configure` gỡ `failed`;
  - đổi file env: id đang chờ nhận `error`, group cũ chết, request sau tới stub mới với key mới; cấu hình giống hệt thì pid giữ nguyên;
  - app cha có key và base URL lạ, thư mục chạy của lõi có `.env` lạ: request chỉ tới stub của file env đã chọn, với key và model của file đó (model trống thì dùng `PDF_TRANSLATE_MODEL` của file);
  - sau `shutdown`, group của trợ lý trống, số tiến trình con của test trở về như trước, và không có lần khởi động lại nào.

## Quyết định thiết kế

**Thế nào là `out_dir` "đã biết"** (`sidecar_files::check_out_dir`). Thư mục chỉ được nhận khi đủ cả bốn điều kiện:

1. Đường dẫn tuyệt đối, sau `canonicalize` là một thư mục.
2. Trùng (so sau khi `canonicalize` cả hai phía) với một mục trong `KnownDirs` hoặc với `out_dir` của một mục trong `recents.json`.
   - `KnownDirs` là tập đường dẫn của phiên, giữ trong state, tối đa 500 mục, chỉ nhận đường dẫn tuyệt đối. Nó được thêm khi `probe_translation` tìm thấy bản dịch và khi `start_translate` spawn được lõi.
   - Lúc thêm thì lưu đường dẫn thô, vì thư mục của lần dịch có thể chưa tồn tại; `canonicalize` khi so sánh.
   - Recents được đọc lại mỗi lần, nên vẫn đúng sau khi mở lại app.
3. Có `result.json` là file thường (không phải symlink, nhỏ hơn 1 MB), đọc được.
4. `status` trong `result.json` là `ok`, hoặc không có `status` (bản lõi cũ), giống `pipeline.previous_ok`.

Vì so sánh sau `canonicalize`, symlink và `..` không lách được. Tôi không nhận `add_recent` làm nguồn riêng: mục được ghi vào `recents.json` thì đã được tính.

**Ghi file.**

- Mỗi lần ghi dùng một file tạm riêng, tên `.<tên>.<pid>-<n>.tmp` (mở bằng `create_new`), rồi `fsync` và đổi tên. Lỗi thì xóa file tạm.
- Dữ liệu được kiểm trước khi ghi: `deny_unknown_fields`, `version == 1`, id không rỗng, trang từ 1.
- Đọc file hỏng thì không bao giờ ghi.
- **Phần tôi tự thêm:** khi người dùng chủ động lưu mà file hiện có bị hỏng, file cũ được dời sang `<tên>.hong-<giây>-<n>.bak` rồi mới ghi. Brief nói "không ghi đè lên file hỏng" và "chỉ ghi khi người dùng gọi save"; chặn lưu hẳn thì người dùng kẹt, ghi đè thẳng thì mất dữ liệu, nên tôi chọn giữ bản cũ lại bên cạnh.

**Định dạng.**

- `overrides.json` dùng `BTreeMap` để file ghi ra có thứ tự ổn định.
- `glossary-user.csv` theo RFC 4180, xuống dòng `\r\n` như `csv.writer` của Python.
  - Khi đọc: bỏ BOM, tìm cột theo dòng tiêu đề, bỏ dòng thiếu chữ gốc hoặc bản dịch (như `edits.load_user_glossary`).
  - Khi ghi: từ chối thuật ngữ rỗng.
- `paragraphs.json` chỉ được kiểm khung (`version` là 1, `paragraphs` là mảng) rồi trả nguyên JSON, vì lõi là chủ định dạng này. Giới hạn của nó là 64 MB thay vì 8 MB, vì sách dày có thể vượt 8 MB.

**Trợ lý.**

- **Dòng gửi lõi:** mọi dòng đều do `serde_json` dựng. Rust kiểm lại rằng dòng không có `\r` hay `\n`, và nhỏ hơn 4 MB trừ 1 KB. Dòng quá dài sẽ bị lõi báo lỗi mà không kèm id, làm id treo trong bảng chờ.
- **Thư mục chạy:** lõi cài trên PATH (không có `cwd`) chạy ở `/`.
- **Khóa và cách ghi stdin:**
  - Có một khóa async chung cho trạng thái.
  - Việc ghi stdin đi qua khóa riêng của stdin, ngoài khóa chung. Như vậy pipe đầy không làm luồng đọc stdout kẹt chờ khóa.
  - Id được thêm vào bảng chờ trước khi ghi, và gỡ ra nếu ghi lỗi.
- **Đọc stdout:** chỉ gỡ id khi gặp `done`, `error` hoặc `cancelled` của tiến trình hiện tại. Tiến trình bị app chủ động dừng được đánh dấu `retired`, và sự kiện còn sót của nó bị bỏ.
- **`cancelled` mà người dùng không yêu cầu đổi thành `error`.** Tôi phát hiện qua test: khi tiến trình `uv` dẫn đầu bị giết, `sweep_group` gửi SIGTERM cho Python, và Python trả `cancelled` cho mọi câu đang chạy. Rust ghi lại những id người dùng đã bấm dừng; `cancelled` của id khác được chuyển thành `error` với lời nhắn "Trợ lý dừng bất ngờ…". Đây là ngữ nghĩa ở phía Rust, hợp đồng TS không đổi.
- **Thoát bất ngờ:**
  - Bộ theo dõi thoát đợi tiến trình dẫn đầu, quét group, đợi hai luồng đọc xong (để không mất `done` cuối), rồi báo `error` cho mọi id còn chờ.
  - Sau đó khởi động lại sau 0,5 / 1 / 2 giây. Lần dừng thứ 4 trong 1 phút thì báo `failed`.
  - Lỗi khởi động (không ra `ready` trong 60 giây, hoặc thoát trước khi sẵn sàng) cũng được tính là một lần dừng, và state báo `failed` kèm dòng stderr cuối.
  - Một câu hỏi tới sau 1 phút, hoặc một lần gọi `assist_configure` (kể cả cấu hình giống hệt), sẽ gỡ `failed`.
- **Bộ đệm stderr:** giữ 20 dòng gần nhất, 3 dòng cuối đi kèm lời báo lỗi. Mọi dòng cũng được in ra stderr của app với tiền tố `assist:`.
- **Lõi đã dò được giữ trong cache** theo `core_path`, để mỗi lần khởi động lại không phải chạy `uv` ba lần. Cache bị xóa khi spawn lỗi hoặc khi đổi `corePath`.
- **Dừng tiến trình:** `assist_configure` đóng stdin, gửi SIGTERM cho cả group, rồi SIGKILL sau 2 giây nếu còn sống. `shutdown` (đồng bộ, trong `RunEvent::Exit`) gửi SIGKILL cho mọi group còn sống, kể cả group đang bị dừng.

**Cách nới CSP.** CSP đúng như brief:

```
default-src 'self'; img-src 'self' blob: data:; connect-src ipc: http://ipc.localhost; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data: blob:
```

Kiểm trong `pdfjs-dist` 6.5.438 (`build/pdf.mjs`, `build/pdf.worker.min.mjs`, `web/pdf_viewer.mjs`, `web/pdf_viewer.css`): **không cần nới thêm nguồn nào**.

- Không có `eval` hay `new Function`. Worker được nạp từ file cùng nguồn.
- App không đặt `wasmUrl`, `cMapUrl` hay `standardFontDataUrl`, và PDF được đưa vào dạng byte, nên PDF.js không `fetch` gì.
- Font nhúng nạp bằng `FontFace` từ byte. Bước kiểm font dùng `data:`.
- Stylesheet tạo lúc chạy cần `'unsafe-inline'`.
- CSS dùng ảnh SVG `data:`. Ảnh annotation và XFA dùng `blob:`.

Bảng lý do từng nguồn nằm ở `app/README.md`, mục "Bảo mật". Một chi tiết của Tauri (`tauri-2.12.7/src/manager/mod.rs`, `tauri-utils/src/html.rs`) đã được ghi vào README: Tauri chỉ thêm nonce vào `style-src` khi `index.html` có thẻ `<style>`, và nếu có nonce thì `'unsafe-inline'` bị bỏ qua.

## Hạn chế

- **CSP chưa được kiểm trên bản build.** Brief không cho chạy `npm run build` hay `tauri build`, còn `tauri dev` không áp CSP vì nạp thẳng Vite. Việc kiểm "PDF.js, worker và font vẫn chạy dưới CSP" (Step 8, phần kiểm) cần người điều phối build `.app` khi agent giao diện xong, rồi mở BERT và một PDF có ảnh JPX hoặc font nhúng.
- **Chưa chạy được clippy**, vì toolchain chưa có component đó.
- **Cấu hình trợ lý phải được giao diện gửi vào.** `assist_configure` phải được giao diện gọi lúc khởi động và mỗi khi Cài đặt đổi file env hoặc lõi. Nếu chưa gọi, trợ lý chạy với `--env-file /dev/null`, nên câu hỏi nhận lỗi "thiếu key" từ lõi.
- **Lần hỏi đầu tiên có thể chờ lâu.** Nó giữ khóa trong lúc dò lõi và đợi `ready` (vài giây, tối đa 60 giây). Trong thời gian đó, `assist_cancel` và các câu hỏi khác phải chờ.
- **Recents mở rộng tập thư mục đã biết.** Webview có thể gọi `add_recent` với một `out_dir` bất kỳ. Thư mục đó vẫn phải có `result.json` báo ok, nên chỉ thư mục bản dịch thật mới dùng được. Đây là chấp nhận có chủ ý, theo brief ("recents HOẶC probe").

## Câu hỏi chưa giải

1. Có giữ cách dời file hỏng sang `.bak` khi lưu, hay muốn chặn lưu hẳn khi file cũ hỏng?
2. Ai build `.app` để kiểm PDF.js dưới CSP, và lúc nào (sau khi agent giao diện xong)?

Status: DONE_WITH_CONCERNS
Summary: Đã xong `sidecar_files.rs`, `assist.rs`, CSP và README, khớp hợp đồng TS mà không sửa nó; 57 test đơn vị và 6/6 test tích hợp của trợ lý qua.
Concerns/Blockers: CSP chưa được kiểm trên bản `.app` (không được phép build); việc dời file hỏng sang `.bak` khi lưu là phần tôi tự thêm, cần người dùng xác nhận; clippy chưa cài.
