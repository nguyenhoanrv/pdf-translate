# Brainstorm: dịch dần sách dài theo chương

Ngày 2026-11-23. Người dùng chọn tính năng này sau khi `optimization.pdf` (634 trang) mới được dịch có trang 22–23.

## Hiện trạng (đã kiểm)

- Một lần dịch với `--pages` cho ra PDF mono và dual đủ 634 trang: trang được chọn là tiếng Việt, các trang khác giữ nguyên tiếng Anh. File mono của `optimization.pdf` nặng 18 MB.
- Mỗi lần dịch thường bắt đầu với bộ nhớ dịch trống (chỉ nạp `translations.json` cũ khi có chỗ sửa tay), và `translations.json`, `paragraphs.json` chỉ còn các đoạn của lần đó. Dịch dải trang mới vào cùng thư mục thì phần đã dịch bị mất khỏi PDF và khỏi bộ nhớ.
- Dấu vân tay của lượt 0 có `pages`, nên mỗi dải trang rút một bảng thuật ngữ riêng: không có bảng dùng chung cho cả cuốn.
- Dựng lại dùng `--pages` của lần trước và chạy lại BabelDOC trên mọi trang đã dịch.
- `optimization.pdf` có mục lục PDF với 249 mục, trong đó 29 mục cấp 1. Hai trang tốn 0,026 USD và 102 giây.

## Lựa chọn của người dùng (2026-11-23)

1. Chọn phần cần dịch theo chương hoặc mục trong mục lục; sách không có mục lục thì gõ dải trang.
2. Chỉ dịch khi người dùng bấm; không tự dịch chương kế.
3. Hộp Dịch luôn hiện ước tính số trang, USD và thời gian; bấm Dịch là chạy, không hỏi thêm.
4. Trang chưa dịch ở khung bản dịch hiện trang gốc, kèm băng "Chương này chưa dịch" và nút "Dịch chương này".

## Hợp đồng

**Outcome.** Với một cuốn sách đã mở, người dùng chọn một hay nhiều chương, thấy ước tính, bấm Dịch, và phần mới được nối vào cùng một bản dịch của cả cuốn. Phần đã dịch, highlight, ghi chú, chat và chỗ sửa không đổi. Bảng thuật ngữ lớn dần theo cuốn sách và giữ nguyên các thuật ngữ đã dùng.

**Constraints.**
- Ngân sách vài USD mỗi tuần: lần dịch thêm chỉ gọi LLM cho trang mới.
- Xây trên `pdf2zh_next` / BabelDOC qua CLI và API công khai, không import nội bộ BabelDOC.
- Hợp đồng JSONL giữ nguyên: chỉ có các `stage` ocr, glossary, translate.
- PDF mono và dual vẫn có đúng số trang và kích thước trang của bản gốc, vì đồng bộ cuộn dựa vào điều này.
- Tài liệu ngắn dịch một lần như hiện nay không đổi hành vi.

**Non-goals.** Tự dịch chương kế hoặc dịch cả cuốn chạy nền; bảng thuật ngữ dùng chung giữa nhiều cuốn; gộp nhiều PDF thành một cuốn; ngưỡng chi phí phải xác nhận; đổi luồng "Dịch lại" toàn bộ.

**Acceptance criteria.**
1. Trên `optimization.pdf`: dịch chương 1, sau đó dịch chương 2 trong một lần khác. Kết quả là một bản dịch có cả hai chương bằng tiếng Việt, các trang còn lại là tiếng Anh, và chữ của chương 1 giống hệt trước khi thêm chương 2.
2. Lần thêm chương 2 không gọi LLM cho đoạn nào của chương 1, và thời gian chạy không quá 1,3 lần thời gian dịch riêng chương 2.
3. Highlight, ghi chú và chỗ sửa trên chương 1 còn nguyên sau khi thêm chương 2, không có highlight nào chuyển sang "cần xem lại".
4. Thuật ngữ đã có từ chương 1 giữ nguyên bản dịch khi thêm chương 2; thuật ngữ người dùng sửa áp cho mọi chương.
5. Hộp Dịch hiện ước tính trước khi chạy; chi phí thật của hai chương thử nằm trong khoảng ±50% của ước tính.
6. Trang chưa dịch có băng báo và nút "Dịch chương này", và nút đó chọn sẵn đúng chương.
7. Sửa một đoạn ở chương 1 rồi dựng lại chỉ chạy lại phần chương 1, không chạy lại các chương khác.
8. Mọi test hiện có vẫn qua.

## Các cách làm

**A. Dịch lại cộng dồn.** "Dịch thêm" chạy như dựng lại với `--pages` là hợp của các trang cũ và mới; trang cũ lấy từ bộ nhớ dịch, chỉ đoạn mới gọi LLM.
- Phụ thuộc nhất vào: thời gian chạy lại BabelDOC trên mọi trang đã dịch là chấp nhận được.
- Hỏng trước khi: sách đã dịch nhiều. Dựng lại BERT 16 trang mất 81 giây, khoảng 5 giây mỗi trang, nên 300 trang đã dịch tốn khoảng 25 phút cho mỗi lần thêm chương và mỗi lần "Lưu và dựng lại". Tiêu chí 2 và 7 không đạt.

**B. Ghép từng phần (khuyến nghị).** Mỗi lần dịch thêm chạy BabelDOC chỉ trên trang mới, trong thư mục tạm; sau đó thay đúng các trang đó vào PDF mono và dual của cả cuốn (cách `tocpage` đã thay trang), gộp `translations.json`, thay các bản ghi của những trang đó trong `paragraphs.json`, và ghi lại tập trang đã dịch. Dựng lại chỉ chạy lại những phần có đoạn bị sửa, hoặc có thuật ngữ đã sửa.
- Phụ thuộc nhất vào: trang BabelDOC dựng cho một dải trang con ghép được vào file của cả cuốn mà không lỗi (font, link, đoạn nằm vắt qua ranh giới hai phần).
- Hỏng trước khi: đoạn vắt qua trang cuối của một chương bị dịch hai lần hoặc lệch giữa hai phần; link nội bộ trỏ sang phần khác bị mất (`insert_pdf` bỏ link ra ngoài dải được chép, `tocpage` đã phải gắn lại); file phình to vì mỗi phần nhúng một bộ font Noto riêng; chế độ dual xen kẽ trang.
- Kiểm bằng một spike ở phase 1, trước khi làm giao diện.

**C. Mỗi chương một tài liệu riêng.** Mỗi chương là một thư mục bản dịch riêng; trình đọc tự chuyển file theo trang.
- Phụ thuộc nhất vào: trình đọc chuyển file liền mạch.
- Hỏng trước khi: tìm kiếm, mục lục, chat, xuất ghi chú và thư viện đều phải biết nhiều file cho một cuốn. Chi phí đổi lớn nhất.

## Trade-offs

- A nhỏ nhất và dùng lại gần hết đường dựng lại, nhưng chậm dần theo số trang đã dịch; với sách hàng trăm trang, nó trượt hai tiêu chí về thời gian.
- B giữ thời gian tỷ lệ với chương mới, nhưng thêm một bước ghép PDF và gộp sidecar có rủi ro ở ranh giới chương; spike trả lời rủi ro này trước khi làm phần còn lại. Nếu spike thất bại, B lùi về A mà không mất phần giao diện (chọn chương, ước tính, băng báo dùng chung cho cả hai).
- C bị loại: tách tài liệu làm vỡ mọi tính năng đang giả định một PDF cho một cuốn.

Better approaches: none — B là cách người dùng mô tả ("nối vào bản dịch đã có"); A được giữ làm đường lùi.

## Bảng thuật ngữ

Lượt 0 chạy trên trang mới, rồi gộp vào bảng của cuốn sách: thuật ngữ đã có (kể cả chỗ người dùng sửa) giữ nguyên, chỉ thêm thuật ngữ mới. Dấu vân tay của bảng không còn khóa theo một dải trang.

## Ước tính chi phí

Ước tính từ số ký tự của các trang được chọn nhân với USD trên mỗi ký tự của các lần dịch trước của chính cuốn sách đó; chưa có lần nào thì dùng hệ số từ BERT (0,27 USD cho 16 trang). Thời gian ước tính theo cùng cách. Đây là ước lượng; tiêu chí 5 kiểm nó trên dữ liệu thật.

## Rủi ro chưa giải

1. Đoạn vắt qua trang cuối của một phần: cần quy tắc cắt ranh giới (ví dụ phần luôn kết thúc ở trang cuối của mục lục chương, và đoạn vắt trang được dịch ở phần chứa trang đầu của nó).
2. Kích thước file khi ghép nhiều phần.
3. Trang mục lục của sách (`tocpage`) chỉ được vẽ lại khi nằm trong một phần được dịch.
4. Kiểm bằng model thật cần ngân sách thí nghiệm; mức trần sẽ hỏi khi validate plan.
