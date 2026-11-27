---
phase: 6
title: "App: nhận ngôn ngữ, đọc và trợ lý"
status: in-progress
priority: P1
effort: "2d"
dependencies: [2, 3]
---

# Phase 6: App: nhận ngôn ngữ, đọc và trợ lý

## Goal

Trong app, hộp thoại dịch hiện ngôn ngữ nguồn đoán được và cho đổi, ô bản gốc hiện "JA" và chữ Nhật đúng (kể cả PDF dùng CMap Adobe), ước tính dùng số đo thật của tiếng Nhật, và mọi tính năng đọc (tô sáng chéo, chọn chữ, Giải thích, chat, ghi chú, sửa và dựng lại, dịch thêm phần sách) chạy với nguồn Nhật.

## Files to Create / Modify

- Create: `app/src/pdf/pdfjs-assets.ts` (hằng số tùy chọn dùng chung cho `getDocument`)
- Create: `app/src/translate/source-lang.ts` (luật tỉ lệ kana bằng TypeScript, chạy cùng `app/src/translate/fixtures/source-lang-cases.json` của phase 2)
- Create: `app/src/pdf/fixtures/cjk-cmap.pdf` (PDF nhỏ tự dựng, font Nhật không nhúng, CMap `UniJIS-UCS2-H`) và script dựng nó trong `app/scripts/`
- Modify: `app/vite.config.ts`, `app/package.json` (`vite-plugin-static-copy` 4.1.x, peer Vite 6–8, Node 22+ như CI: chép `cmaps`, `standard_fonts`, `wasm`, `iccs` của pdfjs-dist 6.5 vào `dist/pdfjs/`, khoảng 3,8 MB)
- Modify: `app/src/pdf/viewer.ts:75`, `app/src/library/doc-cover.ts:130`, `app/src/dialogs/pdf-chars.ts:17-37` (dùng hằng số chung; `pdf-chars` trả thêm tỉ lệ chữ)
- Modify: `app/src-tauri/tauri.conf.json:23` (CSP `connect-src` thêm `'self'`)
- Modify: `app/src/translate/client.ts` (`TranslateResult` 55-99, `TranslateOptions` 165-180)
- Modify: `app/src/state/queue.ts:32-38`, `app/src/state/controller.ts` (106-110, 500-516, 610, 668)
- Modify: `app/src/dialogs/translate-dialog.tsx`, `translate-parts.tsx` (54-57 `RunChoice`), `batch-translate-dialog.tsx` (53, 69-75)
- Modify: `app/src/translate/estimate.ts` (13-21, 81-83), `app/src/translate/sidecar.ts` (`RunRecord` 145-166)
- Modify: `app/src/reader/pane-head.tsx:26`
- Modify: `app/src-tauri/src/translate.rs` (`TranslateOptions` 140-170, `validate_options` 223-235, `build_command` 286-330, test 616-690), `app/src-tauri/src/sidecar_files.rs` (`RunRecord` 703-724, `parse_runs` 727-729)
- Modify: test vitest và cargo tương ứng; fixture `app/src/library/fixtures/progress-*.jsonl`, `app/src/reader/sidebar/fixtures/result.json`, `runs.jsonl`

## Tasks & Steps

- [x] pdf.js: chép bốn thư mục tài nguyên khi build, dùng chung một hằng số `{ cMapUrl, cMapPacked: true, standardFontDataUrl, wasmUrl, iccUrl }` (đường dẫn kết thúc bằng `/`) cho ba chỗ gọi `getDocument`; sửa CSP. Kiểm worker và đường dẫn trên cả macOS (`tauri://localhost`) lẫn Windows (`http://tauri.localhost`).
- [x] <!-- Red team: lệnh detect-lang (người dùng chọn tính từ chữ pdf.js) -->Đoán ngôn ngữ trong hộp thoại: `pdf-chars.ts` đã đọc chữ mọi trang để đếm ký tự; tính thêm tỉ lệ kana/kanji/Latin trên cùng chữ đó và gọi `source-lang.ts`. Không thêm lệnh Rust hay tiến trình lõi. Lõi vẫn tự nhận lại lúc chạy và kết quả của lõi là cuối cùng.
- [x] Hộp thoại dịch (một file và hàng loạt): hiện "Ngôn ngữ nguồn: Tiếng Nhật (tự nhận)" với ô chọn Tự nhận / Tiếng Anh / Tiếng Nhật; không có lớp chữ thì hiện "Tự nhận khi OCR". Chọn tay được lưu vào `JobOptions.sourceLang` và qua `retry` (`queue.ts:281`). Hàng loạt: mỗi file tự nhận riêng từ phép đếm sẵn có; ô chọn chung chỉ dùng khi người dùng đổi. Lõi báo lỗi "scan quá ít chữ, hãy chọn ngôn ngữ" (phase 2) thì job hiện lỗi đó và nút thử lại mở ô chọn.
- [x] <!-- Red team: không gửi ngôn ngữ khi dịch thêm hay dựng lại -->Rust: `TranslateOptions.source_lang` (`#[serde(default)]`) kiểm trong `validate_options` chỉ nhận `auto`, `en`, `ja`; `build_command` thêm `--source-lang` chỉ khi không phải `append` hay `rebuild`, để lõi dùng ngôn ngữ của bản đã có.
- [x] <!-- Red team: không thêm RecentEntry.source_lang -->Ô bản gốc: nhãn lấy từ `translation.result.source_lang` trong store (`store.ts:13`; thiếu = `en`). Không thêm trường vào `RecentEntry`.
- [x] <!-- Red team: runs.jsonl không tới ước tính -->Ước tính: thêm `source_lang` (`#[serde(default)] Option<String>`) vào `RunRecord` Rust và `source_lang?: "en" | "ja"` vào `RunRecord` TypeScript; `learnable()` lọc theo ngôn ngữ (thiếu = `en`). <!-- Red team: ước tính theo token là đoán -->Khi chưa có lịch sử tiếng Nhật, dùng chi phí mỗi trang và mỗi ký tự nguồn đo ở spike phase 1 (và giá trị `IMAGE_PAGE_CHARS` riêng cho tiếng Nhật), không quy đổi theo token; phase 7 cập nhật lại.
- [x] Trợ lý: không đổi giao thức; lõi tự đọc ngôn ngữ từ `result.json` (phase 3).
- [x] Kiểm tô sáng chéo, chọn chữ, tìm kiếm trên ô bản gốc tiếng Nhật: `pdf/text-locate.ts` (`looseKey` NFKC bỏ khoảng trắng) đã hợp với chữ Nhật; thêm ca kiểm với `src_text` tiếng Nhật.

## Verification

- `cd app && npm test` qua, có ca mới: `source-lang.ts` qua mọi ca của file dùng chung; hộp thoại hiện ngôn ngữ tự nhận và ghi đè; `queue` giữ `sourceLang` khi thử lại; `estimate` theo ngôn ngữ; `text-locate` với chữ Nhật; `pane-head` hiện `JA`.
- `cd app/src-tauri && cargo test` qua, có ca: `build_command` thêm `--source-lang ja` cho lần dịch thường và không thêm khi `append`/`rebuild`; `validate_options` từ chối giá trị lạ; `parse_runs` đọc dòng có và không có `source_lang`.
- Script Node nạp `cjk-cmap.pdf` bằng pdfjs-dist với hằng số chung: `getTextContent` ra đúng chuỗi tiếng Nhật; không có hằng số thì sai (chứng minh test có ý nghĩa).
- Chạy app (`npm run tauri dev`) và bản build, mở `samples/ja/jxiv-932.pdf`: chữ hiện đúng, chọn và tìm được chữ Nhật (chụp màn hình vào báo cáo phase 7).

## Risk Assessment

- CSP hoặc đường dẫn tài nguyên khác nhau giữa dev và bản đóng gói: kiểm cả `tauri dev` và bản build; tín hiệu là ô bản gốc tiếng Nhật trống hay sai chữ trong bản build.
- Luật TypeScript lệch luật Python: cùng chạy một file ca kiểm; lệch thì test hỏng ở cả hai phía.
