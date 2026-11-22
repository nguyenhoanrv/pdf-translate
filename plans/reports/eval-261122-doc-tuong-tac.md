# Đánh giá plan "Đọc tương tác" so với tiêu chí chấp nhận

Ngày 2026-11-22. Plan `plans/261120-1648-doc-tuong-tac/`. Máy chủ LLM giả (`tests/stub-llm.py`) thay model thật ở mọi phép đo dưới đây; không gọi LLM thật, không tốn tiền.

## Kết luận

Chín phase đều đã làm, trừ việc đọc thử bằng tay của phase 6 (cần người dùng, xem `dogfood-261120-doc-tuong-tac.md`). Tám trên mười tiêu chí đạt bằng số đo hoặc test tự động; hai tiêu chí cần key và model thật (tiêu chí 2, và phần "thật" của tiêu chí 6) chưa đo được. Chưa có lần kiểm nào trong cửa sổ `.app` thật, vì người dùng từ chối cấp quyền điều khiển cửa sổ.

## Từng tiêu chí

| # | Tiêu chí | Kết quả | Bằng chứng |
|---|---|---|---|
| 1 | Sáng chéo đúng ít nhất 95% trên 40 đoạn BERT ngẫu nhiên | **Đạt theo phép đo tự động**: 40/40 đoạn đúng ở chiều gốc, 39/40 ở chiều dịch (chữ trong khung khớp chữ của đoạn); 40 đoạn chọn bằng seed cố định trong bản đồ 413 đoạn của BERT đầy đủ | Số đo ngày 2026-11-22 (script ở scratchpad của phiên). Đây là kiểm hình học và chữ, chưa phải kiểm bằng mắt trên giao diện thật; đoạn sai duy nhất là một tiêu đề cột bảng nhỏ |
| 2 | Chữ đầu của Explain trong 3 giây (trung vị 5 lần) | **Chưa đo với model thật**. Với stub: 0,17 giây tới delta đầu (tiến trình đã sẵn sàng, `tests/assist-smoke.py`) | Cần key thật: việc đọc `.env` của repo bị chặn chờ người dùng duyệt. Lõi khởi động mất khoảng 2 giây (nạp litellm), nên tiến trình trợ lý chạy thường trực để câu hỏi đầu tiên không phải chờ |
| 3 | Sửa tay một đoạn rồi dựng lại BERT tối đa 2 phút, `llm_items` 0, chi phí 0 USD; có cả tài liệu có trang mục lục | **Đạt**: BERT 16 trang dựng lại sau khi sửa 1 đoạn mất 81 giây, `llm_items` 0, `cost_usd` 0, không có request nào tới LLM (kể cả lời gọi thử "Hello" của pdf2zh_next, được trả cục bộ khi dựng lại). Trang mục lục: sửa một hàng rồi dựng lại cũng 0 lần gọi LLM | `tests/rebuild-check.py` (cả BERT, mục lục, slide ảnh, tài liệu trộn) |
| 4 | Sửa một thuật ngữ rồi dựng lại: `llm_items` bằng số đoạn chứa thuật ngữ | **Đạt**; dựng lại lần nữa không đổi gì thì 0; đổi tiếp hoặc xóa thuật ngữ thì tính lại | `tests/rebuild-check.py` |
| 5 | Key sai không lộ qua log hay sự kiện; `.env` lạ cạnh PDF hay ở gốc repo không đổi nơi gửi key hay model | **Đạt**: stdout (sự kiện), stderr, `run.log`, `result.json` đều không chứa key khi nhà cung cấp trả 401 kèm key; file cấu hình ở thư mục làm việc không được nạp (`LITELLM_MODE=PRODUCTION`, Rust dọn môi trường và luôn truyền `--env-file`) | `tests/redact-check.py`, `tests/assist-smoke.py`, test tích hợp Rust của phase 2 |
| 6 | Mở `PDF Translate.app` từ /Applications, dịch, đọc và hỏi được không cần terminal | **Một phần**: bản release build và cài vào /Applications (65 giây), app mở và chạy; chưa thao tác trong cửa sổ thật. PDF.js chạy đúng dưới CSP của app (không có vi phạm) | `plans/reports/phase02-…`, `dogfood-261120-doc-tuong-tac.md` |
| 7 | Highlight, ghi chú, chat còn nguyên sau khi đóng rồi mở lại và sau khi dựng lại; highlight bên dịch nằm đúng chữ hoặc "cần xem lại" | **Đạt ở mức test và shim**: ghi nguyên tử qua Rust, hàm bám lại `rebindHighlights` có test cho chữ còn nguyên, đổi vị trí, biến mất, đoạn biến mất, chữ lặp; luồng sau dựng lại được test trên bản đồ BERT thật | `npm test` (290), `cargo test` (74), ảnh chụp qua shim |
| 8 | Chỗ sửa đoạn và thuật ngữ còn nguyên sau "Dịch lại" với `--ignore-cache` hoặc model khác | **Đạt**, kể cả khi không dùng `--ignore-cache` (review phát hiện cache BabelDOC che chỗ sửa; đã sửa: có chỗ sửa thì cache bị bỏ qua và bộ nhớ dịch cùng model thay vào đó) | `tests/rebuild-check.py` |
| 9 | Đọc tài liệu khác trong lúc hàng đợi dịch; khung dịch đang đọc không bị thay; file nền xong thì hiện trong thư viện | **Đạt ở mức test**: `job_id` trên mọi sự kiện, hai job liên tiếp, hủy job đang chạy rồi job kế chạy (test tích hợp Rust), máy trạng thái hàng đợi (test đơn vị), ảnh chụp qua shim | `cargo test … --ignored`, `npm test` |
| 10 | Test hiện có vẫn qua | **Đạt**: `npm test` 290, `cargo test` 74 (cộng tích hợp), `progress-json-smoke`, `toc-page-check` | Xem mục "Số test" |

## Số đo khác

- Bản đồ đoạn của BERT 16 trang: 413 đoạn; lượt phụ lấy IL mất khoảng 50 giây trên 85 giây tổng (stub, LLM gần như tức thời), tức thêm khoảng nửa thời gian BabelDOC; với model thật (khoảng 5 phút) là khoảng 15%.
- `--pages 3` cho bản đồ đúng ở trang 3 (lỗi số trang do review phát hiện đã sửa).

## Số test (ngày 2026-11-22)

Python (không cần mạng, tự bật stub): `progress-json-smoke` đạt, `toc-page-check` 175, `parmap-check` (bản đồ, bộ nhớ, proxy, pipeline thật cho BERT, mục lục, slide, trang 3), `rebuild-check` (79 kiểm: sửa đoạn, chốt chặn, sửa thuật ngữ, dịch lại thường, hủy và hỏng giữa chừng, thiếu điều kiện, mục lục, slide, tài liệu trộn), `assist-smoke` 57, `redact-check` 21, `annotate-check` 28. TS: 23 file, 297 test. Rust: 82 test đơn vị, 9/9 test tích hợp dịch và 6/6 test tích hợp trợ lý với lõi thật.

## Sau review

Review độc lập tìm ra 5 lỗi High ở lõi (số trang của bản đồ khi `--pages` không bắt đầu từ trang 1, race ghi bộ nhớ, đoạn rỗng khi LLM bỏ sót id, cache BabelDOC che chỗ sửa, bộ nhớ cũ bị ghi đè khi dịch dở) và nhiều lỗi Medium/Low ở Rust và TS; đã sửa hết trừ hai điều ghi ở `review-fix-261122-rust-ts.md` (chưa flush khi thoát app, cần đổi capability; chưa lọc mục cũ trong `recents.json`). Mọi bộ test đều chạy lại sau khi sửa. Bản `.app` trong /Applications được build lại sau các sửa này.

## Việc còn lại cho người dùng

1. Đọc thử một tài liệu thật bằng `.app` (phase 6) và đo hai tiêu chí cần model thật.
2. Kiểm hộp thoại lưu của macOS, mở bằng Preview, kéo thả nhiều file.

## Câu hỏi chưa giải

1. Chỗ sửa áp cho mọi đoạn có chữ nguồn giống hệt nhau (chân trang lặp lại); giao diện chỉ cảnh báo. Không tách theo đoạn được: BabelDOC gửi cho proxy từng đoạn với cùng một chữ nguồn thì proxy không phân biệt được đoạn nào, nên chỗ sửa khóa theo chữ nguồn.
2. Đã quyết: kéo thả một file khi đang dịch thì mở luôn để đọc nếu file đã có bản dịch, chưa có thì vào hàng đợi.
