# Đánh giá: luật dịch văn khoa học và chữ trong hình

Ngày 2026-11-27. Plan `plans/261127-1408-luat-dich-van-khoa-hoc/`. Model `openrouter/deepseek/deepseek-chat` cho cả nháp và soát.

## Kết quả

- **Prompt tiếng Anh** (`system-vi.txt`) có thêm 3 luật và 3 ví dụ: giữ mức chắc chắn, "we" là "chúng tôi" hay "ta", Figure/Table/Eq. thành Hình/Bảng/Phương trình. Cả năm cổng đạt. Chấm mù thắng 11, thua 3, hòa 7 trên 21 đoạn; prompt dài thêm 330 token mỗi request.
- **Prompt tiếng Nhật** (`system-vi.ja.txt`) có thêm luật rào đón và luật 図/表/式. Đạt cổng ở lần sửa thứ nhất (thắng 3, thua 2, hòa 3), nhưng chỉ trên 8 đoạn. Lợi ích chưa được chứng minh: kiểm máy cho prompt cũ và mới đều 8/8, và vòng chấm trước đó prompt mới thua 1-4. Thêm 114 token mỗi request.
- **Chữ trong hình bitmap**: bước mới trong lõi, bật sẵn, tắt bằng `--no-figure-labels`. Trên trang thật nó vẽ lại nhãn tiếng Việt cho Hình 1 và 2 của Attention và hai hình của bài PLOS. Hình vector và trang chỉ có ảnh không bị đụng.
- **Tiền**: tổng 0,278 USD, dưới trần 0,4 USD. Phần A tối đa 0,3 USD, phần B tối đa 0,1 USD; hai trần đều đạt dù chia chi phí chạy thật theo cách nào.

## Phần A: luật dịch

### Bộ chấm

- Thêm bài mẫu `samples/screen-time/screen-time-sleep.pdf` (PLOS ONE 2016, CC BY 4.0, có `LICENSE.txt`) và 11 đoạn mẫu tiếng Anh (10 đoạn của bài này, 1 đoạn Attention trang 9), cùng 8 đoạn tiếng Nhật lấy từ jxiv-936 và jxiv-1746.
- `eval/style-check.py` kiểm bằng từ khóa các nhãn `hedge`, `we-author`, `we-reader` và `refs`.
  - Đọc tay các ca trượt đã lộ ba ca script bắt nhầm, và em sửa luật kiểm, không sửa bản dịch: "chưa đủ kết luận" là rào đón đúng; "không thể chứng minh" là phủ định chứ không phải khẳng định; "Our findings" vẫn được dịch "của chúng tôi".
  - Với nguồn Nhật, "khẳng định" là đúng khi nguồn viết わかっている hay 明らか.
- `eval/review-seeded.py` có thêm loại lỗi gieo `hedge` (bỏ "có thể", hoặc đổi "cho thấy" thành "chứng minh") và tùy chọn `--prompt`.
- `eval/blind-eval.py` có thêm `--only` để dịch và chấm riêng các đoạn tiếng Nhật.

### Biến thể tiếng Anh

| Prompt | Token mỗi request (đo từ API) | Kiểm máy | Ghi chú |
|---|---|---|---|
| `vi-current` (cũ) | 1 417 | 12/14 | Viết "bảng 3" chữ thường; bỏ "perhaps" |
| `vi-rules` (chỉ luật) | +337 | 13/14 | "we observe" của nhóm tác giả bị dịch thành "ta thấy" |
| `vi-rules-shots` (luật cùng 3 ví dụ) | +465 | 14/14 | Vượt trần 400 token, bị loại |
| `vi-rules-shots-v2` (bản rút gọn, được chọn) | +330 | 14/14 | |

Với khoảng 178 request mỗi bài BERT, 330 token thêm là khoảng 58 700 token vào, khoảng 0,016 USD mỗi bài theo giá 0,28 USD/M.

### Cổng

| Cổng | Kết quả |
|---|---|
| 1. Chấm mù A/B (subagent, vòng 5, 21 đoạn) | Đạt: `vi-rules-shots-v2` thắng 11, `vi-current` thắng 3, hòa 7 |
| 2. Kiểm máy | Đạt: 14/14 |
| 3. Gieo lỗi (cũ → mới) | Đạt: số 15/16 → 15/16; đổi từ 14/15 → 14/15; bỏ câu 7/11 → 7/11; bắt lỗi bỏ rào đón **4/11 → 8/12**; sửa nhầm đoạn sạch 2 → 3 trên 21 đoạn (đọc tay: một chỗ đổi từ nhỏ, một chỗ khôi phục đúng số chú thích "1" của nguồn) |
| 4. Tham khảo (Attention trang 10-12, chạy thật) | Đạt: 40 mục, 0 ký tự tiếng Việt, giống bản chạy trước khi đổi |
| 5. Tiền | Đạt: +330 token mỗi request, dưới trần 400 |

Trên các trang đã dịch thật của Attention (3-4, 10-12) và PLOS (6-7, 10-11), mọi tham chiếu là "Hình N" hoặc "Bảng N", không còn "Figure" hay "Table" tiếng Anh.

### Tiếng Nhật

| Vòng | Prompt | Kết quả |
|---|---|---|
| 6 | `ja-rules` (luật dài, +207 token) | Thua 1-4, hòa 3. Đọc tay: chỉ thắng đúng đoạn prompt cũ thêm "khẳng định"; các đoạn thua là do lời văn và một lỗi nghĩa không liên quan tới luật |
| 7 | `ja-rules-v2` (luật ngắn, +114 token, được chọn) | Thắng 3-2, hòa 3 |

Dịch thật jxiv-1746 trang 13-14: mọi câu có 可能性 hay 示唆 giữ "có thể" hoặc "gợi ý rằng", không có "khẳng định" hay "chứng minh".

## Phần B: chữ trong hình

- **Spike** (`plans/261127-1408-luat-dich-van-khoa-hoc/reports/spike-chu-trong-hinh.md`): vẽ lại lên vùng hình cắt ra dùng được nguyên mã của `imagepage/`.
- **Luật chọn hình:**
  - cạnh ngắn của ảnh ≥ 80 pt;
  - lớp chữ trong khung ảnh ≤ 20 ký tự;
  - bỏ dòng chữ dọc;
  - bỏ khối có dưới 3 chữ cái;
  - bỏ hình mà từ một nửa số dòng trở lên trông như mã.
- **Chạy thật:**

| Tài liệu | Hình vẽ lại | Thời gian bước hình | Ghi chú |
|---|---|---|---|
| Attention trang 3-4 | 2/2 | 19,6 s | Nhãn đúng chỗ; "Softmax", "Linear" giữ nguyên; "Cộng & Chuẩn hóa" hơi chật ô nhỏ |
| PLOS trang 6-7 | 2/2 | 28,8 s | Nhãn trục dọc giữ tiếng Anh; ở bảng dạng ảnh, danh sách dọc bị gộp một dòng ("Hispanic" chưa dịch), vài nhãn có chữ mũ nhỏ (OCR đọc thành "®") vẽ to hơn |
| jxiv-1746 trang 13-14 | 1 | | Hình là một đoạn mã chụp thành ảnh. Bước hình đã dịch chuỗi trong mã và vẽ ra ô vuông ở chỗ dấu câu toàn khổ "："; sau lần chạy này mới sửa (xem dưới) |

- **Sửa sau review** (subagent code-reviewer) và sau lượt chạy jxiv:
  - vẽ xong hình này mới tới hình sau, chỉ giữ một ảnh 300 dpi trong bộ nhớ, thay vì giữ ảnh của mọi hình;
  - một hình lỗi API được ghi vào `failed`, các hình khác vẫn được vẽ;
  - không có hình nào vẽ thì không ghi lại file;
  - file tạm được dọn;
  - cảnh báo bố cục chỉ ghi một lần;
  - khóa bộ nhớ đệm có câu ngữ cảnh;
  - bị hủy giữa chừng ở tài liệu trộn thì đặt PDF của BabelDOC về tên mono;
  - dấu câu toàn khổ đổi về ASCII trước khi vẽ;
  - hình trông như mã bị bỏ qua: jxiv-1746 trang 14 giờ không được nhận; các hình của Attention, PLOS và jxiv-936 vẫn được nhận (kiểm không gọi LLM).
- **Tiền phần B:** `result.json` không tách token của bước hình khỏi lượt dịch. Cả ba lượt chạy thật (gồm cả phần A) tốn 0,104 USD, nên phần B chắc chắn dưới trần 0,1 USD khi tính phần A riêng.

## Tiền đã tiêu

| Lần chạy | USD |
|---|---|
| Dịch đoạn mẫu tiếng Anh (4 prompt) | 0,0555 |
| Gieo lỗi (2 lần) | 0,1051 |
| Dịch đoạn mẫu tiếng Nhật (3 prompt) | 0,0129 |
| Chạy thật Attention 3-4, 10-12 | 0,0390 |
| Chạy thật PLOS 6-7, 10-11 | 0,0422 |
| Chạy thật jxiv-1746 13-14 | 0,0232 |
| **Tổng** | **0,278** |

## Kiểm tra

- `tests/figure-labels-check.py` (mới, 18 ca, stub LLM).
- `tests/japanese-text-check.py`, `tests/source-lang-check.py`: qua. Hash prompt tiếng Anh đổi có chủ ý.
- `tests/toc-page-check.py`, `tests/imagepage-render-check.py`, `tests/imagepage-translate-check.py`, `tests/append-check.py`, `tests/progress-json-smoke.py`: qua.
- `tests/rebuild-check.py`: 127 ca đạt, 7 ca trượt ở phần "dựng lại theo trang trên cuốn sách hai phần"; chạy trên mã HEAD cũng trượt y hệt. Nguyên nhân (commit 18ea28d) không nằm ở mã dịch: stub LLM của phần này dùng cổng cố định 9918, và một stub mồ côi còn giữ cổng đó, nhiều khả năng do phiên này dừng lần chạy `rebuild-check` đầu bằng `pkill`. Test mới nhận bản dịch từ stub cũ. Test giờ xin một cổng trống.
- Bản chạy thật Attention: PDF song ngữ có nhãn dịch ở nửa phải trang 3, nửa trái giữ bản gốc; `paragraphs.json` có 19 nhãn của Hình 1 với `kind` là `image`, không trùng mã đoạn.
- App (chạy trong trình duyệt qua `app/harness-fig.html`, IPC giả lập, không commit): trang 3 hiện Hình 1 đã vẽ lại. Bấm nhãn "Xác suất đầu ra" mở thẻ "Sửa bản dịch" của đúng nhãn đó, tức app nhận nhãn trong hình là một đoạn của bản đồ đoạn. Chưa thấy tận mắt tô sáng cả hai bên ở chế độ song song.

## Câu hỏi còn mở

- Prompt tiếng Nhật mới có tốt hơn thật không: 8 đoạn quá ít để phân biệt với nhiễu. Có giữ lại không, hay cần thêm đoạn mẫu tiếng Nhật trước?
- Bảng chụp thành ảnh (PLOS trang 7) vẽ lại còn lệch hàng ở danh sách dọc. Giữ bật sẵn hay chỉ bật cho sơ đồ và đồ thị?
- 7 ca trượt của `tests/rebuild-check.py` đã được giải thích và sửa ở test (18ea28d), không phải lỗi của lõi.
- Chưa commit: thay đổi trong `plans/261127-0641-dich-nhat-sang-viet/` không thuộc phiên này và không nên gộp vào commit này.
