# Báo cáo nghiệm thu: áp bản redesign trong `design/` vào app

Ngày 2026-11-24, nhánh `feat/redesign-app` (commit gần nhất `44281a1` cộng các thay đổi chưa commit của lượt nghiệm thu). Báo cáo đối chiếu bảy tiêu chí của [hợp đồng](../../reports/brainstorm-261123-1715-ap-design-moi-vao-app.md). Bảng kiểm từng dòng nằm ở [nghiem-thu-bang-kiem.md](./nghiem-thu-bang-kiem.md); bảng ca test cũ và ca thay thế ở [test-map.md](./test-map.md). Bản rà soát độc lập do một reviewer khác viết ở `code-review-final.md`.

## Tóm tắt

| # | Tiêu chí | Kết quả |
|---|---|---|
| 1 | Test qua, test logic không nới, ca của component cũ có ca thay | **Đạt** |
| 2 | Chụp app thật bằng Tauri ở 1400, 900, 760, 420 px, sáng và tối, đặt cạnh prototype | **Chờ**: chưa chụp |
| 3 | Mỗi dòng của hai bảng có test đơn vị và một lần thao tác trên app thật | **Một phần**: phần test đã kiểm, còn 27 dòng không có test; phần thao tác trên app thật đang chờ |
| 4 | Dịch thật một bài ngắn: ba bước, tiền tăng dần, khớp `cost_usd` | **Chờ anh duyệt chi phí**; hành vi đã chứng minh bằng stub |
| 5 | Xuất ghi chú 4 màu, mở bằng Preview thấy đúng màu | **Chờ**: chưa mở bằng Preview; màu RGB đã chứng minh bằng test |
| 6 | Không có file `.css` mới; `style={{…}}` chỉ cho giá trị tính lúc chạy | **Đạt** |
| 7 | Không còn `app/src/ui/`; không còn nhánh cho lõi cũ | **Đạt**, sau một chỗ sửa trong lượt nghiệm thu |

## 1. Test (đạt)

Chạy ngày 2026-11-24 trên cây làm việc hiện tại. Hai agent khác cũng đang sửa `app/src` trong lúc đó; lần chạy cuối ở dưới chạy sau mọi chỗ sửa của lượt này.

| Lệnh | Kết quả |
|---|---|
| `npm test` (trong `app/`) | 66 file, 717 ca, đều qua |
| `npm run build` (trong `app/`) | qua (`tsc` rồi `vite build`); chỉ còn cảnh báo chunk lớn hơn 500 kB, có chủ đích (ghi trong `app/README.md`) |
| `cargo test` (trong `app/src-tauri`) | 107 qua, 0 lỗi, 16 bỏ qua. 16 ca bỏ qua là test tích hợp `#[ignore]` cần lõi thật và stub |
| `npm audit` | 4 cảnh báo mức **moderate**, không có mức high. Cả bốn cùng một gốc: `minimatch` qua `ts-morph` của CLI `shadcn` (devDependency). Bản sửa là `npm audit fix --force`, nhưng lệnh đó cài `shadcn@1.0.0` (đổi lớn), nên chưa làm |
| Python: `tests/annotate-check.py`, `review-log-title-check.py`, `check-command-check.py`, `redact-check.py`, `glossary-trim-check.py`, `toc-page-check.py`, `runs-ledger-check.py` | đều ĐẠT. Máy không cài pytest nên lượt này chạy các script kiểm như những phase trước, thay cho `uv run pytest`. `runs-ledger-check.py` chạy pipeline thật qua stub LLM, mất 513 s |

Không chạy lại `progress-json-smoke.py`, `parmap-check.py`, `rebuild-check.py`, `append-check.py` vì chúng chạy BabelDOC nhiều lần và máy từng đầy đĩa vì file tạm của BabelDOC. Phase này không đổi lõi Python.

**Bản clone sạch.** Test của app không đọc `samples/`: `grep -rn "samples/" app/src` chỉ ra một chú thích trong `translate/estimate.ts` nói hệ số được đo ở đâu. Ngược lại, các script kiểm Python có chạy pipeline (`runs-ledger-check.py`, `redact-check.py`, `progress-json-smoke.py`, `rebuild-check.py`, `append-check.py`, `parmap-check.py`) cần `samples/bert/bert.pdf`, mà thư mục này không có trong git. Trên bản clone sạch chúng không chạy được. Đây là tình trạng có từ trước plan này.

**Test không nới, ca cũ có ca thay.** Lấy lại 11 file `app/src/ui/*.test.tsx` ở commit `14ca34a` (trước khi xóa `ui/`). Cả 131 ca `it(` đều có dòng trong `test-map.md`, và không dòng nào trống cột "Thay bằng". Mọi file test mới được nhắc trong cột đó đều tồn tại. Các tên ca có trích dẫn đều khớp một ca thật, trừ chỗ bảng cố ý viết tắt bằng "…" hoặc thêm ghi chú trong ngoặc. Các hành vi hợp đồng nêu tên đều có ca thay:

- Esc khi có thanh nổi: `shell/shortcuts.test.tsx`.
- Markdown lồng sâu: `reader/safe-markdown-depth.test.tsx`.
- Ô sửa có chip: `dialogs/token-editor.test.tsx` và `dialogs/edit-paragraph-dialog.test.tsx`.

Đúng một ca bị bỏ mà không có ca thay cùng nội dung: "đoạn của bản đồ cũ (không có source_key) không lưu được". Lý do: hợp đồng bỏ nhánh đó (mục 7). Lý do đã ghi trong `test-map.md`.

## 2. Ảnh chụp app thật (chờ)

Chưa chụp. Lượt này không mở app Tauri và không chụp `app/harness.html`, vì harness không thay được app thật cho tiêu chí này. Thư mục `reports/screens/` chưa có. Việc còn lại: chụp các màn (Thư viện, Trình đọc song song và song ngữ, Thống kê, Màn chào, từng hộp thoại và thẻ nổi) ở 1400, 900, 760, 420 px, sáng và tối; chụp prototype cùng cỡ (`python3 -m http.server 8765 --bind 127.0.0.1` trong `design/`); ghi các khác biệt còn lại. Có 24 dòng của bảng kiểm thuộc loại "chỉ giao diện tĩnh" và chỉ chứng minh được bằng bước này.

## 3. Bảng kiểm từng dòng (một phần)

Bảng [nghiem-thu-bang-kiem.md](./nghiem-thu-bang-kiem.md) có 319 dòng: 23 dòng bảng "Phần design có, app chưa có", 7 mục "Phần app có, design chưa vẽ" và 289 dòng của `coverage-prototype-to-plan.md` (mục 1 đến 11). 40 dòng gap của mục 12 trỏ lại các dòng trên. Tên ca test trong bảng đã được đối chiếu bằng grep.

| Loại | Số dòng |
|---|---|
| Có test đơn vị chứng minh | 266 |
| Chỉ giao diện tĩnh (cần ảnh chụp) | 24 |
| Không có test | 27 |
| Không làm theo quyết định (logo model; cảnh báo bố cục trong ảnh) | 2 |

27 dòng không có test: HĐ-B7, 23, 24, 31, 46, 61, 90, 99, 100, 106, 111, 120, 121, 136, 148, 156, 170, 216, 228, 252, 260, 263, 282, 284, 286, 296, 344. Phần lớn là nhãn, nút trên thanh tiêu đề (Song song/Song ngữ, Gốc/Dịch, Dịch/Dịch lại), toast phụ và điều kiện đồng bộ cuộn. Dòng 170 ("Xem thêm/Thu gọn" trong câu trả lời chat) là chỗ duy nhất mà plan chưa ghi quyết định bỏ, nên có thể đang thiếu chức năng. Cột "Thao tác trên app thật" đang chờ ở mọi dòng.

## 4. Dịch thật một bài ngắn (chờ anh duyệt chi phí)

Lượt này không dịch thật vì phải anh duyệt chi phí trước. Bằng chứng có được khi chạy qua stub LLM:

- `tests/runs-ledger-check.py` (vừa chạy, ĐẠT):
  - Mọi sự kiện `stage` và `progress` có `cost_usd`, không giảm. Sự kiện cuối trước `done` bằng `result.cost_usd`, ở cả dịch thường, dịch thêm và dựng lại.
  - `runs.jsonl` có đúng một dòng cho mỗi lần chạy, kể cả lần lỗi và lần hủy, và khớp tiền với `result.json`.
  - Hủy giữa chừng rồi chạy lại không gọi LLM lại cho phần đã xong.
- Phía app:
  - `library/job-view.test.ts` kiểm ba bước (OCR bỏ qua khi PDF có lớp chữ) và tiền đã tốn không giảm, bằng `result.cost_usd`.
  - `library/library-screen.test.tsx` chạy hàng đợi với chuỗi sự kiện thật: bước, còn lại, tiền so với ước tính, Thử lại giữ lựa chọn cũ.

Việc còn lại:

- Dịch một bài ngắn, `--pages 1`. Theo hệ số BERT (0,27 USD cho 62 710 chữ), mỗi trang khoảng 0,02 USD.
- Kiểm hàng đợi qua ba bước, tiền tăng dần và khớp `cost_usd` trong `result.json` và `runs.jsonl`.
- Hủy giữa chừng rồi Thử lại; tổng tiền hai lần phải xấp xỉ một lần chạy trọn.

## 5. Xuất ghi chú 4 màu, mở bằng Preview (chờ)

Chưa mở bằng Preview. Bằng chứng có được:

- `tests/annotate-check.py` (ĐẠT): màu của annotation là đúng RGB của token `hl-*` cho cả 4 màu; `notes.json` khác phiên bản 2 bị từ chối.
- `reader/sidebar/notes-tab.test.tsx`: nhóm "Xuất ghi chú" của giao diện.
- `sidecar_files.rs` (cargo test): chỉ nhận `notes.json` phiên bản 2.

Việc còn lại: xuất một bài có đủ 4 màu rồi mở bằng Preview.

## 6. CSS và `style={{…}}` (đạt)

- `find app/src -name "*.css"` chỉ ra `app/src/index.css` và `app/src/pdf/pdf-layer.css`.
- `grep -rn "style={{" app/src` ra 5 chỗ. Không chỗ nào là màu, cỡ chữ hay khoảng cách cố định:
  - `reader/floating/floating.tsx`: `maxHeight` của thẻ nổi, tính theo chỗ trống lúc mở.
  - `components/ui/toggle-group.tsx`: biến `--gap` theo prop `spacing`. File do shadcn sinh, giữ nguyên.
  - `components/ui/chart.tsx`: màu chú giải lấy từ `ChartConfig`. File do shadcn sinh.
  - `stats/model-compare.tsx`: bề rộng thanh tính từ số liệu, màu `var(--color-m{i})` theo thứ tự model.
  - `stats/cost-by-stage-chart.tsx`: màu ô chú giải lấy từ `ChartConfig` của biểu đồ.

## 7. Không còn `ui/` và nhánh lõi cũ (đạt)

| Lệnh | Kết quả |
|---|---|
| `ls app/src/ui` | không có thư mục |
| `grep -rnE 'lõi cũ\|phiên bản cũ\|legacy\|\?\? "ok"' app/src app/src-tauri/src` | còn 4 dòng, đều là khớp nhầm: hai chú thích "lõi cũng cắt…" (`reader/sidebar/chat-tab.tsx:26`, `reader/floating/explain-card.tsx:40`; regex khớp phần đầu của chữ "cũng"), và hai chỗ import đường dẫn `pdfjs-dist/legacy/build/pdf.mjs` (`pdf/fixtures/tiny-pdf.ts`, `pdf/reader-logic.test.ts`), là bản build của pdfjs dành cho Node, chỉ dùng trong test |
| `grep -rn "next-themes" app/package.json` | rỗng |
| `app/src-tauri/capabilities/default.json` | `opener:default` của `tauri-plugin-opener` 2.7.3 chỉ gồm `allow-open-url` (http, https, mailto, tel), `allow-reveal-item-in-dir`, `allow-default-urls`; không có `allow-open-path`. Phần `fs` chỉ đọc (`read-file`, `read-text-file`, `exists`, `stat`) trong `$HOME/**` và `/Volumes/**` |
| Rust `recents.rs` | `result.json` thiếu `status` hoặc `finished_at` không được coi là bản tốt (`recents.rs:102`, có test) |

**Đã sửa trong lượt nghiệm thu.** Lần grep đầu tìm ra một nhánh cho lõi cũ mà hợp đồng yêu cầu bỏ: đoạn thiếu `source_key`.

- `pdf/parmap.ts` trước đây đổi `source_key` thiếu thành `""`. Nay `parseParagraphMap` bỏ đoạn thiếu hoặc rỗng `source_key`. Lõi luôn ghi khóa này: `parmap.py:145,200` và `imagepage/__init__.py:108`.
- `dialogs/edit-paragraph-dialog.tsx` đã bỏ điều kiện `source_key` và câu "Bản dịch này làm từ phiên bản cũ…".
- Test:
  - `pdf/parmap.test.ts` thêm hai đoạn thiếu và rỗng `source_key`, cả hai phải bị bỏ.
  - `state/reading-state.test.ts`: fixture được thêm `source_key` cho đúng định dạng của lõi.
  - `dialogs/edit-paragraph-dialog.test.tsx`: bỏ ca nhánh cũ (ghi trong `test-map.md`).

## Tài liệu

- `README.md` gốc:
  - Đã sửa các đoạn còn tả giao diện cũ:
    - Thư viện là màn đầu, có lưới bìa, lọc, Đọc tiếp, ô tóm tắt, Thống kê, Màn chào.
    - Kéo thả hay chọn nhiều file chỉ thêm vào Thư viện, mọi lần dịch đi qua hộp Dịch.
    - Hàng đợi ba bước nằm trong Thư viện, thẻ lỗi có Thử lại.
    - Sửa bản dịch qua thanh nổi, nút trạng thái "Dựng lại · N" và xem trước.
    - Highlight 4 màu, phím H, N, E, các tab của thanh bên.
    - Phím tắt mới; Cài đặt áp khi bấm Lưu.
  - Phần hợp đồng của lõi (sự kiện có `cost_usd`, `result.json`, `runs.jsonl`, `review.jsonl`, lệnh `check`, `notes.json` phiên bản 2) đã đối chiếu với `events.py`, `runs.py`, `annotate.py` và khớp.
- `app/README.md`:
  - Bảng cấu trúc theo thư mục mới: `shell/`, `library/`, `reader/`, `dialogs/`, `stats/`, `onboarding/`, các lệnh Rust mới. Đường dẫn `ui/…` đã đổi sang chỗ mới.
  - Thêm mục Phím tắt, trỏ về `shell/shortcuts.ts`.
  - Sửa hai câu sai: "Bản lõi cũ không ghi `status` được coi là `ok`" và "`version` phải là 1".
  - Ghi đúng các quyền trong `capabilities/default.json`.

## Còn chờ anh

1. Duyệt chi phí để dịch thật một bài ngắn (tiêu chí 4), khoảng 0,02 USD mỗi trang theo hệ số BERT, rồi hủy giữa chừng và Thử lại.
2. Xuất ghi chú 4 màu và mở bằng Preview (tiêu chí 5).
3. Chụp app Tauri thật và đặt cạnh prototype (tiêu chí 2), kèm thao tác trên app thật cho các dòng của bảng kiểm (tiêu chí 3).
4. Quyết định với 27 dòng không có test, nhất là dòng 170 ("Xem thêm/Thu gọn" trong chat).
5. Cảnh báo moderate của `npm audit` (`minimatch` trong CLI `shadcn`): giữ như hiện tại hay nâng CLI.


## Bổ sung 2026-11-24: chạy thật

- Dịch thật trang 1 bài BERT (model mặc định): sự kiện `cost_usd` không giảm, 0 → 0,013266 USD, khớp `result.json` và dòng trong `runs.jsonl`; có `title`, `title_vi`, `run_ids`.
- Hủy giữa chừng trang 2 rồi chạy lại cùng thư mục: sổ ghi 1 dòng `cancelled` (0,004046 USD) và 1 dòng `ok` (0,012232 USD); tổng 0,016278 USD, so với một lần chạy trọn khoảng 0,013 USD, phần chênh là lượt thuật ngữ đã tốn trước khi hủy.
- Chưa làm: mở PDF xuất ghi chú 4 màu bằng Preview, chụp app Tauri; nút "Xem thêm/Thu gọn" của chat đã thêm (thu gọn còn 2 dòng, cần xem lại độ cao trong app thật).
- Đã dọn: file tạm onnxruntime (khoảng 75 GB) và cache build Rust; xóa 3 bản dịch cũ và mục thư viện tương ứng theo yêu cầu.
