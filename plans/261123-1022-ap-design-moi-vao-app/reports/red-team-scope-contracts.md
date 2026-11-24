# Red team: phạm vi, độ phức tạp và hợp đồng dữ liệu

Ngày 2026-11-24. Góc nhìn: Scope & Complexity Critic, kiêm Contract Verifier. Phạm vi: `plan.md`, phase 1 đến 13, hợp đồng `plans/reports/brainstorm-261123-1715-ap-design-moi-vao-app.md`. Mọi trích dẫn đã được dò lại trên code hiện tại (commit `aa853dc`).

Những phần anh đã yêu cầu (làm đủ prototype, xóa `ui/`, bỏ tương thích, tiền cộng dồn, 4 màu, màn chào, Thống kê, `title`/`title_vi`) không bị tính là lỗi. Nếu có nghi ngờ về chúng thì ghi ở dạng câu hỏi.

---

## Finding 1: Hai bộ ước tính cùng tồn tại, plan không nhắc gì tới `translate/estimate.ts`
- **Severity:** High
- **Location:** Phase 3, mục "Yêu cầu" số 6; Phase 10, mục "File" và "Yêu cầu" số 1; Phase 9, yêu cầu số 2; Phase 12, yêu cầu số 3
- **Flaw:** Phase 3 tạo một hàm ước tính mới trong `state/run-stats.ts`, tính "chi phí và thời gian mỗi trang trung bình theo model". Trong khi đó app đã có `translate/estimate.ts`: ước tính theo số chữ từ `segments` cùng model, có xử lý trang ảnh và giá `null`. Không phase nào nhắc tới `estimate.ts` hay `estimate.test.ts`. Hàm cũ còn dùng hằng số mặc định từ bài BERT (`DEFAULT_USD`, `DEFAULT_SECONDS`). Phase 10 cấm dùng hằng số, và Validation Log ghi "không còn hằng số ước tính trong yêu cầu nào", nhưng hằng số vẫn nằm trong code và trong test.
- **Failure scenario:** Người làm phase 10 dựng hộp Dịch trên `run-stats.ts` (theo trang) như phase 3 đã định. `estimate.ts` thành code chết nhưng vẫn qua test, hoặc hai đường song song: hộp Dịch theo trang, phần chọn chương vẫn theo chữ. Với một sách 30 trang chữ dày và 30 trang ảnh, ước tính theo trang lệch nhiều lần so với hàm theo chữ. Phase 13 không bắt được vì `estimate.test.ts:46-52` vẫn khẳng định hằng số mặc định, ngược với yêu cầu "Chưa có số liệu".
- **Evidence:**
  - Plan phase 3: "`run-stats.ts` có hàm ước tính cho hộp thoại Dịch: chi phí và thời gian mỗi trang trung bình theo model ... trả `null` khi chưa có lịch sử cùng model."
  - Plan phase 10: "Chưa có lịch sử cùng model thì hai ô sau ghi "Chưa có số liệu" ... không dùng hằng số."
  - `app/src/translate/estimate.ts:11-15` (`DEFAULT_CHARS`, `DEFAULT_USD`, `DEFAULT_SECONDS`), `:62-79` (`estimate` theo chữ và `segments`), `:66-67` (khi không có phần cùng model thì rơi về hằng số)
  - Nơi dùng: `app/src/ui/TranslateOptions.tsx:20,140,141`, `app/src/translate/estimate.test.ts:4,46-52`
- **Suggested fix:** Bỏ yêu cầu 6 của phase 3. Phase 10 sửa `estimate.ts` tại chỗ: bỏ nhánh hằng số, trả `usd/seconds = null` khi không có lịch sử. Nguồn lịch sử mở rộng từ `segments` của cuốn sách sang `segments` của mọi bài trong thư viện cùng model, lấy từ `list_run_stats`. Sửa `estimate.test.ts:46-52`. Phase 9 và 12 dùng chung hàm này.

## Finding 2: Thống kê và tab Bản dịch đọc các trường đầu `result.json`, mà các trường này chỉ thuộc về lần chạy cuối
- **Severity:** Critical
- **Location:** Phase 3, yêu cầu số 5 (`list_run_stats`); Phase 11, yêu cầu 2 đến 5; Phase 7, yêu cầu số 5; Phase 5, yêu cầu số 2
- **Flaw:** `list_run_stats` trả cho mỗi bài "ngày, model, `usage` ba lượt, `cost_usd`, `elapsed_s`, `timing`" lấy từ các trường đầu `result.json`. Sau một lần dựng lại hay dịch thêm, lõi ghi đè các trường đó bằng số của lần chạy cuối. Chi phí cả đời của bài nằm trong `segments`, còn lần đầu nằm trong `first_run`. `segments` lại không tách lượt nháp với lượt soát (chỉ có `glossary_usd` và `translate_usd`), nên không đủ dữ liệu cho biểu đồ "Chi phí theo lượt" ba cột. Plan không nhắc tới `segments`, `first_run` hay `rebuild`.
- **Failure scenario:** Bài BERT dịch tháng 11 tốn 0,273 USD. Tháng 12 người dùng sửa một đoạn rồi bấm Dựng lại. Nếu không trang nào bị ảnh hưởng, `_rebuild_nothing` ghi `cost_usd: 0.0`, `usage` toàn 0 và `finished_at` là ngày hôm đó. Màn Thống kê khi đó cho tháng 11 mất 0,273 USD, tháng 12 thêm một bài 0 USD, chi phí mỗi trang của model giảm. Tab Bản dịch hiện 0 lần soát sửa. Tiêu chí nghiệm thu của phase 11 ("khớp tổng tính tay từ các `result.json`") vẫn qua, vì người tính tay cũng đọc các trường đầu đó.
- **Evidence:**
  - `src/pdf_translate/pipeline.py:330-336`: `"finished_at": datetime.now()...`, `"cost_usd": 0.0`, `"usage": {"glossary": dict(zero), ...}`, `"proxy_stats": {... "changed": 0 ...}`
  - `src/pdf_translate/pipeline.py:310`: "chi phí của lần đầu không bị thay bằng chi phí phát lại gần 0" (chỉ áp cho `segments`)
  - `src/pdf_translate/book.py:286-292` (append thêm phần mới vào `segments`; khi dựng lại thì giữ nguyên), `:59-77` (`segment_of` chỉ có `glossary_usd` và `translate_usd = usd("draft", "review")`)
  - `app/src/translate/client.ts:58-59` (`rebuild`, `first_run` đã có trong kiểu)
- **Suggested fix:** Định nghĩa lại hợp đồng `list_run_stats` ở phase 3. Tiền và ngày tính theo từng phần trong `segments` (mỗi phần một mục với `finished_at` và model riêng). Ba lượt lấy từ `usage` của `first_run` nếu có, không thì từ `usage` ở đầu file, và chỉ dùng cho tỉ lệ theo lượt. Thêm test Rust cho một thư mục `rebuild: true` có `first_run` và một sách có hai phần. Nếu cần biểu đồ ba lượt chính xác cho sách dịch dần thì phase 2 phải thêm `review_usd` vào `segment_of`. Đây là thay đổi lõi nên cần anh duyệt.

## Finding 3: `proxy_stats.changed / reviewed` chia hai đơn vị khác nhau, và "đã từ chối" đếm theo request chứ không theo đoạn
- **Severity:** High
- **Location:** Phase 11, yêu cầu số 5; Phase 7, yêu cầu số 5
- **Flaw:** `reviewed` tăng một cho mỗi request (một lô có thể chứa nhiều đoạn). `changed` cộng N đoạn của lô. `rejected` cũng tăng một cho mỗi request. Khi cả lô bị từ chối (JSON nháp hay JSON soát hỏng) thì không có dòng log nào. Ngoài ra kiểu `proxy_stats` trong `client.ts` không có `reviewed`, `changed`, `rejected`, nhưng phase 3 không ghi phải sửa kiểu này.
- **Failure scenario:** Trên mẫu thật `samples/cost-runs/final-bert`: `reviewed=176`, `changed=56`, còn `review.jsonl` có 106 lô với 382 đoạn cộng 70 request đơn, tức khoảng 452 đoạn được soát. Màn so sánh model sẽ hiện 31,8% đoạn phải sửa, trong khi số thật khoảng 12,4%. Bài `base-bert` không có lô nào cho ra 36%. Hai số không so được với nhau, nên dòng "thấp hơn là tốt hơn" đưa ra kết luận sai về model.
- **Evidence:**
  - `src/pdf_translate/review.py:300` `self.bump("reviewed")` (mỗi request), `:302` `self.bump("changed", int(status.split(":")[1]) ...)` (số đoạn), `:306` `self.bump("rejected")` (mỗi request), `:240-246` (lô bị từ chối trả `"rejected"` mà không log)
  - `app/src/translate/client.ts:61`: `proxy_stats?: Partial<Record<"requests" | "override" | "memory" | "llm_items" | "errors", number>>`
  - Mẫu: `samples/cost-runs/final-bert/result.json` có `proxy_stats` `{'requests': 178, 'reviewed': 176, 'changed': 56, 'rejected': 6, ...}`
- **Suggested fix:** Tỉ lệ tính từ `review.jsonl`: mẫu số là tổng `items` của các dòng `status: "items"` cộng số request đơn; tử số là số dòng `changed` không có `reason`. Hoặc phase 2 thêm bộ đếm đoạn (`reviewed_items`) vào `proxy_stats`. Ghi rõ đơn vị ở phase 7 và 11, và thêm các trường này vào kiểu ở phase 3.

## Finding 4: Hợp đồng `review.jsonl` thiếu ba trong năm chỗ ghi, và file chỉ ghi nối nên liệt kê cả chỗ sửa của các lần chạy cũ
- **Severity:** High
- **Location:** Phase 2, mục "Bước làm" số 3 và "Yêu cầu" số 3; Phase 7, yêu cầu số 5 ("Cần kiểm tra"); Phase 9, yêu cầu số 3
- **Flaw:** Plan ghi "Thêm `source_key` vào hai chỗ ghi `review.jsonl`", nhưng thực tế có năm lệnh `self.log` ghi dòng `changed` hoặc `rejected`. Chỗ ở dòng 304 (`_draft_and_review`, request đơn) không có `src` trong phạm vi hàm. File `review.jsonl` mở ở chế độ `"a"`, và khi dịch thêm thì lõi nối file cũ vào file mới. Không lần chạy nào xóa file, và dòng log không mang mã lần chạy.
- **Failure scenario:** (a) Người làm chỉ sửa hai chỗ ở `review_batch`. Dòng `changed` của request đơn (dòng 304) và dòng "reference kept verbatim" (dòng 255) không có `source_key`, rơi vào nhóm "Không rõ trang" của phase 9. Với bài BERT không có lô (`base-bert`), toàn bộ 63 dòng rơi vào nhóm đó. (b) Người dùng bật "Dịch lại từ đầu" cho cùng thư mục. `review.jsonl` giữ dòng của lần trước, nên danh sách "Cần kiểm tra" và hộp "Các chỗ lượt soát đã sửa" hiện gấp đôi, gồm cả chỗ của bản dịch đã bị thay.
- **Evidence:**
  - `src/pdf_translate/review.py:255, 268, 270, 287, 304` (năm chỗ ghi), `:231` `open(self.log_path, "a", ...)`
  - `src/pdf_translate/book.py:265-268`: `atomic_write_text(work / REVIEW_FILE, old_review.read_text(...) + fresh)`
  - `src/pdf_translate/pipeline.py:647` (`log_path=out_dir / "review.jsonl"`); trong `pipeline.py` không có lệnh `unlink` nào cho `review.jsonl`
  - Plan phase 2: "Thêm `source_key` vào hai chỗ ghi `review.jsonl` trong `review.py`."
- **Suggested fix:** Phase 2 liệt kê đủ năm chỗ ghi, và truyền `src` xuống dòng 304 (hoặc chuyển việc ghi vào `review_single`). Mỗi dòng ghi thêm mã lần chạy (ví dụ `token` của `ProxyState` hay `started_at`), và `result.json` ghi cùng mã đó. Phase 3 chỉ đọc các dòng của những lần chạy còn hiệu lực (các phần trong `segments`). Lần dịch mới không ở chế độ append thì xóa file. Thêm test Python cho cả hai nhánh lô và đơn.

## Finding 5: `RecentEntry.last_page` bị xóa mỗi lần mở bài, và đổi kiểu làm trống thư viện mà không báo
- **Severity:** High
- **Location:** Phase 3, mục "File" (dòng `recents.rs`) và "Yêu cầu" số 3; Phase 6, yêu cầu số 3
- **Flaw:** Plan thêm `last_page` và "lệnh lưu trang đang đọc" nhưng không ghi nơi nào gọi `add_recent`. `upsert` thay cả mục. `recentOf` trong `controller.ts` dựng mục mới mỗi khi một bản dịch được mở hoặc một job xong, và không có `last_page`. `RecentEntry` deserialize không có `#[serde(default)]`, nên `recents.json` hiện tại không đọc được nữa. Khi đó `read_recents` trả danh sách rỗng, và lần ghi kế tiếp xóa hẳn file. `recent_dirs` cũng mất theo, nên các thư mục cũ không còn là "đã biết". `WriteQueue` chỉ gộp các lần ghi chồng lên nhau, không giãn theo thời gian, nên câu "không ghi mỗi lần cuộn" không đúng với công cụ được chọn.
- **Failure scenario:** Người dùng đọc tới trang 40 rồi đóng bài. Lần mở sau, `translation_found` chạy hiệu ứng ở `controller.ts:322-330` và gọi `addRecent(recentOf(...))` với một mục không có `last_page`. `upsert` thay mục cũ, `refreshRecents` trả `last_page: null`, nên toast "Tiếp tục ở trang 40" không bao giờ hiện từ lần mở thứ hai. Ngoài ra, ngay lần chạy đầu sau khi cập nhật, thư viện trống vì serde lỗi (chỉ có một dòng `eprintln`). Lệnh `load_notes` cho các bài đó bị từ chối vì thư mục không còn trong `recent_dirs`.
- **Evidence:**
  - `app/src-tauri/src/recents.rs:23-35` (struct không có default), `:83-94` (lỗi parse thì trả `Vec::new()`), `:109-112` (`upsert` thay cả mục), `:186-195` (`add_recent`)
  - `app/src/state/controller.ts:118-127` (`recentOf` không có `last_page`), `:322-330`, `:333-342`
  - `app/src-tauri/src/sidecar_files.rs:109-110` (`recent_dirs` đọc qua `read_recents`)
  - `app/src/state/write-queue.ts:5-6` (gộp lần ghi khi đang có lần ghi chạy, không có độ trễ theo thời gian)
- **Suggested fix:** Phase 3 tách lệnh riêng `set_last_page(pdf, page)` chỉ sửa một trường trong `update_recents`. `upsert` giữ `last_page` của mục cũ khi mục mới không có. Dùng `#[serde(default)]` cho `last_page` (đây là giá trị mặc định cho trường mới chứ không phải code chuyển đổi). Nếu anh muốn bỏ hẳn dữ liệu cũ thì ghi rõ trong plan là thư viện cũ sẽ trống. Giãn lần ghi bằng hẹn giờ (khoảng 1 giây sau lần đổi trang cuối) trước khi đưa vào `WriteQueue`. Thêm `controller.ts` và `controller.test.tsx` vào danh sách file của phase 3.

## Finding 6: Module bị xóa hoặc chuyển chỗ còn nơi dùng chưa được giao cho phase nào
- **Severity:** High
- **Location:** Phase 4, mục "File"; Phase 7, mục "File"; Phase 8, mục "File"; Phase 5, mục "File"
- **Flaw:** (a) Phase 4 xóa `ui/shortcuts.ts` "và test của chúng" rồi tạo mới `shell/shortcuts.ts`. Nhưng `shortcutFor` là logic thuần, đang được test ở `pdf/` và `state/`, mà hợp đồng yêu cầu giữ test logic và chuyển logic thay vì viết lại. (b) `pt-ui.test.tsx` kiểm một bất biến xuyên suốt (thả chuột lên thẻ nổi hay hộp thoại thì không đọc vùng chọn; Esc trong hộp thoại). File này import `EditParagraph` (bị xóa ở phase 9), `Floating` (phase 8) và `SettingsDialog` (phase 10). Phase 4 xóa "phần liên quan", phase 7 xóa "phần test tab", nhưng file không có test tab nào, và không phase nào chuyển bất biến `pt-ui` sang component mới. (c) Nhóm test "Xuất ghi chú" trong `library-glossary-export.test.tsx` không được giao cho phase nào. (d) `ESC_OWNERS` của `use-reading.ts` (chuyển ở phase 8) còn được import ở test của `token-editor` (chuyển ở phase 9) và ở `pt-ui.test.tsx`.
- **Failure scenario:** Phase 4 xóa `ui/shortcuts.ts`, nên `pdf/reader-logic.test.ts` và `state/settings.test.ts` không biên dịch được. Người làm sửa cho qua bằng cách xóa khối `describe("shortcuts")`, tức là nới test logic, vi phạm tiêu chí 1. Tới phase 10, `pt-ui.test.tsx` mất import cuối cùng và bị xóa cả file. Bất biến "mouseup trên popup không đọc vùng chọn" không còn test nào giữ, và lỗi đó (đã sửa ở commit `d4b0cfe`) có thể quay lại.
- **Evidence:**
  - Nơi dùng `ui/shortcuts.ts` (3 chỗ): `app/src/App.tsx:22`, `app/src/pdf/reader-logic.test.ts:4,10`, `app/src/state/settings.test.ts:7`
  - `app/src/ui/pt-ui.test.tsx:9-12` (import `EditParagraph`, `Floating`, `SettingsDialog`, `ESC_OWNERS`), `:41-72` (bốn test, không test nào về tab)
  - `app/src/ui/library-glossary-export.test.tsx:189-204` (`describe("Xuất ghi chú")`)
  - Nơi dùng `ESC_OWNERS`/`use-reading`: `app/src/ui/token-editor.test.tsx:8`, `app/src/ui/pt-ui.test.tsx:12`, `app/src/ui/Panes.tsx:7`, `app/src/App.tsx:28`
  - Plan phase 7: "Xóa: ... phần test tab trong `pt-ui.test.tsx`"
- **Suggested fix:** Phase 4 chuyển `ui/shortcuts.ts` sang `shell/shortcuts.ts` mà không đổi `shortcutFor`, chỉ thêm phím mới, rồi sửa import trong hai file test. Giao `pt-ui.test.tsx` cho phase 10 (component cuối cùng nó dùng) và yêu cầu viết lại bốn test đó trên `reader/floating/*` và `dialogs/*`. Giao "Xuất ghi chú" cho phase 7 (tab Ghi chú).

## Finding 7: Lên `notes.json` `version: 2` là thủ tục thừa, nhưng lại kéo theo việc sửa cơ chế kiểm phiên bản chung của mọi file phụ
- **Severity:** Medium
- **Location:** Phase 2, yêu cầu số 6; Phase 3, yêu cầu 1 và 2, mục "Test"
- **Flaw:** `Highlight` đã có `deny_unknown_fields`. Khi `color` là trường bắt buộc, mọi `notes.json` cũ đã không đọc được, và cơ chế "không ghi đè file hỏng" đã có sẵn. Thêm `version: 2` không bảo vệ thêm gì, vì anh đã chốt không có code chuyển đổi và không giữ dữ liệu cũ. Đổi lại, `SidecarJson::validate` đang ép `version == 1` cho cả notes, chat và overrides, nên phải tách luật theo từng loại. `annotate.py` hiện không kiểm phiên bản, nên phải viết thêm phần kiểm. Thêm vào đó là test Rust đang khẳng định `version: 2` bị từ chối, snapshot zod, 7 chỗ trong `annotate-check.py` và README. Phase 2 còn bỏ câu "chỉ được thêm, không đổi nghĩa" trong `events.py`, trong khi `cost_usd` chỉ là trường thêm. Đó là sửa tài liệu ngoài nhu cầu.
- **Failure scenario:** Người làm đổi `!= 1` thành `!= 2` trong `validate` chung, nên `chat.json` và `overrides.json` (vẫn `version: 1`, và lõi đọc `overrides.json`) bị từ chối hết. Chat và mọi chỗ sửa tay biến mất. Test ở `sidecar_files.rs:783` có thể qua hoặc trượt tùy cách sửa, và plan không nhắc tới nó.
- **Evidence:**
  - `app/src-tauri/src/sidecar_files.rs:206` (`deny_unknown_fields` trên `Highlight`), `:281-284` (`if self.version() != 1` cho mọi `SidecarJson`), `:783` (`{"version":2,"highlights":[]}` bị coi là hỏng)
  - `src/pdf_translate/annotate.py:5` (chỉ docstring nhắc `version`, không có code kiểm)
  - `app/src/translate/sidecar.ts:27,66`, `app/src/state/notes.ts:110`, `tests/annotate-check.py:73,116,133,143,157`
  - `src/pdf_translate/events.py:12` "Trường mới chỉ được thêm, không đổi nghĩa trường cũ."
- **Suggested fix:** Giữ `version: 1` và thêm `color` bắt buộc. File cũ bị từ chối nhờ `deny_unknown_fields`/thiếu trường, đúng ý "không chuyển đổi". `annotate.py` đọc `color` và báo lỗi khi thiếu. Giữ nguyên câu hợp đồng trong `events.py`. Nếu anh vẫn muốn có số phiên bản, phase 3 phải ghi rõ: tách `validate` thành `const VERSION` riêng cho từng loại file, và sửa `sidecar_files.rs:783`.

## Finding 8: Việc gỡ nhánh cũ chưa đủ, phép `grep` nghiệm thu không bắt được, và mẫu nghiệm thu lại thành "bản cũ"
- **Severity:** Medium
- **Location:** Phase 3, mục "File" và "Nghiệm thu"; Phase 13, việc số 6 và 7; Phase 6, mục "Nghiệm thu"
- **Flaw:** (a) Hợp đồng (tiêu chí 7) nêu đích danh nhánh "`status` mặc định `ok`". Phase 3 chỉ gỡ ở `recents.rs` và `sidecar_files.rs`. Nhánh cùng loại trong TypeScript (`controller.ts:124`) và mốc `mtime_s` thay `finished_at` không có trong danh sách. Phép `grep "lõi cũ|phiên bản cũ|legacy"` của phase 13 không bắt được `?? "ok"`. (b) `client.ts:2` yêu cầu mỗi lần đổi hợp đồng phải sửa README gốc, nhưng phase 13 chỉ cập nhật `app/README.md` và `events.py`. README gốc đang mô tả `result.json`, `review.jsonl`, `notes.json`, `annotate` ("cần xem lại" quy thành cả đoạn) và `--progress-json`. (c) Cả ba mẫu `samples/cost-runs/*` không có `paragraphs.json`, `segments` hay `title`, nên sau phase 3 chúng hiện "Cần dịch lại". Thế nhưng phase 6 lại dùng `final-bert` để nghiệm thu liên kết đoạn và đoạn bị từ chối, và hai việc đó cần `paragraphs.json`.
- **Failure scenario:** Phase 13 chạy `grep`, ra rỗng, và báo tiêu chí 7 đạt, trong khi `status: result.status ?? "ok"` vẫn còn và một `result.json` không có `status` vẫn được ghi vào thư viện là `ok`. README gốc vẫn tả `notes.json` không màu và `review.jsonl` không có `source_key`. Ở phase 6, người nghiệm thu mở `final-bert` thì chỉ thấy "Cần dịch lại", nên không kiểm được gì.
- **Evidence:**
  - `app/src/state/controller.ts:124` `status: result.status ?? "ok"`, `:310` `probe.result.finished_at ?? new Date(probe.mtime_s * 1000)`
  - `app/src-tauri/src/recents.rs:18` (comment "khi lõi cũ chưa ghi `finished_at`"), `app/src-tauri/src/sidecar_files.rs:93` (`None => Ok(())`)
  - `src/pdf_translate/book.py:81` ("bản dịch chưa có `segments` được coi là một phần duy nhất"); `README.md:53` câu tương ứng
  - `app/src/translate/client.ts:2` "Khi đổi hợp đồng, sửa đồng thời README gốc (mục --progress-json) và src/pdf_translate/events.py."
  - `README.md:25, 35, 70, 79`
  - `samples/cost-runs/final-bert/` chỉ có `result.json`, `review.jsonl`, hai PDF, glossary và `run.log`
- **Suggested fix:** Phase 3 thêm `controller.ts:124,310`, `Probe.mtime_s` và comment ở `recents.rs:18` vào danh sách file. Phép kiểm ở phase 13 thêm `grep -rn '?? "ok"\|mtime_s' app/src`. Phase 13 việc 7 thêm README gốc (các dòng 25, 35, 53, 70, 79). Phase 6 nghiệm thu bằng một bài dịch thật sau phase 2 (bài ngắn ở phase 2 đã có sẵn), không dùng `samples/cost-runs`.

## Finding 9: State hàng đợi bị khai báo lại, và cách tính thời gian còn lại dựa trên giả định sai về `percent`
- **Severity:** Medium
- **Location:** Phase 3, mục "File" (dòng `queue.ts`); Phase 5, yêu cầu số 4; Phase 2, mục "Bước làm" số 2
- **Flaw:** Phase 3 ghi `queue.ts` "Lưu `costUsd`, `startedAt`, giai đoạn hiện tại". Hai trong ba thứ đó đã có (`stage`, `startedAt`), nên dễ sinh trường song song. Phase 5 tính "thời gian còn lại từ phần trăm và thời gian đã chạy", nhưng `percent` quay về 0 ở mỗi `stage`. Phần trăm này thuộc từng giai đoạn chứ không phải cả job, trong khi thời gian đã chạy tính từ đầu job. Hợp đồng (mục "Rủi ro còn mở") lại nói thời gian còn lại "dựa trên tốc độ các lần trước", tức là hai tài liệu mâu thuẫn nhau. Phase 2 cũng định truyền hàm đọc tiền qua constructor của `Progress`, nhưng `Progress` được tạo ở `cli.py` trước khi có ba đối tượng `LLM`.
- **Failure scenario:** Job ở giai đoạn dịch, 10%, đã chạy 6 phút (trong đó OCR và thuật ngữ mất 5 phút). Công thức `elapsed × (100 − p) / p` cho ra 54 phút, trong khi thời gian thật còn khoảng 9 phút. Thanh hàng đợi nhảy từ "còn 54 phút" xuống "còn 2 phút" chỉ trong vài phút. Ở phía lõi, người làm phase 2 thêm `cost=` vào `__init__`, phải truyền nó qua `cli.py:55` (lúc đó chưa có LLM nào), rồi viết thêm một biến toàn cục để vá.
- **Evidence:**
  - `app/src/state/queue.ts:38-41` (`stage`, `percent`, `startedAt` đã có), `:149-150` (`case "stage": return { ...j, stage: e.stage, percent: 0, ... }`)
  - `src/pdf_translate/cli.py:55` (`progress = Progress(jsonl=args.progress_json, ...)`), `src/pdf_translate/pipeline.py:549-552` (LLM tạo trong `_translate`), `:57-61` (`_QuietProgress` cũng gọi `__init__`)
  - Hợp đồng, mục "Rủi ro còn mở": "Thời gian còn lại dựa trên tốc độ các lần trước"
- **Suggested fix:** Phase 3 chỉ thêm `costUsd` và mốc bắt đầu của từng giai đoạn (`stageStartedAt`). Thời gian còn lại chỉ tính trong giai đoạn đang chạy và chỉ hiện ở giai đoạn `translate` (giai đoạn dài nhất), hoặc dùng `estimate.ts` (Finding 1) trừ đi thời gian đã chạy. Chọn một trong hai và ghi đồng bộ vào hợp đồng. Phase 2 dùng `progress.set_cost_source(fn)` gọi trong `_translate` sau khi tạo LLM, thay vì sửa constructor.

## Finding 10: Một số phần nằm ngoài yêu cầu hoặc là trừu tượng sớm
- **Severity:** Medium
- **Location:** Phase 6, yêu cầu số 6 (câu cuối); Phase 1, yêu cầu số 5 và mục "Rủi ro"; Phase 3, mục "File" (`state/toasts.ts`); Phase 4, cấu trúc `shell/`
- **Flaw:**
  1. Phase 6 viết "Dùng lại [mục lục tự tạo] cho danh sách chương của chế độ dịch dần". Prototype chỉ vẽ mục lục tự tạo trong thanh bên. Đưa tiêu đề đoán theo cỡ chữ vào `buildChapters` sẽ đổi ranh giới chương của tính năng dịch tốn tiền. `chapters.ts` cố ý chỉ lấy outline của PDF gốc, và `Chapter.id` chỉ ổn định khi outline không đổi.
  2. Phase 1 cài `hover-card` "nếu cần" và `sidebar` kèm kế hoạch gỡ nếu không hợp. Đây là cài trước rồi tính sau. Phase 7 đã có sẵn phương án `tabs` dọc cộng `tooltip`, cả hai đều đã cài.
  3. `state/toasts.ts` là một hàng đợi tự viết bọc ngoài `sonner`, tách khỏi `store.ts`, trong khi báo cáo design ghi "một hàng đợi toast trong store". Plan chưa kiểm xem `sonner` có sẵn giới hạn số toast hiện cùng lúc hay không, trong khi anh ưu tiên dùng thư viện.
  4. `shell/focus-mode.ts` và `shell/breakpoints.ts` là file riêng cho một biến boolean và vài hằng số.
  5. Hai thuật toán đoán tiêu đề theo cỡ chữ được viết riêng: `title` trong lõi Python (phase 2, yêu cầu 5) và mục lục tự tạo trong `outline.ts` (phase 6).
- **Failure scenario:** Một PDF không có outline được dịch dần theo "chương" đoán từ cỡ chữ. Lần sau `outline.ts` chỉnh ngưỡng `MID_PAGE_FRACTION` hay luật cỡ chữ, `Chapter.id` đổi, nên chương "Đã dịch" bị khóa sai hoặc dịch lại trang đã trả tiền. Với `sidebar`: shadcn mang theo hook `use-mobile` và một context riêng. Nếu phase 7 gỡ nó thì phase 1 đã tốn công cài và kiểm biên dịch cho một thứ bỏ đi.
- **Evidence:**
  - `app/src/pdf/chapters.ts:1` ("tính từ mục lục PDF của BẢN GỐC"), `:7` ("Ổn định khi mục lục không đổi"); nơi dùng `buildChapters`: `app/src/ui/use-book-plan.ts:6`, `app/src/ui/translate-options.test.tsx:5`, `app/src/pdf/chapters.test.ts:3`
  - `app/src/pdf/outline.ts:13` (`MID_PAGE_FRACTION`)
  - Plan phase 1: "`hover-card` (tooltip giàu nội dung nếu cần)"; phần "Rủi ro": "dùng `tabs` dọc + `tooltip` và gỡ `sidebar`"
  - `design/redesign-report.md:66` "một hàng đợi toast trong store"; `app/src/state/store.ts` hiện không có toast
- **Suggested fix:** Bỏ câu "Dùng lại cho danh sách chương" ở phase 6. Nếu muốn có thì hỏi anh, vì đó là chức năng mới cho luồng tốn tiền. Phase 1 không cài `hover-card`. Chốt luôn `tabs` dọc cộng `tooltip` cho thanh bên, hoặc chỉ cài `sidebar` ở phase 7 khi đã thử xong. Trước khi viết `toasts.ts`, kiểm `Toaster visibleToasts={1}` của `sonner` (qua Context7); chỉ thêm phần còn thiếu (Hoàn tác) vào `store.ts`. Gộp `focus-mode` vào `app-shell.tsx`. Câu hỏi cho anh: có nên để lõi ghi luôn danh sách tiêu đề (cùng thuật toán với `title`) cho app dùng làm mục lục tự tạo không?

---

## Kiểm hợp đồng (Contract Verifier)

### 1. `result.json`: thêm `title`, `title_vi`; Thống kê đọc `usage`, `cost_usd`, `elapsed_s`, `timing`, `proxy_stats`
Nơi dùng (12): `src/pdf_translate/pipeline.py:330-336, 654, 663-669, 677` (ghi), `src/pdf_translate/book.py:37, 59-77, 286-292`, `app/src-tauri/src/recents.rs:62-80` (`probe`), `app/src-tauri/src/sidecar_files.rs:88-97` (`check_result_ok`), `app/src/translate/client.ts:31-63`, `app/src/state/controller.ts:118-127, 310`, `app/src/ui/run-cost.ts:31-94`, `app/src/translate/estimate.ts:65-77`, `tests/progress-json-smoke.py:97-98`, `tests/rebuild-check.py:98, 123, 159`, `README.md:25, 53`.
**Đánh giá: FAILED.** Ý nghĩa của các trường đầu file sau khi dựng lại hay dịch thêm không được tính tới (Finding 2), đơn vị của `proxy_stats` sai (Finding 3), kiểu `proxy_stats` ở `client.ts:61` thiếu trường, và README gốc không có trong danh sách sửa.

### 2. Sự kiện `progress`/`stage` thêm `cost_usd`
Nơi dùng (9): `src/pdf_translate/events.py:7-13, 48-52`, `src/pdf_translate/cli.py:55`, `src/pdf_translate/pipeline.py:57-61` (`_QuietProgress`), `app/src-tauri/src/translate.rs:340-356` (chuyển nguyên `serde_json::Value`, nên tương thích), `app/src/translate/client.ts:95-99`, `app/src/state/queue.ts:147-160`, `app/src/state/queue.test.ts`, `tests/progress-json-smoke.py:89-93`, `README.md:70`.
**Đánh giá: tương thích (chỉ thêm trường), nhưng còn thiếu.** Cần thêm README gốc dòng 70 và một kiểm `cost_usd` không giảm trong `progress-json-smoke.py`. Cách truyền nguồn tiền qua constructor không làm được (Finding 9).

### 3. `notes.json` `version: 2` và `color`
Nơi dùng (15): `src/pdf_translate/annotate.py:5, 83`, `tests/annotate-check.py:73, 116, 133, 143, 157`, `app/src-tauri/src/sidecar_files.rs:206-229, 281-284, 296, 747, 783`, `app/src-tauri/src/export_notes.rs`, `app/src-tauri/src/translate_integration_tests.rs`, `app/src/translate/sidecar.ts:23-27, 66`, `app/src/state/notes.ts:51, 79, 110`, `app/src/state/notes.test.ts`, `app/src/state/sanitize-zod.test.ts:14` và `__snapshots__/sanitize-zod.test.ts.snap`, `app/src/state/controller.test.tsx`, `app/src/pdf/overlay.ts:377`, `app/src/pdf/overlay.test.ts:113`, `README.md:35, 79`.
**Đánh giá: FAILED.** Validation Log chưa liệt kê cơ chế kiểm phiên bản chung ở `sidecar_files.rs:281-284`, test `:783`, snapshot zod, `overlay.ts` và README (Finding 7).

### 4. `review.jsonl` thêm `source_key`
Nơi ghi và nơi đọc (7): `src/pdf_translate/review.py:255, 268, 270, 287, 304`, `src/pdf_translate/book.py:265-268` (nối khi dịch thêm), `src/pdf_translate/pipeline.py:647`, `tests/imagepage-translate-check.py:43`, `README.md:25`; nơi đọc mới ở phase 3 (lệnh Rust), phase 7 và phase 9.
**Đánh giá: FAILED.** Plan ghi hai chỗ, thực tế có năm; chưa xử lý việc file chỉ ghi nối qua các lần chạy (Finding 4).

### 5. `RecentEntry` thêm `last_page` (và có thể thêm `title`, `title_vi`)
Nơi dùng (11): `app/src-tauri/src/recents.rs:23-35, 39-44, 83-94, 109-112, 126, 182-195, 215`, `app/src-tauri/src/sidecar_files.rs:109-110`, `app/src/translate/client.ts:74-92`, `app/src/state/controller.ts:118-127, 300, 325, 338`, `app/src/state/store.ts:51, 108`, `app/src/state/library.ts:25-28`, `app/src/state/library.test.ts:6-16`, `app/src/state/controller.test.tsx:26, 138, 165`, `app/src/ui/Library.tsx:31, 126` (bị xóa), `app/src/ui/library-glossary-export.test.tsx:22-32` (bị xóa).
**Đánh giá: FAILED.** `recentOf` và `upsert` xóa `last_page` mỗi lần mở bài, và serde không có giá trị mặc định nên thư viện trống (Finding 5). Plan cũng chưa nói `title`/`title_vi` được lưu trong `RecentEntry` hay tính trong `view_of`.

### 6. Module bị chuyển hoặc xóa
- `ui/shortcuts.ts` (3 nơi dùng): `App.tsx:22`, `pdf/reader-logic.test.ts:4`, `state/settings.test.ts:7`. **FAILED** (phase 4 xóa thay vì chuyển).
- `ui/use-reading.ts` (4): `App.tsx:28`, `ui/Panes.tsx:7`, `ui/pt-ui.test.tsx:12`, `ui/token-editor.test.tsx:8`. Đạt nếu phase 8 sửa import của test `token-editor` trước phase 9.
- `ui/floating.tsx` (5): `ClickToolbar.tsx:5`, `NoteComposer.tsx:8`, `SelectionToolbar.tsx:5`, `ExplainCard.tsx:10`, `pt-ui.test.tsx:10`. **FAILED** (không phase nào nhận phần `pt-ui.test.tsx`).
- `ui/run-cost.ts` (2): `Notices.tsx:9` (xóa ở phase 4), `run-cost.test.ts:3`. Phase 7 (tab Bản dịch) cần `costRows` nhưng phase 10 mới chuyển file, mà lại chuyển sang `dialogs/`, không đúng chỗ cho một hàm định dạng dùng ở thanh bên. Nên chuyển ở phase 7, sang `reader/sidebar/` hoặc `state/`.
- `translate/estimate.ts` (2): `TranslateOptions.tsx:20, 140-141`, `estimate.test.ts:4`. **FAILED**, không phase nào nhắc tới (Finding 1).
- `ui/use-book-plan.ts` (3): `App.tsx:27`, `TranslateOptions.tsx:21`, `translate-options.test.tsx:11`. Đạt (phase 10).
- `ui/safe-markdown.tsx` (5): `NotesTab.tsx:18`, `ChatTab.tsx:18`, `ExplainCard.tsx:11`, `safe-markdown.test.tsx:3`, `safe-markdown-depth.test.tsx:4`. Đạt (phase 4 chuyển nguyên trạng).

Status: DONE_WITH_CONCERNS
Summary: Có 10 phát hiện (1 Critical, 6 High, 3 Medium). Năm hợp đồng FAILED (`result.json` cho Thống kê, `notes.json` v2, `review.jsonl`, `RecentEntry`, và module chuyển hoặc xóa gồm `shortcuts`, `floating`/`pt-ui.test.tsx`, `estimate.ts`), vì thiếu nơi dùng hoặc hiểu sai ý nghĩa dữ liệu. Phải sửa plan ở các phase 2, 3, 4, 7 và 11 trước khi làm.
