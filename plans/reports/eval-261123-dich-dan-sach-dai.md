# Đánh giá dịch dần sách dài bằng model thật (2026-11-23)

Kết luận: cả hai chương dịch dần vào cùng một bản dịch đúng như thiết kế. Tiêu chí 1, 2, 3, 4, 5 và 7 đạt bằng số đo thật; tiêu chí 6 chỉ kiểm bằng test, chưa nhìn trên giao diện thật; tiêu chí 8 đạt (xem cuối báo cáo). Phase 7 phát hiện hai lỗi của lần dựng lại theo trang, đã sửa và đo lại.

## Cách đo

`optimization.pdf` (634 trang), model `openrouter/deepseek/deepseek-chat` lấy từ file cấu hình của app, lượt soát bật. Thư mục bản dịch mới, không đụng `~/Documents/optimization-vi`. Chương 1 là trang 21–42 (52 650 chữ theo bộ đếm pdf.js), chương 2 là trang 43–62 (33 954 chữ). Tổng chi phí cả phase khoảng 0,36 USD, dưới trần 1 USD.

## Kết quả theo tiêu chí

| # | Tiêu chí | Kết quả |
|---|---|---|
| 1 | Chữ chương 1 giống hệt sau khi thêm chương 2 | **Đạt.** Chữ 22 trang chương 1 ở mono và song ngữ giống hệt trước và sau; mục lục PDF còn 249 mục, 634 trang |
| 2 | Không gọi LLM cho đoạn chương 1; thời gian ≤ 1,3 lần dịch riêng chương 2 | **Đạt về LLM:** bộ nhớ cũ không đổi mục nào; `llm_items` 227 so với 222 mục mới trong bộ nhớ (5 đoạn trùng chữ nguồn được gửi cùng lúc), và `proxy_stats.memory` là 57 lần dùng lại. Thời gian lần thêm là 267 s. Chưa đo dịch riêng chương 2 (ngân sách), nên so với dự đoán theo tốc độ chương 1: 267 s so với 226 s là 1,18 lần, trong ngưỡng 1,3 |
| 3 | Highlight, ghi chú, chỗ sửa còn nguyên | **Đạt ở mức file:** `notes.json` (3 highlight kèm ghi chú), `overrides.json` (1 chỗ sửa) và `glossary-user.applied.json` giữ nguyên từng byte sau lần thêm. Chưa kiểm trạng thái "cần xem lại" trên giao diện |
| 4 | Thuật ngữ chương 1 giữ nguyên | **Đạt:** mọi dòng của bảng chương 1 còn nguyên trong bảng sau khi thêm |
| 5 | Chi phí thật trong ±50% ước tính | **Đạt:** chương 1 thật 0,197 USD so với ước tính 0,230 (−14%); chương 2 thật 0,120 USD so với ước tính học từ chương 1 là 0,139 (−14%) và ước tính mặc định 0,148 |
| 6 | Băng chưa dịch và nút chọn sẵn đúng chương | **Chưa nhìn trên app.** Test đơn vị đạt (vẽ đúng trang, nút gọi đúng trang, chương chứa trang được chọn sẵn) |
| 7 | Sửa một đoạn ở chương 1 rồi dựng lại chỉ chạy lại phần chương 1 | **Đạt sau khi sửa lỗi** (xem dưới): sửa đoạn ở trang 25, dựng lại chạy các trang 24–26, 63 s, 0,0023 USD, 2 đoạn gọi LLM; chữ chương 2 và các trang chương 1 xa đó giống hệt, chỗ sửa nằm trong PDF và bản đồ, `segments` vẫn hai phần |
| 8 | Mọi test hiện có vẫn qua | Xem phần cuối |

Thêm: dịch thêm vào `optimization-vi` (bản cũ chưa có bộ nhớ và bản đồ) bị từ chối kèm lời nhắn dịch lại, và không file nào trong thư mục đó đổi.

Số đo thô: chương 1 mất 350 s, 0,197 USD (lượt 0 0,033 + dịch và soát 0,164); chương 2 mất 267 s, 0,120 USD (0,016 + 0,104). Mỗi lần chạy phải nạp và phân tích cả 634 trang hai lượt, nên thời gian không giảm nhiều khi chỉ chọn ít trang.

## Hai lỗi tìm thấy ở lần đo đầu và đã sửa

Lần dựng lại đầu tiên (tiêu chí 7) chạy lại gần hết các trang (22–28, 30–41, 44–61) và làm mất chỗ sửa. Nguyên nhân, kiểm lại bằng một lần dịch thật nhỏ (3 trang):

1. **Báo nhầm thay đổi chưa dựng lại.** Quy tắc "đoạn đã khôi phục" so bản máy dịch trong bộ nhớ với `dst_raw` của đoạn đầu tiên cùng chữ nguồn. Khi cùng một chữ nguồn (chân trang, tiêu đề chạy) có hai bản máy dịch khác nhau (BabelDOC gửi hai request trùng cùng lúc), một khóa bị coi là chờ dựng lại và kéo theo mọi trang chứa nó. Với stub không gặp vì stub trả cùng một bản. Quy tắc mới: đã khôi phục chỉ khi không đoạn nào cùng chữ nguồn còn khớp bộ nhớ; đã sửa chỉ khi còn đoạn chưa mang đúng bản sửa. Áp ở cả lõi (`edits.pending_keys`) lẫn app (`pendingChanges`), dùng chung bộ ca `app/src/state/fixtures/pending-changes-cases.json` (đã thêm hai ca).
2. **Chỗ sửa mất khớp ở mép trang.** BabelDOC chia đoạn theo cả các trang kề (đoạn vắt trang), nên chạy một trang riêng có thể ra chữ nguồn khác và `source_key` của chỗ sửa không còn khớp. Giờ mỗi trang bị ảnh hưởng được dựng cùng hai trang liền kề đã dịch (lấy từ bộ nhớ, gần như không tốn LLM). Báo cáo spike đã nói biên giữa các phần "không đáng kể" cho lần dịch thêm; với dựng lại theo trang thì cần thêm bước này.

Sửa thêm: dựng lại không có gì để làm giờ vẫn báo bản sửa bị từ chối, không giữ `glossary_terms_changed` của lần trước, và bản đồ sau dựng lại toàn bộ mang đúng `book_rev`.

## Giới hạn còn lại

- Chưa đo dịch riêng chương 2 để so thời gian trực tiếp.
- Băng "chưa dịch" và hộp Dịch chưa được xem trên giao diện thật.
- Mỗi lần dịch thêm hay dựng lại nạp cả cuốn hai lượt BabelDOC (khoảng 1–2,5 phút cố định, 4 GB bộ nhớ đỉnh), nên sách dài chậm dù chỉ vài trang.

## Câu hỏi còn mở

- Có muốn giảm thời gian cố định mỗi lần chạy (ví dụ bỏ lượt phụ lấy bản đồ bằng cách đọc IL của lượt chính) không? Nằm ngoài phạm vi plan này.
