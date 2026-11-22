# Phase 2 — Cài đặt và .app: báo cáo (2026-11-21)

Plan: `plans/261120-1648-doc-tuong-tac/`. Phạm vi đúng phase 2: không Keychain, không ô nhập key, không ô model soát riêng, không .dmg.

## Đã làm

- **`app/src-tauri/src/translate.rs`**
  - `scrub_core_env` xóa khỏi môi trường của lõi mọi biến `*_API_KEY`, `*_API_BASE`, `PDF_TRANSLATE_*`, `LITELLM_*`. Thêm `*_BASE_URL` và `UV_ENV_FILE`, vì hai biến này cũng đổi được nơi gửi request (`OPENAI_BASE_URL`; `uv run` tự nạp file env). Hàm để `pub`, phase 5 dùng lại cho `assist`.
  - Luôn truyền `--env-file`: file đã chọn, hoặc `/dev/null` khi chưa chọn.
  - `TranslateOptions.model` truyền qua `--model`, đã cắt khoảng trắng; để trống thì không truyền.
  - `validate_options` chạy ở đầu `start_translate`. Nó loại model sai cú pháp (có khoảng trắng, bắt đầu bằng `-`, dài quá 200 ký tự) và file env không còn tồn tại.
- **`core_locator.rs`**
  - Thứ tự chọn lõi: đường dẫn người dùng đặt, rồi `uv run` của repo, rồi bản cài trên PATH.
  - Lõi phải có `translate --help` chứa `--progress-json` và `assist --help` thoát 0.
  - `CoreInfo` thêm `command.source` (`custom|repo|installed`) và `skipped` (lõi bị loại kèm lý do). Cài đặt hiện cả hai.
- **`env_check.rs`** (file mới) với lệnh `check_env_file(envFile, model)`.
  - Đọc file theo đúng luật của `config.load_env_file` và `ensure_provider_key`: bỏ dòng `#`, coi `DIEN-KEY` là chưa điền, chấp nhận `export` và nháy bao ngoài, nhận key OpenRouter kiểu cũ, `PDF_TRANSLATE_API_BASE` thì không cần key.
  - Chỉ trả trạng thái, tên biến thiếu và tên model (file, soát, lượt 0). Không bao giờ trả giá trị key hay URL; có test kiểm JSON trả về.
  - Model có nhà cung cấp lạ được xếp vào `unverified`: chỉ cảnh báo, không chặn dịch.
- **TS**
  - `SettingsDialog.tsx` (mới), mở bằng Cmd+, hoặc nút "Cài đặt" trên Toolbar. Gồm: chọn file env, ô model, công tắc soát, dòng chỉ đọc cho REVIEW/GLOSSARY_MODEL và API_BASE (chỉ tên), thông báo thiếu key, lõi đang dùng và lõi đã bỏ qua.
  - `TranslateOptions.tsx` còn trang và bỏ cache, cộng một dòng tóm tắt và nút "Mở Cài đặt…". Nút "Bắt đầu dịch" bị khóa khi có lỗi chặn.
  - `settings.ts`: thêm `model`; lọc kiểu khi nạp `settings.json`; các hàm thuần `modelArg`, `modelError`, `settingsNotices`, `translateBlocker`, `modelSource`.
  - `store.ts`: `Settings.model`, `envCheck`, action `env_checked`.
  - `controller.ts`: kiểm lại file env khi file hoặc model đổi (bỏ kết quả cũ đến muộn), và kiểm lại ngay lúc bấm dịch. Truyền `model` cho lõi.
  - Cập nhật thêm `client.ts`, `shortcuts.ts`, `Toolbar.tsx`, `App.tsx`.
- **`app/scripts/install-local.sh`** (mới)
  - Chạy `npm run tauri build -- --bundles app`, xóa bản cũ, rồi `ditto` bundle vào `/Applications/PDF Translate.app`.
  - Từ chối nếu app đang mở. Có `--no-build` để chỉ chép bản đã build. Tôn trọng `CARGO_TARGET_DIR`.
- **README**: `README.md` và `app/README.md` thêm cách cài vào /Applications, mục Cài đặt, dòng lệnh app chạy, các biến bị xóa, và cách chạy test tích hợp.

Không sửa lõi Python. Phần che key của lõi đã có sẵn; test tích hợp xác nhận Rust không phá nó.

## Kết quả test (đều tự chạy)

| Lệnh | Kết quả |
|---|---|
| `cd app && npm test` | 5 file, 40/40 đạt. File mới `src/state/settings.test.ts` có 14 test. |
| `npx tsc --noEmit` | sạch. `npm run build` cũng chạy trong lúc `tauri build`, đạt. |
| `cargo test` (app/src-tauri) | 32 đạt, 5 ignored, 0 cảnh báo biên dịch |
| `cargo test translate_integration -- --ignored --nocapture --test-threads=1` | 5/5 đạt, 71 s |
| `uv run python tests/progress-json-smoke.py` | 45 ok, "smoke test đạt", exit 0 |
| `uv run python tests/toc-page-check.py` | 175 ok, exit 0 |
| `uv run python tests/redact-check.py` | 21 ok, exit 0 |
| `uv run python tests/assist-smoke.py` | 57 ok, exit 0 |
| `app/scripts/install-local.sh` | build release 59 s, bundle 5,44 MiB, đã cài `/Applications/PDF Translate.app` |

**Test Rust mới:**

- Unit `translate`:
  - mẫu tên biến bị xóa;
  - mọi biến khớp mẫu trong môi trường cha đều bị `env_remove`, PATH vẫn được đặt;
  - luôn có đúng một `--env-file` (`/dev/null` khi chưa chọn hoặc rỗng, đường dẫn có dấu và khoảng trắng giữ nguyên);
  - `--model` được cắt khoảng trắng, và bị bỏ khi rỗng hoặc sai cú pháp;
  - các cờ khác truyền đúng;
  - `validate_options` kiểm đúng;
  - payload từ webview không có `model` vẫn đọc được.
- Unit `core_locator`:
  - lõi giả thiếu `assist` bị bỏ qua, có lý do, và lõi kế tiếp được chọn;
  - khi chỉ có lõi thiếu `assist` thì báo lỗi;
  - chương trình không tồn tại bị loại mà không panic;
  - thứ tự custom → repo → installed, và khi không có repo thì chỉ còn bản cài;
  - `locate(None)` chọn lõi repo.
- Unit `env_check` (12 test): có key; thiếu key; kết quả không bao giờ chứa key; dòng chú thích; `DIEN-KEY` và giá trị rỗng; `export` và nháy; model rỗng thì lấy của file rồi mặc định; REVIEW/GLOSSARY_MODEL hiện ra và được kiểm; nhà cung cấp lạ; API base riêng không trả URL; key OpenRouter kiểu cũ; trạng thái file (chưa chọn, không tồn tại, là thư mục, không phải UTF-8, model sai).
- Tích hợp (lõi thật, stub LLM):
  - `only_the_chosen_env_file_and_model_decide_where_requests_go`.
    - Môi trường cha có `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `OPENAI_API_BASE`, `OPENAI_BASE_URL`, `PDF_TRANSLATE_API_BASE`, `PDF_TRANSLATE_MODEL`, `PDF_TRANSLATE_REVIEW_MODEL`, `LITELLM_MODE=DEV`. Cạnh PDF có một `.env` lạ trỏ tới cổng chết. Lõi chạy ở gốc repo, nơi có `.env` thật.
    - Kết quả: `result.json.model = openai/stub-chosen`, mọi request có `model=stub-chosen` và `Bearer` là key của file đã chọn, và có request của lượt soát.
  - `without_env_file_parent_keys_do_not_leak_into_the_core`: key trong môi trường cha không lọt vào lõi, nên lõi báo "thiếu key … OPENAI_API_KEY".
  - `wrong_key_does_not_leak_into_events_or_logs`: stub `--fail401`; key sai không có trong stdout (sự kiện), stderr hay `run.log`.
  - Hai test cũ (stream, hủy) giờ dùng file env thay vì `cmd.env` và `--api-base`, và kiểm thêm `result.model`.

## Chưa kiểm, hạn chế

- **Chưa kiểm GUI bằng tay.** Agent này không có công cụ computer-use. Thử dùng System Events để điều khiển cửa sổ thì AppleEvent hết giờ, có lẽ do đang chờ người dùng cấp quyền Accessibility.
  - Đã kiểm: `open -a "/Applications/PDF Translate.app"` mở được, tiến trình còn chạy sau 8 giây, rồi được đóng.
  - Chưa kiểm: bấm Dịch trong app, hiển thị của SettingsDialog, và phím Cmd+, trên máy thật.
  - Thay bằng: test tích hợp ở trên chạy đúng `build_command` mà app dùng, với file env, model và `.env` lạ, rồi kiểm `result.json` và các request. Thêm test TS cho logic Cài đặt và phím tắt.
  - Bước 6 của phase (dịch 2 trang BERT với model thật từ Finder) vẫn để người dùng làm.
  - Đã chuẩn bị `settings.json` và `recents.json` để test GUI. Bản gốc đã được trả lại nguyên vẹn (`settings.json` 2 khóa, `recents.json` 4 mục), và thư mục fixture đã xóa.
- **Cổng 9915** bị một stub của phiên khác giữ suốt 6,5 giờ (PID 21628, `--log` trỏ vào `/var/folders/...`). Tôi không dừng nó.
  - Test tích hợp giờ dùng cổng 9931–9934, và báo lỗi rõ khi cổng bận thay vì nói chuyện nhầm với stub lạ.
  - Lỗi cũ này từng làm test isolation hỏng một lần trước khi sửa.
- **`lib.rs`** được sửa thêm ngoài danh sách file của phase, chỉ để khai báo `mod env_check` và đăng ký lệnh. Lệnh Rust kiểm key được tách thành file mới `env_check.rs` thay vì nhét vào `translate.rs`.
- **Phần lõi trong Cài đặt** (đường dẫn lõi, lõi đang dùng) được chuyển từ "Nâng cao" của TranslateOptions sang Cài đặt, để báo rõ lõi nào được chọn ở một chỗ.
- Không có `cargo clippy` trên toolchain, nên chưa chạy clippy.
- App trong /Applications cần repo nằm nguyên chỗ, vì đường dẫn được biên dịch sẵn. README đã ghi rõ.
- Chưa đánh dấu trạng thái phase trong plan, theo hướng dẫn dùng `ak plan`. Việc này để người điều phối làm.

## Câu hỏi chưa giải

1. Có giữ việc xóa thêm `*_BASE_URL` và `UV_ENV_FILE` không? Hai biến này nằm ngoài danh sách của plan nhưng cùng mục đích.
2. Khi chưa chọn file env, nút dịch bị khóa. Trước đây, chạy từ mã nguồn thì app vẫn dịch được nhờ `.env` của repo. Giờ đây là hành vi có chủ ý theo Tiêu chí 5. Người dùng có đồng ý không?

Status: DONE_WITH_CONCERNS
Summary: Đã dọn môi trường con, luôn truyền `--env-file`, thêm `--model` và lệnh kiểm key, chọn lõi theo thứ tự repo trước và kiểm `assist`, làm Cài đặt (Cmd+,) và script cài vào /Applications. Mọi bộ test đều xanh, kể cả 5 test tích hợp mới và cũ.
Concerns/Blockers: Chưa kiểm GUI bằng tay vì không có computer-use; đã thay bằng test tự động tương đương. Có sửa thêm `lib.rs` để đăng ký lệnh.
