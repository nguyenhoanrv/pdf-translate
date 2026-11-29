# Redesign PDF Translate: nghiên cứu UX và hướng thiết kế

Ngày 2026-11-23. Prototype bấm thử được nằm ở `index.html` (kèm `styles.css`, `app.js`) trong thư mục dự án thiết kế. Báo cáo này ghi lại vấn đề của giao diện hiện tại (`app/src/App.tsx`, `app/src/ui/*`, `app/src/App.css`), cách bản mới giải quyết, và bộ token để chuyển vào code React.

## 1. Vấn đề trong bản hiện tại

| # | Vấn đề | Chỗ trong code | Hệ quả |
|---|---|---|---|
| 1 | Thanh công cụ có 10 đến 14 nút chữ cùng một kiểu (Thanh bên, Ghi chú, Thư viện, Mở PDF, Dịch…, Song ngữ, Cuộn đồng bộ, trang, −, %, +, Cài đặt) | `Toolbar.tsx` | Không có điểm nhìn chính; thao tác hay dùng và hiếm dùng ngang hàng nhau |
| 2 | Tới 7 dải thông báo xếp chồng phía trên vùng đọc: CoreMissing, Error, Notice, ChangesBar, RejectedBanner, InfoBar, ParmapHint, cộng ProgressBar và LogPanel | `App.tsx` | Vùng đọc bị đẩy xuống, mỗi lúc một chiều cao khác, mắt phải tìm đâu là việc cần làm |
| 3 | Màn chính chỉ có tiêu đề, một đoạn hướng dẫn và danh sách chữ; hàng đợi và thư viện trông như nhau | `Library.tsx` | Khó nhận ra tài liệu, không thấy trạng thái từng bài |
| 4 | Tiến độ dịch là một thanh `<progress>` với nhãn giai đoạn | `ProgressBar.tsx`, `Library.tsx` | Không biết còn bao lâu, đã tốn bao nhiêu tiền, đang ở bước mấy trong 3 bước |
| 5 | Hộp thoại Dịch chỉ có ô trang và một dòng tóm tắt; model và lượt soát nằm ở Cài đặt | `TranslateOptions.tsx` | Người dùng bấm Dịch mà không biết trước thời gian và chi phí |
| 6 | Thanh bên có 5 tab ngang chen nhau, gộp công cụ đọc (mục lục, tìm) với công cụ làm việc (thuật ngữ, ghi chú, chat) | `Sidebar.tsx` | Nhãn tab bị chật ở bề rộng hẹp, không phân nhóm theo mục đích |
| 7 | Thao tác bôi chọn và thao tác bấm vào đoạn là hai thanh công cụ khác nhau | `SelectionToolbar.tsx`, `ClickToolbar.tsx` | Cùng một ý định (làm gì đó với đoạn này) mà có hai giao diện |
| 8 | Style gần như mặc định trình duyệt: font hệ thống 14px, nút `color-mix` xám, không có token cho cỡ chữ và khoảng cách | `App.css` | Trông như wireframe; khó giữ nhất quán khi thêm màn mới |
| 9 | Xóa, quên và hủy dùng ngay, không có hoàn tác | `Library.tsx`, `NotesTab.tsx` | Dễ mất dữ liệu vì bấm nhầm |

## 2. Tham chiếu

Các mẫu bên dưới là cách làm quen thuộc của mỗi app, em ghi lại từ hiểu biết sẵn có. Lượt này em không mở app nào ra để đối chiếu.

- **Readwise Reader**: highlight bằng bôi chọn kèm một thanh nổi nhỏ, danh sách highlight ở thanh bên, xuất ra chỗ khác. Bản mới lấy mẫu thanh nổi và danh sách highlight có lọc từ đây.
- **Zotero 7**: thư viện tài liệu học thuật, trình đọc PDF có thanh bên dọc với mục lục và chú thích. Bản mới lấy cột icon có nhãn và việc tách nhóm "Đọc" với "Làm việc" từ đây.
- **Apple Books và Preview**: lưới bìa tài liệu, thanh công cụ ít nút có icon. Bản mới lấy lưới tài liệu có trang bìa và thanh tiêu đề kiểu macOS từ đây.
- **DeepL và Immersive Translate**: đọc song ngữ, di chuột lên một đoạn thì đoạn tương ứng bên kia sáng lên. Bản mới làm việc liên kết đoạn khi di chuột theo cách này.

## 3. Bản mới giải quyết thế nào

| # | Cách xử lý trong prototype |
|---|---|
| 1 | Thanh tiêu đề chỉ còn: về Thư viện, thanh bên, tên bài (tự rút gọn); ở giữa là nút chuyển Song song/Song ngữ; bên phải là Dịch và Cài đặt. Số trang, zoom và cuộn đồng bộ chuyển xuống một thanh nhỏ nổi ở đáy vùng đọc, giống Preview và Books |
| 2 | Không còn dải banner. Khi có chỗ sửa chưa dựng lại, trên thanh tiêu đề hiện một nút nhỏ "Dựng lại · N"; lúc đang dựng lại hoặc dịch lại, nút này thành thanh tiến độ. Thông báo tạm thời là toast ở đáy, có nút hành động (Mở, Dựng lại, Hoàn tác) |
| 3 | Thư viện có một nút Mở PDF duy nhất. Tài liệu xếp dạng lưới bìa giống trang đầu bài báo (tiêu đề tiếng Việt khi đã dịch, nhãn VI); trạng thái là dấu chấm màu kèm chữ dưới tên bài. Hàng đợi gọn thành dòng có thanh tiến độ mảnh, bấm mũi tên để xem chi tiết. Khung kéo thả chỉ hiện khi thư viện trống hoặc khi đang kéo file vào |
| 4 | Mỗi việc dịch hiện 3 bước (Đọc chữ OCR, Rút thuật ngữ, Dịch và dựng PDF), thời gian đã chạy, thời gian còn lại, số tiền đã tốn so với ước tính. Nút Dừng phải bấm hai lần mới dừng |
| 5 | Hộp thoại Dịch có 3 ô số liệu ước tính (số trang, thời gian, tiền), cập nhật khi gõ khoảng trang hoặc bật tắt lượt soát. Ô trang báo lỗi khi rời ô, kèm lý do và cách sửa. Có lối đi thẳng sang Cài đặt để đổi model rồi quay lại |
| 6 | Thanh bên là cột icon hẹp 52px có tooltip, nhóm Đọc (Mục lục, Tìm) tách với nhóm Làm việc (Thuật ngữ, Ghi chú, Hỏi AI) bằng một vạch, nền xám nhạt kiểu sidebar macOS. Dùng phím mũi tên để chuyển tab. Cửa sổ hẹp hơn 1100px thì thanh bên đóng sẵn. Mục lục tô mục đang đọc theo vị trí cuộn |
| 7 | Một thanh nổi duy nhất khi bôi chọn: Highlight, Ghi chú, Giải thích, Hỏi, và Sửa bản dịch (chỉ hiện bên bản dịch). Giải thích mở thẻ trả lời dạng stream, lưu được thành ghi chú hoặc hỏi tiếp sang tab chat |
| 8 | Phân lớp bằng nền và khoảng trắng thay cho viền 1px, nút không viền. Trang PDF luôn đúng tỉ lệ giấy và tự vừa khung. Có bộ token (mục 4), font Be Vietnam Pro cho giao diện và Source Serif 4 cho nội dung, cả hai hỗ trợ đầy đủ dấu tiếng Việt. Có giao diện sáng và tối chọn độc lập, focus nhìn thấy được, chuyển động tắt khi bật giảm chuyển động |
| 9 | Quên tài liệu, xóa highlight và bỏ khỏi hàng đợi đều có toast Hoàn tác. Sửa đoạn kiểm tra số liệu: thiếu một số có trong bản gốc thì báo ngay cạnh ô nhập, giống luật từ chối của lõi (`override_rejected`) |

## 4. Design token

Thay khối `:root` trong `app/src/App.css` bằng các biến này. Bản đầy đủ nằm ở đầu `styles.css` của prototype.

| Nhóm | Sáng | Tối |
|---|---|---|
| Nền / bề mặt / bề mặt 2 | `#f3f4f6` / `#ffffff` / `#eceef2` | `#0f1115` / `#171a20` / `#1f232b` |
| Chữ / chữ phụ / chữ mờ | `#14171c` / `#464d5a` / `#636b78` | `#e9ebef` / `#b7bdc8` / `#939aa7` |
| Đường kẻ | `#d9dde3` | `#2b3039` |
| Màu nhấn (xanh mực) / chữ trên màu nhấn | `#1f4fd1` / `#ffffff` | `#7ea4ff` / `#0b1226` |
| Thành công / cảnh báo / nguy hiểm | `#17703f` / `#8a4b00` / `#b42318` | `#5fd19a` / `#f2b65a` / `#ff8a7f` |
| Highlight | vàng `rgba(255,205,0,.42)`, giữ như bản cũ | `rgba(255,205,0,.38)` |
| Liên kết đoạn khi di chuột | `rgba(31,79,209,.10)` | `rgba(126,164,255,.16)` |

- Cỡ chữ: 12, 13, 14, 16, 18, 24, 32 px. Chữ nội dung, chat và mô tả dùng 16 hoặc 14; 12 và 13 chỉ dùng cho nhãn và thông tin phụ.
- Khoảng cách: 4, 8, 12, 16, 24, 32, 48 px. Bo góc: 6, 8, 12 px.
- Chuyển động: 150 ms cho trạng thái nút, 220 ms cho hộp thoại và toast vào, 140 ms cho toast ra; vào dùng ease-out, ra dùng ease-in; chỉ animate `transform` và `opacity`.
- Icon: một bộ nét 1.75, góc tròn, kích cỡ 16 trong nút và 18 ở cột thanh bên.

## 5. Chuyển vào code React

Thứ tự đề xuất, mỗi bước là một PR nhỏ:

1. Token và nút: thay `App.css`, thêm các lớp `.btn`, `.seg`, `.chip`. Bước này chưa đổi hành vi.
2. Gộp banner thành dải trạng thái và toast: `Notices.tsx`, `ChangesBar.tsx`, `ProgressBar.tsx` thành một component `StatusStrip` và một hàng đợi toast trong store.
3. Thanh công cụ ba cụm: `Toolbar.tsx`.
4. Thư viện dạng lưới và hàng đợi có các bước: `Library.tsx`. Có thể dựng trang bìa từ trang 1 bằng PDF.js thay cho bìa HTML trong prototype.
5. Thanh bên dạng cột icon có nhóm: `Sidebar.tsx`.
6. Gộp hai thanh nổi: `SelectionToolbar.tsx` và `ClickToolbar.tsx`.
7. Ước tính thời gian và chi phí trong hộp thoại Dịch: `TranslateOptions.tsx`, lấy số từ `result.json` của các lần dịch trước thay cho hằng số trong prototype.

## 6. Bổ sung ngày 2026-11-23: trải nghiệm đọc và luồng dịch

Prototype có thêm các phần sau. Mọi số liệu và lỗi đều là giả lập.

| Phần | Hành vi | Chỗ tương ứng khi chuyển sang React |
|---|---|---|
| Thanh trang tự ẩn | Ẩn khi đang cuộn, hiện lại sau khoảng 1 giây ngừng cuộn hoặc khi rê chuột xuống đáy | Component thanh trang mới, thay cụm trang và zoom trong `Toolbar.tsx` |
| Chế độ Tập trung | Phím F hoặc nút trên thanh tiêu đề; ẩn thanh tiêu đề và thanh bên; Esc để thoát | `App.tsx` (trạng thái giao diện) |
| Chia khung kéo được | Kéo vạch giữa hai khung trong khoảng 25–75%; bấm đúp để chia đều; dùng được bằng phím mũi tên, Home, End. Mỗi khung tự vừa theo độ rộng của nó; cuộn đồng bộ theo tỉ lệ | `Panes.tsx`, `pdf/sync-scroll.ts` |
| Phím tắt | ← → và Space để lật trang; F; H, N, E sau khi bôi chọn; bảng tra mở bằng ⌘/ hoặc ? | `ui/shortcuts.ts` |
| Nhớ chỗ đọc | Mở lại bài thì về trang lần trước kèm lời nhắc "Về trang đầu"; thẻ trong Thư viện hiện "Đang đọc trang X/Y" | `recents.rs` lưu thêm trang; `Library.tsx` |
| Lỗi khi dịch | Thẻ lỗi trong hàng đợi và trong khung bản dịch, ghi rõ nguyên nhân và cách xử lý, có Thử lại (chạy tiếp từ chỗ dừng) và Mở Cài đặt | `state/queue.ts` thêm trạng thái lỗi; `Library.tsx` |
| Đoạn bị từ chối | Gạch dưới lượn sóng và nhãn "Bị từ chối" ngay trên đoạn; bấm vào để xem lý do và câu đã sửa, rồi Sửa lại hoặc Bỏ chỗ sửa. Nút trên thanh tiêu đề dẫn tới đoạn đó | Dữ liệu `override_rejected` trong `result.json`; `ChangesBar.tsx` |
| Xem trước khi dựng lại | Danh sách đoạn và thuật ngữ đã sửa (cũ → mới); bỏ chọn mục nào thì hủy chỗ sửa đó; ước tính thời gian và tiền | `ChangesBar.tsx` thành hộp thoại |
| Trang tải dần | Khung chờ có hiệu ứng lấp lánh, rồi trang hiện dần lên; tắt khi máy bật giảm chuyển động | `pdf/viewer.ts` |
| Mục lục tự tạo, ảnh trang | Bài không có mục lục thì tạo từ các tiêu đề; tab Các trang có ảnh thu nhỏ, chấm màu highlight và nhãn "đã sửa", "bị từ chối" | `pdf/outline.ts`, `Sidebar.tsx` |
| Highlight 4 màu | Vàng là ý chính, xanh là cần xem lại, đỏ là dịch sai, tím là ghi nhớ; tab Ghi chú lọc theo màu và theo "có ghi chú" | `state/notes.ts` thêm `color`; `export_notes.rs` xuất màu tương ứng |
| Màn chào | Ba bước: chọn file cấu hình, kiểm tra kết nối, dịch thử một trang; mở từ Cài đặt hoặc bằng `#onboarding` | Màn mới, dùng `env_check.rs` |

## 7. Hệ thống theo taste-skill (2026-11-23)

App áp phần hệ thống của taste-skill 2.5 (màu, chữ, nút, chuyển động, câu chữ). Các quy tắc chỉ dành cho website giới thiệu (hero, mỗi màn một section, ảnh chụp, hiệu ứng lớn, bộ chấm điểm `gate`) không áp vào app.

- Bảng màu "white-link-blue" do skill chọn cho phần mềm: nền `#ffffff`, nền phụ `#f4f4f4`, chữ `#111111`, màu nhấn `#1a4be0`. Bảng đầu tiên skill đưa ra (bạc hà `#a1ffcb`) chỉ đạt khoảng 1,2:1 trên nền trắng, không đạt mức 3:1 của chính skill, nên lấy bảng thứ hai. Giao diện tối là bộ màu riêng từ cùng bảng.
- Font: Geist cho chữ giao diện, Geist Mono cho số liệu. Cặp đầu tiên (Funnel) không có bộ chữ tiếng Việt trên Google Fonts.
- Không dùng màu tím: highlight "Ghi nhớ" chuyển sang xanh lá.
- Nhãn viết hoa chữ đầu câu, 13px; chữ để đọc 16px; không còn chữ giao diện dưới 13px (trừ chữ trong ảnh thu nhỏ trang).
- Một nút chính tô màu, một nút phụ viền, nút icon, và một kiểu link cho mọi hành động bằng chữ (gạch chân chạy ra khi rê chuột). Nút cao 44px, kể cả các nút trên thanh tiêu đề (thanh tiêu đề cao 64px để chứa). Chỉ nút icon trên thanh trang ở đáy và trong danh sách còn 28–32px để gọn.
- Thẻ bấm được nhấc 2px khi rê chuột, nút nhích khi rê và lún khi bấm, thanh trang và nút thoát tập trung dùng nền đặc thay kính mờ.
- Logo thật của DeepSeek, Claude, Gemini lấy từ bộ SVG Logos (CC0), lưu trong `assets/icons/` kèm `icons-credits.json`.

## 8. Co giãn theo cửa sổ và các lỗi đã sửa (2026-11-23)

Mọi màn dùng chung một thang điểm ngắt. Cửa sổ app nên có bề rộng tối thiểu 420px (`minWidth: 420` trong `tauri.conf.json`).

| Bề rộng | Thay đổi |
|---|---|
| ≤900px | Ô số liệu xếp 2×2. Hàng "Đọc tiếp" cuộn ngang. Thống kê một cột. Thanh bên phủ lên trang. |
| ≤760px | Màn đọc một khung, vuốt để chuyển. Nút Dịch chỉ còn icon. Nút trạng thái chỉ còn icon và con số. Thanh lọc Thư viện xếp dọc. Hàng so sánh model đưa tên lên trên thanh. Chân hộp thoại xuống dòng khi chật. |
| ≤560px | Thẻ Giải thích, Highlight và Bị từ chối trượt lên từ đáy màn hình. Hộp thoại chiếm gần trọn màn và nút chia đều theo hàng. Nút "Mở PDF" chỉ còn icon. Ẩn nút Tập trung (phím F vẫn dùng được). Hàng đợi xếp một cột. |
| Cao ≤720px | Hộp thoại giữ nút ở đáy, phần thân cuộn được. |

Lỗi đã sửa khi rà soát:
- Trang không tự co lại khi mở thanh bên. Bản React nên theo dõi độ rộng khung bằng `ResizeObserver` thay vì chỉ nghe sự kiện đổi cỡ cửa sổ.
- Thẻ Giải thích bị mất phần đầu khi câu trả lời xong, do việc đặt focus làm thẻ tự cuộn. Cách sửa: tính lại vị trí thẻ và dùng `focus({ preventScroll: true })`.
- Thẻ nổi có thể nằm dưới thanh tiêu đề. Giờ vị trí thẻ được tính theo mép dưới thanh tiêu đề.
- Thông báo nổi bị bóp thành mỗi dòng một chữ ở cửa sổ hẹp. Hai thông báo cũng chồng lên nhau khi mở bài, giờ hiện lần lượt.
- Thanh bôi chọn tràn khỏi màn ở 420px, giờ tự xuống dòng.
- Thư viện ở 420px bị rộng hơn màn hình vì hàng cuộn ngang đẩy lưới ra.

## Câu hỏi còn mở

- Ước tính chi phí nên lấy trung bình từ `result.json` của các lần dịch cũ cùng model, hay chỉ hiện sau lần dịch đầu tiên?
- Có muốn bỏ hẳn chế độ Song ngữ (một cột) không, vì chế độ Song song đã có cuộn đồng bộ và liên kết đoạn?
- Màu highlight có cần xuất ra PDF đúng màu không, hay chỉ cần phân loại trong app?
- Màn chào có nên tự hiện khi app thật không tìm thấy file cấu hình, thay vì chỉ mở từ Cài đặt?
