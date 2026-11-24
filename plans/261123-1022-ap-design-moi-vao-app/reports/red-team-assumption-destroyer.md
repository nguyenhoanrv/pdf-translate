# Red team: Assumption Destroyer, plan "Áp bản redesign trong design/ vào app"

Ngày 2026-11-24. Phạm vi: `plan.md`, phase 01–13, hợp đồng `plans/reports/brainstorm-261123-1715-ap-design-moi-vao-app.md`. Mọi trích dẫn code đã đối chiếu bằng grep hoặc đọc file trên `main` (commit `aa853dc`).

## Kiểm phạm vi state mới (Scope Auditor)

| State mới | Vòng đời đúng | Nơi tạo hoặc ghi trong code hiện tại | Kết luận |
|---|---|---|---|
| `settings.theme` (phase 1) | Lưu bền (`settings.json`) | Bản settings do controller giữ trong reducer của `App` (`state/controller.ts:138`, `:294-295`); `ThemeProvider` mount ngoài `App` (`main.tsx:9-11`) | **FAILED**: muốn đọc được thì phải có bản settings thứ hai (Finding 10) |
| `RecentEntry.last_page` (phase 3) | Lưu bền, theo từng tài liệu | `add_recent` ghi đè cả mục (`recents.rs:109-112`) bằng `recentOf` dựng mới mỗi lần (`controller.ts:118-127`, gọi ở `:325`, `:338`) | **FAILED**: mỗi lần mở bài hoặc dịch xong là mất (Finding 2) |
| Hàm đọc `cost_usd` cho `Progress` (phase 2) | Theo từng lần `_run` | `Progress` sống suốt tiến trình (`cli.py:55`); ba `LLM` tạo lại trong mỗi `_translate` (`pipeline.py:549-552`); có thêm `_QuietProgress()` (`pipeline.py:427`) | **FAILED**: plan gắn hàm lúc tạo `Progress`, khi đó chưa có `LLM` nào (Finding 3) |
| `QueueJob.costUsd`, `startedAt` (phase 3) | Trong phiên (hàng đợi không lưu, `queue.ts:13`) | `startedAt` đã có sẵn (`queue.ts:41`, `:196`) | Đạt, nhưng plan định thêm lại một trường đã có |
| Hàng đợi toast và closure Hoàn tác (phase 3) | Closure không được sống lâu hơn store của tài liệu nó trỏ tới | Toast sống suốt ứng dụng; store của từng tài liệu bị `dispose()` khi đổi tài liệu (`controller.ts:249-250`), sau đó `apply` trả `false` mà không báo gì (`sidecar-list.ts:120`) | **FAILED**: bấm Hoàn tác sau khi đổi màn hoặc đổi bài thì không có gì xảy ra (Finding 8) |
| Cache bìa và ảnh nhỏ (phase 5, 7) | Trong phiên, khóa theo đường dẫn và mtime | Chưa có | Đạt nếu làm như plan ghi |
| Cờ "đã bỏ qua màn chào" (phase 12) | Trong phiên | Chưa có; nên nằm trong reducer của controller | Đạt, kèm lưu ý ở mục Câu hỏi |

Tóm lại: 4 trong 7 state mới có vòng đời sai so với nơi chúng được tạo hoặc ghi.

---

## Finding 1: Thống kê và ô tóm tắt coi `result.json` là sổ chi tiêu, nhưng nó chỉ là ảnh chụp của lần chạy cuối
- **Severity:** Critical
- **Location:** Phase 3, mục "Yêu cầu" 5 và 6 (`list_run_stats`, `run-stats.ts`); Phase 5, "Yêu cầu" 2; Phase 11, toàn bộ và mục "Nghiệm thu"
- **Flaw:** Plan cho `list_run_stats` trả "cho mỗi bài: ngày, model, số trang đã dịch, `usage` ba lượt, `cost_usd`…", tức một bản ghi cho mỗi bài. Lõi ghi đè `result.json` sau mỗi lần dịch lại, dựng lại và dịch thêm, nên giá trị trong đó chỉ là của lần chạy cuối:
  - Dựng lại: `cost_usd` thành chi phí của lần dựng lại (thường gần 0, hoặc đúng `0.0` khi không trang nào đổi), `finished_at` nhảy sang ngày dựng lại. Chi phí gốc chuyển vào `first_run`.
  - Dịch thêm theo chương: `cost_usd` và `usage` chỉ của chương vừa dịch, trong khi `pages` là mọi trang của cả cuốn.
  - Lần chạy lỗi hoặc bị hủy: vẫn tốn tiền thật, nhưng ghi vào `last-run.json` hoặc không có `usage`.
- **Failure scenario:**
  - Tháng 10 dịch một bài hết 0,27 USD. Tháng 11 sửa một đoạn rồi dựng lại. Thống kê ghi tháng 10 là 0 và tháng 11 là 0,00x. Ô "chi phí tháng này so với tháng trước" sai cả hai phía.
  - Một cuốn 600 trang dịch 5 chương: chi phí mỗi trang bằng tiền của chương cuối chia cho mọi trang đã dịch. Số này thấp hơn thực tế nhiều lần, và ước tính của hộp thoại Dịch (phase 3 yêu cầu 6) học theo đúng số sai đó.
  - Trên máy anh, thư viện hiện có 4 mục. Một mục là bản dựng lại, có `cost_usd: 0`, `rebuild: true` và có `first_run`. Mục này sẽ kéo trung bình về 0 ngay lần đầu chạy.
  - Phase 11 nghiệm thu bằng "số trên màn khớp tổng tính tay từ các `result.json`". Phép kiểm này vòng tròn: nó chỉ xác nhận app đọc đúng dữ liệu vốn đã sai.
- **Evidence:**
  - `src/pdf_translate/pipeline.py:333` (`_rebuild_nothing` đặt `"cost_usd": 0.0` và `finished_at` mới).
  - `pipeline.py:310-314` (dựng lại giữ `segments` và `first_run` của bản cũ, còn `cost_usd` và `usage` là của lần dựng lại).
  - `src/pdf_translate/book.py:289` và `:298-301` (`_commit`: thêm một mục vào `segments`, đặt `finished_at` là lúc commit).
  - `pipeline.py:208` cùng `write_result` (lần chạy lỗi ghi `last-run.json` khi đã có bản tốt).
  - Plan phase 3: "`list_run_stats` trả cho mỗi bài: ngày, model, số trang đã dịch, `usage` ba lượt, `cost_usd`, `elapsed_s`, `timing`."
- **Suggested fix:**
  - Đổi đơn vị thống kê từ "bài" sang "lần chạy". Lấy `segments` (mỗi phần có `finished_at`, `glossary_usd`, `translate_usd`), `first_run` và bản ghi của lần chạy hiện tại; bỏ lần dựng lại khỏi mẫu học tốc độ.
  - Hoặc cho lõi ghi thêm một dòng vào `runs.jsonl` sau mỗi lần chạy, kể cả lần lỗi. Việc này cần anh quyết vì nó đổi phạm vi phase 2.
  - Nghiệm thu phase 11 bằng một kịch bản có dựng lại và dịch thêm, không tính tay từ `result.json`.

## Finding 2: `last_page` bị `add_recent` xóa mỗi lần mở bài; tài liệu chưa dịch không bao giờ có mặt trong recents
- **Severity:** Critical
- **Location:** Phase 3, "Yêu cầu" 3 và dòng `recents.rs` trong bảng File; Phase 5, "Yêu cầu" 1 và 3; Phase 6, "Yêu cầu" 3
- **Flaw:** Plan thêm `last_page` vào `RecentEntry` và thêm "lệnh lưu trang đang đọc", nhưng không đổi cách ghi mục hiện có: `upsert` bỏ mục cũ rồi chèn mục mới. Mục mới do TypeScript dựng lại từ `result.json` qua `recentOf`, không có `last_page`. Có thêm ba giả định hỏng:
  - `read_recents` gặp lỗi parse là trả danh sách rỗng. Nếu `last_page` là trường bắt buộc, file `recents.json` hiện có sẽ không parse được. Lần ghi kế tiếp thay cả thư viện bằng một mục duy nhất, và `recent_dirs` cũng rỗng theo.
  - `WriteQueue` chỉ gộp các lần ghi chồng lên nhau, không debounce, nên không chặn được "ghi mỗi lần cuộn".
  - `add_recent` chỉ được gọi khi đã có bản dịch. Bộ lọc "Chưa dịch" và "Đang đọc" cho bài chưa dịch không có nguồn dữ liệu nào.
- **Failure scenario:**
  - Anh đọc tới trang 12 rồi về Thư viện, sau đó mở lại bài. `openPdf` kích hoạt `translation_found`, effect gọi `addRecent(recentOf(...))`, mục trên đĩa thành mục không có `last_page`, rồi `refreshRecents` nạp lại danh sách. Hàng "Đọc tiếp" trống và toast "Tiếp tục ở trang X" không hiện.
  - Một job dịch xong (`controller.ts:338`) cũng xóa `last_page` của bài đó.
  - Lệnh lưu trang và `add_recent` chạy song song trên luồng nền. `RECENTS_LOCK` chỉ bảo đảm từng lệnh không ghi chồng nhau, không quyết định lệnh nào thắng, nên kết quả tùy thứ tự.
- **Evidence:**
  - `app/src-tauri/src/recents.rs:109-112` (`list.retain(|e| e.pdf != entry.pdf); list.insert(0, entry);`).
  - `recents.rs:83-93` (`read_recents` lỗi thì trả `Vec::new()`).
  - `app/src/state/controller.ts:118-127` (`recentOf` không có `last_page`), `:320-330` và `:333-341` (hai chỗ gọi `addRecent`).
  - `app/src/state/write-queue.ts:31-35` (`request()` ghi ngay nếu đang rảnh).
  - `app/src-tauri/src/sidecar_files.rs:109-111` (`recent_dirs` dựa vào `read_recents`).
- **Suggested fix:**
  - Tách `last_page` khỏi `RecentEntry`, lưu ở file riêng (ví dụ `reading-positions.json`, khóa theo `pdf`), hoặc cho `upsert` giữ `last_page` cũ khi mục mới không có.
  - Đặt `#[serde(default)]` cho trường mới, kể cả khi không cần tương thích, để `recents.json` không bị xóa trắng.
  - Debounce việc lưu trang khoảng 1 giây ở phía React.
  - Bổ sung việc ghi recents khi mở một PDF chưa dịch, hoặc bỏ bộ lọc "Chưa dịch".

## Finding 3: Hàm đọc chi phí gắn vào `Progress` không cùng vòng đời với ba đối tượng `LLM`
- **Severity:** High
- **Location:** Phase 2, mục "Bước làm" 2 và "Yêu cầu" 1
- **Flaw:** Plan ghi "Thêm tham số `cost=lambda: ...` cho `Progress`". Nhưng `Progress` được tạo một lần cho cả tiến trình ở CLI, trước khi `_translate` tạo ba `LLM`, nên lúc truyền tham số chưa có gì để đọc. Có thêm hai chỗ hỏng:
  - Dịch thêm và dựng lại theo trang phát sự kiện `progress` sau khi `_run` đã trả về, tức khi các `LLM` đã ra khỏi phạm vi. Đó lại chính là "sự kiện cuối trước `done`" mà yêu cầu 1 bắt phải bằng `result.cost_usd`.
  - `_map_pass` dùng một `_QuietProgress()` riêng.
- **Failure scenario:**
  - Làm đúng chữ trong plan (truyền lúc tạo) thì không chạy được, nên người làm phải tự chế một setter.
  - Nếu setter bị gỡ khi `_translate` kết thúc, sự kiện "Ghép trang mới vào cuốn sách" mang `cost_usd: null`, khiến hàng đợi tụt từ "0,12 USD" về "chưa rõ" ngay trước khi xong. Test "không giảm" của phase 2 bắt được lỗi này với dịch thêm, nhưng plan chỉ test dịch thường.
  - Nếu setter không được gỡ, lần chạy sau trong cùng tiến trình (test, hoặc bộ chấm) đọc nhầm `LLM` của lần trước.
- **Evidence:**
  - `src/pdf_translate/cli.py:55` (`progress = Progress(jsonl=..., out=...)`).
  - `src/pdf_translate/pipeline.py:549-552` (ba `LLM(...)` tạo trong `_translate`).
  - `src/pdf_translate/book.py:207` và `:212` (`P._run` xong mới phát `progress.progress("translate", 100.0, message="Ghép trang mới vào cuốn sách")`), cùng `book.py:341-345`.
  - `pipeline.py:427` (`_QuietProgress()`).
- **Suggested fix:** Ghi rõ một bộ cộng chi phí theo phạm vi lần chạy:
  - `_translate` đăng ký ba `LLM` vào `progress`.
  - Khi `_translate` kết thúc, chốt tổng thành một số cố định thay vì gỡ đăng ký.
  - Lớp `book` phát sự kiện cuối bằng tổng đã chốt.
  - Thêm test cho dịch thêm và dựng lại theo trang.

## Finding 4: "Thời gian còn lại tính từ phần trăm" và "3 bước suy ra từ `stage`" sai với chuỗi sự kiện thật
- **Severity:** High
- **Location:** Phase 5, "Yêu cầu" 4; Phase 3, "Test" (`queue.ts`: 3 bước suy ra từ `stage`)
- **Flaw:** `percent` là phần trăm của giai đoạn hiện tại, không phải của cả job. Mỗi sự kiện `stage` đặt lại về 0. Giai đoạn `translate` lên 100% rồi vẫn còn bước "Dựng bản đồ đoạn" (chạy lại BabelDOC) và bước dựng lại trang mục lục, cả hai đều giữ 100%. Bước rút thuật ngữ bị bỏ qua khi dùng lại được bảng cũ hoặc khi dịch thêm; bước OCR chỉ phát khi PDF là bản scan. Còn job dựng lại không có bước 1 và bước 2.
- **Failure scenario:**
  - Với bài BERT mẫu (`glossary_s` 72,4 s, `translate_s` 232,5 s), ở 50% bước rút thuật ngữ, khoảng 36 s sau khi bắt đầu, app báo "còn khoảng 36 giây", trong khi thực tế còn hơn 4 phút.
  - Khi `translate` ở 100% và đang dựng bản đồ đoạn, app báo còn 0 giây suốt vài phút.
  - Job dựng lại hiện "Bước 3/3" ngay từ đầu, hai bước trước không rõ là "bỏ qua" hay "xong".
  - Hợp đồng tự mâu thuẫn: brainstorm ghi "Thời gian còn lại dựa trên tốc độ các lần trước", còn phase 5 ghi "tính từ phần trăm và thời gian đã chạy".
- **Evidence:**
  - `app/src/state/queue.ts:149-150` (`case "stage": return { ...j, stage: e.stage, percent: 0, ... }`).
  - `src/pdf_translate/pipeline.py:526` (`progress.progress("translate", 100.0, message="Dựng bản đồ đoạn")`).
  - `pipeline.py:360-364` (chỉ phát `stage("glossary")` khi không dùng lại bảng và không phải dịch thêm).
  - `pipeline.py:585` và `:602` (OCR chỉ trong nhánh trang ảnh hoặc scan).
  - `samples/cost-runs/final-bert/result.json` `timing` = `{glossary_s: 72.4, translate_s: 232.5}`.
- **Suggested fix:**
  - Tính thời gian còn lại theo từng bước: thời gian của bước hiện tại, cộng thời gian ước tính của các bước sau lấy từ `timing` của các lần trước cùng model.
  - Ẩn số này trong lúc dựng bản đồ đoạn.
  - Ghi trong plan bảng ánh xạ bước theo loại job (dịch, dịch thêm, dựng lại) và test với chuỗi sự kiện thật lấy từ `--progress-json`.

## Finding 5: Plan dựng bộ ước tính thứ hai và bỏ quên `translate/estimate.ts`, là bộ ước tính đang chạy và đang dùng hằng số
- **Severity:** High
- **Location:** Phase 3, "Yêu cầu" 6 (`run-stats.ts` ước tính theo trang); Phase 10, mục "File" ("gộp `run-cost.ts` với `state/run-stats.ts` nếu trùng việc") và "Yêu cầu" 1 ("không dùng hằng số"); Validation Log ("không còn hằng số ước tính trong yêu cầu nào")
- **Flaw:** Hộp thoại Dịch hiện tại ước tính bằng `translate/estimate.ts`:
  - Tính theo số chữ đếm bằng pdf.js.
  - Học từ `segments` của chính cuốn sách, cùng model.
  - Đổi trang ảnh thành số chữ của một trang trung bình.
  - Khi chưa có lịch sử thì dùng hằng số của lần dịch BERT (`DEFAULT_USD = 0.2734`).

  Plan không nhắc file này lần nào. Nó tạo một hàm ước tính mới theo trang ở `run-stats.ts`, chỉ định gộp `run-cost.ts` (file định dạng số liệu, không phải bộ ước tính), và tuyên bố đã hết hằng số dù code vẫn còn.
- **Failure scenario:**
  - Phase 10 viết hộp thoại mới bằng `run-stats.ts`. `estimate.ts` thành code chết nhưng vẫn qua `npm test` nhờ test riêng, và vẫn còn hằng số mà phase 13 không grep tới.
  - Ngược lại, nếu giữ `estimate.ts` cho phần chọn chương, hai ô "chi phí ước tính" (hộp Dịch và chân hộp Dựng lại) ra hai số khác nhau cho cùng một việc.
  - Ước tính theo trang (phase 3) kém hơn ước tính theo chữ hiện có đối với tài liệu mật độ chữ không đều, ví dụ slide hay bản scan.
- **Evidence:**
  - `app/src/translate/estimate.ts:10-17` (`DEFAULT_CHARS`, `DEFAULT_USD`, `DEFAULT_SECONDS`), `:62-67` (rơi về hằng số khi không có phần cùng model).
  - `app/src/ui/TranslateOptions.tsx:20` và `:140` (đang dùng `estimate`).
  - Plan phase 10: "gộp `run-cost.ts` với `state/run-stats.ts` nếu trùng việc".
- **Suggested fix:**
  - Ghi rõ trong phase 3 và phase 10 rằng `estimate.ts` là bộ ước tính duy nhất.
  - Mở rộng nó để học thêm từ các bài khác cùng model (dữ liệu của Finding 1), giữ đơn vị chữ, và xóa `DEFAULT_*` để trả `null` theo đúng hợp đồng.
  - Thêm `grep -n "DEFAULT_USD" app/src` vào danh sách kiểm của phase 13.

## Finding 6: `review.jsonl` chỉ ghi thêm qua mọi lần chạy, nên danh sách "Các chỗ lượt soát đã sửa" lẫn dữ liệu của bản dịch cũ
- **Severity:** High
- **Location:** Phase 2, "Yêu cầu" 3 và mục "Rủi ro" (`reason: "reference kept verbatim"`); Phase 7, "Yêu cầu" 5 ("Cần kiểm tra"); Phase 9, "Yêu cầu" 3
- **Flaw:** Lõi mở `review.jsonl` ở chế độ `"a"` ngay trong `out_dir` và không bao giờ cắt bớt. Dịch thêm còn nối file cũ với file mới. Các dòng không có mã lần chạy, nên nối bằng `source_key` sẽ khớp cả dòng của những lần dịch trước, kể cả lần dùng model khác hoặc lần "Dịch lại từ đầu". Thêm nữa, đường soát một đoạn (`review_single`) ghi dòng `changed` mà không có `reason`, kể cả khi lý do là giữ nguyên văn tài liệu tham khảo. Luật "hiện lý do thay vì coi là bản soát" của phase 9 vì vậy chỉ đúng cho đường soát theo lô.
- **Failure scenario:**
  - Anh dịch bài, rồi bật "Dịch lại từ đầu" với model khác. Hộp thoại phase 9 hiện cả chỗ sửa của lần 1 lẫn lần 2 cho cùng đoạn. Bản "sau khi soát" của lần 1 không còn trong PDF, và số mục lớn hơn `proxy_stats.changed` (vốn chỉ của lần chạy cuối) mà tab Bản dịch hiện ngay cạnh.
  - Một dòng tài liệu tham khảo đi qua đường soát một đoạn hiện như "lượt soát đổi bản dịch tiếng Việt thành tiếng Anh".
  - Ba thư mục mẫu dùng cho test phase 3 có `review.jsonl` kiểu cũ, chưa có `source_key`.
- **Evidence:**
  - `src/pdf_translate/review.py:231` (`open(self.log_path, "a", ...)`).
  - `src/pdf_translate/pipeline.py:647` (`log_path=out_dir / "review.jsonl"`, không xóa trước).
  - `src/pdf_translate/book.py:265-268` (nối `old_review` với `fresh`).
  - `review.py:280-281` (`review_single` trả `"changed"` khi giữ nguyên văn tài liệu tham khảo) và `:303-304` (ghi `{"status": "changed", "draft", "final"}` không có `reason`).
- **Suggested fix:** Trong phase 2:
  - Ghi `run_id` (hoặc `finished_at` của lần chạy) vào mỗi dòng, và ghi `run_id` cùng giá trị đó vào `result.json`. App chỉ lấy các dòng của lần chạy hiện tại (với sách: các lần thuộc `segments`).
  - Hoặc xóa `review.jsonl` khi bắt đầu một lần dịch thường.
  - Cho đường soát một đoạn ghi `reason: "reference kept verbatim"` giống đường soát theo lô.

## Finding 7: Bài mẫu dùng để nghiệm thu không đạt định dạng mà chính plan bắt buộc, và nằm trong `.gitignore`
- **Severity:** High
- **Location:** Phase 6, mục "Nghiệm thu" (`samples/cost-runs/final-bert`); Phase 3, "Yêu cầu" 4 và "Test" (Rust dùng `samples/cost-runs/`)
- **Flaw:** `samples/cost-runs/final-bert` không có `paragraphs.json` và `translations.json`. Theo yêu cầu 4 của phase 3, thiếu `paragraphs.json` thì bài có trạng thái `needs_retranslate`. Phase 6 lại dùng đúng bài này để kiểm liên kết đoạn và đoạn bị từ chối "rồi dựng lại". Ngoài ra `samples/` bị gitignore, nên test Rust đọc "ba thư mục mẫu từ `samples/cost-runs/`" chỉ chạy được trên máy anh.
- **Failure scenario:**
  - Mở `final-bert` sau phase 3: Thư viện hiện "Cần dịch lại". Không có bản đồ đoạn nên không có liên kết đoạn và không sửa được đoạn.
  - Dựng lại thì lõi dừng với lỗi "chưa có bộ nhớ dịch (translations.json)…".
  - Nghiệm thu phase 6 vì vậy không làm được như đã viết. Còn `cargo test` trên bản clone sạch (hoặc của reviewer độc lập ở phase 13 mục 8) hỏng vì thiếu fixture.
- **Evidence:**
  - Liệt kê `samples/cost-runs/final-bert/`: chỉ có `bert.glossary.csv`, `bert.glossary.report.json`, `bert.vi.dual.pdf`, `bert.vi.mono.pdf`, `result.json`, `review.jsonl`, `run.log`.
  - `src/pdf_translate/pipeline.py:224-226` (`raise RuntimeError("chưa có bộ nhớ dịch (translations.json)…")`).
  - `.gitignore:4` (`samples/`).
- **Suggested fix:**
  - Phase 6 nghiệm thu bằng một bài dịch mới sau phase 2 (đủ `paragraphs.json`, `translations.json`, `review.jsonl` có `source_key`).
  - Test Rust dùng fixture nhỏ tạo trong `scratch()` hoặc chép vào `app/src-tauri/tests/fixtures/`, không đọc từ `samples/`.

## Finding 8: Closure Hoàn tác sống lâu hơn store của tài liệu nó trỏ tới, nên bấm Hoàn tác có thể không làm gì
- **Severity:** High
- **Location:** Phase 3, "Yêu cầu" 7 (`toasts.ts`: "Hoàn tác gọi lại hàm đảo ngược mà nơi gọi truyền vào"); Phase 6, "Yêu cầu" 5 ("Bỏ chỗ sửa"); Phase 7, "Yêu cầu" 7; Phase 8, "Yêu cầu" 2
- **Flaw:** Toast sống suốt ứng dụng và còn xếp hàng (mỗi lúc chỉ hiện một). Hàm đảo ngược thì gọi vào `NotesStore` hoặc `OverridesStore` của một `outDir`. Store này bị `dispose()` ngay khi đổi tài liệu, và sau đó `apply` trả `false` mà không báo lỗi. Plan không nói toast Hoàn tác phải bị hủy hay bị khóa khi đổi tài liệu.
- **Failure scenario:**
  - Anh bấm "Bỏ highlight" rồi bấm "← Thư viện". Toast Hoàn tác vẫn hiện, hoặc tới lượt hiện vì đang chờ sau một toast khác. Anh bấm Hoàn tác: `NotesStore` đã bị dispose nên highlight mất hẳn mà không có thông báo nào.
  - Với "Bỏ chỗ sửa", nếu một job dựng lại bắt đầu trong khoảng toast còn hiện, lõi đọc `overrides.json` đã bỏ chỗ sửa. Hoàn tác đặt lại chỗ sửa nhưng PDF thì đã dựng không có nó, và nút trạng thái không phản ánh đúng.
- **Evidence:**
  - `app/src/state/controller.ts:242-250` (tạo `NotesStore`/`OverridesStore` theo `outDir`, cleanup gọi `s.dispose()`).
  - `app/src/state/sidecar-list.ts:119-120` (`if (this.disposed) return false;`).
  - `sidecar-list.ts:154-156` (`dispose()`).
- **Suggested fix:**
  - Gắn `outDir` vào mỗi toast có Hoàn tác và đóng các toast của tài liệu cũ khi `outDir` đổi.
  - Hoặc cho hàm đảo ngược trả `boolean`: nếu `false` thì hiện toast lỗi "Không hoàn tác được vì đã đóng tài liệu".
  - Khóa Hoàn tác "Bỏ chỗ sửa" khi job dựng lại của bài đó đã chạy.
  - Thêm test: dispose store rồi gọi Hoàn tác.

## Finding 9: Lên `notes.json` `version: 2` mà không có đường xử lý làm ghi chú của mọi bản dịch đang có bị khóa vĩnh viễn; kiểm version đang dùng chung cho ba loại file
- **Severity:** Medium
- **Location:** Phase 3, "Yêu cầu" 1 và 2; Phase 2, "Yêu cầu" 6
- **Flaw:** Có hai vấn đề:
  - Theo plan, gặp `version` khác thì "báo không đọc được và không ghi đè (cơ chế chung của `sidecar-list.ts`)". Nhưng cơ chế đó đặt trạng thái `broken` và từ chối mọi lần ghi sau. Giao diện mới không có nút nào để bỏ file cũ. Anh đã chấp nhận mất dữ liệu cũ, nhưng không chấp nhận việc không tạo được highlight mới.
  - Phía Rust, `SidecarJson::validate` kiểm cứng `version != 1` cho cả notes, chat và overrides. `Highlight` dùng `deny_unknown_fields`. Phía TS, `sidecar.ts` khai báo kiểu `version: 1` dạng hằng. Plan chỉ liệt kê "kiểu `NotesFile`".
- **Failure scenario:**
  - Mở một bản dịch đã có highlight sau phase 3: tab Ghi chú báo lỗi, bấm Highlight thì `apply` trả `false` kèm lỗi. Anh phải tự tìm và xóa `notes.json` bằng Finder.
  - Nếu người làm chỉ đổi `empty()` sang 2 mà quên `validate`, mọi lần lưu ghi chú đều hỏng. Nếu đổi `validate` chung sang 2, chat và overrides cũng hỏng theo, và lõi `edits.load_overrides` vẫn chờ version 1.
- **Evidence:**
  - `app/src-tauri/src/sidecar_files.rs:280-285` (`if self.version() != 1 { return Err(...) }` trong trait chung).
  - `sidecar_files.rs:205-206` (`#[serde(deny_unknown_fields)] pub struct Highlight`).
  - `app/src/translate/sidecar.ts:27,43,56,66-68` (kiểu và giá trị `version: 1`).
  - `app/src/state/notes.ts:110` (`save: ... { version: 1, highlights }`).
  - `app/src/state/sidecar-list.ts:28` và `:121-124` (`broken` thì không ghi).
- **Suggested fix:**
  - Thêm `const VERSION: u32` cho từng loại trong trait, kèm test chat và overrides vẫn ở version 1.
  - Riêng `notes.json` khác version: hiện toast có hành động "Bắt đầu ghi chú mới (đổi tên file cũ thành `notes.v1.json`)". Đây là xử lý lỗi, không phải code chuyển đổi.
  - Liệt kê `sidecar.ts` và `notes.ts:110` trong bảng File.

## Finding 10: `settings.theme` cần một bản settings thứ hai vì `ThemeProvider` nằm ngoài controller
- **Severity:** Medium
- **Location:** Phase 1, "Yêu cầu" 6 và bảng File (`theme-provider.tsx`, `settings.ts`); Phase 10, "Yêu cầu" 5 (Giao diện ghi `settings.theme`)
- **Flaw:** `ThemeProvider` bọc `<App/>` trong `main.tsx`. Settings thì sống trong reducer của `useController()` bên trong `App` và được nạp bất đồng bộ từ `plugin-store`. "ThemeProvider đọc `settings.theme`" chỉ làm được nếu `ThemeProvider` tự gọi `loadSettings()` lần nữa. Khi đó có hai bản state không đồng bộ, vì `saveSettings` của controller không báo cho bản kia. Thêm nữa, `settingsSchema ... satisfies z.ZodType<Settings>` đòi sửa kiểu `Settings` trong `state/store.ts`, file này không có trong bảng File.
- **Failure scenario:**
  - Anh chọn "Tối" trong Cài đặt (phase 10). Controller lưu vào `settings.json`, nhưng `ThemeProvider` đã đọc một lần lúc khởi động nên giao diện không đổi tới lần mở app sau.
  - Mỗi lần khởi động, khi máy đặt Sáng mà anh chọn Tối, app nháy nền trắng trong lúc store nạp. Test "đặt và bỏ class `dark` theo ba giá trị" của phase 1 vẫn qua, vì nó truyền giá trị trực tiếp.
- **Evidence:**
  - `app/src/main.tsx:9-11` (`<ThemeProvider><App /></ThemeProvider>`).
  - `app/src/components/theme-provider.tsx` (chỉ nghe `matchMedia`).
  - `app/src/state/controller.ts:138` (`loadSettings().then(... settings_loaded)`) và `:294-295` (`settings_changed` + `saveSettings`).
  - `app/src/state/settings.ts:17` (`satisfies z.ZodType<Settings>`, kiểu từ `./store`).
- **Suggested fix:**
  - Cho `ThemeProvider` nhận `theme` qua prop từ `App`, hoặc chuyển nó vào trong `App`, sau `settingsLoaded`. Controller vẫn là nguồn duy nhất.
  - Chống nháy bằng cách đọc nhanh giá trị đã lưu trong `localStorage`, chỉ làm bản sao để hiển thị, nguồn thật vẫn là store.
  - Thêm `state/store.ts` vào bảng File.

---

## Câu hỏi chưa giải quyết

- Phase 5, yêu cầu 6 ghi "Thử lại … lõi tự dùng bộ nhớ bản dịch nên chạy tiếp từ chỗ đã xong". Code cho thấy không phải vậy:
  - Lần chạy lỗi xóa bộ nhớ dở (`pipeline.py:208`).
  - Bộ nhớ chỉ được dùng khi phát lại hoặc khi có chỗ sửa (`pipeline.py:618-621`).
  - Việc chạy tiếp chỉ trông vào cache của BabelDOC. Cache này tắt khi bật "Dịch lại từ đầu" và trượt khi cổng proxy đổi (`pipeline.py:381`).

  Plan nên sửa câu này, và không hiện "tiền đã tốn so với ước tính" như thể chỉ trả phần còn lại.
- Phase 2, yêu cầu 5 lấy `title_vi` "từ bộ nhớ bản dịch" theo dòng chữ lớn nhất trang 1. Bộ nhớ khóa theo chữ nguồn đúng như BabelDOC gửi, có placeholder và thẻ `<style>` (`memory.py:3-4`). Một dòng đọc bằng PyMuPDF gần như không bao giờ ra cùng `source_key`. Nên lấy từ `paragraphs.json` (đoạn trang 1 có khung lớn nhất) hay chấp nhận `title_vi` hầu như luôn `null`?
- Phase 6, yêu cầu 6: mục lục tự tạo cần `getTextContent` của mọi trang. Với sách 634 trang, đó là số trang của fixture `optimization-toc.json`. Fixture này là cây outline đã giải sẵn, không có dữ liệu cỡ chữ, nên không test được nhánh "không có outline" như plan ghi.

Status: DONE_WITH_CONCERNS
Summary: Có 10 phát hiện, 2 Critical: thống kê coi `result.json` là sổ chi tiêu dù lõi ghi đè nó mỗi lần dựng lại hoặc dịch thêm; `last_page` bị `add_recent` xóa mỗi lần mở bài. Kiểm phạm vi FAILED ở 4 trên 7 state mới: theme, `last_page`, hàm đọc chi phí của `Progress`, closure Hoàn tác.
