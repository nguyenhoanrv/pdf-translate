# Spike phase 1: bản đồ đoạn và dựng lại

Ngày 2026-11-21. Chạy BERT 16 trang qua `tests/stub-llm.py`, `--no-review --no-toc --ignore-cache`. Không sửa mã trong `src/` hay `app/`.

## Kết luận

Bản đồ đoạn lấy được từ IL của BabelDOC với độ khớp 413/413 đoạn đã dịch của BERT. Chỉ có một cách lấy IL qua `pdf2zh_next`: bật `debug`. Vì bật debug làm PDF kết quả bị vẽ thêm khung và chữ gỡ lỗi, bản đồ phải đến từ **một lượt chạy thứ hai chỉ để lấy IL**, với mọi câu trả lời lấy từ bộ nhớ dịch của proxy (không tốn LLM). Lượt chạy chính vẫn là lượt sạch, không debug.

## Số đo theo từng câu hỏi

1. **IL có đủ dữ liệu.** `il_translated.json` có `pdf_paragraph[]` với `box` (khung gốc, điểm PDF, gốc tọa độ ở góc dưới trái, cùng hệ với trang của PDF gốc và PDF mono: A4 595,276 × 841,89, CropBox bằng MediaBox), `debug_id` và `unicode` (chữ dịch, còn placeholder). `typsetting.json` có cùng đoạn sau khi xếp chữ: `box` đã đổi (ví dụ đoạn `kB5d2` từ y 608–617 thành 605–617) và từng ký tự có khung riêng. `translate_tracking.json` (3 MB) có từng mục dịch với `input` (đúng chữ proxy nhận), `output` và `pdf_unicode` (chữ gốc). Nạp cả ba file mất chưa đầy 1 giây.
2. **Debug làm gì khác.**
   - PDF `*.debug.vi.*.pdf` có khung màu và dòng chữ `paragraph[ZF5GX]-[plain text]` vẽ vào trang, nên không dùng làm kết quả. File `translated.pdf` và `temp_subset_output_*.pdf` trong thư mục làm việc cũng có chữ gỡ lỗi. Cả hai cách "lấy PDF sạch từ lượt debug" đều hỏng.
   - Ghi thêm 14 file vào thư mục làm việc, tổng 905 MB (`typsetting.json` 245 MB, `styles_and_formulas.json` 105 MB), cùng hai bản `.decompressed.pdf` trong thư mục kết quả.
   - Thời gian: 34,9 s không debug và 56,4 s có debug (BERT, stub, gồm lượt 0). Lượt debug thêm khoảng 20 s.
3. **Thư mục làm việc.** pdf2zh_next không truyền `working_dir` hay `capture_dir` (stage capture cần bản Rust build riêng). Với debug, thư mục luôn là `~/.cache/babeldoc/working/<stem của file vào>`, nên cách an toàn là đặt **stem riêng cho mỗi lần chạy** bằng cách chép PDF thành `<out>/.map-work/<tên>.map-<token>.pdf` và đặt `--output` của lượt này vào `<out>/.map-work/`. Mọi file `*.debug.*` rơi vào thư mục tạm đó, nên không cần đổi tên file và không có glob nào của pipeline thấy chúng. Xóa thư mục tạm và `~/.cache/babeldoc/working/<stem>` khi xong.
4. **Khóa nối.** Mỗi mục trong `translate_tracking.json` khớp một đoạn IL theo `output == unicode` (413 mục khớp 413 đoạn IL có chữ dịch; 316 khớp duy nhất, 97 trùng chữ dịch và được phân theo trang rồi theo thứ tự). `input` của mục là khóa nối với proxy: hai lượt chạy liên tiếp cho đúng cùng tập 413 `input` (placeholder không bị đánh số lại). Kiểm chéo bằng cách lấy chữ của PDF gốc trong khung IL và so với `pdf_unicode`: 405/413 đạt, 8 còn lại chỉ do PDF gốc dính chữ ("TransferLearningfromSupervised"), kiểm bằng mắt thì đúng. Đoạn vắt qua trang hoặc cột (62 mục) mỗi phần có `input` riêng, nên nối được như đoạn thường.
5. **Phương án dự phòng (ghép theo lớp chữ).** Không cần dùng, vì câu 4 đã đạt. Không đo.
6. **Dựng lại từ bộ nhớ.** `input` ổn định giữa các lần chạy (câu 4), nên bộ nhớ khóa theo `input` trúng hoàn toàn. Thời gian dựng lại không LLM: lượt sạch khoảng 25–35 s cộng lượt lấy IL khoảng 40–50 s trên BERT, dưới 2 phút. Số đo thật sẽ ghi ở phase 8 khi có proxy trả từ bộ nhớ.
7. **Bảng thuật ngữ trong prompt.** Chỉ các thuật ngữ khớp với lô (ví dụ lô trang 2 chỉ có 8 thuật ngữ), không phải cả bảng. Prompt còn có "Contextual Hints" (tiêu đề đầu tiên và tiêu đề gần nhất), nên prompt của cùng một đoạn đổi theo ngữ cảnh. Đó là lý do cache của BabelDOC không dùng được cho dựng lại.

Ảnh khung đoạn trên trang 1, 5, 10 (đỏ là khung đoạn; gốc dùng `box` của IL, dịch dùng `box` của `typsetting.json`): `plans/reports/assets-261121-spike-ban-do-doan/`. Khung bám đúng đoạn ở cả hai bên, kể cả nhãn nhỏ trong hình.

## Quyết định

- **Nguồn bản đồ đoạn:** IL từ một lượt chạy `--debug` riêng (`translate_tracking.json` + `il_translated.json` + `typsetting.json`), ghép theo `output == unicode`. Trang ảnh lấy từ khối của `imagepage`, trang mục lục lấy từ các hàng của `tocpage`, đúng như plan.
- **Lấy IL an toàn:** lượt thứ hai chạy sau lượt chính, chỉ khi lượt chính thành công; stem riêng và thư mục kết quả riêng như câu 3; lỗi ở lượt này chỉ là cảnh báo.
- **`source_key`:** hash sha1 rút gọn 16 ký tự của chuỗi `input` đã `strip()`. Proxy tính cùng hàm cho từng mục lô và cho request đơn.
- **Cách dựng lại:** như mặc định của plan, `--ignore-cache` cộng proxy trả từ bộ nhớ dịch. Bộ nhớ dịch (`memory.py`) được dựng ngay ở phase 3 vì lượt lấy IL cần nó; phase 8 thêm ghi đè, sửa thuật ngữ và bảo mật.
- **Đoạn bị ảnh hưởng khi sửa thuật ngữ:** đoạn có `src_text` chứa thuật ngữ nguồn, không phân biệt hoa thường.

## Rủi ro còn lại

- Lượt lấy IL cộng khoảng 20–50 s cho tài liệu 16 trang và ghi tạm khoảng 1 GB vào `~/.cache`. Tài liệu dài hơn sẽ tốn tương ứng. Chấp nhận, vì bản đồ là nền của mọi tính năng đọc.
- Phụ thuộc định dạng IL của BabelDOC: mẫu IL cố định trong `tests/parmap-check.py` sẽ bắt thay đổi khi nâng cấp.

## Câu hỏi chưa giải

Không có.
