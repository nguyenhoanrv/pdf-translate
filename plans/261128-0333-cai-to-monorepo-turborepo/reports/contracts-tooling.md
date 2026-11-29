# Gói contracts: chọn công cụ sinh mã và nền cho các bước B, C, D

Ngày 2026-11-29, macOS arm64. Phase 6, bước A: schema, công cụ sinh mã, corpus, test, CI. Chưa đụng kiểu viết tay của bên nào (bước B: Rust, C: TS, D: Python).

## Kết luận

| Ngôn ngữ | Công cụ (ghim) | Formatter (ghim) | Thư mục ra |
|---|---|---|---|
| Python | `datamodel-code-generator==0.104.0`, pydantic v2 (`pydantic` 2.14.4 có sẵn trong `uv.lock`) | `ruff==0.17.5` (`ruff format`, chạy hai lượt, lượt hai `--check`) | `packages/core/src/pdf_translate/contracts/` |
| Rust | `cargo-typify 0.10.2` (`cargo install --locked --version 0.10.2 --root packages/contracts/.tools/cargo`), map là `BTreeMap`, thêm derive `PartialEq` | rustfmt 1.11.0 của toolchain `1.100.0` (cài `--profile minimal --component rustfmt`, truyền qua biến `RUSTFMT`) | `apps/desktop/src-tauri/src/contracts/` |
| TS | `json-schema-to-typescript@16.0.0` cho kiểu, `z.fromJSONSchema` của `zod` 4.6.7 cho bộ kiểm | prettier 3.10.1 bên trong json-schema-to-typescript (khóa trong `package-lock.json`) | `packages/contracts/gen/ts/` |

- Một lệnh: `npm run gen --workspace @pdf-translate/contracts`. Cờ `-- --check` sinh vào thư mục tạm, so bằng `diff -ruN` và thoát 1 kèm diff khi lệch.
- Sinh hai lần cho cùng byte: băm cả ba thư mục trước và sau lần thứ hai giống hệt. Không có dấu thời gian. Mỗi file mở đầu bằng `generated — do not edit`.
- Thời gian sinh khoảng 2 giây khi đã có cargo-typify. Cài cargo-typify lần đầu mất 68 giây ở máy dev.

## Bước 1: thử trên `notes.json` và một union có khóa `type`

| Tiêu chí | Python (datamodel-codegen) | Rust (typify) | TS |
|---|---|---|---|
| Biên dịch được | `import` đủ 13 module | `cargo check` của crate desktop đạt khi gắn tạm `mod contracts;` (chỉ có cảnh báo dead code, xem dưới) | `tsc --noEmit` của gói và của desktop (khi import thử) đạt |
| `u32` và `[f64; 4]` | `int` có `ge`, `le`; `list[StrictFloat]` dài đúng 4 | `u32` khi có `minimum: 0` và `maximum: 4294967295` (chỉ `minimum: 0` ra `u64`, `minimum: 1` ra `NonZeroU64`); `Box4(pub [f64; 4usize])` | `[number, number, number, number]` |
| Corpus đúng đọc được, corpus âm bị từ chối | Xem mục "Đọc thử corpus bằng kiểu sinh ra" | 94/95 file đúng kỳ vọng; chỉ `offset-below-minus-one` đọc được (kiểu là `i64`, `check_items` viết tay bắt) | zod khớp ajv trên mọi giá trị của corpus |
| Hai lần sinh cùng byte | Có | Có | Có |
| Union theo `type` | `RootModel[A \| B]` với `Field(discriminator="type")` | `enum` có `#[serde(tag = "type")]`, mỗi nhánh một biến thể struct | `type X = A \| B` với `type: "a"` ở từng interface; zod ra `ZodXor` (đúng một nhánh), không phải `z.discriminatedUnion` |

### Ba ứng viên TS

| Ứng viên | Kết quả |
|---|---|
| `json-schema-to-zod@2.8.1` (sửa lần cuối 2026-04-01) | Không theo `$ref` nội bộ (ra `z.any()`), `oneOf` thành `superRefine` thử từng nhánh, không xuất tên kiểu. Loại |
| `quicktype@26.0.0 --lang typescript-zod` | Xếp khóa theo bảng chữ cái, gộp các nhánh `oneOf` thành một object với mọi trường tùy chọn (mất union), số nguyên ra `z.number()`, hộp 4 số ra mảng thường. Loại |
| `json-schema-to-typescript@16.0.0` + zod | Kiểu đúng: union theo `type`, tuple 4 số, giữ thứ tự khóa, `oneOf` có `title` thành interface có tên. **Chọn** |

Phần zod không viết tay: `gen/ts/<schema>.ts` xuất kiểu, `<Title>JsonSchema` (schema đã gộp tham chiếu) và `<Title>Schema = z.fromJSONSchema(...) as z.ZodType<Title>`.
- Zod ghi `fromJSONSchema` là "experimental, not part of the stable API" (https://zod.dev/json-schema). Ép kiểu `as z.ZodType<Title>` được test chặn: test `generated zod validators agree with ajv` chạy mọi giá trị của corpus, corpus `readable/` và corpus âm qua cả zod lẫn ajv, và đòi hai bên cùng kết quả. Hiện 13/13 khớp.
- Với object mở, kết quả `parse` giữ khóa lạ, nhưng xếp khóa đã khai báo lên trước.
- **Cách thay thế nếu một bản zod sau đổi hành vi** (test trên sẽ đỏ): giữ kiểu của json-schema-to-typescript và thay `fromJSONSchema` bằng hàm kiểm do `ajv` sinh sẵn (`ajv/dist/standalone`, API ổn định). Hướng này thêm `ajv` vào runtime của app, nên chỉ dùng khi cần.

### Union: điều kiện để typify ra `#[serde(tag = "type")]`

- Các nhánh phải là object viết ngay trong `oneOf` (không phải `$ref`), mỗi nhánh có `type: {const}`.
- Không nhánh nào được ghi `"additionalProperties": true`. Có từ khóa này thì typify ra `#[serde(untagged)]`, với mỗi nhánh một enum một giá trị cho `type`. Vì vậy mọi object mở **không có** từ khóa `additionalProperties` (draft-07 vẫn coi là mở).
- Gốc của union có `"type": "object"` và `"discriminator": {"propertyName": "type"}`. typify bỏ qua từ khóa này; datamodel-codegen dùng nó để ra `Field(discriminator="type")`; ajv cần `discriminator: true` và kiểm mỗi nhánh có `const`.
- `review.jsonl` là `anyOf` hai nhánh khóa theo `status` (một nhánh có hai giá trị), nên ra `#[serde(untagged)]` (`ReviewLine::Entry`, `ReviewLine::Items`) và union không discriminator ở Python. Đúng ý: Rust chỉ đọc nhánh `ReviewEntry`.

## Quy ước schema (cũng ở `packages/contracts/README.md`)

- **Thứ tự `properties`** là thứ tự khóa bên ghi đang ghi. Test `golden-keys.test.mjs` kiểm điều này trên khóa thật của mọi file golden (197 file của `tools/golden/baseline-*`). Hai ngoại lệ:
  - `result.json`: thứ tự khóa phụ thuộc đường chạy. Trang ảnh ghi `proxy_stats` sau `image_unchanged`, còn trang chữ ghi trước `toc`. Dựng lại, dịch thêm và dựng lại không đổi chèn `book_rev`, `rebuild`, `rebuilt_pages`, `source_sha256`, `first_run` theo thứ tự khác nhau. Golden chỉ kiểm là khóa nào cũng đã khai báo.
  - `recents.json`: Rust ghi qua `serde_json::to_value` rồi `to_string_pretty`, nên khóa đã xếp theo bảng chữ cái.
- **`required`**:
  - Kiểu mà Rust hiện đọc vào struct (`Highlight`, `NotesFile`, `ChatEntry`, `ChatFile`, `OverrideItem`, `OverridesFile`, `RecentEntry`, `ReviewEntry`, `RunRecord`, `PassUsage`): đúng các trường không phải `Option` của struct đó. Như vậy kiểu sinh ra không chặt hơn, cũng không lỏng hơn hiện nay. Ví dụ: `model`, `review_model`, `cost_usd` của `runs.jsonl` luôn được ghi nhưng không bắt buộc. `run_id` của `review.jsonl` bắt buộc, dù dòng cũ không có.
  - Các kiểu còn lại (lõi đọc bằng dict, Rust đọc bằng `Value`, giao diện ép kiểu): các khóa đã luôn được ghi từ khi định dạng ra đời, tra bằng `git log -S`. Ví dụ: `layout_label` (từ 2026-11-24) không bắt buộc, `src_raw` (có từ đầu, 2026-11-22) bắt buộc. Riêng `result.json` tính từ khi có `status` (2026-11-20); file cũ hơn nằm ở `readable/`.
  - Mô tả của từng khóa ghi rõ "Always written (null when …)" hay "May be absent".
- **Object đóng** (`additionalProperties: false`) chỉ dùng cho file do app ghi, nơi Rust có `deny_unknown_fields`: notes, chat, overrides.
  - `recents.json` mở, vì `RecentEntry` không từ chối khóa lạ.
  - Map viết bằng `additionalProperties: {schema}` và ra `BTreeMap`/`dict`/`{[k: string]: T}`: `overrides.items`, `translations.items`, file `applied`, `usage` và `timing` của `runs.jsonl` (Rust đang là `BTreeMap`).
- **Dạng khó mô tả, mô tả trung thực thay vì ép:**
  - `toc` (`{pages, skipped, scanned}` hoặc `{error}`) và `figures` (`{found: 0, drawn: []}`, báo cáo đầy đủ, hoặc `{error}`; `pipeline.py:536-574`): mỗi cái là một object mà mọi khóa tùy chọn. Cách này đọc được cả các dạng, không phải `anyOf` (sinh mã gọn hơn, và không bên nào cần biết đang ở dạng nào).
  - `proxy_stats`: khóa đã biết, cộng map số nguyên cho bộ đếm chỉ xuất hiện khi dùng (`placeholder_retries`).
  - `usage` của `result.json` là map; `timing` của `result.json` là map số, còn của `runs.jsonl` là map số hoặc null.
  - `done.result` của luồng sự kiện trỏ tới `result.schema.json`, được `gen.mjs` gộp vào `definitions`, vì typify chỉ theo tham chiếu trong cùng một tài liệu.
  - Mô tả không đặt cạnh `$ref` (draft-07 bỏ qua; json-schema-to-typescript lại ra kiểu trùng `PassUsage1`). Ghi chú có thể vắng của các khóa đó nằm trong mô tả gốc của `result.json`.
- **Định nghĩa trùng tên giữa các schema** (`PassUsage`, `Box4`) phải cùng hình dạng (test kiểm, bỏ qua mô tả). Mỗi schema tự chứa, nên mỗi ngôn ngữ có một kiểu riêng cho từng module.

## Tên kiểu sinh ra theo hợp đồng

Mỗi module mang tên schema: Python `pdf_translate.contracts.<module>`, Rust `crate::contracts::<module>` (khi bước B gắn `mod contracts;`), TS `@pdf-translate/contracts/<schema>` hoặc namespace `<camelCase>` của `@pdf-translate/contracts`. Ở TS, mỗi module còn xuất `<Gốc>JsonSchema` và `<Gốc>Schema` (zod).

| Hợp đồng (schema → module) | Gốc | Kiểu khác (giống nhau ở ba bên nếu không ghi) | Tên viết tay hiện nay cần re-export |
|---|---|---|---|
| `notes.json` (`notes`) | `NotesFile` | `Highlight`, `Side`, `HighlightColor`, `Box4` | Rust `NotesFile`, `Highlight`, `Side`, `HighlightColor`, `Box4`; TS `NotesFile`, `Highlight`, `HighlightColor`, `Box` (= `Box4`) |
| `chat.json` (`chat`) | `ChatFile` | `ChatEntry`, `ChatRole` | Rust `ChatFile`, `ChatEntry`, `Role` (= `ChatRole`); TS `ChatFile`, `ChatEntry` |
| `overrides.json` (`overrides`) | `OverridesFile` | `OverrideItem` | giống tên |
| `recents.json` (`recents`) | `RecentsFile` (mảng) | `RecentEntry`, `RecentStatus` | Rust `RecentEntry`, `RecentStatus`; TS `RecentEntry`, `RecentStatus` (`RecentView` = `RecentEntry` + 2 cờ, chỉ là IPC, không có schema) |
| `result.json` (`result`) | `TranslateResult` | `PassUsage`, `Usage`, `Timing`, `ProxyStats`, `RejectedOverride`, `TocReport`, `FiguresReport`, `DrawnFigure`, `FailedFigure`, `LayoutWarning`, `PageText`, `Segment`, `FirstRun`, `Box4`. Rust thêm `TranslateResultStatus`, `TranslateResultSourceLang`, `TranslateResultImageMode`. Python thêm các RootModel phụ `ImagePage`, `Page`, `SkippedItem`, `ProxyStatsAdditionalProperty` | TS `TranslateResult`, `PassUsage`, `ProxyStats`, `Segment`, `RunTiming` (≈ `Timing`) |
| `paragraphs.json` (`paragraphs`) | `ParagraphMapFile` | `ParagraphRecord`, `Box4`; Rust thêm `ParagraphRecordKind` | TS `ParagraphMapFile`, `ParagraphRecord` |
| `runs.jsonl` (`runs`) | `RunRecord` (một dòng) | `PassUsage`; Rust thêm `RunRecordKind`, `RunRecordStatus`, `RunRecordSourceLang` | Rust `RunRecord`, `PassUsage`, `RunKind`, `RunStatus`; TS `RunRecord` (là `DocRun`: thêm `pdf`, `out_dir`) |
| `review.jsonl` (`review`) | `ReviewLine` (một dòng) | `ReviewEntry`, `ReviewItems`, `ReviewItemOutcome`; Rust thêm `ReviewEntryStatus`, `ReviewItemsStatus`, biến thể `ReviewLine::Entry`/`Items` | Rust `ReviewEntry`, `ReviewStatus` (= `ReviewEntryStatus`); TS `ReviewEntry` |
| `translations.json` (`translations`) | `TranslationMemoryFile` | `MemoryItem`; Rust thêm `TranslationMemoryFileSourceLang` | chưa có kiểu viết tay (Rust `parse_memory` đọc `Value`) |
| `glossary-user.applied.json` (`glossary_user_applied`, TS `glossary-user-applied`) | `AppliedGlossaryFile` (map) | `AppliedTerm` | chưa có (Rust `parse_applied` đọc `Value`; `UserTerm` là kiểu của CSV) |
| `--progress-json` (`progress_event`) | `TranslateEvent` | Python và TS: `StageEvent`, `ProgressEvent`, `DoneEvent`, `ErrorEvent`, `Stage`, cùng mọi kiểu của `result`. Rust: biến thể `TranslateEvent::Stage`, `Progress`, `Done { result }`, `Error` | TS `TranslateEvent`, `Stage` |
| assist stdin (`assist_request`) | `AssistRequest` | Python và TS: `AskRequest`, `CancelRequest`, `ChatMessage`. Rust: `AssistRequest::Ask`, `Cancel`, `ChatMessage`, `ChatMessageRole`, `AskRequestMode`, `AskRequestSide`, cùng `AskRequestId` và `CancelRequestId` (chuỗi 1-100 ký tự, kiểm qua `TryFrom`) | Rust `CoreAsk` (riêng tư); TS không có (`AskRequest` của TS là request camelCase từ webview, không phải dòng stdin) |
| assist stdout (`assist_event`) | `AssistEvent` | Python và TS: `ReadyEvent`, `DeltaEvent`, `DoneEvent`, `ErrorEvent`, `CancelledEvent`, `AssistUsage`. Rust: biến thể `AssistEvent::Ready`, `Delta`, `Done`, `Error`, `Cancelled`, cùng `AssistUsage` | TS `RawAssistEvent` (≈ `AssistEvent`), `Usage` (= `AssistUsage`) |

## Đọc thử corpus bằng kiểu sinh ra (bằng chứng cho bước B và D)

**Rust.** Chạy một crate tạm ngoài repo, nạp 13 file sinh ra qua `#[path]`, dùng `serde 1.0.229` và `serde_json 1.0.154` như app.
- Corpus đúng (34 file của 13 hợp đồng): đọc được hết.
- Corpus âm: 49/50 file bị từ chối. Chỉ `notes/offset-below-minus-one.json` đọc được, vì kiểu là `i64` và việc chặn `offset < -1` nằm ở `check_items` viết tay. Mọi file `readable/` đều có giá trị bị từ chối.
- Đọc rồi ghi lại cho cùng giá trị ở notes, chat, overrides. Khác ở các file mở hay có null, vì hai lẽ:
  - khóa lạ bị bỏ;
  - trường `Option` không bắt buộc ghi ra **vắng khóa** thay vì `null` (`skip_serializing_if`), ví dụ `"pages": null` và `"title": null` của `recents.json`, `"layout_label": null`.

**Python.** Model đọc theo `model_validate`, ghi lại bằng `model_dump(mode="json", exclude_unset=True)`.
- Corpus đúng: đọc được hết.
- Corpus âm: chỉ các file có khóa lạ còn đọc được, đúng ý vì `extra="allow"` (lõi chưa bao giờ từ chối khóa lạ).
- Sinh với `--strict-types str int float bool`: `"2"` không thành version 2, `2.0` không thành trang, `true` không thành số (lõi đang kiểm `isinstance` như vậy). Số nguyên vẫn qua trường `float`, nhưng khi ghi lại thì thành `3.0`.
- Giá trị ghi lại giống hệt. Thứ tự khóa thì không: model xếp theo thứ tự khai báo, khóa lạ ra cuối.

**Mẫu thật trong `samples/` (chỉ ở máy, không commit).**
- 26 file: 23 qua schema.
- 3 file còn lại là `review.jsonl` cũ (`cost-runs`, trước 2026-11-24) có dòng thiếu `source_key` và `run_id`. Rust bỏ các dòng đó (struct bắt buộc). Corpus có dạng này ở `review/readable/`.
- `recents.json` thật của app trên máy này qua schema.

## Những điều bước B, C, D cần biết

1. **typify xếp trường của struct theo bảng chữ cái** (`typify-impl` `structs.rs:70`, không có tùy chọn tắt). Nếu bước B ghi `notes.json`, `chat.json`, `overrides.json` qua kiểu sinh ra, thứ tự khóa trong file đổi, ví dụ `{"color":…,"created_at":…,"id":…}` thay cho `{"id":…,"paragraph_id":…}`. JSON vẫn cùng giá trị, mọi bên đọc theo tên khóa, nhưng byte của file khác. Đây là việc cần anh quyết theo điều kiện dừng ("đổi định dạng file"), **trước** khi bước B thay `save_json`. `recents.json` không bị ảnh hưởng, vì đã ghi khóa xếp sẵn. Không thấy công cụ draft-07 cho Rust nào giữ thứ tự: quicktype cũng xếp theo bảng chữ cái.
2. **Rust, null và vắng khóa:** typify không có kiểu "đọc được khi vắng, ghi ra null".
   - Khóa bắt buộc có thể null ra `deserialize_with = Option::deserialize`, tức là vắng khóa thì báo lỗi (chặt hơn hiện nay).
   - Khóa không bắt buộc ghi ra vắng khóa.
   - Vì vậy `RecentEntry` ghi qua kiểu sinh ra sẽ bỏ `"total_pages": null` khỏi `recents.json`, và IPC `RecentView` sẽ gửi `undefined` thay cho `null` (TS `client.ts` đang khai `number | null`). Nên giữ `RecentEntry` viết tay (nó không nằm trong danh sách struct phải xóa của phase), hoặc hỏi anh.
   - Ba struct `NotesFile`, `ChatFile`, `OverridesFile` không có trường nullable, nên không bị chuyện này.
3. **Rust, các luật ngoài hình dạng vẫn viết tay:** `page == 0`, `offset < -1`, id rỗng, `source_key` rỗng, `version` đúng của từng file (trait `SidecarJson`). Kiểu sinh ra đã có `PartialEq`, chưa có `Eq` (struct có `f64`). `Box4` là newtype (`.0` hoặc `Deref`), không còn là alias `[f64; 4]`.
4. **Rust đọc file của lõi:** `TranslateResult` sinh ra có các trường bắt buộc (`version`, `status`, `input`, `out_dir`, `pages`, `model`, `review_model`, `elapsed_s`, `finished_at`). Đọc thẳng bằng kiểu này thì `result.json` cũ thiếu `status` sẽ hỏng ở bước parse. Vì vậy `check_out_dir` và `result_state` nên tiếp tục đọc `Value`, như phase đã định.
5. **`mod contracts;` chưa được gắn.** Gắn tạm thì `cargo check` đạt, kể cả `--tests`, nhưng ra 71 cảnh báo dead code (module riêng tư chưa ai dùng). Nên dòng `mod` để bước B gắn khi dùng.
6. **TS, kiểu sinh ra trung thực hơn interface viết tay:** `TranslateResult` có `run_id?`, `run_ids?`, `outputs?`, `title?`, `title_vi?` (bản cũ không có), trong khi `client.ts` khai chúng bắt buộc. `RunRecord` của schema không có `pdf`/`out_dir` (đó là `DocRun`). Khi re-export tên cũ, bước C cần một lớp hẹp lại (ví dụ `TranslateResult & Required<Pick<…>>`), hoặc sửa các nơi dùng.
7. **TS, cách dùng:** `import type { notes } from "@pdf-translate/contracts"` rồi `notes.Highlight`, hoặc `import { NotesFileSchema, type Highlight } from "@pdf-translate/contracts/notes"`. Đã thử import từ desktop: `tsc` đạt. Desktop chưa khai phụ thuộc `@pdf-translate/contracts`: bước C thêm `"@pdf-translate/contracts": "*"`, rồi kiểm `npm ci --workspace @pdf-translate/desktop` của `build.yml` vẫn liên kết được gói. `zod` là peerDependency của gói.
8. **Python, ghi qua model:** `model_dump` đổi thứ tự khóa của `result.json` (mỗi đường chạy một thứ tự) và đẩy khóa lạ ra cuối. `contracts.dump(model)` của bước D phải giữ thứ tự của dict gốc, hoặc chỉ dùng model để kiểm. Với `runs.jsonl` và `paragraphs.json`, thứ tự khai báo trùng thứ tự đang ghi (golden đã kiểm).
9. **Test hồi quy assist** ("tin nhắn có khóa lạ không làm phiên sập"): dùng `corpus/assist-request/unknown-key.jsonl`.

## Lệch so với plan, có lý do

- datamodel-code-generator và ruff nằm ở **nhóm uv `codegen`** của `pyproject.toml` gốc, không ở `dev`. Lý do: `uv sync --frozen` của các job lõi chỉ cài nhóm mặc định. `uv export --package pdf-translate` không đổi (cùng md5 trước và sau); `uv.lock` chỉ thêm 173 dòng.
- ruff ghim **0.17.5**, không phải bản mới nhất 0.17.6. ruff đã có trong lock (qua `gradio` của pdf2zh_next, tức là thuộc lõi đóng gói); lấy 0.17.6 thì `uv lock` nâng luôn bản của lõi.
- Lệnh CI là `npm run gen --workspace @pdf-translate/contracts -- --check`. Dạng `npm run gen -- --check --workspace …` chuyển `--workspace` cho script, và npm tìm script `gen` ở gốc.
- `make-corpus` viết bằng Python (thư viện chuẩn), để corpus có đúng dạng số của bên ghi: `json.dumps` của lõi giữ `0.0`, còn `JSON.stringify` ghi thành `0`. Script ở `packages/contracts/scripts/make-corpus.py`; test của gói gọi `--check` qua `uv`.
- Test của gói dùng `node:test` và ajv 8.20.0 (đã có sẵn trong cây phụ thuộc của desktop, nên không thêm gói mới cho build). Test cần Node có type stripping (22.18 trở lên) vì import `gen/ts/*.ts`; test kiểm điều này và báo rõ khi thiếu.

## Bằng chứng

| Mục kiểm | Kết quả |
|---|---|
| `npm run gen` hai lần | Băm cả ba thư mục ra như nhau; `gen -- --check` thoát 0. Sửa một dòng của `gen/ts/chat.ts` hay của `contracts/chat.py` thì `--check` in diff và thoát 1 |
| `npx turbo run lint typecheck test --filter=@pdf-translate/contracts` | 2/2 task, `tsc` đạt, 336/336 test (schema, corpus, zod khớp ajv, golden keys, fixtures, make-corpus `--check`) |
| `cargo check` desktop | Đạt khi chưa gắn mod. Gắn tạm `mod contracts;` thì đạt, có 71 cảnh báo dead code; đã gỡ dòng gắn tạm |
| `tsc --noEmit` desktop | Đạt, kể cả khi thêm tạm một file import `@pdf-translate/contracts` |
| `uv run python -c "import pdf_translate.contracts"`, `ruff format --check` | Đạt; "14 files already formatted" |
| `uv run pytest -m "not slow and not samples and not macos"` | 81 đạt, 1 skip, 793/793 lượt kiểm; `test_rebuild.py::test_pending_cases` đọc fixture ở chỗ mới: 28/28 |
| vitest desktop | 74 file, 768/768. Ba file đọc fixture ở chỗ mới qua đường dẫn tương đối |
| `gen-override-guard-cases.py` | Ghi lại `packages/contracts/fixtures/override-guard-cases.json` giống từng byte; `generated_by` giữ đường dẫn script (script không dời) |
| `tools/check-no-personal-data.py` | Đã thêm schema, corpus, corpus âm, fixtures, `gen/ts` và mã sinh Python, Rust vào danh sách mặc định: "no personal data in 581 file(s)" |
| Cài của job lõi (`npm ci --workspace @pdf-translate/core --include-workspace-root`) | Vẫn 3 gói (turbo, binary của nền, liên kết lõi). `npm ci --workspace @pdf-translate/desktop` vẫn 479 gói như trước, không có json-schema-to-typescript |
| `npm ls --all --workspace @pdf-translate/desktop` | Giống hệt trước khi thêm gói; `package-lock.json` chỉ thêm 173 dòng |
| `ci.yml` | Xanh ở [46181858312](https://github.com/nguyenhoanrv/pdf-translate/actions/runs/46181858312) (`3353b83`). `desktop` 6 phút 50 giây: turbo 5/5 task, vitest 74 file, `cargo test` 119 đạt, contracts 336/336. Bước `gen -- --check` mất 3 phút 12 giây vì cache còn trống: cài cargo-typify và toolchain 1.100.0, rồi "generated code matches the schemas". `core (ledger)` 7 phút 52 giây, `core (edits)` 7 phút 15 giây, `core (rest)` 6 phút 49 giây, `core (rebuild)` 5 phút 17 giây, `core (golden)` 4 phút 13 giây ("no personal data in 582 file(s)"), `shards` 7 giây |

## Lỗi sản phẩm

Không thấy lỗi nào. Vài điểm khác nhau giữa các bên đọc, ghi lại để các bước sau đừng lỡ tay "sửa cho đều":
- Lõi (`edits.load_overrides`) và giao diện không kiểm `version` của `overrides.json`; Rust có kiểm.
- Giao diện không kiểm `version` của `notes.json`; Rust và `annotate` có kiểm.
- `ca` của `pending-changes-cases.json` không có `src_text` trong overrides. Không sao, vì đó là dữ liệu test và hai bên đọc bỏ qua khóa này.
