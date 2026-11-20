# Spike: hai PDF cuộn đồng bộ trên Tauri 2 + PDF.js

Ngày: 2026-11-20. Kết luận: **đi tiếp với Tauri + PDF.js**, kèm hai điểm theo dõi (bộ nhớ khi cuộn rất nhanh, và chưa thử bằng thiết bị cuộn thật).

## Cách đo

Bộ đo tự động (`app/src/spike/autotest.ts`) chạy bên trong WKWebView thật của ứng dụng Tauri, ghi kết quả ra file qua lệnh Rust `spike_report`. Bộ nhớ lấy từ tiến trình `com.apple.WebKit.WebContent` mới sinh ra sau khi mở app, bằng `ps` (RSS) và `footprint` (bộ nhớ vật lý), do `spike-driver.py` lấy mẫu ở từng checkpoint. Chạy trên cả `npm run tauri dev` và bản release (`tauri build --no-bundle`, nạp qua giao thức `tauri://`). Máy: macOS 26, Tauri 2.12, pdfjs-dist 6.5.438, React 19, Vite 8.

## Kết quả theo tiêu chí

| Tiêu chí | Kết quả | Đạt |
|---|---|---|
| `npm run tauri dev` chạy không cần sửa tay file sinh ra | Chạy được sau khi cài Rust; chỉ thêm plugin, quyền, cửa sổ | Đạt |
| Worker PDF.js trong WKWebView | Chạy cả ở dev (`http://localhost`) lẫn release (`tauri://`); mở PDF từ bytes bằng `plugin-fs` `readFile`, không cần `convertFileSrc` | Đạt |
| Cùng trang, lệch đỉnh trang ≤ 20 px (BERT gốc vs mono, 200 lần cuộn ngẫu nhiên hai chiều) | Lệch tối đa **1 px**, 0 lần khác trang | Đạt |
| Đổi zoom một khung (150%) rồi cuộn | 0 lần khác trang, lệch phần lẻ trang 0 (60 lần) | Đạt |
| Không dao động | Cuộn đều 8 giây xuống và 8 giây lên, mỗi chiều dẫn đầu; khung theo dõi không bao giờ đổi chiều kéo dài. Mỗi lượt đổi hướng có đúng một bước ngược 25 px (một bước của bộ đo) | Đạt với bộ đo lập trình |
| Tắt đồng bộ thì hai khung độc lập | Khung phải đứng yên khi khung trái cuộn | Đạt |
| PDF 320 trang mở dưới 3 giây | 113–258 ms tới khi trang đầu dựng xong (một lần 259 s do máy đang biên dịch Rust song song, không tính) | Đạt |
| `getOutline()` trên mono Attention trả 22 mục | 7 mục gốc, **22 mục tính cả mục con** | Đạt |
| Tìm "chú ý" trong khung dịch có kết quả và tô sáng | **76 kết quả**, có tô sáng trong lớp chữ (19 phần tử `.highlight` trên các trang đang dựng); kết quả như nhau khi bật và tắt khớp dấu | Đạt |
| Bộ nhớ WebKit sau ba lượt cuộn hết 320 trang ≤ 600 MB, không tăng đều | Bản release, chạy riêng: bộ nhớ vật lý 248 MB sau khi mở, 597 → 746 → 680 MB sau ba lượt, 668 MB sau 35 giây rảnh (RSS 599 → 751 → 783 MB). **Đi ngang, không tăng đều, nhưng nhỉnh hơn 600 MB** | Chưa đạt trọn |
| Cuộn bằng chuột, trackpad, kéo thanh cuộn 30 giây | **Chưa thử bằng thiết bị thật** (không điều khiển được chuột từ bộ đo) | Chưa kiểm |

## Điều cần biết

- Bộ đo cuộn 2500 px mỗi khung hình khi quét tài liệu, nhanh hơn nhiều so với người dùng thật; con số bộ nhớ vì thế là cận trên. Tài liệu thử là BERT lặp 20 lần với font dùng chung (bản sao với font nhân đôi tốn thêm: 1 GB). Chưa có sách thật 300 trang để so.
- Khi chạy liền sau các bài thử đồng bộ (hai khung, zoom 150%, 200 lần nhảy ngẫu nhiên), tiến trình WebKit ở mức 1,7 GB và giữ nguyên trong suốt phần cuộn tài liệu lớn. Nối `renderingQueue.onIdle` để pdf.js dọn khi rảnh không làm số này giảm (WebKit giữ lại bộ nhớ đã cấp). Nếu người dùng báo ngốn RAM thì đây là chỗ cần tối ưu tiếp: giảm kích thước canvas, hoặc đóng và mở lại viewer khi đổi tài liệu.
- Chống vòng lặp phản hồi: nhớ `scrollTop` vừa đặt cho khung đích và bỏ qua sự kiện scroll có đúng giá trị đó, gom theo `requestAnimationFrame`. Đồng bộ theo (chỉ số trang, phần lẻ chiều cao trang) nên khác zoom vẫn đúng trang.
- `getDocument` trả loading task; huỷ tài liệu là `task.destroy()` chứ `PDFDocumentProxy` không có `destroy()` ở bản 6.x.
- React StrictMode ở dev gắn rồi gỡ rồi gắn lại; mọi thứ khởi tạo viewer phải tách được theo vòng đời effect, nếu không sẽ thao tác trên viewer đã bị gỡ khỏi DOM (biểu hiện: `offsetParent is not set`).
- Cài Rust bằng `rustup` với `--no-modify-path`; lệnh build cần `PATH` có `~/.cargo/bin`.

## Quyết định

Người dùng đã chấp nhận mức bộ nhớ 0,6 đến 0,8 GB khi cuộn rất nhanh tài liệu 320 trang cho v1 (2026-11-20). Nếu sau này có phản hồi ứng dụng nặng, hướng giảm là hạ kích thước canvas hoặc đóng rồi mở lại viewer khi đổi tài liệu.

Tiếp tục sang phase 3. Phương án dự phòng SwiftUI + PDFKit không cần dùng. Mã spike (`app/src/spike/`, `app/src-tauri/src/spike.rs`) được gỡ khi dọn ở phase 3, trừ khi cần đo lại.
