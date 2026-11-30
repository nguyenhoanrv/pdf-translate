# Nhật ký thay đổi

Mỗi phiên bản phát hành có một mục `## [X.Y.Z]` viết cho người dùng (không chép commit). Mục mới nhất nằm trên cùng, ngay dưới "Chưa phát hành".
Thêm mục này trước khi gắn tag `vX.Y.Z`: CI lấy nó làm ghi chú của bản phát hành, và app hiện nó trong hộp thoại cập nhật.

## [Chưa phát hành]

- App đổi tên thành **Twinlex PDF** và có biểu tượng mới. Các bản dịch và ghi chú nằm cạnh file PDF vẫn đọc được. Danh sách thư viện và cài đặt của app (model, khóa) không chuyển sang, bạn thêm lại sau khi cập nhật. Trên Windows, bản mới cài vào thư mục mới, bạn có thể gỡ bản "PDF Translate" cũ.

## [0.1.0] - 2026-11-30

- Bản đầu tiên: đọc song song PDF gốc và bản dịch tiếng Việt, bôi nổi bật và ghi chú, hỏi đáp về đoạn đang đọc, sửa bản dịch và dựng lại PDF.
- App tự kiểm tra bản mới và cập nhật ngay trong app.
