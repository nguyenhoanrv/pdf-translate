# Red team (góc nhìn kẻ tấn công): plan áp redesign vào app

Ngày 2026-11-24. Phạm vi: `plan.md`, `phase-01` đến `phase-13`, hợp đồng `plans/reports/brainstorm-261123-1715-ap-design-moi-vao-app.md`. Mọi trích dẫn code đã kiểm bằng grep/đọc file trên `main` (commit `aa853dc`). Không đọc `.env`.

## Kiểm chứng sự thật (Fact Checker)

| Khẳng định trong plan | Kết quả |
|---|---|
| `check_env_file`, `core_info` là lệnh đã có | VERIFIED (`app/src-tauri/src/lib.rs:85`, `lib.rs:88`; `env_check.rs:199-200`) |
| Phase 12: bước 2 "Kiểm tra kết nối" chạy `check_env_file` | FAILED về nghĩa: lệnh này không gọi mạng, chỉ kiểm có biến key (`env_check.rs:1-6`, `env_check.rs:175-197`) |
| Phase 12: "Tạo từ file mẫu" mở `.env.example` bằng opener | FAILED: capability có `opener:allow-open-path` không kèm scope (`capabilities/default.json`), plugin trả `ForbiddenPath` khi không có scope khớp (`tauri-plugin-opener-2.7.3/src/commands.rs:65-69`) |
| `.env.example` có ở gốc repo | VERIFIED, và được git theo dõi (`git ls-files` trả `.env.example`) |
| `RecentEntry` ở `recents.rs:23` | VERIFIED (`recents.rs:23-35`) |
| Ba `LLM` ở `pipeline.py:549-552`, `usage` gộp ở `pipeline.py:663` | VERIFIED (`pipeline.py:549`, `551`, `552`, `663`) |
| `review.py:255` giữ nguyên văn tài liệu tham khảo | VERIFIED (`review.py:255`) |
| `source_key` ở `memory.py:17` | VERIFIED |
| `annotate.py` đọc `notes.json` `version: 1` | VERIFIED (`annotate.py:5`) |
| Test `scratch("legacy")` trong `recents.rs` | VERIFIED (`recents.rs:245`) |
| Fixture `pdf/fixtures/optimization-toc.json`, `state/fixtures/override-guard-cases.json`, `pending-changes-cases.json`, `samples/cost-runs/final-bert`, `test/fake-assist.ts` | VERIFIED (tồn tại) |
| `ui/safe-markdown.tsx` và hai test | VERIFIED (`app/src/ui/safe-markdown.tsx`, `safe-markdown.test.tsx`, `safe-markdown-depth.test.tsx`) |
| Phase 1: gói npm mới là font, `sonner`, `recharts` | FAILED (thiếu): registry `base-nova/sonner.json` kéo thêm `next-themes`; `chart.json` ghim `recharts@3.8.0` |
| Phase 5: tìm theo "tác giả" | UNVERIFIED: không có trường `author` nào trong `result.json`, `RecentEntry` hay lệnh Rust; plan không nói lấy từ đâu |
| `list_run_stats`, lệnh đọc `review.jsonl`, lệnh lưu trang | Lệnh mới, chưa tồn tại (đúng như plan), không có đặc tả kiểm đầu vào |

---

## Finding 1: "Tạo từ file mẫu" dẫn người dùng ghi key thật vào file đang được git theo dõi

- **Severity:** High
- **Location:** Phase 12, mục "Yêu cầu" (yêu cầu 1)
- **Flaw:** Plan mở thẳng `.env.example` của repo bằng opener để người dùng sửa. File này nằm trong git, và repo là mã nguồn mở. Người dùng sẽ điền key vào đúng file đó, vì app chỉ mở mỗi file đó.
- **Failure scenario:** Người dùng mới bấm "Tạo từ file mẫu". TextEdit mở `.env.example`, người dùng dán `OPENROUTER_API_KEY=sk-or-...`, lưu, rồi ở bước 1 chọn luôn file đó (nó có key nên `check_env_file` báo đạt). Lần `git commit -a` hay `git add .` sau, key bị đẩy lên GitHub công khai, bot quét key lấy nó trong vài phút và người dùng mất tiền. Cả app lẫn lõi không kiểm file env đã chọn có phải file được git theo dõi hay không.
- **Evidence:** `phase-12-man-chao.md:23`: "\"Tạo từ file mẫu\" mở file mẫu của repo (`.env.example` nếu có) bằng opener, không tự ghi key." `git ls-files` liệt kê `.env.example` (và `spike/.env.example`). `env_check.rs:183` còn bảo người dùng chọn file "cùng định dạng .env.example", nên chọn chính file mẫu là đường dễ nhất.
- **Suggested fix:** Thêm một lệnh Rust sao chép mẫu sang đích người dùng chọn qua `dialog.save` (mặc định `~/.config/pdf-translate/.env`, quyền `0600`, từ chối ghi đè), rồi mới mở bản sao đó. `check_env_file` từ chối hoặc cảnh báo khi đường dẫn là `.env.example` hoặc nằm trong một cây git mà file đó không bị ignore.

## Finding 2: Mở file mẫu bằng opener buộc phải nới capability, và kiểu nới dễ nhất cho webview chạy được file tùy ý

- **Severity:** High
- **Location:** Phase 12, mục "Yêu cầu" (yêu cầu 1). Không phase nào nhắc `app/src-tauri/capabilities/default.json`.
- **Flaw:** `opener:allow-open-path` hiện không có scope, nên `openPath` từ webview bị từ chối với mọi đường dẫn. Plan gọi opener mà không nói phải đổi capability. Người làm sẽ gặp lỗi `ForbiddenPath`, và cách sửa nhanh nhất là thêm scope `$HOME/**` (khớp với scope fs sẵn có). Code hiện tại cố ý tránh việc này: `open_exported` chỉ mở file đã xuất trong phiên, qua `/usr/bin/open -a Preview`.
- **Failure scenario:** Khi đã có `opener:allow-open-path` với `$HOME/**`, bất kỳ chuỗi nào chạy được trong webview (một lỗi XSS sau này, một gói npm bị chiếm) gọi được `openPath("~/Downloads/x.command")` hay `openPath(path, "Terminal")`. Như vậy là chạy được lệnh trên máy, vượt hẳn ranh giới webview mà các lệnh `sidecar_files` đang giữ.
- **Evidence:** `phase-12-man-chao.md:23` ("bằng opener"). `capabilities/default.json`: `"opener:allow-open-path"` không có `allow`. `tauri-plugin-opener-2.7.3/src/commands.rs:65-69`: `if scope.is_path_allowed(...) { open_path } else { Err(ForbiddenPath) }`. `export_notes.rs:13-14`: "`open_exported` chỉ mở bằng Preview đúng những file đó, nên webview không cần quyền mở đường dẫn tùy ý." `export_notes.rs:229-232`.
- **Suggested fix:** Ghi vào phase 12 một ràng buộc: không sửa `capabilities/default.json`. Thêm một lệnh Rust có tên cố định (ví dụ `open_env_template`) tự tìm đường dẫn mẫu bằng `core_locator::repo_root()` (`core_locator.rs:90`), mở bằng `open -t`, và không nhận đường dẫn nào từ webview. Bỏ luôn `opener:allow-open-path` không scope, vì hiện không có chỗ nào dùng (`grep openPath app/src` không ra kết quả).

## Finding 3: Ở lần dịch thử đầu tiên không có số tiền để xác nhận, nên người dùng đồng ý chi một khoản chưa biết

- **Severity:** High
- **Location:** Phase 12, mục "Yêu cầu" (yêu cầu 3) và "Test". Phase 3, yêu cầu 6. Phase 10, yêu cầu 1.
- **Flaw:** Màn chào chỉ tự hiện khi chưa có file cấu hình hoặc key, nghĩa là máy chưa từng dịch bài nào. Theo phase 3 và phase 10, khi chưa có lịch sử cùng model thì ước tính là `null` và hộp thoại ghi "Chưa có số liệu", không có hằng số dự phòng. Vì vậy "hiện ước tính tiền trước khi chạy" luôn rỗng đúng ở lần chạy cần nó nhất. Test "không chạy khi chưa xác nhận ước tính" chỉ kiểm có một lần bấm, không kiểm có một con số. Lõi cũng không có trần chi phí.
- **Failure scenario:** File `.env` của người dùng đặt `PDF_TRANSLATE_MODEL=openai/o1` hoặc `anthropic/claude-opus-*`, và trang 1 là trang dày, có lượt soát. Màn chào ghi "Chưa có số liệu" kèm nút Tiếp tục. Người dùng bấm vì bước này tên là "Dịch thử một trang" và nghe như miễn phí. Tiền bị trừ thật. Không có ngưỡng nào dừng lần chạy giữa chừng.
- **Evidence:** `phase-12-man-chao.md:25`: "hiện ước tính tiền trước khi chạy, chạy trang 1 qua hàng đợi thật". `phase-12-man-chao.md:31`: "bước 3 không chạy khi chưa xác nhận ước tính". `phase-03-du-lieu-rust-va-state.md:39`: "trả `null` khi chưa có lịch sử cùng model". `phase-10-hop-thoai-dich-va-cai-dat.md:24`: "Chưa có lịch sử cùng model thì hai ô sau ghi \"Chưa có số liệu\" ..., không dùng hằng số". `grep -rn "max_cost\|budget" src/pdf_translate app/src-tauri/src/translate.rs` không ra kết quả. Hợp đồng `brainstorm-...md:119` coi đây là rủi ro còn mở, nhưng plan không đóng nó.
- **Suggested fix:** Bước 3 hiện tên model đang dùng và một khoảng trên tính từ số token trang 1 nhân giá của LiteLLM (`litellm.model_cost`, lõi đã dùng để tính `cost_usd`). Nếu LiteLLM không có giá cho model thì ghi rõ "không biết giá" và bắt người dùng gõ xác nhận. Cân nhắc thêm cờ `--max-cost-usd` cho lõi để dừng lần chạy khi vượt mức, và màn chào truyền một trần nhỏ.

## Finding 4: Nhiều đường tốn tiền đi vòng qua hộp thoại có ước tính

- **Severity:** High
- **Location:** Phase 4, yêu cầu 9 (kéo thả). Phase 5, yêu cầu 6 ("Thử lại") và 7 (menu "Dịch"). Phase 6, yêu cầu 8 (toast "Dịch lại").
- **Flaw:** Phase 10 dựng hộp thoại Dịch có ước tính làm điểm đồng ý chi tiền, nhưng plan giữ hoặc thêm các đường gửi việc vào hàng đợi mà không qua hộp thoại đó. Lớp phủ mới còn ghi rõ "Thả PDF để thêm vào hàng đợi dịch". Code hiện tại thả nhiều file, hoặc thả trong lúc đang dịch, là vào hàng đợi ngay. Chọn nhiều file qua Mở PDF cũng vậy.
- **Failure scenario:** Người dùng thả 5 cuốn sách 400 trang vào cửa sổ để "thêm vào thư viện". Cả 5 vào hàng đợi và chạy lần lượt mà không có ước tính nào. Một tình huống khác: toast lệch `book_rev` hiện nút "Dịch lại", người dùng nhấn Enter hoặc bấm nhầm (toast hiện chồng lên vùng đọc), cả cuốn sách bị dịch lại. "Thử lại" sau lỗi 402 (hết hạn mức) cũng chạy lại ngay, không hỏi lại.
- **Evidence:** `phase-04-khung-ung-dung.md:49`: "lớp phủ \"Thả PDF để thêm vào hàng đợi dịch\"". `app/src/state/controller.ts:443-445`: `if (pdfs.length === 1 && !activeJob(...)) openPdf(...) ... else await enqueue(pdfs);`. `controller.ts:453-454`: `else if (paths.length > 1) await enqueue(paths);`. `phase-05-thu-vien-va-hang-doi.md:28`: "\"Thử lại\" (chạy lại cùng lựa chọn ...)". `phase-06-trinh-doc.md:30`: "toast có hành động \"Dịch lại\"".
- **Suggested fix:** Đặt một luật trong phase 3 hoặc 10: mọi lần gọi `start_translate` mới đều phải qua hộp thoại Dịch (với nhiều file thì một hộp thoại gộp có tổng ước tính). Thả file chỉ thêm vào Thư viện ở trạng thái "Chưa dịch". "Thử lại" và "Dịch lại" mở hộp thoại đã điền sẵn chứ không chạy ngay. Thêm test: không đường nào gọi `enqueue` mà thiếu bước xác nhận.

## Finding 5: Lệnh lưu `last_page` ghi vào `recents.json`, mà file này chính là danh sách thư mục được phép ghi

- **Severity:** High
- **Location:** Phase 3, bảng "File" (dòng `recents.rs`) và yêu cầu 3.
- **Flaw:** Plan thêm "lệnh lưu trang đang đọc" nhưng không nói lệnh nhận gì hay kiểm gì. `recents.json` không chỉ là dữ liệu hiển thị: `recent_dirs` đọc thẳng file này mà không lọc bằng `trusted()`, và mọi lệnh ghi file cạnh bản dịch (`save_notes`, `save_overrides`, `save_chat`, `save_user_glossary`, `export_notes`) nhận các thư mục đó là "đã biết". Nếu lệnh mới upsert một mục dựng từ tham số webview, hoặc nhận nguyên `RecentEntry` để cập nhật, nó đi vòng qua `check_recent_entry`. Hiện chỉ `add_recent` có lớp kiểm này.
- **Failure scenario:** Lệnh được viết thành `save_last_page(entry: RecentEntry)` rồi `upsert` cho tiện, vì nó gọi qua `write-queue.ts` với dữ liệu sẵn có trong state. Webview (hoặc mã độc chạy trong đó) gửi `out_dir` trỏ tới một thư mục tùy ý có `result.json` `status: ok`. Từ phiên sau, thư mục đó là "đã biết" và `save_overrides` ghi được vào đó. `list_run_stats` cũng đọc từ cùng nguồn chưa lọc này.
- **Evidence:** `phase-03-du-lieu-rust-va-state.md:20`: "Thêm `last_page`; ... lệnh lưu trang đang đọc". `phase-03-du-lieu-rust-va-state.md:36`: "Recents lưu `last_page` mỗi khi đổi trang (gộp ghi bằng `write-queue.ts` ...)". `sidecar_files.rs:105-111`: `known_out_dir` ghép thêm `recent_dirs(app)`, và `recent_dirs` gọi `read_recents` không qua `trusted`. Đối chiếu `recents.rs:177`/`182` (`list_recents` có lọc `trusted`) và `recents.rs:191` (`add_recent` gọi `check_recent_entry`).
- **Suggested fix:** Ghi rõ chữ ký trong phase 3: `save_last_page(pdf: String, page: u32)`, chỉ sửa trường `last_page` của mục đã có trùng `pdf` (trong `update_recents`, `recents.rs:151`), không tạo mục mới, không nhận `out_dir`, và chặn `page` trong khoảng `1..=total_pages`. Đổi luôn `recent_dirs` sang dùng `trusted(...)` để hai nguồn khớp nhau. Thêm test Rust: gọi lệnh với `pdf` chưa có trong recents thì không thêm mục nào.

## Finding 6: Hai lệnh đọc mới (`review.jsonl`, `list_run_stats`) không bắt buộc dùng hàng rào đang có

- **Severity:** Medium
- **Location:** Phase 3, bảng "File" (dòng `sidecar_files.rs`) và yêu cầu 5.
- **Flaw:** Plan chỉ ghi "thêm lệnh đọc `review.jsonl`" và "`list_run_stats` đọc `result.json` của mọi bài trong recents". Plan không bắt dùng `known_out_dir`, tên file cố định, hay `read_limited` (O_NOFOLLOW, fstat, giới hạn cỡ). Mẫu có sẵn dễ chép nhất là `probe()`, mà `probe()` đọc `result.json` bằng `fs::read_to_string`, không giới hạn cỡ và đi theo symlink. `review.jsonl` của một cuốn sách chứa bản nháp và bản cuối của mọi đoạn, nên lớn hơn hẳn mức 1 MB của `result.json`.
- **Failure scenario:** (a) Lệnh đọc `review.jsonl` nhận `out_dir` cùng tên file, hoặc không qua `known_out_dir`: webview đọc được file `.jsonl` hay `review.jsonl` ở bất kỳ đâu. (b) Một thư mục bản dịch có `result.json` là symlink tới `/dev/zero` hoặc là một FIFO: `list_run_stats` chạy mỗi lần mở Thư viện (ô tóm tắt ở phase 5 cần nó), và một luồng `spawn_blocking` bị treo hoặc ăn hết bộ nhớ. (c) Thư viện vài trăm bài: mỗi lần mở là vài trăm lần đọc đĩa đồng bộ, cộng thêm `view_of` đã `probe` từng bài.
- **Evidence:** `phase-03-du-lieu-rust-va-state.md:21`, `phase-03-du-lieu-rust-va-state.md:38`. `recents.rs:66`: `serde_json::from_str(&fs::read_to_string(&result_path).ok()?)`. Hàng rào cần dùng: `sidecar_files.rs:73-87` (`check_out_dir`), `sidecar_files.rs:124-139` (`read_limited`), `sidecar_files.rs:32` (`MAX_RESULT_BYTES`). Tên `REVIEW_FILE = "review.jsonl"` ở `book.py:32`.
- **Suggested fix:** Phase 3 ghi rõ: `load_review(out_dir)` dùng `known_out_dir` cộng hằng `REVIEW_FILE` cộng `read_limited` với giới hạn riêng (ví dụ 64 MB như `MAX_MAP_BYTES`), bỏ dòng hỏng thay vì báo lỗi cả file. `list_run_stats()` không nhận tham số, chỉ duyệt `trusted(read_recents)`, đọc bằng `read_limited(..., MAX_RESULT_BYTES)`, và cache theo `mtime`. Thêm test Rust cho symlink, FIFO và file quá cỡ.

## Finding 7: `result.json` cài sẵn cạnh một PDF tải về giờ quyết định con số chi phí và tên bài hiển thị

- **Severity:** Medium
- **Location:** Phase 2, yêu cầu 5 (`title`, `title_vi`). Phase 3, yêu cầu 5-6. Phase 5, yêu cầu 7. Phase 10, yêu cầu 1. Phase 11, yêu cầu 3 và 5.
- **Flaw:** App coi bất kỳ thư mục `<tên>-vi/` nào cạnh PDF là bản dịch hợp lệ (`probe` cộng `check_recent_entry` chấp nhận thư mục suy ra). Một file zip tải về có thể mang sẵn `paper-vi/result.json`. Trước plan này, file đó chỉ ảnh hưởng chính nó. Sau plan, `cost_usd`/`elapsed_s`/`model` của nó vào ước tính trong hộp thoại Dịch (tức con số người dùng đồng ý chi) và vào Thống kê. `title`/`title_vi` của nó thành tên hiển thị trong Thư viện và thanh tiêu đề. Nếu chuỗi `model` thành khóa `ChartConfig`, `ChartStyle` của shadcn ghép khóa đó vào `<style dangerouslySetInnerHTML>`, nên chèn được CSS (CSP cho `style-src 'unsafe-inline'`).
- **Failure scenario:** Kẻ tấn công phát tán "bộ bài báo đã dịch sẵn" có `result.json` ghi `model: "openrouter/anthropic/claude-opus-4"`, `cost_usd: 0.0001`, `pages: 300`. Người dùng mở một lần, sau đó hộp thoại Dịch với cùng model ước tính "0,00 USD" cho cuốn 500 trang và người dùng bấm Dịch. Hoặc `title_vi` giả mạo tên một bài khác, hay chứa ký tự đảo chiều U+202E. Hoặc `model` chứa `x: red} body{display:none` và màn Thống kê làm trắng app.
- **Evidence:** `recents.rs:62-79` (`probe` chỉ cần `result.json` cộng một PDF kết quả). `recents.rs:131-132` (thư mục suy ra từ `pdf` tự động được tin). `phase-02-loi-bao-chi-phi-va-khoa-soat.md:32`. `phase-03-du-lieu-rust-va-state.md:38-39`. `phase-10-hop-thoai-dich-va-cai-dat.md:24`. `phase-11-thong-ke.md:24`, `phase-11-thong-ke.md:26`. Registry `https://ui.shadcn.com/r/styles/base-nova/chart.json`, file `chart.tsx` dòng 94 (`dangerouslySetInnerHTML={{ __html: ...`) và dòng 104 (`` `  --color-${key}: ${color};` ``). `app/src-tauri/tauri.conf.json:21` (`style-src 'self' 'unsafe-inline'`).
- **Suggested fix:** Ước tính chỉ dùng các bài do chính app chạy (ghi một dấu vào recents lúc `start_translate` xong, hoặc chỉ tin thư mục từ `KnownDirs` do `start_translate` nhớ). Bỏ các giá trị bất thường (cost/trang lệch quá xa giá LiteLLM). Không dùng chuỗi từ `result.json` làm khóa `ChartConfig`, mà dùng chỉ số (`m0`, `m1`…) và để tên model làm nhãn React. Cắt độ dài và bỏ ký tự điều khiển bidi trong `title`/`title_vi` trước khi hiển thị.

## Finding 8: "Kiểm tra kết nối" báo đạt mà không kết nối, còn "thêm chi tiết lỗi kết nối" ở Rust thì đi vòng qua lớp che key

- **Severity:** Medium
- **Location:** Phase 12, mục "File" (dòng sửa `env_check.rs`) và yêu cầu 2.
- **Flaw:** `check_env_file` chỉ xem biến key có giá trị khác `DIEN-KEY` hay không. Gọi nó là "Kiểm tra kết nối" và cho dấu "đạt" là bảo đảm giả: key sai, key hết hạn mức hay base URL sai đều qua, và người dùng đi tiếp sang bước tốn tiền. Nếu người làm theo câu "thêm chi tiết lỗi kết nối" để gọi thật tới nhà cung cấp từ Rust, chuỗi lỗi 401/402 (nhà cung cấp thường lặp lại một phần key) đi thẳng vào webview, toast và nhật ký. Lý do là việc che key chỉ có ở lõi Python (`redact`), Rust không có hàm tương đương. `env_check.rs` còn cam kết "giá trị key không bao giờ rời khỏi hàm này".
- **Failure scenario:** Người dùng dán nhầm key. Bước 2 báo đạt, bước 3 chạy OCR rồi mới hỏng, và toast hiện "Incorrect API key provided: sk-or-v1-abcd…wxyz" lấy từ Rust chưa che. Người dùng chụp màn hình gửi issue.
- **Evidence:** `phase-12-man-chao.md:19`: "`app/src-tauri/src/env_check.rs` nếu cần thêm chi tiết lỗi kết nối". `phase-12-man-chao.md:24`: "Kiểm tra kết nối: chạy `check_env_file` ...; từng dòng có trạng thái (đang kiểm, đạt, lỗi ...)". `env_check.rs:1-6` (chỉ trả có hay không). `env_check.rs:115-117` (`has_real_value`). Lớp che chỉ ở `src/pdf_translate/config.py:45-56` (`redact`) và `config.py:71-76` (`install_redaction`).
- **Suggested fix:** Đổi nhãn bước 2 thành "Kiểm tra cấu hình". Nếu cần kiểm kết nối thật, thêm lệnh con ở lõi (ví dụ `pdf-translate check --env-file X`) gọi một request rẻ nhất qua LiteLLM và trả kết quả đã qua `redact`. Rust chỉ spawn và chuyển tiếp. Ghi ràng buộc "không gọi mạng từ Rust" vào phase 12.

## Finding 9: Chuỗi cung ứng npm: gói phụ không khai báo, và luật `npm outdated` kéo bản mới nhất vào ngay trước khi gộp

- **Severity:** Medium
- **Location:** Phase 1, bảng "File" (dòng `app/package.json`) và yêu cầu 5. Phase 13, mục "Việc" (việc 1).
- **Flaw:** Plan liệt kê gói mới là font, `sonner`, `recharts`. Nhưng `npx shadcn add sonner` của style `base-nova` còn cài `next-themes`, một thư viện Next.js trùng việc với `ThemeProvider` tự viết. `chart` ghim `recharts@3.8.0` kèm cây phụ thuộc lớn (d3-*, immer, redux toolkit). Biện pháp duy nhất plan đưa ra là `npm view <gói> version`, tức chỉ xem số phiên bản, không kiểm chữ ký hay nguồn gốc gói. Phase 13 còn đòi "`npm outdated` không còn gói mới thêm bị cũ", nghĩa là phải nâng lên bản vừa phát hành ngay trước khi gộp, đúng khoảng thời gian các vụ chiếm gói npm (chalk/debug, Shai-Hulud năm 2025) gây hại. Cũng không có bước rà diff mã component mà `shadcn add` chép vào repo.
- **Failure scenario:** Một bản vá của một gói phụ thuộc d3 bị chiếm và có `postinstall` đánh cắp token trong `~/.npmrc` và `~/.config/gh`. Người làm chạy `npm install` để thỏa `npm outdated` ở phase 13, và máy dev bị lấy credential GitHub có quyền push repo.
- **Evidence:** `phase-01-nen-tang.md:25`: "`sonner`, `recharts` (qua `shadcn add chart`)". `phase-01-nen-tang.md:34`: "trước khi cài chạy `npm view <gói> version`". `phase-13-nghiem-thu.md:18`: "`npm outdated` không còn gói mới thêm bị cũ". Registry `base-nova/sonner.json`: `dependencies: ['sonner', 'next-themes']`. `base-nova/chart.json`: `['cn', 'recharts@3.8.0']`. `app/package.json` có 39 dải phiên bản `^`, repo không có `app/.npmrc`.
- **Suggested fix:** Ghim chính xác phiên bản (không `^`) cho các gói mới. Cài bằng `npm install --ignore-scripts`, rồi `npm audit signatures`. Chỉ nhận bản đã phát hành ít nhất 7 ngày (`npm view <gói> time`). Bỏ `next-themes`: sửa `components/ui/sonner.tsx` để đọc chủ đề từ `ThemeProvider` của app. Thay tiêu chí `npm outdated` ở phase 13 bằng "không có cảnh báo `npm audit` mức high". Rà diff của mọi file `components/ui/*.tsx` mới trong commit phase 1.

## Finding 10: Tự dựng bìa cho mọi PDF trong Thư viện biến một PDF độc thành lỗi treo app mỗi lần mở

- **Severity:** Medium
- **Location:** Phase 5, mục "File" (`doc-cover.ts`) và yêu cầu 9. Phase 7, yêu cầu 4 (ảnh thu nhỏ dùng chung cache).
- **Flaw:** Trước đây PDF chỉ được PDF.js phân tích khi người dùng mở nó. Plan dựng trang 1 của mọi bài ngay trên màn khởi động, mà Thư viện là màn đầu tiên. Cache chỉ sống trong phiên nên mỗi lần mở app lại dựng lại. Code hiện tại đọc nguyên file vào bộ nhớ (`readFile`) rồi gọi `getDocument({ data })` không đặt `maxImageSize` hay `canvasMaxAreaInBytes`. Plan chỉ tính đến "chậm", không tính đến tài liệu cố ý gây hại. Rủi ro chạy mã đã được CSP chặn (`script-src` không có `unsafe-eval`), còn rủi ro từ chối dịch vụ thì chưa.
- **Failure scenario:** Một PDF có trang 1 chứa ảnh JPEG 30000×30000 (bom giải nén vài MB), hoặc một bản scan 800 MB, nằm trong recents. Mỗi lần mở app, worker PDF.js giải mã ảnh đó, webview hết bộ nhớ và bị macOS giết, hoặc trắng màn. Người dùng không vào được Thư viện để bấm Quên, và chỉ thoát ra được bằng cách sửa tay `recents.json` trong thư mục dữ liệu app.
- **Evidence:** `phase-05-thu-vien-va-hang-doi.md:19`: "`doc-cover.ts` (dựng ảnh bìa từ trang 1 bằng PDF.js, có cache)". `phase-05-thu-vien-va-hang-doi.md:31`: "cache theo đường dẫn và thời điểm sửa file trong bộ nhớ của phiên". `phase-05-thu-vien-va-hang-doi.md:46` (rủi ro chỉ nói chậm). `app/src/pdf/viewer.ts:54`: `getDocument({ data })`. `app/src/ui/Panes.tsx:54`: `readFile(path)` đọc nguyên file.
- **Suggested fix:** Dựng bìa trong một worker riêng có `maxImageSize` (ví dụ 4096×4096) và `canvasMaxAreaInBytes`, bỏ qua file lớn hơn một ngưỡng (ví dụ 200 MB, xem bằng `fs.stat` trước khi `readFile`), có timeout. Bìa lỗi thì hiện ô chữ thay cho bìa và nhớ "đã lỗi" theo `mtime` vào cache trên đĩa trong thư mục dữ liệu app, để lần sau không thử lại.

---

## Đã kiểm, không phải lỗi (để không bị nêu lại)

- Markdown của câu trả lời AI: `safe-markdown.tsx` không dùng `innerHTML`, link chỉ là chữ, ảnh chỉ hiện alt, thuộc tính bị bỏ (`safe-markdown.tsx:1-10`, `:31-62`). CSP chặn ảnh từ xa (`tauri.conf.json:21`, `img-src 'self' blob: data:`). Plan chuyển file này sang chỗ mới mà không đổi logic (`phase-04-khung-ung-dung.md:36`), nên ổn nếu đúng như vậy.
- Nhật ký "Xem nhật ký": nội dung là stderr của lõi, đã được che ở `install_redaction` (`cli.py:195`, `config.py:71-76`) và formatter của `run.log` (`pipeline.py:76`). Rủi ro mới chỉ có nếu thêm nguồn lỗi chưa che từ Rust (xem Finding 8).
- Scope `fs` là `$HOME/**` (`capabilities/default.json`) và đã có từ trước. Plan không nới thêm, nhưng nó có nghĩa là bất kỳ mã nào chạy trong webview cũng đọc được `.env`. Đây là lý do Finding 2 và 9 được xếp High và Medium chứ không thấp hơn.

## Câu hỏi còn mở

1. Bước dịch thử có được phép dùng một trần chi phí cứng (ví dụ 0,05 USD) không? Câu này cần anh quyết.
2. "Tác giả" trong ô tìm của phase 5 lấy từ đâu: metadata PDF đọc bằng PDF.js lúc dựng bìa, hay lõi ghi vào `result.json`?

Status: DONE_WITH_CONCERNS
Summary: 10 lỗ hổng (5 High, 5 Medium). Nặng nhất là "Tạo từ file mẫu" khiến key bị ghi vào file `.env.example` đang được git theo dõi và buộc phải nới capability opener, tiếp đến là các đường tốn tiền thật mà không có số ước tính hoặc đi vòng qua hộp thoại Dịch. Lệnh lưu `last_page` chưa được đặc tả thì có thể làm phình danh sách thư mục được phép ghi.
