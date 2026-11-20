# Triển khai đường vẽ lại trang ảnh

Ngày 2026-11-20. Làm trọn sáu phase của plan `261120-0743-trang-anh-ve-lai-chu`: Vision đọc chữ, gộp khối và nhận dạng kiểu chữ, dịch qua lớp tiếng Việt cũ, vẽ lại, nối vào pipeline, đo chất lượng.

Kết quả đo: 9/9 trang slide đường mới thắng chấm mù, chi phí 0,56 đến 0,77 lần đường cũ; sách scan chỉ thắng 1/4 trang nên `auto` giữ sách scan ở đường cũ.

Điều rút ra:

- Nhận dạng độ đậm bằng so khớp font không ổn (font slide đậm hơn Noto Regular); đo độ dày nét chia cho cỡ em tách sạch (chữ thường 0,10 đến 0,123, chữ đậm 0,13 đến 0,17). Họ serif cũng phải so từng từ chứ không so cả dòng.
- Loang màu tìm vật chứa phải xuất phát từ màu nền chiếm đông nhất trong khung Vision và chọn đúng điểm ảnh có màu sát nền (nhiễu JPEG làm vùng loang chỉ còn 4 điểm); lấy điểm ngoài khung làm nút ôm sát chữ bị trượt sang nền thẻ.
- Dò vật cản khi nới khung phải bỏ qua nhiễu JPEG quanh chữ (chỉ tính điểm lệch màu mạnh và đường kẻ mảnh theo độ tương phản cục bộ).
- Giữ nguyên byte ảnh gốc và phủ mảng PNG nhỏ thay vì nén lại cả trang: JPEG gốc 250 KB mỗi trang, nén PNG lại sẽ vượt 1,5 lần.
- Hai phiên làm việc cùng một thư mục: phiên khác (mục lục) sửa `pipeline.py` và `cli.py` giữa chừng; thay cả hàm `_translate` đã làm mất bước mục lục của họ, phát hiện nhờ `git log` rồi khôi phục. Lần sau đọc lại `git diff HEAD` của file dùng chung trước khi ghi đè.
- Rà soát mã tìm ra lỗi thật: PyMuPDF và pdfium bị gọi từ nhiều luồng, trang xoay vẽ sai chỗ, bước mục lục chạy hai lần với `--glossary`, trang ảnh rơi vào BabelDOC không OCR khi tài liệu chưa đủ 80% trang ảnh. Đã sửa; trang xoay hiện bị loại khỏi đường mới.
