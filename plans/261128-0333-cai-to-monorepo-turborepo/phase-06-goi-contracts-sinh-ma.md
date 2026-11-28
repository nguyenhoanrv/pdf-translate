---
phase: 6
title: "Gói contracts và sinh mã"
status: in-progress
priority: P1
effort: "6d"
dependencies: [5]
---

# Phase 6: Gói contracts và sinh mã

## Goal

Hình dạng của 7 file trung gian và 5 hợp đồng thêm (xem cuối phase) chỉ được khai báo ở `packages/contracts/schema/`. Kiểu Python, Rust và TS được sinh từ đó, và CI chặn mã sinh lệch schema. Không file nào đổi định dạng, và không bên đọc nào trở nên chặt hơn hay lỏng hơn hiện nay.

## Hiện trạng (đã kiểm)

| File | Ai ghi | Python | Rust | TS |
|---|---|---|---|---|
| `result.json` | lõi | dict trong `pipeline.py`, `book.py`; đọc ở `assist.py:63,72` | đọc `serde_json::Value`, chỉ lấy vài khóa có kiểm tra: `status`, `run_ids` (`sidecar_files.rs:97,658`), `finished_at`, `paragraph_map_error`, tên bài (`recents.rs:73-108`), `input` (`export_notes.rs:66`) | interface `TranslateResult` (`client.ts:56`, khoảng 57 chỗ dùng) |
| `paragraphs.json` | lõi | `parmap.py` | chuyển nguyên `Value` cho TS (`sidecar_files.rs:558`) | `ParagraphMapFile` (`sidecar.ts:105`), parse ở `pdf/parmap.ts` |
| `overrides.json` | app | đọc từng mục, bỏ mục hỏng (`edits.py:26-45`) | struct `deny_unknown_fields` | interface (`sidecar.ts:54-66`) và zod sửa từng trường (`state/edits.ts:237-251`) |
| `notes.json` | app | đọc từng highlight, bỏ cái hỏng (`annotate.py:86-118`) | struct `deny_unknown_fields`, dùng cả ở `export_notes.rs:17,107` | interface và zod có `.catch`, khử trùng id, `clamp01`, `MAX_RECTS` (`state/notes.ts:31-85`) |
| `chat.json` | app | không | struct | interface và zod có `.catch` (`state/chat.ts:44-70`) |
| `runs.jsonl` | lõi | `runs.py` | `RunRecord` (`sidecar_files.rs:704`) | qua `DocRun` (`sidecar.ts:146`, mang thêm `pdf`) |
| `review.jsonl` | lõi | `review.py` | `ReviewEntry` (`sidecar_files.rs:622`) | `ReviewEntry` (`sidecar.ts:130`) |

## Quyết định thiết kế

<!-- Red Team: mã sinh chỉ mô tả hình dạng, giữ lớp cứu dữ liệu viết tay, Rust đọc file của lõi một cách khoan dung, typify draft-07, corpus tự dựng, sinh mã tất định, ghim phiên bản công cụ -->

- **Nguồn** là JSON Schema **draft-07**, vì typify hỗ trợ draft-07 tốt hơn 2020-12. Mỗi file có một schema; `.jsonl` là schema của một dòng.
  - Thứ tự `properties` theo thứ tự khóa mà bên ghi đang ghi ra.
  - Số nguyên dùng `type: integer` kèm `minimum` (để typify ra `u32`).
  - Hộp 4 số dùng `items` với `minItems == maxItems == 4` (ra `[f64; 4]`).
  - Với mỗi khóa của file do lõi ghi, ghi rõ nó **luôn có, có thể null** (ví dụ `pages`, `review_model`, `cost_usd`) hay **có thể vắng** (ví dụ `image_pages`, `override_rejected`, `glossary_terms_changed`). Lấy theo đầu ra hiện nay.
- **Mã sinh ra chỉ mô tả hình dạng.** Mỗi bên giữ cách xử lý dữ liệu hỏng như hiện nay, viết tay trên kiểu sinh ra:
  - **Rust:** chặt. `additionalProperties: false` cho file do app ghi thành `deny_unknown_fields`. Vẫn giữ trait `SidecarJson` (`VERSION`, `check_items`, `non_empty`). Đây là chốt chặn giữa webview và đĩa (`sidecar_files.rs:3-4`), nên thêm **corpus âm** (khóa lạ, `page` âm, hộp 3 số, màu lạ) mà `parse_json` phải từ chối.
  - **TS:** zod sinh ra chỉ dùng làm kiểu và kiểm hình dạng. Các hàm cứu dữ liệu `sanitizeNotes`, `sanitizeChat` và phần sửa của `edits.ts` **giữ viết tay**, đổi sang dùng kiểu sinh ra, và không bao giờ ném lỗi.
  - **Python:** đọc từng mục bằng model của **mục**, không đọc cả file bằng một model. Mục hỏng vẫn bị bỏ và có lý do như hiện nay (`override_rejected`). Model của file do lõi ghi có `extra='allow'`.
  - **Rust đọc file của lõi** (`result.json`, `paragraphs.json`) vẫn qua `Value` cộng lấy từng khóa như hiện nay, hoặc qua một kiểu sinh ra mà mọi trường là `Option`. Một bản dịch cũ có khóa khác hình dạng (ví dụ `toc` có thể là `{"error": …}`, `figures` có 3 dạng, `pipeline.py:536-574`) không được làm hỏng việc mở thư mục (`check_out_dir`).
  - Luật placeholder của `override_problem` giữ viết tay.
- **Nơi đặt mã sinh**, có header `generated — do not edit` và không có dấu thời gian:
  - Python: `packages/core/src/pdf_translate/contracts/` (pydantic v2, `datamodel-codegen --disable-timestamp`). `pydantic` đã có trong `uv.lock` (2.14.4).
  - Rust: `apps/desktop/src-tauri/src/contracts/` (`cargo typify`, map là `BTreeMap`).
  - TS: package `@pdf-translate/contracts` trong `packages/contracts/gen/ts/`.
- **Phiên bản công cụ được ghim**:
  - `datamodel-code-generator` trong nhóm dev của uv.
  - `cargo install --locked --version X cargo-typify` trong script sinh.
  - Công cụ TS trong devDependencies của `packages/contracts`.
  
  Formatter cũng ghim (ruff format cho Python, rustfmt theo toolchain đã ghim).
- **Ca kiểm dùng chung** `pending-changes-cases.json` và `override-guard-cases.json` dời vào `packages/contracts/fixtures/`. Những nơi dùng chúng:
  - `gen-override-guard-cases.py:4,6,96,98` (đường dẫn `generated_by` ghi trong file)
  - `edits.test.ts:6-7,48`
  - `edit-paragraph-dialog.test.tsx:5`
  - `rebuild-preview-dialog.test.tsx:5`
  - `edits.ts:6`
  - `test_rebuild.py` (từ `rebuild-check.py:13,376`)
  - `apps/desktop/README.md:98`
- **Corpus tự dựng, không lấy file thật của anh:**
  - Một script `packages/contracts/scripts/make-corpus` ghi file đúng định dạng hiện nay và các bản cũ (thiếu `segments`, `source_lang`, `run_ids`; `notes.json` v1), kèm ca có một mục hỏng.
  - File thật trong `samples/` chỉ dùng để đối chiếu **ở máy**, không commit.
  - `tools/check-no-personal-data.py` chạy cả trên `corpus/`.

## Files to Create / Modify

- Create: `packages/contracts/{package.json,schema/*.schema.json,scripts/gen,scripts/make-corpus,fixtures/,corpus/,corpus-invalid/}`
- Create: thư mục mã sinh ở ba nơi trên
- Modify, Rust:
  - `sidecar_files.rs`: xóa struct viết tay `Highlight`, `NotesFile`, `ChatEntry`, `ChatFile`, `OverrideItem`, `OverridesFile`, `ReviewEntry`, `RunRecord`, `PassUsage`. Giữ `SidecarJson` cho kiểu sinh ra, và sửa test của nó ở `:1099-1160`.
  - `export_notes.rs:17,107`.
- Modify, TS:
  - `sidecar.ts` và `client.ts`: bỏ interface trùng, re-export kiểu sinh ra **với đúng tên cũ**, vì `sidecar.ts` có 55 nơi import.
  - `state/{notes,chat,edits}.ts`: zod viết tay chỉ giữ phần cứu dữ liệu.
- Modify, Python: `runs.py`, `review.py`, `parmap.py`, `edits.py`, `annotate.py`. `result.json` của `pipeline.py` và `book.py` chuyển ở phase 7.
- Modify, CI và workspace:
  - `turbo.json`: task `gen` của `@pdf-translate/contracts`.
  - `ci.yml`: job `desktop` chạy `npm run gen -- --check --workspace @pdf-translate/contracts`, tức là sinh vào thư mục tạm rồi so với file đã commit.

## Tasks & Steps

1. **Chọn công cụ TS (tối đa nửa ngày).**
   - Viết schema `notes.json` trước, rồi sinh thử ba bên.
   - TS có ba ứng viên: `json-schema-to-zod`, `quicktype --lang typescript-zod`, và `json-schema-to-typescript` cộng zod viết tay. Tra tình trạng bảo trì qua Context7 hoặc npm lúc làm.
   - Tiêu chí:
     - Mã sinh biên dịch được.
     - Kiểu Rust ra đúng `u32` và `[f64; 4]`.
     - Corpus đúng đọc được, corpus âm bị Rust từ chối.
     - Chạy sinh hai lần cho cùng byte.
   - Ghi lựa chọn và lý do vào `reports/`.
2. Viết `make-corpus`, dựng corpus và corpus âm, rồi so ở máy với file thật trong `samples/` (không commit file thật).
3. Viết 6 schema còn lại. Test của `packages/contracts`:
   - Mọi file của `corpus/` qua schema, mọi file của `corpus-invalid/` trượt.
   - Mọi ca của `fixtures/` vẫn qua.
4. Viết `scripts/gen`: sinh cả ba bên trong một lệnh, có cờ `--check`.
5. Thay kiểu viết tay ở Rust và TS, giữ lớp kiểm và lớp cứu dữ liệu viết tay. Chạy `cargo test` và `vitest` sau mỗi file. Thêm test hồi quy: một highlight có `text` sai kiểu vẫn được sửa thành `""`, các highlight khác giữ nguyên.
6. Thay ở Python cho `runs.py`, `review.py`, `parmap.py`, `edits.py`, `annotate.py`.
   - Ghi qua một hàm duy nhất (`contracts.dump(model)`) giữ đúng khóa, thứ tự khóa, int và float, và chỗ null hay vắng như cũ.
   - Thêm test hồi quy: một override hỏng thì các override khác vẫn được áp và mục hỏng có trong `override_rejected`.
7. Sửa các comment "Hợp đồng định dạng nằm ở README …" (`sidecar.ts:3`, `sidecar_files.rs:5`, `assist.ts:3`, `client.ts:2`) để trỏ về schema.

## Verification

- `npm run gen -- --check` trong `packages/contracts` thoát 0 ở máy và CI. Chạy `gen` hai lần cho cùng byte.
- `git grep -n "pub struct \(Highlight\|NotesFile\|ChatFile\|OverridesFile\|ReviewEntry\|RunRecord\)" apps/desktop/src-tauri/src/` không ra gì.
- Các test sau qua:
  - test corpus và corpus âm (Rust, TS);
  - test hồi quy "một mục hỏng" (Python, TS);
  - `tools/check-no-personal-data.py`;
  - `npx turbo run lint typecheck test`.
- Golden khớp.
- App mở các bản dịch cũ trong `samples/` (bản có trước khi có `segments`, `source_lang`) mà không báo lỗi. Highlight, ghi chú và chat đọc và ghi được, và thư viện vẫn xếp đúng trạng thái (mới, lỗi, cũ).

## Năm hợp đồng thêm (Validation Session 1)

<!-- Updated: Validation Session 1 - thêm 5 hợp đồng ngoài 7 file đã chốt -->

Anh chọn đưa cả 5 hợp đồng sau vào gói contracts, theo cùng các quyết định thiết kế ở trên (mã sinh chỉ mô tả hình dạng, giữ cách xử lý dữ liệu hỏng của mỗi bên):

| Hợp đồng | Ai ghi → ai đọc | Định nghĩa hiện tại | Ghi chú |
|---|---|---|---|
| `translations.json` | lõi (proxy) → lõi, Rust | `memory.py:95-108` (`version`, `model`, `items{src,out}`), `sidecar_files.rs:593` `parse_memory` | Python lọc từng mục hỏng (`memory.py:101`), phải giữ |
| `glossary-user.applied.json` | lõi → lõi, Rust | `edits.py` (`APPLIED_FILE`), `sidecar_files.rs:583` `parse_applied`, `RebuildBaseline` (`:574`) | |
| Luồng `--progress-json` (JSONL ra stdout) | lõi → Rust → TS | `events.py:8-11,120-129`, `TranslateEvent` (`client.ts:147-151`), `translate.rs` | Union theo `type` (`stage`, `progress`, `done`, `error`); `done.result` trỏ tới schema của `result.json` |
| Giao thức `assist` (JSONL hai chiều) | TS → Rust → lõi và ngược lại | `assist.py:4-10`, `assist.rs`, `translate/assist.ts` | Hai schema: tin nhắn stdin (`ask`, `cancel`) và stdout (`ready`, `delta`, `done`, `error`, `cancelled`), union theo `type` |
| `recents.json` | Rust → Rust, TS | `recents.rs:32-59` (`RecentEntry`, `RecentView`), `client.ts:114-131` | Rust giữ nguyên văn các mục không đọc được để ghi lại (`recents.rs:144-153`), phải giữ |

- Bước chọn công cụ (task 1) phải thử thêm một union có `type` làm khóa phân biệt (`oneOf` cộng `const`): typify ra `enum` có `#[serde(tag = "type")]`, zod ra `z.discriminatedUnion`, pydantic ra `Annotated[Union[...], Field(discriminator="type")]`. Công cụ không làm được thì ghi lại cách thay thế trước khi viết các schema còn lại.
- Thêm vào Files to Modify: `memory.py`, `events.py`, `assist.py`, `recents.rs`, `assist.rs`, `translate.rs`, `translate/assist.ts`, `client.ts` (`TranslateEvent`, `RecentEntry`, `RecentView`).
- `glossary-user.csv` vẫn ngoài phạm vi vì là CSV, không phải JSON.
- Golden ở phase 1 đã ghi luồng `--progress-json` đã chuẩn hóa, nên đổi luồng sự kiện sẽ bị golden bắt. Giao thức `assist` thì được kiểm bằng `test_assist_smoke.py`, cùng một test hồi quy mới: tin nhắn có khóa lạ không làm phiên assist sập.

## Tiến độ

### Bước A xong (2026-11-29): nền của gói contracts

Chi tiết, lựa chọn công cụ và bảng tên kiểu theo hợp đồng: [reports/contracts-tooling.md](reports/contracts-tooling.md).

- Công cụ đã ghim:
  - datamodel-code-generator 0.104.0 và ruff 0.17.5, ở nhóm uv `codegen`;
  - cargo-typify 0.10.2, cài vào `packages/contracts/.tools`, rustfmt của toolchain 1.100.0;
  - json-schema-to-typescript 16.0.0, cùng `z.fromJSONSchema` của zod 4.6.7.
- Union theo `type` ra `#[serde(tag = "type")]`, `Field(discriminator="type")` và union TS. zod ra `ZodXor`, test khớp với ajv giữ nó.
- `packages/contracts/schema/` có 13 schema draft-07 cho 12 hợp đồng (assist có hai: stdin, stdout). Mã sinh đã commit ở ba nơi; `gen -- --check` chạy ở job `desktop` của `ci.yml`.
- `scripts/make-corpus.py` dựng `corpus/` (34 file đúng, 11 file `readable/`) và `corpus-invalid/` (50 file).
- Test của gói: 336 test, gồm corpus qua ajv, zod khớp ajv, khóa và thứ tự khóa của mọi file golden, và fixtures.
- `pending-changes-cases.json` và `override-guard-cases.json` đã dời vào `packages/contracts/fixtures/`, mọi nơi dùng đã sửa.
- `mod contracts;` chưa gắn vào `lib.rs` (71 cảnh báo dead code khi chưa ai dùng): bước B gắn.
- **Cần anh quyết trước bước B:** typify xếp trường struct theo bảng chữ cái. Ghi `notes.json`, `chat.json`, `overrides.json` qua kiểu sinh ra sẽ đổi thứ tự khóa trong file (cùng giá trị JSON). Kiểu sinh ra cũng ghi `Option` rỗng thành vắng khóa thay vì `null` (`recents.json`). Xem mục "Những điều bước B, C, D cần biết" của báo cáo.
- `ci.yml` xanh ở [46181858312](https://github.com/nguyenhoanrv/pdf-translate/actions/runs/46181858312). Job `desktop` mất 6 phút 50 giây, trong đó bước `gen --check` 3 phút 12 giây vì cache còn trống. Job lõi dài nhất 7 phút 52 giây.
- Còn lại: bước B (Rust), C (TS), D (Python), bước 7 (comment trỏ về schema), các mục Verification ở trên.

### Bước C xong (2026-11-29): giao diện dùng kiểu sinh ra

- **Đã thay** (`translate/{sidecar,client,assist}.ts`): interface viết tay nay là re-export kiểu của `@pdf-translate/contracts` với đúng tên cũ (`Box`, `Highlight`, `HighlightColor`, `NotesFile`, `ChatEntry`, `ChatFile`, `OverrideItem`, `OverridesFile`, `ParagraphRecord`, `ParagraphMapFile`, `ReviewEntry`, `RunRecord`, `Stage`, `PassUsage`, `ProxyStats`, `Segment`, `TranslateResult`, `RecentStatus`, `RecentEntry`, `TranslateEvent`, `ChatMessage`, `Usage`, `RawAssistEvent`, `AssistEvent`, `Side`, `AssistMode`). Desktop có thêm phụ thuộc `"@pdf-translate/contracts": "*"`.
- **Hẹp lại ở chỗ re-export**, để không nơi dùng nào phải sửa: `TranslateResult` (`outputs`, `run_id`, `run_ids`, `title`, `title_vi` bắt buộc; `version`, `pages`, `model`, `review_model`, `elapsed_s` tùy chọn; `usage`, `timing`, `first_run` theo khóa đã biết), `RecentEntry` (`Required`, vì Rust gửi `null`), `RunRecord` (thêm `pdf`, `out_dir`; `model`, `review_model`, `cost_usd` bắt buộc), `PassUsage.cost_usd` và `cost_usd` của `stage`/`progress` bắt buộc, `ProxyStats` (`Required`), `version` là hằng của từng file app ghi. `ParagraphMapFile` bỏ `generator` vì `parseParagraphMap` không giữ nó.
- **Giữ viết tay, có lý do:** `sanitizeNotes`, `sanitizeChat`, `sanitizeOverrides`, `parseParagraphMap` (luật cứu dữ liệu: `.catch`, khử trùng id, `clamp01`, `MAX_RECTS`, `kind` lạ là body), `overrideProblem` (luật placeholder), `HIGHLIGHT_COLORS` (cần lúc chạy; test kiểm trùng `enum` của schema), `RunTiming`, `PassName`, `UserTerm` (CSV), `RebuildBaseline`, `RecentView`, `AskRequest` (IPC, không có schema). zod viết tay buộc bằng `satisfies Record<keyof Kiểu, z.ZodType>` phải có luật cho mỗi trường của kiểu sinh ra. Không dùng zod sinh ra lúc chạy: nó từ chối cả file thay vì sửa từng trường, và `fromJSONSchema` còn experimental.
- **Không đổi hành vi:** mã JS của bảy file (`translate/{sidecar,client,assist}.ts`, `state/{notes,chat,edits}.ts`, `pdf/parmap.ts`) biên dịch bằng rolldown (bỏ kiểu, không đổi tên) giống hệt bản trước từng byte. Snapshot của `sanitize-zod.test.ts` không đổi.
- **Test thêm** (`src/translate/contracts.test.ts`, 52 test): corpus đúng đọc rồi ghi lại cho cùng khóa, thứ tự khóa và giá trị (chat, overrides, notes rỗng: đúng từng byte của file; `notes/current.json` chỉ khác ở `0.0` của serde so với `0` của JSON.stringify); mỗi file `readable/` và `corpus-invalid/` của notes, chat, overrides, paragraphs được chốt kết quả hiện nay; highlight có `text` sai kiểu sửa thành `""`, các highlight khác giữ nguyên; override hỏng không làm mất override khác; khóa lạ ở luồng `--progress-json` và sự kiện assist không làm phiên sập (cùng trạng thái job, cùng chuỗi sự kiện), và `corpus-invalid/` của hai luồng này được chốt; kiểu của các khóa app dựa vào được kiểm bằng `expectTypeOf`.
- Đã kiểm ở máy: `tsc --noEmit`, `vitest` 75 file 820 test, `npm run build`, `gen -- --check`, test của gói 336/336. Ba `paragraphs.json` cũ trong `samples/` (không có `book_rev`) giữ đủ mọi đoạn qua `parseParagraphMap`; `samples/` không có notes, chat, overrides.

### Bước B xong (2026-11-29): Rust dùng kiểu sinh ra

- **Cách làm:** commit `939f0b6` thêm test khóa trên mã cũ (byte ghi, thứ tự khóa, nhận hay bỏ trên corpus và corpus-invalid); commit `08c7785` đổi kiểu, cùng các test đó vẫn xanh. `mod contracts;` đã gắn (`#[allow(dead_code, clippy::large_enum_variant)]` ở `lib.rs`, mã sinh không sửa tay, `gen -- --check` đạt).
- **Đã thay** (`sidecar_files.rs`, `export_notes.rs`, `assist.rs`): `Highlight`, `NotesFile`, `ChatEntry`, `ChatFile`, `OverrideItem`, `OverridesFile`, `Side`, `HighlightColor`, `Box4` (nay là newtype), `Role` (= `ChatRole`), `RecentStatus`; `parse_applied` đọc từng mục bằng `AppliedTerm` (chỉ thử object, vì serde cũng dựng struct từ mảng). `SidecarJson` giữ `VERSION`, `check_items`, `non_empty`, thêm `in_file_order`: typify xếp trường theo tên, nên file và trả lời IPC của `load_*` đi qua view mượn dữ liệu, giữ thứ tự khóa cũ. View destructure đủ trường của kiểu sinh ra, nên schema thêm trường thì không biên dịch được tới khi view có chỗ cho nó.
- **Giữ viết tay, có lý do** (mỗi cái có test đối chiếu với kiểu sinh ra trên mọi dòng hay mục của corpus và corpus-invalid):
  - `RunRecord`, `PassUsage`, `RunKind`, `RunStatus`: `source_lang` sinh ra là enum `en`/`ja` (bên đọc nay giữ mọi chuỗi), và `Option` sinh ra bị bỏ khỏi IPC thay vì `null` (`model`, `review_model`, `cost_usd`).
  - `ReviewEntry`, `ReviewStatus`: kiểu sinh ra kiểm `src_chars`, bên đọc nay bỏ qua khóa này, và sẽ gửi thêm `src_chars` cho giao diện.
  - `RecentEntry`, `RecentView` (theo quyết định): `null` trong `recents.json` và IPC.
  - `parse_memory`: `MemoryItem` sinh ra đòi `src`, bên đọc chỉ cần `out`. `check_result_ok`, `current_run_ids`, `result_state`, `load_map_file`: vẫn đọc `Value`, như phase định.
  - `CoreAsk` (dòng stdin của assist): giữ byte; test kiểm dòng đó đọc được bằng `AssistRequest` sinh ra, đúng từng trường. `--progress-json` và stdout của assist được chuyển nguyên văn, không parse theo schema (parse sẽ chặt hơn).
- **Test thêm** (`contract_corpus.rs` dùng chung cho test, 15 test mới: 119 thành 134): ghi lại corpus notes, chat, overrides đúng từng byte; byte cố định cho payload có khóa xáo trộn, Unicode, ngoặc kép; thứ tự khóa khớp `properties` của schema; trả lời IPC `load_*` cùng byte với file; corpus âm bị từ chối trước khi ghi (cả qua `from_value` như Tauri); `offset` dưới -1 chỉ bị `check_items` bắt; quyết định của mỗi bên đọc (paragraphs, result, runs, review, translations, applied, recents) chốt trên từng file; `recents.json` và `RecentView` giữ `null` (byte cố định); `--progress-json` chuyển nguyên văn cả corpus âm; dòng stdin của assist giữ byte.
- Đã kiểm ở máy: `cargo test` 134 đạt, `cargo clippy --all-targets` chỉ còn cảnh báo có sẵn (`translate.rs:233`), `cargo test --release` 133 đạt (một test chỉ chạy ở bản debug), `cargo test -- --ignored --test-threads=1` 16/16 đạt (9 phút), `gen -- --check` đạt.
- **Đề nghị sửa schema (chưa làm):** không có cái nào chặn. Nếu muốn bỏ hai ngoại lệ `RunRecord`/`ReviewEntry`, cần anh quyết: cho phép bên đọc Rust chặt hơn với `source_lang` lạ và `src_chars` sai kiểu, và đổi IPC của sổ lần chạy từ `null` sang vắng khóa (giao diện đã hẹp `RunRecord` để coi chúng là bắt buộc).

### Bước D xong (2026-11-29): lõi Python dùng kiểu sinh ra

- **Cách làm:** commit `6791839` thêm `pdf_translate/contracts_io.py` (viết tay, ngoài thư mục sinh): `dump(model, indent)`, `valid(kiểu, giá trị)`, `field_valid(model, trường, giá trị)`. Commit `7f394f9` thêm test. `pydantic>=2.14,<3` được khai là phụ thuộc trực tiếp của lõi (đã có trong `uv.lock` qua litellm; `uv export` cho build-core chỉ đổi một dòng chú thích).
- **Bên đọc, kiểm từng mục hay từng trường mình dùng bằng kiểu sinh ra:** `edits.load_overrides` và `ids_by_key` (`OverrideItem`, chỉ `source_key` và `translation`: `src_text` vắng vẫn được áp như trước), `memory.load` (`MemoryItem`), `annotate` (màu, trang của `Highlight`, hộp `Box4`), `assist` (từng khóa của `AskRequest`, message bằng `ChatMessage`). Lời báo và lý do (`mục sai dạng` trong `override_rejected`, lý do bỏ highlight, lỗi của assist) giữ nguyên. Một script đối chiếu chạy mọi bên đọc này trên cả `corpus/` và `corpus-invalid/` bằng mã trước và sau: kết quả giống hệt.
- **Ghi qua `contracts_io.dump`:** `translations.json` và `glossary-user.applied.json`, đúng từng byte (test trên corpus).
- **Giữ viết tay, có lý do** (test kiểm đầu ra của chúng bằng model sinh ra):
  - `runs.jsonl` và luồng `--progress-json`: `cost_usd` là số nguyên `0` khi chưa gọi LLM (có trong golden), model sẽ ghi `0.0`; `done.result` là `result.json` (phase 7).
  - `review.jsonl`: lệnh `proxy` ghi `run_id` null, schema đòi chuỗi ở dòng changed/rejected.
  - `paragraphs.json`: dịch thêm chuyển nguyên các đoạn của bản đồ cũ mà `read_map` không kiểm; ghi qua model thì bản đồ cũ có đoạn lạ (3 file của `corpus-invalid/paragraphs`, `readable/one-broken-record.json`) làm hỏng lần dịch thêm.
  - `edits.load_applied`: nhận giá trị không phải chuỗi (đổi bằng `str()`), `AppliedTerm` đòi chuỗi.
  - Kiểm cấp file (`version`, `items` là object, `read_map`) giữ như cũ.
  - Sự kiện stdout của `assist`: `cost_usd` do nhà cung cấp báo, có thể là số nguyên.
- **Test thêm:** `tests/test_contracts_io.py` (9 test, 124 lượt kiểm): dump giữ thứ tự, khóa vắng, null; mọi file `corpus/` qua model Python không mất giá trị; byte ghi lại của hai file trên; hình dạng đầu ra của các file dựng tay; override hỏng không chặn override khác và vào `override_rejected` với lý do cũ; highlight hỏng không chặn highlight khác; bộ nhớ dịch bỏ từng mục hỏng; `readable/` và `corpus-invalid/` của overrides, applied, translations, paragraphs, notes, assist-request được chốt như hiện nay. `test_assist.py`: tin nhắn có khóa lạ (ở dòng và ở message) vẫn được trả lời, phiên không sập (58 thành 59 lượt).
- Đã kiểm ở máy: `run-test-shards.py` 6/6 shard đạt, 1 930/1 930 lượt (mỗi file bằng hoặc hơn cột "Chạy riêng"), `golden.py compare` "17 cases match baseline-darwin", `gen -- --check`, `check-no-personal-data.py`, `ruff format --check` của hai file mới.
- **Đề nghị sửa schema:** không có.
