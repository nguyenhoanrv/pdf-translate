# Spike ghép trang (2026-11-23)

Kết luận: **làm cách B**. Cả hai cách ghép đều đạt Gate trên `optimization.pdf` (634 trang), nhưng cách "thay nội dung tại chỗ"
nhanh hơn, nhỏ hơn và không phải dựng lại mục lục. Script: `spike/ghep-trang/splice-spike.py`; mã dùng thật: `src/pdf_translate/splice.py`.

## Cách đo

Stub LLM (`tests/stub-llm.py`), `pdf-translate translate --pages ... --no-review`, mỗi lần vào một thư mục riêng. Các lần dịch:
chương 1 (trang 21–42), chương 2 (43–62), hai chương một lượt (21–62), ba chương nữa (63–80, 81–96, 97–114), hai dải gõ tay
(22–30 và 31–42) và trang 30 đứng riêng. Thời gian mỗi lần 50–125 giây (stub, máy này).

## Số đo

| Mục | Cách a: `delete_page` + `insert_pdf` + `set_toc` | Cách b: thay `/Contents` và `/Resources` tại chỗ (pikepdf) |
|---|---|---|
| Số trang, kích thước trang | đúng | đúng |
| Chữ chương 1, chương 2, các trang còn lại | giống hệt file nguồn | giống hệt file nguồn |
| Mục lục PDF (249 mục) | đúng sau khi `set_toc` dựng lại | **đúng, không phải dựng lại** |
| Mở bằng PyMuPDF và pdf.js (outline 29 mục cấp 1) | được | được |
| Thời gian ghép và lưu, mono / dual | 1,6 s / 6,2 s | 1,1 s / 2,2 s |
| Kích thước sau một lần ghép, mono / dual | 21,4 / 41,8 MB | 19,5 / 38,6 MB |

- **Link:** pipeline hiện tại không giữ link nào. File BabelDOC có 0 link trên mọi trang, kể cả trang không dịch (bản gốc có 1403). Nên mốc "link của file trước khi ghép" là 0 và cả hai cách đều giữ đúng mốc đó. Đây là hành vi sẵn có, không phải do ghép gây ra.
- **Mục lục:** PyMuPDF xóa mục lục trỏ tới trang bị xóa nên cách a phải `set_toc(<mục lục bản gốc>)` sau cùng. Cách b không đụng tới đối tượng trang nên mục lục và đích link nguyên vẹn.
- **Bản đồ đoạn:** `parmap.merge_records` gộp chương 1 (288 đoạn) và chương 2 (254 đoạn) thành 542 đoạn, bằng đúng số đoạn của lần dịch liền; mọi `source_key` đều có trong bộ nhớ dịch gộp (thiếu 0).

### Kích thước sau nhiều lần ghép (cách b, 634 trang)

| Số lần ghép (số trang đã dịch) | mono | mono sau `subset_fonts` + `garbage=4` | dual | dual sau gộp font |
|---|---|---|---|---|
| 1 (22) | 19,0 MB | 15,8 MB | 37,9 MB | 22,0 MB |
| 3 (60) | 19,9 | 16,2 | 39,3 | 22,5 |
| 5 (94) | 20,8 | 16,7 | 40,8 | 23,0 |

Không gộp font thì mỗi lần dịch nhúng thêm tập con font riêng, file lớn thêm khoảng 0,45 MB mỗi chương (ngoại suy 29 chương: khoảng 32 MB mono, so với file gốc 19 MB: vượt 1,5 lần). Gộp font bằng `subset_fonts()` rồi lưu với `garbage=4` làm file **nhỏ hơn cả trước khi ghép** và chỉ lớn thêm khoảng 0,17 MB mỗi chương (ngoại suy 29 chương: khoảng 21 MB mono, 28 MB dual). Kiểm trên file 5 lần ghép: chữ của cả 634 trang giống hệt trước và sau gộp, ảnh render bốn trang chênh 0,0, mục lục giống hệt, pdf.js mở được. Thời gian ghép và gộp: mono 4,6 s, dual 7,7 s. `splice.py` luôn làm bước gộp này.

## Ranh giới giữa các phần

- Ranh giới chương 1 / chương 2 (trang 42 | 43): so với lần dịch liền hai chương, chỉ một đoạn (chú thích hình 2.1) bị ngắt dòng khác; số đoạn và tập `source_key` giống nhau trừ đoạn đó.
- Ranh giới hai dải gõ tay (30 | 31): hai khác biệt về ngắt dòng ở trang 31 và vài đoạn nối chữ gạch ngang (`Multidimen- sional`). Không có đoạn nào bị mất hay nhân đôi.
- Trang 30 dịch riêng khác trang 30 trong lần dịch chương 1 ở cách ngắt dòng: BabelDOC chọn cỡ chữ và độ co theo thống kê của cả tập trang được chọn nên cùng một trang xếp khác chút khi tập trang khác. Vì vậy chữ của hai lần dịch khác nhau không bao giờ giống từng dòng; yêu cầu "giống hệt" chỉ áp dụng cho trang không bị dịch lại (chương cũ khi thêm chương mới).
- Mục cấp 2 nằm giữa trang (Minima / Optimality Conditions cùng trang 30): không cần xử lý riêng; trang 30 thuộc phần nào dịch trước thì đã dịch, phần sau chỉ dịch các trang chưa dịch.

**Quy tắc ranh giới (đã áp trong `book.py`):** phần mới là đúng các trang được chọn mà chưa dịch; không dịch lại trang ranh giới; đoạn vắt qua mép giữa hai phần được dịch thành hai đoạn riêng ở hai bên mép (đọc được, không mất chữ). Dịch lại một trang đã dịch chỉ xảy ra qua "Dịch lại" hoặc dựng lại.

## Quyết định

Cách B, với `splice_pages` (pikepdf thay nội dung tại chỗ rồi gộp font bằng PyMuPDF). Không cần lùi về cách A.

## Câu hỏi còn mở

- Không có. Hai điều đã rõ: pipeline không giữ link (hành vi sẵn có), và cùng một trang xếp khác chút khi dịch cùng tập trang khác.
