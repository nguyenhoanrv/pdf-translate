# Nhật ký thay đổi

Mỗi phiên bản phát hành có một mục `## [X.Y.Z]` viết cho người dùng (không chép commit). Mục mới nhất nằm trên cùng, ngay dưới "Chưa phát hành".
Thêm mục này trước khi gắn tag `vX.Y.Z`: CI lấy nó làm ghi chú của bản phát hành, và app hiện nó trong hộp thoại cập nhật.

## [Chưa phát hành]

## [0.2.0] - 2026-12-04

- Tiêu đề trong bản dịch không còn bị thu nhỏ khi câu tiếng Việt dài hơn tiếng Anh: tiêu đề giữ đúng cỡ chữ gốc và kéo dài sang phải tới lề cột.
- Danh sách tài liệu tham khảo giữ nguyên như bản gốc (mỗi mục một dòng, gạch chân đúng chỗ, link bấm được) thay vì bị dồn thành một đoạn rối; mục nào bạn đã tự sửa bản dịch thì vẫn giữ bản sửa của bạn.
- Thẻ Giải thích: câu trả lời dài không còn đè lên dòng giá và các nút; cả thẻ cuộn được.
- Tab Hỏi AI làm lại: câu trả lời luôn hiện đủ (bỏ nút "Xem thêm"), khung chat tự cuộn theo câu trả lời và có nút về cuối, bấm Dừng vẫn giữ phần đã nhận. Ô nhập bị khóa khi lịch sử đang nạp hoặc file `chat.json` hỏng (file hỏng không bị ghi đè). Lịch sử chat cũ vẫn mở được như trước.
- Hỏi AI có thêm lựa chọn **Cả sách**: hỏi về cả cuốn sách, kể cả các trang chưa dịch. Lần hỏi đầu, app lập chỉ mục tìm kiếm của sách ngay trên máy (lần đầu tiên tải thêm một model tìm kiếm nhỏ), có thanh tiến độ và nút Hủy. Câu trả lời ghi nguồn dạng `[tr.51]`, bấm là nhảy tới đoạn đó ở cả hai bên; trang được trích mà chưa dịch có nút "Dịch chương này" mở hộp thoại dịch kèm ước tính chi phí. Khi sách không có câu trả lời, trợ lý nói rõ thay vì đoán.

## [0.1.3] - 2026-12-02

- Màn đọc nhẹ hơn khi cuộn sách dài: không còn ngốn bộ nhớ dần rồi đơ (nhất là trên Linux), và máy bớt nóng khi để yên hoặc cuộn lâu.
- Trang mục lục được vẽ lại trong bản dịch không còn làm mất mục lục điện tử (bookmark) và các liên kết trỏ tới trang đó.
- Trên Linux, dịch file PDF scan nhanh hơn nhiều (không còn bị treo vài phút ở bước lưu PDF).

## [0.1.2] - 2026-12-01

- Thêm bản cho **Linux** (x86_64, Ubuntu 22.04 trở lên và các bản tương đương): tải file `.AppImage` (tự cập nhật trong app) hoặc `.deb` (cập nhật bằng cách tải bản mới và cài lại) ở trang Releases. Cách cài và yêu cầu hệ thống có trong README.
- Người dùng macOS và Windows không cần làm gì: các bản này không đổi chức năng.

## [0.1.1] - 2026-11-30

- App đổi tên thành **Twinlex PDF** và có biểu tượng mới (quyển sách mở với mũi tên từ bản gốc sang bản dịch).
- Các bản dịch và ghi chú nằm cạnh file PDF vẫn đọc được. Danh sách thư viện và cài đặt của app (model, khóa) không chuyển sang vì app đổi mã định danh: bạn thêm lại sau khi cập nhật.
- Trên Windows, bản mới cài vào thư mục mới, bạn có thể gỡ bản "PDF Translate" cũ. Trên macOS, bản cài mới tự thay bản cũ khi cài bằng `install-local.sh`.
- Ghi chú và dữ liệu của các phiên bản trước vẫn mở được ở các bản sau (app tự nâng định dạng file khi đọc).

## [0.1.0] - 2026-11-30

- Bản đầu tiên: đọc song song PDF gốc và bản dịch tiếng Việt, bôi nổi bật và ghi chú, hỏi đáp về đoạn đang đọc, sửa bản dịch và dựng lại PDF.
- App tự kiểm tra bản mới và cập nhật ngay trong app.
