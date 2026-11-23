# Kiểm chứng bằng mắt và CSP

## Cách kiểm

GUI Tauri thật không điều khiển ổn định được bằng computer-use (hộp thoại chọn file của macOS không nhận phím, khung nền không nhận chuột). Thay vào đó dùng **một trang thử cục bộ không đưa vào git**: `app/harness.html` + `app/harness-data/` (bản sao `Opus` gốc, `mono`, `dual`, `result.json`, `paragraphs.json`). Trang giả lập các lệnh Tauri bằng `@tauri-apps/api/mocks`, rồi nạp `src/main.tsx` thật; chạy bằng `npx vite --port 1420` và mở `http://localhost:1420/harness.html` trong trình duyệt tích hợp. Hộp thoại chọn file giả trả `/h/Opus.pdf`, bấm "Mở PDF…" trên thanh công cụ là vào được chế độ hai khung.

Giới hạn: trình duyệt là Chromium, không phải WKWebView của Tauri; không có CSP của Tauri; không có sự kiện chuột/focus của cửa sổ native.

## Phase 2 (2026-11-23)

- Hai khung PDF (gốc và bản dịch) dựng đúng, cuộn thẳng hàng, chữ trên trang không bị preflight làm lệch.
- Theme: bật `prefers-color-scheme: dark` thì `<html>` có class `dark` ngay không cần nạp lại, nền `oklch(0.145 0 0)`.
- Phát hiện: `pdf_viewer.css` khai báo `:root { color-scheme: light dark }` ngoài layer nên thắng `index.css`; đã tăng độ đặc hiệu (`:root:not(.dark)` / `:root.dark`), `getComputedStyle(html).colorScheme` nay là `dark` khi tối.
- Hệ quả đã dự kiến của quy tắc 8: màn Thư viện không còn `position: absolute` nên bị khung PDF che, bấm "Mở" trong thư viện không ăn cho tới phase 5.
- CSP: **chưa kiểm trong WKWebView**. Kiểm tĩnh: mã của app không tạo thẻ `<style>` (PDF.js và, từ khi có ô CodeMirror, CodeMirror tạo lúc chạy), font Geist đi qua gói npm thành file `.woff2` cùng gốc (`font-src 'self'`). Cần kiểm lại ở phase 11 bằng bản build debug.

## Phase 4 (2026-11-23): thanh chia kéo được

Chạy trên trang thử (Chromium, `react-resizable-panels` 4.24.1; tên prop thật đọc từ file kiểu của gói: `Group.orientation`, `Group.onLayoutChanged`, `Panel.panelRef`/`collapsible`/`collapsedSize`/`minSize`/`maxSize`/`collapsedThreshold`, `Panel.resize()`/`collapse()`).
- (a) hai khung ↔ song ngữ: `Reader` giữ tài liệu, panel phải về 0 rồi mở lại 50/50, không mở lại file (đếm `read_file`: 3 lần cho 3 lần mở).
- (b) kéo thanh chia: cả hai khung tự dựng lại theo `page-width` (371→316 và 638→598 px chiều rộng trang).
- (e) mở bản dịch khi panel phải đang 0: trang hiện đúng 457 px.
- (f) zoom số (bấm `+`, 0.5236) giữ nguyên sau khi kéo; kéo hết cỡ sang phải thì panel phải dừng ở 20% (205 px), không sập; `ResizableHandle` mang `pt-ui`.
- Sai lầm đã gặp và sửa: đổi `minSize`/`maxSize` của panel theo trạng thái rồi gọi `resize()` cùng lúc cho kết quả 80/20 (ràng buộc cập nhật sau lệnh). Dùng ràng buộc tĩnh (`collapsible`, `minSize 20%`, `collapsedThreshold` bằng `minSize` để kéo tay không thu được) cộng `collapse()`/`resize("50%")` trong `useLayoutEffect`.
- Chưa kiểm: (c) cuộn đồng bộ sau khi kéo và (d) highlight thẳng hàng sau khi kéo (chỉ thấy highlight vẫn vẽ đúng chỗ trong ảnh), `Reader.relayout()` có thật sự cần hay pdf.js tự quan sát khung (không tách riêng hai trường hợp).

## Phase 8 (2026-11-23): thanh công cụ nổi, gate (Chromium)

- `initialFocus` có thật trên `Popover.Popup` (kiểu `boolean | ref | hàm`); dùng `false` cho thanh công cụ, `true` cho `NoteComposer`.
- (a) thanh hiện ngay trên vùng chọn; (b) bấm nút trên thanh giữ vùng chọn tới lúc xử lý (ở `pointerup` và `click` chuỗi chọn còn nguyên, chỉ bị xóa sau khi hành động Highlight chạy); (c) cách lật xuống dưới tương đương cũ (`collisionPadding.top = 56`); (e) bấm vào chỗ trống xóa vùng chọn và thanh; (f) ngay sau khi thanh hiện `getSelection().toString()` còn nguyên và `document.activeElement` vẫn là `textLayer`, tức popover không lấy focus.
- Ô ghi chú: mở dưới vùng chọn, focus nằm trong textarea; Esc đóng không lưu.
- Thẻ Explain: mở xuống dưới theo khoảng trống chốt một lần; Esc và bấm ra ngoài **không** đóng (hợp đồng giữ nguyên).
- **Chưa kiểm trong WKWebView của Tauri** (khác Chromium về cách xử lý focus và vùng chọn). Phải kiểm lại ở phase 11 bằng `tauri dev` nếu điều khiển được cửa sổ thật.
- Chưa kiểm bằng mắt: thanh sát mép trên (lật xuống), sát mép dưới, bấm vào highlight (`ClickToolbar`), và câu trả lời Explain dài dần (không có mô hình thật; thẻ đã chốt hướng mở và `max-h` + `ScrollArea` nên không có lý do để nhảy).

## Phase 11 (2026-11-23): bản build debug trong WKWebView

Bản `PDF Translate.app` build debug (`npm run tauri build -- --debug`), mở bằng computer-use. Cách điều khiển: nền không nhận chuột, nên dùng quyền điều khiển toàn màn hình; hộp thoại chọn file native không nhận phím, nên mở tài liệu bằng nút "Mở" trong Thư viện.
- Mở được `Opus-5.5-Effort-Levels.pdf` từ Thư viện, chế độ song ngữ hiện hai khung (gốc và bản dịch), thanh thông tin chạy đúng ("Đã dịch ... 3 trang ...").
- **Gate (f) đạt trong WKWebView:** bôi đen ở khung bản dịch thì thanh công cụ nổi (Highlight, Ghi chú, Hỏi, Explain, Sửa) hiện ngay phía trên vùng chọn, vùng chọn và màu bôi đen còn nguyên, highlight chéo sang khung gốc hiện đúng chỗ.
- Cả hai khung hiện thanh cuộn của PDF.js (không phải `ScrollArea`; `ScrollArea` chỉ dùng trong thẻ Explain và Cài đặt nên chưa có dịp xem ở bản build).
- Người dùng ngắt lượt kéo thanh chia trong app thật; từ đó **không điều khiển thêm GUI native**. Debug app đã tắt (đúng tiến trình do phiên này mở), quyền điều khiển toàn màn hình đã thả.
- **Không kiểm được trong bản build:** console (WKWebView không cho đọc console từ ngoài), nên lỗi CSP và cảnh báo React chỉ có bằng chứng tĩnh (mã của app không tạo thẻ `<style>`, font cùng gốc). Console của trang thử (Chromium) đã đọc trong các phase trước nhưng không lưu lại kết quả nên phase 11 không dùng làm bằng chứng.

## Ô sửa bản dịch bằng CodeMirror 6 (2026-11-23, trang thử Chromium)

- Mở "Sửa đoạn" từ thanh nổi trên đoạn có `<b>`: ô hiện chip "B" và "/B" ở hai đầu cụm "Chưa hiểu đủ:", cụm đó in đậm; focus nằm sẵn trong ô.
- Home, ArrowRight nhảy qua cả chip; Backspace xóa nguyên chip: cảnh báo "đang thiếu <b>" hiện, nút "<b> +" chèn lại đúng chỗ con trỏ và cảnh báo mất.
- Giao diện tối: nền, viền, chữ, chip và con trỏ đọc được (ảnh chụp lúc đang chuyển theme có màu sai, chờ ổn định thì đúng).
- Esc đóng hộp thoại; không có lỗi hay cảnh báo React trong console (chỉ cảnh báo của trang thử về lệnh `add_recent`).
- Trang có 4 thẻ `<style>` lúc chạy (CodeMirror, PDF.js, Vite dev). Bản build không kiểm được console (như trên), nên CSP với `<style>` của CodeMirror chỉ có bằng chứng tĩnh: `style-src 'unsafe-inline'` đã có sẵn và không có nonce.
- **Chưa kiểm:** Telex/IME thật trong WKWebView (CodeMirror xử lý composition qua `contenteditable`; cần gõ thử "Việt" bằng Telex ở bản build), copy/cut/dán trong ô (CodeMirror dùng chuỗi thô của doc), ô trong bản build WKWebView nói chung.
- Bundle JS: 1.602 kB lên 1.873 kB (gzip 498 lên 587 kB), cao hơn ước tính 100 đến 150 kB trong plan.

## Rà soát độc lập trước khi đóng plan (2026-11-23)

Ba người rà soát độc lập (dữ liệu và an toàn, hành vi giao diện, test và quy trình) đã đọc nhánh so với `main`. Phát hiện đã sửa:
- **Hồi quy Esc (thật):** Base UI nghe Esc trên `document` và chặn phím, nên `useReading` (nghe trên `window`) không còn thấy Esc khi có thanh nổi: Esc không ẩn thanh công cụ, không xóa vùng chọn. Sửa trong `ui/floating.tsx` (`allowPropagation`, `cancel` khi cha không xử lý, báo cha một lần cho mỗi phím); test hồi quy ở `ui/pt-ui.test.tsx` (thất bại trước khi sửa). Kiểm lại trên trang thử Chromium bằng phím thật: bôi chữ, Esc, thanh biến mất.
- **Chip nuốt chữ gõ tay:** gõ `<` giữa câu rồi `>` ở sau khớp luật thẻ của lõi, nên cả đoạn bị gói vào một chip khóa. `TokenEditor` nhận `known` (tập thẻ của chữ gốc): chỉ thẻ trong tập thành chip, chữ khác hiện nguyên văn để sửa được; validation không đổi.
- Khung bản dịch thu về 0 vẫn trong cây truy cập: thêm `inert` khi không ở chế độ hai khung.
- Xuống dòng `\r\n` làm nút Lưu bật dù chưa đổi gì: chuẩn hóa bản dịch ban đầu như `<textarea>` từng làm. Thay đổi từ ngoài không đưa vào lịch sử hoàn tác.
- Tài liệu: bảng trạng thái phase, todo, mở rộng CodeMirror đã duyệt, bảng `test-changes.md` sai cột, câu về thẻ `<style>` tự mâu thuẫn.
- **Markdown lồng quá sâu làm trắng cả cửa sổ (thật):** `react-markdown` dựng cây bằng đệ quy; `">".repeat(3000)` hay `"- ".repeat(1000)` (vài KB chữ, đưa vào được qua chữ cài trong PDF, rồi lưu vào `chat.json` nên lỗi lặp lại mỗi lần mở) làm tràn ngăn xếp, không có chốt chặn lỗi nào trong app. Sửa: `SafeMarkdown` có `MarkdownBoundary`, lỗi render thì hiện chữ gốc dạng chữ thường và dựng lại khi chữ đổi; test ở `ui/safe-markdown-depth.test.tsx` (file riêng, `safe-markdown.test.tsx` giữ nguyên byte).
- **CSV thuật ngữ lẫn kiểu xuống dòng:** Papa đoán một kiểu cho cả file nên `a,b\nc,d\r\n` bị gộp ô; chuẩn hóa về `\n` trước khi tách (test trong `pdf/reader-logic.test.ts`).
- Người rà soát cũng so Zod mới với code kiểm kiểu cũ trên khoảng 60 đầu vào hỏng (ghi chú, chat, overrides, thuật ngữ, cài đặt): kết quả giống nhau mọi ca, không đường nào ném (rule 4 đạt). Còn lại là mất nhỏ, chấp nhận: task list GFM mất trạng thái tích, footnote hiện chữ "Footnotes" tiếng Anh, CSV có ngoặc kép sai chỗ được Papa đọc theo RFC 4180 chặt hơn bản cũ.
