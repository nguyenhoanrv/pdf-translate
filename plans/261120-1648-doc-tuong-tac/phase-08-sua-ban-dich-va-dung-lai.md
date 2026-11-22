---
phase: 8
title: "Sửa bản dịch và dựng lại"
status: completed
priority: P1
effort: "4d"
dependencies: [1, 3, 5]
---

# Phase 8: Sửa bản dịch và dựng lại

## Goal

Người dùng sửa tay chữ dịch của một đoạn, hoặc sửa một thuật ngữ trong bảng, rồi bấm "Dựng lại". PDF dịch được dựng lại trong tối đa 2 phút với BERT, và LLM chỉ được gọi cho các đoạn bị ảnh hưởng. Chỗ sửa của người dùng còn nguyên ở mọi lần chạy sau, kể cả khi bấm "Dịch lại" với model khác.

## Thiết kế (mặc định; phase 1 có thể đổi)

### Lõi sở hữu mọi file

App không tự ghi `translations.json` hay CSV thuật ngữ. App chỉ ghi các chỗ sửa của người dùng, qua `sidecar_files.rs`, vào hai file. Lõi đọc hai file này ở **mọi** lần chạy.

- `<out>/overrides.json`: `paragraph_id` → `{source_key, src_text, translation}`. `source_key` (theo quyết định ở phase 1) là khóa khớp với `input` mà proxy nhận. `src_text` chỉ dùng để kiểm lại cho chắc.
- `<out>/glossary-user.csv`: các thuật ngữ người dùng đã sửa. Lõi gộp file này đè lên bảng mà lượt 0 rút ra, ở mọi lần chạy, kể cả khi lượt 0 chạy lại vì `--ignore-cache` hoặc vì đổi model. Bảng do lượt 0 sinh ra (`<tên>.glossary.csv`) vẫn được lượt 0 tự ghi lại như cũ, nên không bao giờ đè mất chỗ người dùng sửa.

### Bộ nhớ dịch `<out>/translations.json`

- Do proxy sở hữu. Proxy ghi bản dịch cuối cùng của mỗi đoạn (sau soát và chốt chặn), khóa theo `source_key`.
- Ghi dưới khóa `ProxyState.lock`, theo kiểu nguyên tử (file tạm rồi đổi tên), sau mỗi request.
- Không phân biệt theo model hay bảng thuật ngữ. Chỉ có hai thứ xóa mục khỏi bộ nhớ: việc người dùng sửa thuật ngữ (xem dưới), và `--ignore-cache` khi người dùng chủ động dịch lại từ đầu.

### Một hàm tra cứu dùng chung

- `ProxyState.lookup(source_key)` tra lần lượt: ghi đè, rồi (chỉ ở chế độ `--rebuild`) bộ nhớ dịch, và nếu không thấy thì gọi LLM.
- Ba đường đều đi qua hàm này:
  - `handle` (BabelDOC và trang ảnh, `imagepage/translate.py:178`);
  - `tocpage/translate.py`, hiện đang gọi `state.llm.complete` thẳng ở dòng 63;
  - lô con: với request theo lô, proxy chỉ gửi cho LLM các id còn thiếu.
- Ghi đè được áp ở **mọi** lần chạy, không chỉ khi `--rebuild`.

### Dựng lại

- Chạy lại `translate` trên cùng PDF với cờ `--rebuild`. Trong pipeline, cờ này tự bật `--ignore-cache` cho BabelDOC (để mọi đoạn đi qua proxy) và dùng lại bảng thuật ngữ hiện có (không rút lại lượt 0), cộng thêm `glossary-user.csv`.
- Cache trang ảnh `imagepage-cache.json` đã bị bỏ qua khi `--ignore-cache` (`imagepage/translate.py:157`), nên không cần sửa `imagepage/`.
- Kết quả được ghi vào một thư mục tạm, rồi chỉ đổi chỗ với bản cũ khi chạy thành công. Dựng lại hỏng hoặc bị hủy thì bản cũ còn nguyên (mono, dual, `paragraphs.json`, `result.json`). Bổ sung cho cách `last-run.json` hiện có ở `pipeline.py:133-139`.
- `result.json` của lần dựng lại giữ khối `first_run` (gồm `glossary_report`, `glossary_usage`, `cost_usd` của lần dịch đầu), để thư viện và assist không mất thông tin.

### Sửa thuật ngữ

1. App ghi thuật ngữ đã sửa vào `glossary-user.csv`.
2. Lần dựng lại kế tiếp, lõi so file này với lần trước. Với mỗi thuật ngữ nguồn đã đổi, lõi xóa khỏi bộ nhớ dịch các mục có chữ nguồn chứa thuật ngữ đó (không phân biệt hoa thường).
3. Các đoạn bị xóa khỏi bộ nhớ được dịch lại với bảng mới.

### Bảo mật proxy

- Mỗi lần chạy sinh một token ngẫu nhiên, truyền cho pdf2zh_next làm `--openai-compatible-api-key`.
- Proxy từ chối mọi request không mang đúng token. Hiện khóa là chuỗi cố định "proxy" (`pipeline.py:211`) và không được kiểm.

### Highlight sau khi dựng lại

- Sau khi dựng lại thành công, app gọi bước bám lại của phase 5 cho các highlight bên dịch thuộc những đoạn có `dst_text` đã đổi.

### Dựng lại và hàng đợi

Bấm "Dựng lại" khi hàng đợi (phase 9) đang dịch file khác thì lần dựng lại được chen lên đầu hàng đợi. Nó chạy ngay sau khi file đang dịch xong, trước các file còn chờ. Đây là quyết định của người dùng ngày 2026-11-21. Trước khi có phase 9, mỗi lúc chỉ có một lần dịch, nên nút "Dựng lại" bị khóa khi đang dịch.

## Requirements

- **Sửa một đoạn:**
  - Bấm vào đoạn đang sáng ở bên dịch, chọn "Sửa", mở `EditParagraph`: chữ gốc chỉ đọc, ô sửa chữ dịch, nút Lưu, Hủy và "Khôi phục bản máy dịch" (xóa ghi đè của đoạn đó).
  - Đoạn đã sửa có một dấu nhỏ trên trang.
- **Sửa thuật ngữ:** tab Thuật ngữ cho sửa cột bản dịch ngay tại chỗ (hiện chỉ đọc).
- **Báo thay đổi:** thanh trên báo "Có N thay đổi chưa dựng lại" kèm nút "Dựng lại".
  - Dựng lại dùng thanh tiến độ hiện có.
  - Trong lúc dựng lại thì khóa việc sửa.
  - Xong thì mở lại PDF ở đúng trang đang đọc.
- **Đếm nguồn của đoạn:** `ProxyState.stats` thêm các bộ đếm `override`, `memory` và `llm_items`. Chúng tự vào `result.json` dưới `proxy_stats` (`pipeline.py:367`), kể cả khi tắt soát. Không dùng `review.jsonl` để đếm.
- **Chốt chặn:** chốt chặn (placeholder, số) vẫn áp lên bản sửa tay. Nếu người dùng xóa placeholder thì cảnh báo trước khi lưu, vì BabelDOC sẽ làm hỏng công thức. Bản sửa bị chốt chặn từ chối thì hiện lý do, không lặng lẽ bỏ qua.

## Files

- Create:
  - `src/pdf_translate/memory.py`
  - `tests/rebuild-check.py`: stub LLM, đếm request; một PDF có lớp chữ và một PDF có trang mục lục.
  - `app/src/ui/EditParagraph.tsx`
- Modify:
  - `src/pdf_translate/review.py`: `lookup`, lô con, ghi bộ nhớ, token, các bộ đếm.
  - `src/pdf_translate/tocpage/translate.py`: đi qua `lookup`.
  - `src/pdf_translate/pipeline.py`: `--rebuild`, gộp `glossary-user.csv`, thư mục tạm rồi đổi chỗ, khối `first_run`, token cho proxy.
  - `src/pdf_translate/glossary.py`: hàm gộp bảng người dùng.
  - `src/pdf_translate/cli.py`: cờ `--rebuild` và docstring usage.
  - `app/src-tauri/src/sidecar_files.rs`: `overrides.json`, `glossary-user.csv`.
  - `app/src-tauri/src/translate.rs`: `TranslateOptions.rebuild`.
  - `app/src-tauri/src/translate_integration_tests.rs`
  - `app/src/translate/client.ts`
  - `app/src/ui/Sidebar.tsx`: sửa thuật ngữ.
  - `app/src/pdf/glossary-csv.ts`: dựng CSV.
  - `app/src/state/controller.ts`: Dựng lại, bám lại highlight.
  - `app/src/state/store.ts`
  - `README.md`, `app/README.md`

## Steps

1. Viết `memory.py`: nạp, ghi nguyên tử dưới khóa, tra, xóa theo thuật ngữ. Viết test đơn vị.
2. Viết `ProxyState.lookup`, lô con, token và các bộ đếm. Chuyển `tocpage/translate.py` sang dùng `lookup`. Test lô con với stub.
3. Trong pipeline: `--rebuild`, gộp `glossary-user.csv`, thư mục tạm rồi đổi chỗ, khối `first_run`.
4. Viết `tests/rebuild-check.py`. Dùng BERT `--pages 1-3` và một mẫu có mục lục, dịch qua stub, rồi kiểm:
   - Sửa một đoạn (ghi khóa lấy từ `paragraphs.json`, đúng như app sẽ làm) rồi dựng lại: `proxy_stats.llm_items` bằng 0, và `pdftotext` cho thấy chữ đã sửa.
   - Sửa một hàng mục lục rồi dựng lại: hàng đó giữ chữ đã sửa, và vẫn bằng 0 lời gọi LLM.
   - Sửa một thuật ngữ rồi dựng lại: `llm_items` bằng đúng số đoạn chứa thuật ngữ.
   - Chạy "Dịch lại" thường với `--ignore-cache`: chỗ sửa đoạn và thuật ngữ vẫn còn.
   - Hủy giữa lúc dựng lại: bản cũ còn nguyên.
   - Một request gửi tới proxy không mang token bị từ chối.
5. Trong app: `EditParagraph`, sửa thuật ngữ, thanh "N thay đổi", nút Dựng lại, bám lại highlight.
6. Đo trên BERT đầy đủ với model thật: thời gian dựng lại sau khi sửa 1 đoạn, và `cost_usd` trong `result.json`.

## Verification

- `uv run python tests/rebuild-check.py`, `cd app && npm test`, `cargo test`, `uv run python tests/progress-json-smoke.py`, `uv run python tests/toc-page-check.py`.
- BERT: dựng lại sau khi sửa 1 đoạn mất tối đa 2 phút và chi phí 0 USD. Sửa 1 thuật ngữ thì `proxy_stats.llm_items` bằng số đoạn chứa thuật ngữ đó.
- Một highlight bên dịch trong đoạn đã sửa, sau khi dựng lại, nằm đúng chữ hoặc được đánh dấu "cần xem lại".

## Risk Assessment

- BabelDOC gửi chữ nguồn khác nhau giữa hai lần chạy (placeholder bị đánh số lại): bộ nhớ trượt và LLM bị gọi lại. Phase 1 đo việc này. Nếu xảy ra thì chuẩn hóa khóa (bỏ số trong placeholder) rồi kiểm lại.
- Dựng lại quá 2 phút vì layout model chạy lại: dừng và hỏi người dùng, theo handoff brief.

<!-- Updated: Red Team 2026-11-21 - lõi sở hữu file, glossary-user.csv và overrides áp ở mọi lần chạy, hàm lookup dùng chung cho cả mục lục, source_key, khóa và ghi nguyên tử, thư mục tạm rồi đổi chỗ, khối first_run, token proxy, đếm bằng proxy_stats, bỏ sửa imagepage, bám lại highlight, bỏ tab "Đã sửa" và giữ nút "Khôi phục bản máy dịch" -->
<!-- Updated: Validation 2026-11-21 - Dựng lại chen lên đầu hàng đợi -->
