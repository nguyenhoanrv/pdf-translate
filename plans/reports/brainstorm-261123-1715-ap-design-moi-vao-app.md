# Brainstorm: áp bản redesign trong `design/` vào app

Ngày 2026-11-23. Nguồn: prototype `design/index.html`, `design/app.js`, `design/styles.css`, báo cáo `design/redesign-report.md`; code hiện tại `app/src` (shadcn/ui trên Base UI, Tailwind 4, commit `aa853dc`).

## Kết quả mong muốn

App Tauri trông và hoạt động như prototype: thanh tiêu đề ba cụm, thư viện dạng lưới bìa có hàng đợi ba bước, thanh bên dạng cột icon, một thanh nổi khi bôi chọn, toast thay cho dải banner, hộp thoại Dịch có ước tính, màn Thống kê, màn chào. Mọi tính năng prototype có mà app chưa có đều chạy bằng dữ liệu thật. Những phần app có mà prototype không vẽ được thiết kế lại theo cùng hệ thống.

## Ràng buộc

- Giữ nền shadcn/ui + Base UI + Tailwind 4 vừa dựng lại. Áp design bằng cách đổi biến theme trong `app/src/index.css` và biến thể component, không chép CSS thuần của prototype.
- Style viết bằng class Tailwind (anh chốt 2026-11-23). CSS thuần chỉ dùng khi không còn cách nào khác, và mỗi chỗ phải ghi lý do ngay trong file. Hiện có hai chỗ được phép: biến theme và `@theme` trong `index.css`, và `pdf/pdf-layer.css` cho lớp chữ, highlight, gạch lượn sóng mà PDF.js và `overlay.ts` dựng bằng DOM ngoài React. Hiệu ứng chờ, chuyển động, giảm chuyển động dùng tiện ích Tailwind và `tw-animate-css`.
- Dùng tối đa component shadcn; chỉ tự dựng khi shadcn không có thứ tương đương, và khi đó vẫn ghép từ component shadcn. Bảng dưới là ánh xạ dự kiến; component chưa cài thì thêm bằng `npx shadcn add`.

| Phần trong design | Component shadcn | Đã có trong app |
|---|---|---|
| Nút chính, phụ, icon, link | `button` (thêm biến thể `link` có gạch chân chạy ra nếu chưa có) | Có |
| Nút chuyển Song song / Song ngữ, bộ lọc thư viện, khoảng thời gian thống kê, chủ đề | `toggle-group` | Chưa |
| Toast có hành động và Hoàn tác | `sonner` | Chưa |
| Thanh bên cột icon có nhóm | `sidebar` (chế độ `collapsible="icon"`) hoặc `tabs` dọc + `tooltip` | `tabs`, `tooltip` có; `sidebar` chưa |
| Thanh nổi khi bôi chọn, thẻ Giải thích, Ghi chú, Bị từ chối | `popover` | Có |
| Thẻ trượt từ đáy ở cửa sổ ≤560px | `drawer` | Chưa |
| Thanh bên phủ lên trang ở ≤900px | `sheet` | Chưa |
| Hộp thoại Dịch, Dựng lại, Lượt soát, Phím tắt, Cài đặt, Sửa bản dịch | `dialog`, `field`, `input`, `textarea`, `switch` | `switch` chưa |
| Thẻ tài liệu, ô số liệu, thẻ biểu đồ | `card` | Chưa |
| Menu thêm trên thẻ tài liệu (Mở, Quên, Dịch lại) | `dropdown-menu` | Chưa |
| Trạng thái bài, nhãn EN/VI, "đã sửa", "bị từ chối" | `badge` | Có |
| Tiến độ hàng đợi, ba bước | `progress` | Có |
| Chi tiết hàng đợi bấm mũi tên mở ra, "Xem bảng số" | `collapsible` | Có |
| Khung chờ trang và bìa | `skeleton` | Chưa |
| Biểu đồ Thống kê | `chart` (Recharts) | Chưa |
| Bảng số thống kê, danh sách cũ → mới | `table` | Có |
| Phím tắt hiển thị | `kbd` | Chưa |
| Màn chào ba bước | `card`, `progress`, `field`, `button` | Một phần |
| Ô tìm thư viện | `input-group` | Có |
| Thư viện trống, không có kết quả | `empty` | Có |
| Lỗi hàng đợi, nhắc trong hộp thoại | `alert` | Có |
| Chia khung kéo được | `resizable` | Có |
| Danh sách cuộn trong thanh bên | `scroll-area` | Có |
| Hỏi AI | `message`, `bubble`, `message-scroller` | Có |
- Token theo mục 7 của báo cáo design: Geist cho giao diện, Geist Mono cho số, Source Serif 4 cho nội dung, màu nhấn xanh `#1a4be0`, không dùng tím, nút cao 44px, chữ giao diện tối thiểu 13px. `styles.css` của prototype còn ghi Be Vietnam Pro và `#1f4fd1` ở khối `:root` cũ; lấy mục 7 làm chuẩn.
- Không hỗ trợ phiên bản cũ nữa (anh chốt 2026-11-23). App và lõi đổi cùng lúc trong repo này nên hợp đồng giữa hai bên được đổi thẳng, không giữ nhánh tương thích:
  - Xóa các component giao diện cũ trong `app/src/ui/` cùng test của chúng, dựng lại theo cấu trúc mới thay vì sửa dần. Giữ phần logic không thuộc giao diện (`state/`, `pdf/`, `translate/`, `src-tauri/`) và chỉ sửa ở chỗ design cần; logic còn dùng được thì chuyển sang chỗ mới chứ không viết lại.
  - Bỏ các nhánh cho bản dịch do lõi cũ làm: `result.json` thiếu `status` hoặc `finished_at` (`recents.rs`, `sidecar_files.rs`), thiếu `paragraphs.json` (`ParmapHint`), đoạn thiếu `source_key` (`EditParagraph`). Bản dịch không đúng định dạng hiện tại chỉ hiện một trạng thái "Cần dịch lại" trong Thư viện.
  - File phụ (`notes.json`, `overrides.json`, `chat.json`, thuật ngữ người dùng) dùng định dạng mới, không có code chuyển đổi và không cần giữ dữ liệu cũ: app chưa phát hành, dữ liệu trên máy chỉ là dữ liệu thử (anh xác nhận 2026-11-23). Chỉ giữ cơ chế chung của `sidecar-list.ts` là không ghi đè file hỏng, vì đó là xử lý lỗi chứ không phải tương thích.
  - Đổi định dạng thì đổi luôn ở lõi, Rust và TypeScript, không thêm trường tùy chọn chỉ để đọc được file cũ.
- Dùng thư viện chuẩn thay vì tự viết (theo ý anh từ 2026-11-23), ví dụ biểu đồ dùng thư viện có sẵn của shadcn (Recharts qua `chart`).
- Không có số liệu giả: mọi con số trong prototype phải lấy từ `result.json`, `review.jsonl`, sự kiện tiến độ hoặc recents.

## Không làm

- Không đổi cách dịch, prompt, model mặc định hay luật từ chối của lõi.
- Không thêm lưu key vào Keychain, không đóng gói phát hành.
- Không làm website giới thiệu hay các phần chỉ dành cho landing page của taste-skill.

## Quyết định của anh (2026-11-23)

1. Chi phí chạy theo tiến độ: sửa lõi để sự kiện progress mang usage/cost cộng dồn.
2. Highlight 4 màu xuất ra PDF đúng màu (`export_notes.rs`).
3. Màn chào tự hiện khi chưa có file cấu hình hoặc key; vẫn mở lại được từ Cài đặt.
4. Làm màn Thống kê bằng `result.json` thật của các bài trong thư viện; bài cũ thiếu số thì bỏ qua.

## Phần design có, app chưa có (phải làm chức năng)

| Phần | Việc chính |
|---|---|
| Thanh tiêu đề ba cụm, nút trạng thái "Dựng lại · N" / "N chỗ sửa bị từ chối" | Thay `Toolbar.tsx`; gộp `ChangesBar`, `RejectedBanner` vào nút trạng thái |
| Toast có hành động và Hoàn tác | Hàng đợi toast trong store; Hoàn tác cho quên bài, xóa highlight, bỏ khỏi hàng đợi |
| Thanh trang nổi tự ẩn ở đáy (trang, zoom, cuộn đồng bộ) | Component mới, bỏ cụm trang/zoom khỏi thanh tiêu đề |
| Chế độ Tập trung (F, Esc) | Trạng thái giao diện trong `App.tsx` |
| Chia khung kéo được 25–75%, bấm đúp chia đều, phím mũi tên | `Panes.tsx` (đã có `react-resizable-panels`) |
| Bảng phím tắt (⌘/ hoặc ?), phím ← → Space, H N E sau khi bôi | `ui/shortcuts.ts` + hộp thoại |
| Nhớ trang đang đọc, lời nhắc "Về trang đầu", "Đang đọc trang X/Y" | `recents.rs` lưu trang; Thư viện có hàng Đọc tiếp |
| Thư viện lưới bìa từ trang 1, bộ lọc trạng thái, ô tìm, 3 ô tóm tắt tháng | `Library.tsx`, bìa dựng bằng PDF.js |
| Hàng đợi 3 bước, thời gian đã chạy và còn lại, tiền đã tốn so với ước tính, Dừng bấm hai lần, thẻ lỗi có Thử lại và Mở Cài đặt | `state/queue.ts`, sự kiện tiến độ mới của lõi |
| Hộp thoại Dịch có 3 ô ước tính (trang, thời gian, tiền), báo lỗi ô trang khi rời ô | `TranslateOptions.tsx`, ước tính từ lịch sử cùng model |
| Thanh bên cột icon 2 nhóm (Đọc: Mục lục, Tìm, Các trang; Làm việc: Bản dịch, Thuật ngữ, Ghi chú, Hỏi AI), tự đóng dưới 1100px, mục lục tô mục đang đọc | `Sidebar.tsx` |
| Tab Các trang: ảnh thu nhỏ, chấm màu highlight, nhãn "đã sửa", "bị từ chối" | Mới |
| Tab Bản dịch: cần kiểm tra, lượt soát, chi phí theo lượt, mở danh sách chỗ lượt soát đã sửa | Mới, đọc `result.json` và `review.jsonl` |
| Mục lục tự tạo khi PDF không có outline | `pdf/outline.ts` |
| Một thanh nổi cho bôi chọn và bấm đoạn | Gộp `SelectionToolbar` và `ClickToolbar` |
| Highlight 4 màu, lọc theo màu và "có ghi chú" | `state/notes.ts` thêm `color`, `NotesTab.tsx`, `export_notes.rs` |
| Đoạn bị từ chối: gạch lượn sóng, nhãn, thẻ lý do với Sửa lại / Bỏ chỗ sửa | `pdf/overlay.ts` + thẻ nổi |
| Xem trước khi dựng lại: danh sách cũ → mới, bỏ chọn để hủy chỗ sửa, ước tính | `ChangesBar.tsx` thành hộp thoại |
| Trang tải dần với khung chờ, tắt khi giảm chuyển động | `pdf/viewer.ts` |
| Màn Thống kê: chi phí theo tháng, theo lượt, so sánh model, bảng số | Màn mới, lệnh Rust đọc `result.json` của các bài |
| Màn chào 3 bước | Màn mới, dùng `env_check.rs`; bước dịch thử chạy lõi trên 1 trang |
| Cài đặt: chủ đề Hệ thống/Sáng/Tối, nút Phím tắt, Hướng dẫn cài đặt | `SettingsDialog.tsx` |
| Co giãn theo điểm ngắt 900/760/560 px, `minWidth: 420` | Toàn app, `tauri.conf.json` |

## Phần app có, design chưa vẽ (tự thiết kế theo hệ thống)

- Dịch dần theo chương: danh sách chương trong hộp Dịch, băng "chưa dịch" trong khung bản dịch, cảnh báo lệch `book_rev`.
- Nhật ký lõi (`LogPanel`): đưa vào thẻ lỗi của hàng đợi và một mục "Xem nhật ký".
- Lõi không tìm thấy (`CoreMissing`): thành một bước kiểm tra trong màn chào và một dòng trạng thái trong Cài đặt.
- Gợi ý bản đồ đoạn (`ParmapHint`) và các thông báo `InfoBar`, `NoticeBanner`, `ErrorBanner`: chuyển thành toast hoặc nút trạng thái.
- Ô sửa bản dịch bằng CodeMirror có chip thẻ: giữ, chỉ đổi khung hộp thoại theo design (ô gốc bên trái, kiểm tra số liệu ngay cạnh ô).
- Thuật ngữ người dùng sửa và xuất CSV: giữ chức năng, dựng lại theo kiểu bảng của design.
- Chế độ Song ngữ một cột: giữ, design đã có nút chuyển.

## Tiêu chí nghiệm thu

1. `npm test`, `npm run build` trong `app/` và test Python của lõi đều qua. Test của phần logic được giữ và không nới; test của component cũ bị xóa cùng component, và từng hành vi chúng từng kiểm (ví dụ Esc đóng thanh nổi, markdown lồng sâu, ô sửa có chip) có test tương ứng trên component mới.
2. Mở app thật bằng Tauri, chụp từng màn (Thư viện, Trình đọc song song và song ngữ, Thống kê, Màn chào, các hộp thoại) ở 1400, 900, 760, 420 px, sáng và tối; đặt cạnh ảnh prototype cùng kích cỡ, khác biệt còn lại được ghi rõ lý do.
3. Mỗi dòng trong hai bảng trên có ít nhất một bước kiểm chứng: test đơn vị cho logic (ước tính, thống kê, màu highlight, tiến độ ba bước, hoàn tác) và một lần thao tác trên app thật.
4. Dịch thật một bài ngắn: hàng đợi hiện 3 bước, tiền đã tốn tăng dần và khớp `cost_usd` cuối trong `result.json`.
5. Xuất ghi chú có đủ 4 màu, mở bằng Preview thấy đúng màu.
6. Không có file `.css` mới ngoài `index.css` và `pdf/pdf-layer.css`; không còn thuộc tính `style={{…}}` cho màu, cỡ chữ, khoảng cách (chỉ còn cho giá trị tính lúc chạy như vị trí thẻ nổi). Kiểm bằng `grep`.
7. Không còn file nào trong danh sách cũ của `app/src/ui/` (Toolbar, Notices, ChangesBar, ProgressBar, LogPanel, SelectionToolbar, ClickToolbar…) và `grep` không còn nhánh cho lõi cũ (`lõi cũ`, `phiên bản cũ`, `status` mặc định `ok`).

## Hướng thực hiện và lựa chọn

Không có hướng thứ hai đáng so: app đã chuyển sang shadcn nên việc áp design là đổi theme và component, không viết lại. Better approaches: none — hướng được chọn là hướng anh yêu cầu (prototype là HTML tĩnh, app đã có sẵn bộ component để nhận token).

Thứ tự đề xuất cho plan: token và kiểu nút, khung giao diện (thanh tiêu đề, toast, thanh trang, tập trung, chia khung), thư viện và hàng đợi (kèm sửa lõi báo chi phí), thanh bên và các tab mới, thanh nổi và highlight màu, sửa và dựng lại, hộp thoại Dịch, Thống kê, Màn chào, co giãn, nghiệm thu bằng ảnh.

## Rủi ro còn mở

- Bước "dịch thử một trang" của màn chào tốn tiền thật; cần ghi rõ số tiền ước tính trước khi chạy.
- Thời gian còn lại dựa trên tốc độ các lần trước; bài đầu tiên chưa có lịch sử sẽ chỉ hiện thời gian đã chạy.
- Bìa từ trang 1 bằng PDF.js tốn bộ nhớ khi thư viện lớn; cần cache ảnh nhỏ.
