# Thay đổi test (quy tắc 1)

| File | Loại ngoại lệ | Lý do | Ca cũ | Ca mới |
|---|---|---|---|---|
| `src/ui/safe-markdown.test.tsx` ca "never loads images" | (f) ảnh thành chữ alt | Kiểm cú pháp ảnh hiện nguyên văn (`![](http://tracker.example/p.png)`) | Không có `<img`, không có ` src=`, không có `tracker.example`, chữ alt `logo` hiện ra |
| `src/ui/safe-markdown.test.tsx` ca "renders the supported markdown" | (c) so HTML tĩnh theo thẻ của code cũ | So chuỗi HTML nguyên văn của parser cũ (`<p class="md-h md-h1">`, `<ul><li>…`, `<pre>code</pre>`) | Cùng nội dung markdown, kiểm theo thẻ và chữ: tiêu đề thành `<p><strong>`, `<strong>`, `<em>`, `<code>`, `<br/>`, `ul/ol/li`, `blockquote > p`, `pre > code` |
| `src/ui/safe-markdown.test.tsx` ca "keeps snake_case…" và "copes with half-streamed markdown" | (b) gọi thẳng hàm nội bộ bị thay | Gọi `parseInline`, `parseMarkdown` | Cùng đầu vào, qua `SafeMarkdown`; kiểm chữ `a_b_c và 2 * 3`, `*không nghiêng*`, không ném lỗi, `[nhãn](chưa đóng` còn nguyên |
| `src/ui/safe-markdown.test.tsx` (ca mới) | thêm | Chưa có | Bảng GFM, autolink thành chữ và `javascript:` không tạo `href`, footnote không sinh `id`/`<section>`, task list không sinh `<input>`, `hr` không xuất hiện, không thuộc tính nào do parser sinh còn lại, mọi cấp tiêu đề thành `<p><strong>`, xuống dòng đơn thành `<br/>` |
| `src/pdf/reader-logic.test.ts` (ca mới) | thêm | Chưa có | `parseCsv` chỉ tách theo dấu phẩy (Papa mặc định tự đoán dấu khác); bỏ dòng mà mọi ô trống. Các ca cũ qua không sửa |
| `src/state/sanitize-zod.test.ts` (file mới) | thêm | Chưa có | Bộ dữ liệu hỏng (id trùng, rect `NaN`, `page` sai kiểu, `created_at` thiếu, gốc `null`…) với kết quả đã so khớp từng mục với code kiểm kiểu thủ công cũ trước khi xóa nó |

Bốn bộ test cũ `settings`, `notes`, `chat`, `edits` chạy không sửa một dòng.
| `src/ui/info-bar.test.tsx` (3 ca) | (c) khẳng định HTML tĩnh theo thẻ của code cũ | `renderToStaticMarkup` rồi `toContain("<details")`, `"<dt>Nháp</dt>"`, `not.toContain("<details")` | Render trong happy-dom: nút mở rộng có tên "≈ 0,020 USD" (`aria-expanded` false rồi true sau khi bấm), dòng "Nháp" hiện khi mở; ca "chưa rõ giá" kiểm trên tên nút; ca không có usage kiểm không có nút nào và dải trạng thái vẫn hiện "Đã dịch" |
| `src/ui/library-glossary-export.test.tsx` ca "liệt kê tên, ngày dịch…" | (a) truy vấn theo class CSS cũ | `expect(items[2].className).toBe("gone")` | `expect(items[2].getAttribute("data-missing")).toBe("true")`: cùng trạng thái (mục mất file gốc) |
| `src/ui/reading-tabs.test.tsx` ca ChatTab "sends with the quote card…" | (a) truy vấn theo class CSS cũ | `document.querySelector(".chat-msg.assistant strong")?.textContent` bằng `chú ý` | `screen.getByText("chú ý").tagName` bằng `STRONG`: cùng chữ, cùng thẻ đậm |
| `src/ui/reading-tabs.test.tsx` ca ChatTab "a quote in the history jumps…" | (a) | `document.querySelector(".chat-list img")` là null | `document.querySelector("img")` là null (phạm vi rộng hơn, không yếu đi) |
| `src/ui/reading-tabs.test.tsx` ca NotesTab "lists highlights by page…" | (a) | Đọc chữ highlight qua `.note-text` | Hai mục `listitem`, `textContent` của mục đầu chứa `chữ a`, mục hai chứa `chữ b` (cùng thứ tự theo trang) |
| `src/ui/library-glossary-export.test.tsx` ca "lỗi hiện rõ; đóng hộp thoại lưu…" | (d) đọc `.disabled` trên `<input>` | `(radio "Bản dịch" as HTMLInputElement).disabled` là true | `aria-disabled` của radio "Bản dịch" là `"true"` (Base UI Radio không phải `<input>`) |

Các ca gửi tin và lưu ghi chú qua React Hook Form (`reading-tabs`, `library-glossary-export`) chạy được không cần thêm `await` vì bản thân test đã `await act(...)` sau lúc bấm; không phải sửa theo ngoại lệ (h).
| `src/ui/reading-tabs.test.tsx` ca "sits above the selection, or below it near the top edge" | (g) hàm vị trí tự viết bị xóa | 3 khẳng định `toolbarPosition` | Xóa cùng hàm; vị trí đúng được xác nhận bằng mắt (xem `verification.md`, phase 8) |
| `src/ui/note-composer.test.tsx` ca "nằm dưới vùng bám…" | (g) | 4 khẳng định `composerPosition` | Xóa cùng hàm; kiểm bằng mắt |
| `src/ui/explain-card.test.tsx` nhóm `cardPosition` (3 ca) | (g) | 4 khẳng định `cardPosition` | Xóa cùng hàm; kiểm bằng mắt, kèm ca thẻ không nhảy trên dưới |
| `src/ui/reading-tabs.test.tsx` ca ClickToolbar "mọi nút nằm chung một thanh công cụ" (bị nhân đôi y hệt trong file) | (e) truy vấn qua `container` trong portal | `container.querySelectorAll("[role=toolbar]")` có 1 phần tử và `[role=toolbar] > button` có 4 | `screen.getAllByRole("toolbar")` có 1 phần tử và `within(toolbar).getAllByRole("button")` có 4; bỏ bản sao thừa |
| `src/ui/reading-tabs.test.tsx` ca ClickToolbar "không vẽ gì…" | (e) | `container.firstChild` là null (luôn qua dù toolbar còn hiện, vì toolbar nằm trong portal) | `screen.queryByRole("toolbar")` là null |
| `src/ui/reading-tabs.test.tsx` ca ClickToolbar "Sửa đoạn bị khóa…" | (e)+(g) | Đọc `box.style.left/top` | Kiểm `aria-label` của toolbar, nút khóa có `title` lý do, `mousedown` bị hủy; bỏ phần vị trí |
| `src/ui/explain-card.test.tsx` ca "renders LLM output safely" | (e) | `view.container.querySelector(".explain-body")` | `screen.getByRole("dialog", { name: "Explain this" })`; cùng khẳng định không có `img, script, a, iframe` và chữ thô hiện ra |
