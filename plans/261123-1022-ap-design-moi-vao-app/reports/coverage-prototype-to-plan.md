# Bản đồ phủ: prototype `design/` → plan `261123-1022-ap-design-moi-vao-app`

Ngày 2026-11-24. Chỉ đọc mã nguồn (không mở trình duyệt). Nguồn đối chiếu:

- Prototype: `design/index.html` (viết tắt `i:`), `design/app.js` (`a:`), `design/styles.css` (`c:`), `design/redesign-report.md` mục 3, 6, 7, 8.
- Plan: `plan.md` và `phase-01` … `phase-13` (viết tắt `P4 YC2` = phase 4, yêu cầu 2; `P4 File` = mục File của phase 4).
- App hiện tại: `app/src/App.tsx`, `app/src/ui/*`, `app/src/state/*`, `app/src/pdf/*`, `app/src/translate/*`, `app/src-tauri/src/recents.rs`, lõi `src/pdf_translate/review.py`, `pipeline.py`.

Ký hiệu trạng thái: **COVERED** (có yêu cầu rõ), **PARTIAL** (có nhưng thiếu phần ghi ở cột Ghi chú), **MISSING** (không phase nào nói). Bỏ qua phần thuần hình thức đã nằm trong "đặt cạnh prototype ở các bề rộng" của mỗi phase.

Cả 85 giá trị action trong `i:` và `a:` (gồm `rebuild-preview` và `goto-rejected` được gán động lên nút trạng thái, a:808, a:812) đều có trong các bảng dưới. Hai action có handler nhưng không phần tử nào dùng (`show-terms` a:2300, `rebuild` a:2299) không cần làm.

---

## 1. Thanh tiêu đề

| Mục | Nguồn | Trạng thái | Plan | Ghi chú |
|---|---|---|---|---|
| Ba cụm, cao 64px; Thư viện chỉ có thương hiệu, Mở PDF, Cài đặt | i:15-51, a:369-389 | COVERED | P4 YC1 | Màn Thống kê và Màn chào hiện gì trên thanh tiêu đề không ghi (prototype: như Thư viện nhưng ẩn Mở PDF) |
| `go-library` về Thư viện | i:20, a:2034 | COVERED | P4 YC1 | Rời trình đọc thì thoát Tập trung (a:370) không ghi |
| `toggle-sidebar` (⌘\\), `aria-pressed`, vừa khung lại sau khi bật tắt | i:23, a:2172-2176 | COVERED | P4 YC1, P4 YC7 | Vừa khung lại do `ResizeObserver` (P4 YC6) lo |
| Tên bài hai dòng: dòng 1 tên VI khi đã dịch, dòng 2 "file · N trang" | i:26-29, a:737-738 | PARTIAL | P4 YC1 | Không nói dòng 1 dùng `title_vi`, dòng 2 là gì; ≤1180px ẩn dòng 2, ≤900px ẩn cả tên (c:576-586) không có trong P4 YC8 |
| `view-mode` Song song / Song ngữ, giữ trang khi đổi | i:34-37, a:2191-2201 | PARTIAL | P4 YC1, P6 YC9 | Khóa khi chưa có bản dịch (a:748-751) không ghi; app hiện chỉ hiện nút khi có file dual (`Toolbar.tsx:139`) |
| `narrow-pane` Gốc / Dịch ở giữa thanh tiêu đề khi ≤760px | i:38-41, a:2202, a:2775-2797 | MISSING | (P4 YC6 chỉ nói vuốt và chấm) | Nút chuyển khung trên thanh tiêu đề không có trong plan |
| Nút trạng thái: "Dựng lại · N" mở xem trước | i:45, a:801-808 | COVERED | P4 YC2, P9 YC2 | |
| Nút trạng thái: "N chỗ sửa bị từ chối" (`goto-rejected`) nhảy tới đoạn đầu và mở thẻ lý do | a:809-814, a:2087-2102 | PARTIAL | P4 YC2, P6 YC5 | Plan chỉ "nhảy tới đoạn đầu tiên"; mở luôn thẻ bị từ chối sau khi nhảy không ghi |
| Nút trạng thái: "Đang dịch lại" / "Đang dựng lại" thành thanh tiến độ, tooltip "Bạn vẫn đọc được bản cũ" | a:793-800 | PARTIAL | P4 YC2 | Thứ tự ưu tiên giữa bốn dạng (dịch lại > dựng lại > Dựng lại·N > bị từ chối, a:793-814) không ghi; trạng thái "dựng lại đã xếp hàng" và "đang dừng" của app (`ChangesBar.tsx:31`, `ProgressBar.tsx:27`) không ghi |
| Nút trạng thái ≤760px chỉ icon và số | c:1107-1109 | COVERED | P4 YC2 | |
| `open-pdf` (⌘O), ≤560px chỉ icon | i:46, a:2008-2018, c:1124 | PARTIAL | P4 YC1, P4 YC7 | Prototype mở PDF rồi mở luôn hộp Dịch (a:2016-2017); plan không nói luồng sau khi chọn file |
| `toggle-focus` nút Tập trung, ẩn ≤560px | i:47, a:2062 | COVERED | P4 YC1, P4 YC5 | |
| `translate-current` Dịch / Dịch lại, chỉ icon ≤760px | i:48, a:742-747, a:2214 | PARTIAL | P4 YC1 | Nhãn đổi "Dịch lại", tô màu khi chưa dịch, khóa kèm lý do khi bài đang trong hàng đợi, ẩn khi đang dịch lần đầu (a:742-747) không ghi; app hiện khóa khi chưa có lõi (`Toolbar.tsx:128`) |
| `open-settings` (⌘,) | i:49, a:2215-2218 | COVERED | P4 YC1, P4 YC7 | |

## 2. Thư viện

| Mục | Nguồn | Trạng thái | Plan | Ghi chú |
|---|---|---|---|---|
| `lib-filter` Tất cả / Đang đọc / Đã dịch / Chưa dịch / Cần xử lý | i:80-86, a:421-430, a:2244-2248 | PARTIAL | P5 YC1 | Định nghĩa từng bộ lọc không ghi (prototype: Đang đọc = đã dịch và `last_page>1`; Chưa dịch gồm cả đang chờ, đang dịch; Cần xử lý = lỗi hoặc mất file gốc) |
| Ô tìm theo tên VI, tên gốc, tác giả, tên file | i:87-91, a:428, a:2583 | PARTIAL | P5 YC1, P5 Rủi ro | Không có nguồn tác giả (xem mục 9) |
| Ô "Chi phí tháng N" so tháng trước, mũi tên xu hướng | a:446, c:831-832 | COVERED | P5 YC2 | |
| Ô "Đã dịch tháng này": trang, số bài, chi phí mỗi trang | a:447 | COVERED | P5 YC2 | |
| Ô "Đang đọc dở N bài" là nút: lọc "Đang đọc" và cuộn tới lưới | a:448, a:2247 | PARTIAL | P5 YC2 | Plan chỉ có con số, không có hành động bấm |
| Ô "Xem thống kê →" (`open-stats`) | a:449, a:2035 | COVERED | P5 YC2 | |
| Hàng Đọc tiếp: tối đa 3 bài, sắp theo lần đọc, bìa nhỏ, "Trang X/Y · đọc …", thanh tiến độ đọc | i:99-102, a:450-458 | PARTIAL | P5 YC3 | Giới hạn 3 bài và thanh tiến độ đọc không ghi; "đọc lúc" lấy từ `opened_at` hay thời điểm đổi trang không ghi (P3 YC3 chỉ lưu `last_page`) |
| Đọc tiếp ≤900px cuộn ngang, không đẩy lưới | c:1095-1098, c:1158 | COVERED | P5 YC3 | |
| Mục "Đang dịch N" có đếm, "Tài liệu N" có đếm | i:105, i:110, a:434, a:464 | MISSING | | Số đếm ở tiêu đề mục |
| Hàng đợi việc đang chạy: tên, "Bước N/3: … · còn khoảng X", thanh mảnh | a:549-561 | COVERED | P5 YC4 | Cách tính phần trăm chung của 3 bước (trọng số a:414-420) không ghi |
| `toggle-job` mở chi tiết: 3 bước, OCR "bỏ qua", đã chạy, còn lại, đã tốn trên ước tính | a:500-525, a:2177-2183 | PARTIAL | P5 YC4 | "Trên khoảng X USD" cần ước tính lúc xếp việc; P3 không lưu ước tính vào job; cách biết OCR bị bỏ qua (lõi không phát `stage: ocr`) không ghi |
| Nút "Đọc bản gốc" trên việc đang dịch (`open-doc`) | a:554 | MISSING | | Mở bài đang dịch để đọc bản gốc |
| `cancel-job` Dừng bấm hai lần, 3 giây; toast "Đã dừng … phần đã dịch giữ tạm" | a:555, a:2271-2291 | PARTIAL | P5 YC5 | Toast sau khi dừng không ghi |
| Việc đang chờ: "Đang chờ, thứ N trong hàng đợi · P trang" | a:539-545 | PARTIAL | P5 YC5 | Thứ tự trong hàng đợi không ghi |
| `unqueue` Bỏ khỏi hàng đợi | a:543, a:2292-2298 | COVERED | P5 YC5 | Plan thêm Hoàn tác (prototype không có ở đây) |
| Thẻ lỗi: tiêu đề, "Dừng ở bước 3/3 · đã dịch X/Y trang · đã tốn", nguyên nhân, gợi ý | a:526-537 | PARTIAL | P5 YC6 | Dòng phụ có số trang đã dịch không ghi; nguyên nhân "dễ hiểu" và gợi ý không có nguồn (mục 9) |
| `retry-job` Dịch tiếp, toast "Đang dịch tiếp…/Đã đưa vào lại hàng đợi" | a:533, a:2064-2074 | COVERED | P5 YC6 | Toast không ghi; prototype gọi "Dịch tiếp", plan "Thử lại" |
| `open-settings` trên thẻ lỗi | a:532 | COVERED | P5 YC6 | |
| `dismiss-job` (✕) bỏ thẻ lỗi khỏi hàng đợi, toast Hoàn tác | a:534, a:2075-2084 | MISSING | (P5 YC5 đặt Hoàn tác ở việc đang chờ) | Thẻ lỗi không có lối bỏ khỏi hàng đợi |
| "Xem nhật ký" trên thẻ lỗi | (không có trong prototype) | COVERED | P5 YC6, P4 YC3 | Phần app có |
| Toast khi dịch xong: "Đã dịch xong '…' · X USD" + "Mở" | a:596-609 | MISSING | | App hiện để việc xong trong hàng đợi với nút Mở (`Library.tsx:162`) |
| Lưới thẻ: bìa trang 1, nhãn VI, tên VI | a:408-413, a:466-484 | COVERED | P5 YC7, P5 YC9 | |
| Thẻ: meta "N trang · ngày" khi đã dịch, "N trang · tác giả" khi chưa | a:468 | PARTIAL | P5 YC7 | Số trang của bài chưa dịch (recents không có) và tác giả không có nguồn |
| Thẻ: "Đang đọc trang X/Y" có thanh | a:476 | MISSING | | Chỉ có ở hàng Đọc tiếp trong plan |
| Chấm trạng thái: Đã dịch, Đã dịch trang 1–6, Đang dịch · 38%, Đang chờ dịch, Không thấy file gốc (thẻ tắt), Lỗi khi dịch, Chưa dịch | a:392-407, a:469-471 | PARTIAL | P5 YC7 | Plan có 5 nhãn (Đã dịch, Chưa dịch, Đang dịch, Lỗi, Cần dịch lại); thiếu "Đang chờ", "Đã dịch trang X–Y", "Không thấy file gốc", thiếu file kết quả (`outputs_exist`, `Library.tsx:126`); phần trăm cập nhật trên thẻ (a:616-620) không ghi |
| `forget-doc` Quên, toast Hoàn tác, chuyển focus sang thẻ kế | a:480, a:2257-2270 | COVERED | P5 YC7 | Chuyển focus không ghi |
| `open-doc` mở bài, mở đúng trang | a:471, a:1995-2007 | COVERED | P5 YC3, P6 YC3 | |
| Trống: "Thư viện còn trống" + `open-pdf`; lọc rỗng + `clear-lib-filter` (xóa cả ô tìm, focus ô tìm) | i:112-118, a:485-493, a:2249-2255 | COVERED | P5 YC8 | |
| Thẻ nhấc 2px khi rê | c:329-347 | COVERED | P5 YC7 | |
| ≤560px hàng đợi một cột, lưới 2 cột | c:1128-1133 | COVERED | P5 Nghiệm thu (420px) | |

## 3. Thống kê

| Mục | Nguồn | Trạng thái | Plan | Ghi chú |
|---|---|---|---|---|
| "← Thư viện" (`go-library`), tiêu đề | i:128-129 | COVERED | P11 YC1 | |
| `stats-range` 3 / 6 / Tất cả, mặc định 6 | i:131-135, a:2036-2040 | COVERED | P11 YC1 | Mặc định không ghi |
| Bốn ô: tổng, trang và bài, mỗi trang, tháng tốn nhất | a:1754-1758 | COVERED | P11 YC2 | |
| Biểu đồ cột theo tháng, nhãn trên cột cao nhất và tháng cuối, tooltip rê và Tab | a:1705-1724, a:2870-2888 | COVERED | P11 YC3 | |
| Dưới 3 tháng: câu "Cần ít nhất 3 tháng dữ liệu…" thay biểu đồ | a:1760-1762 | MISSING | | Kèm trường hợp chưa có bài nào |
| "Xem bảng số": Tháng, Chi phí, Số trang, Số bài, Mỗi trang | i:142, a:1763-1765 | COVERED | P11 YC3 | |
| Chi phí theo lượt: thanh tỉ lệ và chú giải | a:1725-1731, a:1766-1768 | COVERED | P11 YC4 | |
| Câu gợi ý "Lượt soát chiếm X%… tắt sẽ tiết kiệm khoảng Y" | a:1769 | MISSING | | Tính được từ số thật |
| So sánh model: ba chỉ số, nhãn "thấp nhất", "N bài · M trang" | a:1739-1746, a:1770-1773 | PARTIAL | P11 YC5 | Nhãn "thấp nhất", số bài và trang mỗi model, câu gợi ý cuối, và việc so sánh dùng toàn bộ lịch sử bất kể khoảng (i:149) không ghi |
| Logo model DeepSeek, Claude, Gemini (`assets/icons`, credits) | a:1732-1738, báo cáo mục 7 | MISSING | | |
| ≤760px tên model lên trên thanh; ≤900px một cột | c:1113-1114, c:935-937 | COVERED | P11 YC5 | Một cột ≤900px không ghi riêng |
| "N bài không đủ số liệu" | (không có trong prototype) | COVERED | P11 YC6 | |

## 4. Trình đọc: khung, trang, thanh trang, Tập trung, chia khung

| Mục | Nguồn | Trạng thái | Plan | Ghi chú |
|---|---|---|---|---|
| Đầu khung EN "Bản gốc" + tên file; VI "Bản dịch" + "model · ngày" | i:181, i:186, a:739-740 | PARTIAL | P6 YC1 | Prototype thêm "· trang X–Y" khi bản dịch một phần (a:740) |
| ≤760px gợi ý vuốt và chấm ở đầu khung | i:181, i:186, c:796-799 | COVERED | P6 YC1 | |
| Khung chờ trang lấp lánh, trang hiện dần (4 trang đầu, lệch 40ms) | a:654-669, a:699-704, c:678-681 | COVERED | P6 YC2 | |
| Nhớ chỗ đọc: cuộn tới trang, toast "Tiếp tục ở trang X…" + "Về trang đầu" | a:759-783 | COVERED | P6 YC3 | |
| Lưu trang đang đọc khi đổi trang (chỉ khi đã có bản dịch) | a:902-910 | COVERED | P3 YC3, P6 YC3 | |
| Liên kết đoạn khi rê chuột (`is-linked`) | a:2571-2579, c:466 | COVERED | P6 YC4 | |
| Đoạn bị từ chối: gạch lượn sóng, nhãn "Bị từ chối" (`show-rejected`) | a:632-642, c:685 | COVERED | P6 YC5 | |
| Đoạn đã sửa chưa dựng lại: gạch đứt (`data-pending`) | a:640, c:468 | MISSING | | App hiện có dấu "edited" qua `overlay.setMarks` (`use-reading.ts:86-97`); plan không nói giữ hay đổi kiểu |
| Nhấp nháy đoạn/trang khi nhảy tới từ tìm, ghi chú, mục lục, "Cần kiểm tra" (`is-flash`) | a:911-914, a:930, a:2047, c:467, c:932 | MISSING | | |
| Nhảy tới đoạn ở ≤760px tự chuyển sang khung chứa đoạn | a:917-921 | MISSING | | |
| Song ngữ một cột, nhãn "Trang N · bản gốc/bản dịch" | a:688-690 | COVERED | P6 YC9 | |
| Trang chưa dịch trong bản dịch một phần: "Trang N chưa được dịch" + "Dịch thêm trang" | a:694 | COVERED | P6 YC7 | Plan dựng thẻ theo chương |
| Khung bản dịch khi bài chưa dịch: "Chưa có bản dịch", ước tính, "Dịch tài liệu này" | a:727-731 | MISSING | | App hiện thu khung phải về 0 (`Panes.tsx:41-44`) |
| Khung bản dịch khi đang dịch / đang chờ: câu giải thích + thẻ tiến độ 3 bước | a:723-726, a:712-715 | MISSING | | |
| Khung bản dịch khi lỗi: "Dịch bị dừng giữa chừng", thẻ lỗi, Dịch tiếp, Mở Cài đặt | a:717-722 | MISSING | (báo cáo mục 6 có nhắc "thẻ lỗi trong khung bản dịch") | |
| Thanh trang: nổi ở đáy, nền đặc | i:192-207 | COVERED | P4 YC4 | |
| `toggle-sync` (ẩn ≤760px), khóa khi chưa dịch hoặc song ngữ, toast "Cuộn đồng bộ: bật/tắt" | i:193, a:754, a:2203-2207 | PARTIAL | P4 YC4 | Điều kiện khóa và toast không ghi |
| `page-prev`, `page-next` | i:196, i:199, a:2208-2209 | COVERED | P4 YC4 | |
| Ô số trang: Enter nhảy, Esc và rời ô trả về trang hiện tại | i:197, a:2587-2599 | COVERED | P4 YC4 | Hành vi Esc/rời ô không ghi (app có, `Toolbar.tsx:60-63`) |
| `zoom-out`, `zoom-in` (50–200%, bước 10%, giữ trang), `zoom-fit` bấm % | i:203-205, a:871-883, a:2210-2212 | COVERED | P4 YC4 | Giữ trang khi zoom không ghi |
| Cụm zoom ẩn ở ≤1024px | c:579-582 | MISSING | (P4 YC8 không có 1024) | |
| Mỗi khung vừa theo bề rộng của nó; `ResizeObserver` | a:852-870, a:2972-2989 | COVERED | P4 YC6 | |
| Thanh trang ẩn khi cuộn, hiện sau ~1,2 giây hoặc khi chuột cách đáy 110px | a:951-961, a:2933-2936 | COVERED | P4 YC4 | |
| Thanh trang không ẩn khi focus nằm trong nó (`:focus-within`) | c:651 | MISSING | | Bàn phím có thể mất thanh |
| Tập trung: F, nút, ẩn thanh tiêu đề và thanh bên, vừa khung lại, focus sang nút thoát | a:981-990 | COVERED | P4 YC5 | Chuyển focus không ghi |
| `toggle-focus` nút "Thoát chế độ tập trung · Esc" | i:191 | COVERED | P4 YC5 | |
| Vạch chia kéo 25–75%, bấm đúp 50%, ←/→ 5%, Home 25, End 75 | i:184, a:991-1007, a:2891-2930 | COVERED | P4 YC6 | Enter về 50% (a:2925) và `aria-valuetext` không ghi |
| Vạch chia ẩn khi chưa dịch | a:757 | PARTIAL | P4 YC6 | Gắn với mục "khung bản dịch khi chưa dịch" ở trên |
| ≤760px một khung, vuốt chạm: theo ngón tay, cản ở mép, quá 60px thì chuyển, bật lại | a:2804-2832 | PARTIAL | P4 YC6 | Chi tiết cản ở mép và bật lại không ghi |
| Vuốt hai ngón trên trackpad (wheel `deltaX`) | a:2833-2848 | MISSING | | App Tauri trên macOS chủ yếu dùng trackpad |
| Chuyển khung giữ đúng chỗ trong trang, hiệu ứng trượt | a:2775-2797 | MISSING | | |
| Toast gợi ý vuốt một lần, chờ toast "Tiếp tục ở trang" xong | a:2849-2867 | MISSING | | |
| Ẩn thanh bôi chọn khi cuộn và đổi cỡ cửa sổ | a:965, a:2991-2992 | COVERED | (hành vi `overlay.onDismiss` hiện có) | |

## 5. Thanh bên và các tab

| Mục | Nguồn | Trạng thái | Plan | Ghi chú |
|---|---|---|---|---|
| Cột icon 52px, hai nhóm, vạch ngăn, tooltip (`side-tab`) | i:159-168, a:2184-2190 | COVERED | P7 YC1 | |
| ↑/↓ chuyển tab | a:2679-2688 | COVERED | P7 YC1 | |
| Tên khung theo tab, cụm hành động ở đầu khung | i:170-173, a:1010 | PARTIAL | P7 | Cụm hành động từng tab (đếm thuật ngữ, Xuất PDF, Bắt đầu lại) nằm rải rác; đầu khung chung không ghi |
| Số highlight trên nút tab Ghi chú | a:1029-1032, c:370 | MISSING | | |
| Mở bài: <1100px đóng sẵn; bài chưa dịch mà tab đang là Thuật ngữ/Ghi chú thì về Mục lục | a:2001-2002 | PARTIAL | P7 YC1 | Đổi tab khi bài chưa dịch không ghi |
| ≤1024px khung 248px; ≤900px phủ lên trang | c:579-584 | COVERED | P7 YC1 (`sheet`) | |
| **Mục lục**: `outline-go`, cấp 2 thụt, số trang, tô mục đang đọc | a:1041-1046, a:1062-1068, a:2305-2319 | COVERED | P7 YC2 | |
| Mục lục tự tạo: ghi chú "tạo từ các tiêu đề trong bản dịch/bản gốc" | a:1044, a:1011-1019 | COVERED | P6 YC6, P7 YC2 | |
| Không có mục lục: câu giải thích + nút "Mở tab Các trang" (`side-tab`) | a:1045 | MISSING | | |
| **Tìm**: ô tìm, `search-scope` Bản dịch/Bản gốc, debounce 180ms | a:1097-1109, a:2320-2325, a:2620-2626 | COVERED | P7 YC3 | |
| Tối thiểu 2 ký tự; "N kết quả · đang xem i"; Enter/⇧Enter | a:1133-1145, a:2633-2638 | COVERED | P7 YC3 | |
| Không thấy: "Thử tìm trong bản gốc/bản dịch" | a:1139-1142 | MISSING | | |
| Danh sách kết quả có trang và trích đoạn, `search-go` | a:1146-1163 | PARTIAL | P7 YC3 | `pdf/search.ts` dùng find controller của PDF.js, chỉ có đếm và vị trí; plan không nói lấy trích đoạn từ đâu (mục 9) |
| ⌘F mở tab Tìm và thoát Tập trung | a:2751-2755 | PARTIAL | P4 YC7, P7 YC3 | Thoát Tập trung không ghi |
| **Các trang**: lưới ảnh, số trang, trang hiện tại (`thumb-go`) | a:1069-1094, a:2063 | COVERED | P7 YC4 | |
| Chấm màu highlight, nhãn "đã sửa", "bị từ chối" | a:1079-1090 | COVERED | P7 YC4 | |
| Chú giải màu và chấm "Cần kiểm tra" trên ảnh trang | a:1072-1075, a:1089 | PARTIAL | P7 YC4 | Chú giải và chấm "cần kiểm tra" không ghi |
| **Bản dịch**: "Cần kiểm tra" có số đếm, `check-go`, "Không có gì cần kiểm tra" | a:1777-1787, a:1803-1807, a:2041-2048 | COVERED | P7 YC5 | Prototype gộp cảnh báo bố cục/ảnh; plan đã chốt bỏ |
| Lượt soát: "N đoạn đã được sửa trên M đoạn (x%)", `open-review` | a:1808-1811, a:2049-2052 | COVERED | P7 YC5 | |
| Chi phí và thời gian: thanh ba lượt, tổng, thời gian từng lượt, model, ngày | a:1812-1823 | PARTIAL | P7 YC5 | `timing` của lõi chỉ có `ocr_s`, `glossary_s`, `translate_s` (nháp và soát gộp), nên "thời gian từng lượt" không có đủ số; plan không ghi |
| Dòng "Thuật ngữ: N mục · M bạn sửa" | a:1821 | MISSING | | |
| Bài chưa dịch / đang dịch / đang chờ / lỗi: câu giải thích + Dịch hoặc Dịch tiếp | a:1791-1794 | COVERED | P7 YC5 | |
| **Thuật ngữ**: đếm "N mục · M đã sửa", lọc, khóa khi đang dịch/dựng lại | a:1169-1189 | COVERED | P7 YC6 | |
| `term-edit` sửa tại chỗ, Enter lưu, Esc hủy, rời ô lưu | a:2327-2330, a:2639-2676 | COVERED | P7 YC6 | |
| Nhãn "sửa"/"mới", tooltip bản máy rút | a:1205-1207 | COVERED | P7 YC6 | |
| `term-reset` về bản máy rút / xóa thuật ngữ đã thêm | a:2331-2341 | COVERED | P7 YC6 | |
| `add-term`: hai ô, lỗi "Điền cả hai", lỗi trùng "đã có trong bảng", Enter ở ô thứ hai, toast "Đã thêm" | a:1183-1187, a:2342-2359, a:2653-2656 | PARTIAL | P7 YC6 | Kiểm trùng và toast không ghi; app hiện không kiểm trùng (`Sidebar.tsx:373-413`) |
| Sửa thuật ngữ làm tăng số trên nút "Dựng lại · N" | a:1223-1224 | COVERED | P4 YC2 (qua `pendingChanges`) | |
| Lọc không khớp: "Không có thuật ngữ nào khớp" | a:1195-1197 | MISSING | | |
| **Ghi chú**: `notes-filter` theo 4 màu có đếm, công tắc "Chỉ hiện mục có ghi chú" | a:1245-1256, a:2360-2364, a:2938-2945 | COVERED | P7 YC7 | |
| Mục: nhãn màu, trích đoạn tô màu, ghi chú, "Trang N · bản gốc/dịch" | a:1257-1266 | COVERED | P7 YC7 | |
| `note-go` Tới đoạn | a:2365-2368 | COVERED | P7 YC7 | |
| `note-edit` mở thẻ ghi chú nổi | a:2369-2372 | PARTIAL | P7 YC7 | Plan ghi "sửa" mà không nói sửa tại chỗ (app hiện có) hay mở thẻ nổi (prototype) |
| `note-delete` toast Hoàn tác, focus mục kế | a:2373-2389 | COVERED | P7 YC7 | |
| `export-notes` Xuất PDF ở đầu tab, chỉ khi có highlight | a:1244, a:2390 | COVERED | P7 YC7 | |
| Trống / lọc rỗng | a:1241, a:1267 | COVERED | P7 YC7 (giữ) | |
| **Hỏi AI**: gợi ý câu hỏi khi trống (`chat-suggest`) | a:1287-1292, a:2391 | PARTIAL | P7 YC8 | Gợi ý của prototype gắn cứng với BERT (mục 9) |
| `chat-clear` "Bắt đầu lại" | a:1286, a:2396-2401 | COVERED | P7 YC8 | Có xác nhận như app hiện tại hay không không ghi |
| Chip ngữ cảnh, `chat-ctx-clear` | a:1295, a:2402-2406 | COVERED | P7 YC8 | |
| `chat-send`, Enter gửi, ⇧Enter xuống dòng, không gửi khi đang gõ dấu | a:1297-1300, a:2392-2395, a:2657-2660 | COVERED | P7 YC8 (giữ) | |
| Tin người dùng có "Về đoạn: …" | a:1307 | COVERED | P7 YC8 (giữ, app có nút nhảy tới đoạn) | |
| Stream câu trả lời, khóa nút gửi khi đang trả lời | a:1309-1331 | COVERED | P7 YC8 (giữ) | |
| `toggle-more` "Xem thêm/Thu gọn" câu gốc dài trong câu trả lời | a:1371-1395, a:2525-2532 | MISSING | | Gắn với câu trả lời giả có "Câu gốc tương ứng"; với markdown thật có thể bỏ, cần ghi rõ |

## 6. Thanh nổi và thẻ nổi

| Mục | Nguồn | Trạng thái | Plan | Ghi chú |
|---|---|---|---|---|
| Thanh bôi chọn hiện khi bôi ≥2 ký tự, kể cả bôi bằng ⇧+phím | a:1463-1479, a:2568-2569 | COVERED | P8 YC1 | Bôi bằng bàn phím không ghi |
| `sel-highlight` bốn ô màu ngay trên thanh, ô màu dùng gần nhất được đánh dấu | i:214-219, a:1475, a:2407-2415 | PARTIAL | P8 YC1, YC3 | Plan: một nút Highlight, "Highlight nhanh dùng vàng"; prototype: 4 ô màu và nhớ màu gần nhất (`state.hlColor`) |
| Toast "Đã highlight: Ý chính." + "Thêm ghi chú" | a:2414 | MISSING | | |
| `sel-note` | i:221, a:2416 | COVERED | P8 YC1 | |
| `sel-explain` (E) | i:223, a:2417 | COVERED | P8 YC1 | |
| `sel-ask` sang tab Hỏi AI với chip ngữ cảnh | i:224, a:2418-2427 | COVERED | P8 YC1 | |
| `sel-edit` chỉ bên bản dịch (không cho dòng tác giả), khóa thì toast lý do | i:226, a:1473-1474, a:2428-2434 | COVERED | P8 YC1 | |
| H / N / E chỉ khi thanh bôi chọn đang mở; H dùng màu gần nhất | a:2716-2729, KEYS a:1909 | PARTIAL | P8 YC1 | "Màu gần nhất" xung đột với "vàng" ở P8 YC3 |
| Thanh tự xuống dòng ở 420px | c:1087 | COVERED | P8 YC1 | |
| Vị trí: chọn phía còn nhiều chỗ, neo mép gần vùng chọn, không nằm dưới thanh tiêu đề | a:1431-1462 | COVERED | P8 File (`anchor.ts`) | |
| ≤560px thẻ thành tấm trượt từ đáy | a:1440-1442, c:1138-1143 | COVERED | P8 YC5, P6 YC5 | |
| Bấm vào highlight (`mark.hl`) mở thẻ ghi chú | a:2549-2553 | COVERED | P8 YC2 | |
| Thẻ ghi chú: tiêu đề "Highlight"/"Ghi chú", trích đoạn | i:243-248, a:1487-1500 | COVERED | P8 YC2 | |
| `note-color` radio 4 màu có nhãn ý nghĩa | i:249, a:1482-1486, a:2132-2136 | COVERED | P8 YC2 | |
| `hl-explain`, `hl-ask`, `hl-copy` (toast thành công/thất bại), `hl-edit` (chỉ bên dịch) | i:250-255, a:2453-2489 | COVERED | P8 YC2 | |
| `hl-remove` Bỏ highlight, toast Hoàn tác | i:261, a:2435-2452 | COVERED | P8 YC2 | |
| `note-save` (⌘Enter), toast "Đã lưu ghi chú/highlight"; `close-pop` Hủy | i:262-263, a:2490-2508, a:2615-2617 | COVERED | P8 YC2 | |
| Bấm ra ngoài đóng thẻ ghi chú và Giải thích | a:2556-2565 | PARTIAL | | App hiện cố ý không đóng thẻ ghi chú khi bấm ra ngoài để khỏi mất chữ (`NoteComposer.tsx:49-53`); plan không chốt |
| Thẻ Giải thích: trích đoạn, stream, "Đang hỏi model…" rồi "model · …" | i:229-241, a:1514-1536 | COVERED | P8 YC4 | Plan thêm chi phí lần hỏi (có `usage.cost_usd` từ `assist.py`) |
| `explain-followup` Hỏi tiếp sang chat kèm câu hỏi và trả lời | a:2515-2524 | COVERED | P8 YC4 | |
| `explain-save` Lưu thành ghi chú, toast + "Xem" mở tab Ghi chú | a:2509-2514 | PARTIAL | P8 YC4 | Toast có hành động "Xem" không ghi |
| Hai nút chỉ bật khi trả lời xong; tính lại vị trí, `focus({preventScroll})` | a:1525-1533 | COVERED | P8 YC4 | |
| Thẻ bị từ chối: lý do, "Bản bạn đã sửa" (chỉ câu đã đổi), câu giải thích | i:267-279, a:2103-2116 | COVERED | P6 YC5 | Chỉ hiện câu đã đổi không ghi |
| `rej-fix` Sửa lại (mở hộp Sửa với bản đã bị từ chối) | a:2117-2121 | COVERED | P6 YC5 | |
| `rej-discard` Bỏ chỗ sửa, toast Hoàn tác | a:2122-2131 | COVERED | P6 YC5 | |
| Esc đóng mọi thẻ nổi trước, rồi mới thoát Tập trung | a:2698-2707 | PARTIAL | P8 YC6, P4 YC5 | Thứ tự không ghi; xung đột với hợp đồng đóng của thẻ Explain hiện tại (mục 7) |

## 7. Hộp thoại

| Mục | Nguồn | Trạng thái | Plan | Ghi chú |
|---|---|---|---|---|
| Mở: ẩn thẻ nổi, focus ô nhập đầu tiên hoặc nút chính; đóng: trả focus về chỗ cũ (`close-dialog`) | a:1539-1555, a:2242 | COVERED | (hành vi `dialog` của shadcn) | |
| **Dịch**: tiêu đề "Dịch tài liệu"/"Dịch lại tài liệu", "file · N trang" | i:339-340, a:1574-1578 | COVERED | P10 YC1 | |
| Ba ô số liệu, "—" khi ô trang sai, cập nhật khi gõ và bật tắt soát | i:345-349, a:1589-1598 | COVERED | P10 YC1 | |
| Ô trang: lỗi khi rời ô, sau đó kiểm khi gõ; ba lời báo (định dạng, ngoài khoảng, khoảng ngược) | a:1560-1573, a:1599-1611, a:2600-2604 | PARTIAL | P10 YC2 | `page-set.parseSpec` chỉ ném lỗi chung (`TranslateOptions.tsx:98`); plan không nói phải trả lý do cụ thể |
| Enter trong ô trang để bắt đầu | a:2605-2610 | MISSING | | |
| Switch Soát lại (mặc định theo Cài đặt), Dịch lại từ đầu | i:356-365, a:1582-1583 | PARTIAL | P10 YC4 | Switch Soát có ghi ngược vào `settings.noReview` không: không ghi |
| Dòng model và giải thích nguồn ước tính | i:366, a:1585 | COVERED | P10 YC1, YC4 | |
| Báo "sẽ vào hàng đợi" | i:367, a:1584 | COVERED | P10 YC4 | |
| `open-settings-from-translate` "Đổi model…" rồi quay lại hộp Dịch | i:370, a:2219-2223, a:2227-2230 | COVERED | P10 YC4 | |
| `start-translate`, toast "Bắt đầu dịch N trang"/"Đã thêm vào hàng đợi" + "Xem hàng đợi" | i:372, a:1612-1628 | PARTIAL | P10 | Toast và hành động "Xem hàng đợi" không ghi |
| ≤900px ô 2×2; ≤760px một cột | c:1092, c:598 | COVERED | P10 YC1 | |
| **Sửa bản dịch**: "Trang N · đoạn · đã sửa tay", hai cột gốc/dịch | i:377-399, a:1643-1659 | COVERED | P9 YC1 | |
| Kiểm số khi rời ô, kiểm lại khi gõ sau lần lỗi; ô trống báo riêng | a:1660-1675, a:2612-2613 | COVERED | P9 YC1 | |
| Lý do lần trước bị từ chối; cảnh báo N đoạn cùng chữ nguồn | i:397-398, a:1647-1657 | COVERED | P9 YC1 | |
| `edit-restore` "Về bản máy dịch" điền lại ô | i:401, a:2534-2540 | PARTIAL | P9 YC1 | Prototype điền lại ô; app khôi phục ngay và đóng (`EditParagraph.tsx:171-185`); plan không chốt |
| `edit-save`, toast "Đã lưu chỗ sửa…" + "Xem và dựng lại" | i:403, a:1676-1699 | COVERED | P9 YC1 | |
| **Xem lại trước khi dựng lại**: nhóm "Đoạn đã sửa", "Thuật ngữ đã sửa", cũ gạch → mới | i:282-298, a:1861-1877 | COVERED | P9 YC2 | |
| Kiểu mục: đoạn về bản máy dịch; thuật ngữ sửa, về bản máy rút, thêm mới, xóa đã thêm | a:1867-1871 | PARTIAL | P9 YC2 | Plan chỉ "cũ → mới" |
| Bỏ chọn làm mờ mục, nhãn nút đổi "Dựng lại N mục"/"Hủy mọi chỗ sửa" (đỏ) | a:1847-1852, a:2946-2951 | MISSING | | |
| Ước tính thời gian và tiền, số đoạn sẽ dịch lại vì thuật ngữ | a:1846-1860 | PARTIAL | P9 YC2 | Số đoạn chứa thuật ngữ đã sửa không có nguồn (prototype nhân 3) |
| `rebuild-confirm`; "Dựng lại sau" | i:294-295, a:1878-1903 | COVERED | P9 YC2 | |
| Toast khi dựng lại xong: "áp N đoạn sửa tay, dịch lại M đoạn · X USD"; hủy hết: "Đã hủy mọi chỗ sửa" | a:843, a:1901 | MISSING | | Số liệu có trong `proxy_stats.override`, `llm_items`, `cost_usd` |
| **Các chỗ lượt soát đã sửa**: tiêu đề phụ "N đoạn trên M" | i:300-317, a:1831 | COVERED | P9 YC3 | |
| `rv-filter` theo trang có đếm | a:1832-1834, a:2053-2057 | COVERED | P9 YC3 | |
| Mục: "Trang N · đoạn", nháp gạch, bản soát, lý do sửa | a:1835-1841 | PARTIAL | P9 YC3 | Dòng `changed` trong `review.jsonl` không có lý do (trừ "reference kept verbatim", `review.py:255,268`) |
| `review-go` Tới đoạn, đóng hộp | a:2058-2061 | COVERED | P9 YC3 | |
| **Phím tắt** (`open-keys`): bốn nhóm, `kbd`, "hoặc" | i:319-333, a:1906-1918 | COVERED | P4 YC7 | Nội dung bảng (nhóm "Trong ô nhập", ⇧Space, PageUp/PageDown) không ghi |
| **Cài đặt**: Kết nối (file cấu hình + chip "Đã có key", `pick-env`; lõi + "Sẵn sàng") | i:418-431, a:2233-2237 | COVERED | P10 YC5 | Toast sau khi đổi file không ghi |
| Model, gợi ý cú pháp LiteLLM, Enter để lưu | i:432-439, a:2614 | COVERED | P10 YC5 | |
| `theme` Hệ thống/Sáng/Tối | i:445-449, a:2238-2241, a:324-330 | COVERED | P10 YC5, P1 YC6 | |
| `open-keys`, `open-onboarding` ở chân | i:455-456, a:2137-2145 | COVERED | P10 YC5 | |
| `settings-done` "Lưu cài đặt" chỉ lưu khi bấm | i:457, a:2224-2232 | PARTIAL | P10 YC5 | App hiện áp ngay từng ô (`SettingsDialog.tsx:40`); plan có nút Lưu nhưng không nói Hủy/đóng thì có bỏ thay đổi không |

## 8. Màn chào

| Mục | Nguồn | Trạng thái | Plan | Ghi chú |
|---|---|---|---|---|
| Đầu màn: lời chào, "key nằm trong file trên máy" | i:54-60 | COVERED | P12 YC1 | |
| Thanh bước "1. … 2. … 3. …" | i:61, a:1924 | COVERED | P12 YC4 | |
| Bước 1 `ob-pick` Chọn .env, hiện đường dẫn, "Tìm thấy KEY (đã che) · model", Đổi file | a:1927-1931, a:2146-2150 | PARTIAL | P12 YC1 | `EnvCheck` có `model`, `missing[]` nhưng không có tên biến key đã tìm thấy; plan không nói hiện gì sau khi chọn |
| Bước 1 `ob-template` Tạo từ file mẫu | a:1931, a:2151 | COVERED | P12 YC1 | Plan cố ý chỉ mở file mẫu, không ghi file |
| Bước 2 `ob-check`: ba dòng (lõi, key, model phản hồi sau X giây), trạng thái từng dòng | a:1932-1944, a:1959-1976 | PARTIAL | P12 YC2 | Dòng "Model phản hồi" cần gọi thử model; plan chỉ có `check_env_file` và `core_info` |
| Bước 3 `ob-trial` dịch thử, ước tính trước, mẫu EN/VI, "Xong sau X giây · Y USD" | a:1945-1953, a:1977-1992 | COVERED | P12 YC3 | Plan khác prototype (chạy trang 1 thật rồi mở bài) |
| `ob-back`, `ob-next` với nhãn từng bước và điều kiện bật | a:1954-1957, a:2154-2170 | PARTIAL | P12 YC4 | Điều kiện bật nút Tiếp (đã chọn file, kiểm xong, không đang dịch thử) không ghi |
| `ob-skip` | i:64, a:2171 | COVERED | P12 YC4 | |
| Xong: toast "Đã sẵn sàng…" | a:2169 | MISSING | | |
| Tự hiện khi thiếu cấu hình | a:3002 | COVERED | P12 YC5 | |

## 9. Toàn cục

| Mục | Nguồn | Trạng thái | Plan | Ghi chú |
|---|---|---|---|---|
| Toast: ở đáy giữa, trên thanh trang; nút hành động; nút đóng; thời lượng theo loại; vào 220ms ra 140ms | a:333-366, c:557-568, c:1082-1084 | PARTIAL | P3 YC7, P1 YC3 | Nút đóng, thời lượng, toast lỗi có tự tắt không: không ghi |
| Toast lần lượt, không chồng | báo cáo mục 8, a:2855-2858 | COVERED | P3 YC7 | |
| Kéo thả: lớp phủ, chỉ nhận PDF ("Chỉ nhận file PDF."), thả vào là thêm hàng đợi, toast "Đã thêm N file" | i:464, a:2019-2030, a:2953-2970 | PARTIAL | P4 YC9 | Plan chỉ đổi chữ lớp phủ; app hiện mở ngay 1 file khi rảnh (`App.tsx:46-62`); hành vi chưa chốt |
| Phím tắt ⌘O, ⌘,, ⌘/, ?, ⌘\\, ⌘F, ⌘+/−/0, F, ←/→, PageUp/PageDown, Space/⇧Space, H/N/E | a:2690-2769 | PARTIAL | P4 YC7 | PageUp/PageDown, ⇧Space không ghi; điều kiện chặn (đang gõ, hộp thoại mở, Alt, focus trên tablist/nhóm nút/vạch chia) không ghi |
| ⌘/ khi hộp thoại đang mở thì không mở bảng | a:2709-2713 | MISSING | | |
| Điểm ngắt 900/760/560 và cao ≤720 | c:583-602, c:1091-1163 | COVERED | P4 YC8 | |
| Điểm ngắt 1180 và 1024 | c:576-582 | MISSING | | |
| Thiết bị không rê chuột: nút tối thiểu 44px | c:603-606 | COVERED | P1 YC4 (nút 44px mặc định) | |
| Giảm chuyển động | a:9, c:607-609 | COVERED | P1 YC3 | |
| Chủ đề theo hệ thống, nghe đổi | a:324-330 | COVERED | P1 YC6 | |
| Focus nhìn thấy được | c:167 | COVERED | (shadcn) | |

---

## 10. Hành vi của app hiện tại: plan nói chuyển đi đâu

`app/src/ui/` bị xóa. Cột "Plan" là chỗ plan nhận hành vi; "bỏ không nói" là hành vi biến mất mà plan không ghi.

| Hành vi hiện có | Nguồn | Trạng thái | Plan / ghi chú |
|---|---|---|---|
| Toolbar: nút Dừng việc của bài đang mở, "Đang dừng…" | `Toolbar.tsx:118-122` | bỏ không nói | Prototype không có Dừng trong trình đọc; P4 YC2 không nói dừng từ đâu khi đang đọc |
| Toolbar: "Đang chờ · Bỏ khỏi hàng đợi" cho bài đang mở | `Toolbar.tsx:123-126` | bỏ không nói | |
| Toolbar: khóa Dịch khi chưa có lõi, tooltip lý do | `Toolbar.tsx:128` | bỏ không nói | |
| Toolbar: "Thư viện · N" (số việc trong hàng đợi) | `Toolbar.tsx:111` | bỏ không nói | |
| Toolbar: nút Ghi chú mở tab Ghi chú | `Toolbar.tsx:96-107` | covered | Cột icon P7 YC1 |
| Toolbar: Song ngữ chỉ khi có file dual | `Toolbar.tsx:139` | PARTIAL | P6 YC9 "giữ", không nói khóa nút khi thiếu file |
| Toolbar: ô Trang kiểm 1…N, rời ô trả về trang hiện tại | `Toolbar.tsx:27-71` | covered | P4 YC4 |
| Toolbar: cuộn đồng bộ chỉ khi có cặp và ở Song song | `Toolbar.tsx:144-149` | PARTIAL | P4 YC4, thiếu điều kiện |
| `CoreMissing`: lệnh cài lõi, "Sao chép lệnh", "Kiểm tra lại", chi tiết lỗi | `Notices.tsx:100-122` | PARTIAL | P4 YC3 (toast + Mở Cài đặt), P10 YC5 (Kiểm tra lại); lệnh cài và Sao chép lệnh bỏ không nói |
| `ErrorBanner`: lỗi bền tới khi đóng, 20 dòng nhật ký, "Mở nhật ký trong Finder" | `Notices.tsx:32-57`, `LogPanel.tsx:10-14` | PARTIAL | P4 YC3 (toast + Xem nhật ký); lỗi thành toast có tự tắt không, và "Mở trong Finder" không ghi |
| `NoticeBanner` (các thông báo xếp hàng, trợ lý chết…) | `Notices.tsx:75-83`, `controller.ts:188-532` | covered | P4 YC3 |
| `ParmapHint` khi `paragraphs.json` hỏng (`status: error`) | `Notices.tsx:86-98` | bỏ không nói | P3 chỉ bỏ nhánh "thiếu file"; nhánh file hỏng vẫn còn, P4 YC3 không liệt kê `ParmapHint` |
| `InfoBar`: ngày, model, trang đã dịch, tiền, token, từng lượt, nguồn đoạn, thời gian, "số tiền là ước tính" | `Notices.tsx:141-176`, `run-cost.ts` | PARTIAL | P4 YC3 ghi InfoBar thành toast (không hợp: đây là thông tin bền); nội dung đi vào P6 YC1 và P7 YC5 nhưng token, "nguồn của đoạn" (`paragraphSources`), thời gian OCR, câu "số tiền là ước tính" không có chỗ |
| `BookRevWarning` | `Notices.tsx:129-138` | covered | P6 YC8 (toast + Dịch lại; app hiện bảo "Dựng lại") |
| `ChangesBar`: đếm và mô tả "N đoạn sửa tay, N khôi phục, N thuật ngữ"; trạng thái "đã xếp dựng lại vào hàng đợi" | `ChangesBar.tsx:17-46` | PARTIAL | P4 YC2; trạng thái "đã xếp hàng" và mô tả trong tooltip không ghi |
| `RejectedBanner`: danh sách tối đa 8 đoạn, Xem, Sửa, đóng | `ChangesBar.tsx:56-95` | covered | P4 YC2, P6 YC5, P7 YC5 (Cần kiểm tra) |
| `ProgressBar`: nhãn theo loại việc (dịch, dịch thêm, dựng lại), khởi động, đang dừng, thời gian đã chạy, dòng `message` của lõi | `ProgressBar.tsx:14-51` | PARTIAL | P4 YC2 (thanh nhỏ có %); loại việc, đang dừng, dòng message không ghi |
| `LogPanel`: nhật ký lõi trực tiếp khi đang chạy | `LogPanel.tsx:16-48` | bỏ không nói | P4 YC3 chỉ có "Xem nhật ký" cho lỗi |
| `Library`: việc xong có "Mở", việc xong/đã dừng/lỗi có "Bỏ khỏi danh sách", nhãn "Dựng lại"/"Dịch thêm" | `Library.tsx:145-185` | bỏ không nói | P5 YC4-6 chỉ có việc đang chạy, đang chờ, lỗi |
| `Library`: "Thiếu file kết quả. Mở lại để dịch lại", nút "Mở để dịch lại" | `Library.tsx:126-131` | bỏ không nói | P3 YC4 chỉ nói `needs_retranslate` cho định dạng cũ |
| `Library`: tìm không phân biệt dấu | `state/library.ts`, test `library-glossary-export.test.tsx:67` | PARTIAL | P5 YC1 không nói giữ |
| `Panes`: giữ trang khi đổi Song song/Song ngữ (`resumePage`), mở lại khi dịch lại (khóa theo ngày dịch), báo lỗi mở file | `Panes.tsx:17-99` | covered | P4 File (`reader/panes.tsx` thay `ui/Panes.tsx`), cần chuyển logic |
| `Sidebar` Mục lục: cây nhiều cấp, mục không có trang bị khóa | `Sidebar.tsx:73-126` | covered | P7 YC2 |
| `Sidebar` Tìm: Esc xóa tìm, chọn khung, ⌘G | `Sidebar.tsx:128-214` | covered | P7 YC3 |
| `Sidebar` Thuật ngữ: "Mở file CSV" (hiện trong Finder), lỗi file `glossary-user.csv` hỏng | `Sidebar.tsx:269-274` | PARTIAL | P7 YC6 ghi "xuất CSV"; lỗi file hỏng không ghi |
| `NotesTab`: nhãn "Cần xem lại" khi highlight bị chuyển thành cả đoạn sau dịch lại | `NotesTab.tsx:243-247` | bỏ không nói | Trùng tên với màu xanh "Cần xem lại" của P3 YC1 |
| `NotesTab`: ghi chú hiện bằng markdown an toàn, bấm đúp để sửa, giới hạn `MAX_NOTE` | `NotesTab.tsx:192-272` | PARTIAL | P7 YC7 "sửa" |
| `ExportNotes`: chọn bên (gốc/dịch), hộp lưu của macOS, số annotation, lý do bỏ qua, "Mở trong Preview" | `NotesTab.tsx:80-180` | PARTIAL | P7 YC7 "giữ chức năng xuất và mở file"; chọn bên và báo bỏ qua không ghi |
| `ChatTab`: xác nhận trước khi xóa lịch sử, đếm tin, nút Sao chép mỗi câu trả lời, Stop, lỗi cuối, nút cuộn xuống cuối, giới hạn 8000 ký tự | `ChatTab.tsx:29-211` | covered | P7 YC8 "giữ chat hiện có" |
| `SelectionToolbar`: lý do khóa Highlight (chế độ một khung, chưa nạp, file hỏng) | `SelectionToolbar.tsx:9-31`, `use-reading.ts:166-172` | PARTIAL | P8 YC1 chỉ nói lý do khóa của Sửa |
| `ClickToolbar`: "Sửa đoạn" khi bấm bất kỳ đoạn nào bên dịch | `use-reading.ts:245` | PARTIAL | P8 YC2 chỉ nói "đoạn đã sửa"; hành vi hẹp lại mà không ghi lý do |
| `ClickToolbar`: "Danh sách" mở tab Ghi chú; Bỏ highlight có ghi chú bấm hai lần | `ClickToolbar.tsx:49-62` | PARTIAL | Bấm hai lần thay bằng Hoàn tác (P8 YC2); "Danh sách" bỏ không nói |
| `NoteComposer`: bấm ra ngoài không đóng để khỏi mất chữ; lưu hỏng giữ ô | `NoteComposer.tsx:35-53` | bỏ không nói | Prototype đóng khi bấm ra ngoài |
| `ExplainCard`: chỉ đóng bằng ✕, không đóng khi Esc hay bấm ra ngoài (có test) | `ExplainCard.tsx:34-38,99-101`, `explain-card.test.tsx:147` | xung đột | P8 YC6 "Esc đóng thẻ nổi" và prototype a:2698-2707 đảo quyết định này mà không nêu |
| `ExplainCard`: Stop, lỗi khi trợ lý chết, Sao chép, "Thử lưu lại", mở rộng trích đoạn, hướng mở cố định | `ExplainCard.tsx:81-168` | PARTIAL | P8 Test (Esc, hướng mở, stream, hủy); Sao chép và "Thử lưu lại" không ghi |
| `floating.tsx` + lớp `pt-ui`: thả chuột lên thành phần nổi/hộp thoại không bị overlay coi là chọn chữ mới; Esc vẫn tới window | `floating.tsx:24-69`, `pt-ui.test.tsx` | PARTIAL | P4/P7 xóa "phần liên quan" của `pt-ui.test.tsx`; không phase nào yêu cầu toast, sheet, drawer, dropdown mới mang `pt-ui` |
| `EditParagraph`: hàng "Giữ nguyên:" với nút chèn lại thẻ bị xóa; lời giải thích lỗi thẻ/số/rỗng | `EditParagraph.tsx:33-43,135-150` | PARTIAL | P9 YC1 "chip thẻ (giữ token-editor)"; hàng nút chèn lại nằm trong `EditParagraph`, không thuộc `token-editor` |
| `EditParagraph`: "Lưu và dựng lại", "Chỉ lưu", ⌘Enter | `EditParagraph.tsx:68-78,190-203` | bỏ không nói | P9 YC1 theo prototype (lưu rồi toast); test `edit-paragraph.test.tsx:127-157` không có chỗ nhận |
| `TranslateOptions`: chặn khi thiếu key/file (`translateBlocker`) | `TranslateOptions.tsx:149,252,302` | bỏ không nói | |
| `TranslateOptions`: tách "dịch thêm" với "Dịch lại cả bản" (mục riêng, ước tính riêng) | `TranslateOptions.tsx:260-296` | PARTIAL | P10 YC3-4 |
| `TranslateOptions`: chương có mục con thu gọn, "dịch một phần" | `TranslateOptions.tsx:165-192` | PARTIAL | P10 YC3 có "Đã dịch", "Trong hàng đợi"; "dịch một phần" và mục con không ghi |
| `TranslateOptions` + `translate/estimate.ts`: ước tính theo số chữ, học hệ số từ các phần cùng model của sách, hằng số mặc định BERT, "ước lượng thô" khi có trang ảnh, "đang ước tính…" | `estimate.ts:7-86`, `use-book-plan.ts` | xung đột | P3 YC6 làm ước tính theo trang trong `run-stats.ts`; P10 cấm hằng số; không phase nào nói xóa `DEFAULT_*` hay gộp hai cách |
| `SettingsDialog`: kiểm lại file khi mở, thông báo lỗi key/model, nguồn model, giá trị chỉ đọc trong file (REVIEW_MODEL, GLOSSARY_MODEL, API_BASE) | `SettingsDialog.tsx:49-144` | PARTIAL | P10 YC5 nhóm Kết nối, Model; các dòng chỉ đọc và thông báo không ghi |
| `SettingsDialog`: Soát lại mặc định | `SettingsDialog.tsx:114-132` | bỏ không nói | Chuyển sang switch của hộp Dịch (P10 YC4) nhưng không nói mặc định lưu ở đâu |
| `SettingsDialog`: lõi đang dùng (lệnh, nguồn, phiên bản, đường bỏ qua), "Đặt đường dẫn…", "Về tự tìm" | `SettingsDialog.tsx:146-180` | PARTIAL | P10 YC5 "Chọn… và Kiểm tra lại"; "Về tự tìm" và phiên bản không ghi |
| `shortcuts.ts`: ⌘O, ⌘,, ⌘F, ⌘G/⇧⌘G, ⌘=/⌘-, ⌘0 | `shortcuts.ts:15-26` | covered | P4 YC7 |
| `use-reading`: bám lại highlight sau dịch lại, Esc toàn cục, trợ lý chết báo lỗi chat | `use-reading.ts:99-239` | covered | P8 File (chuyển sang `reader/use-reading.ts`) |
| `use-book-plan`: chương, đếm chữ, trang đã dịch/đang chờ | `use-book-plan.ts` | covered | P10 File (chuyển) |
| `run-cost.ts` | | PARTIAL | P10 File "gộp với run-stats nếu trùng"; người dùng của nó (InfoBar) bị xóa, không nói hàm nào còn dùng |

---

## 11. Số liệu giả trong prototype và nguồn thật

| Số liệu giả | Nguồn | Plan có nói nguồn thật | Ghi chú |
|---|---|---|---|
| `HISTORY` theo tháng (ô thư viện, Thống kê) | a:260-267 | Có: `list_run_stats` (P3 YC5), `run-stats.ts` | Sau `--rebuild` lõi ghi usage/cost của lần dựng lại vào gốc và dời lần dịch đầu vào `first_run` (`pipeline.py:314,338`); sách dịch dần có `segments`. P3 YC5 không nói cách đếm để không trùng, không sót |
| `pagesPerSec`, `costPerPage` (ước tính) | a:151-152, a:511-516, a:1595-1596, a:730 | Có: P3 YC6, P10 YC1 | `translate/estimate.ts` vẫn giữ hằng số BERT; xem mục 10 |
| `MODELS` (so sánh model) | a:273-277 | Có: P11 YC5 | |
| `STAGE_DEFS.share` (tỉ lệ ba lượt) | a:268-272 | Có: P11 YC4, P7 YC5 | Sau dựng lại phải lấy `first_run.usage` (như trên) |
| `REPORTS.stages[].secs` (thời gian từng lượt) | a:281, a:1818 | Không | `timing` chỉ có `ocr_s`, `glossary_s`, `translate_s` |
| `REPORTS.warnings` (bố cục, chữ trong ảnh) | a:282-286 | Có: P7 YC5 chốt bỏ | |
| `REPORTS.declined` (lượt soát không sửa) | a:287-290 | Có: P7 YC5 (`review.jsonl` `rejected`) | |
| `REPORTS.edits[].why` (lý do lượt soát sửa) | a:291-297, a:1839 | Không | `review.jsonl` `changed` không có lý do |
| `doc.authors` | a:159-193 | Không | P2 YC5 chỉ ghi `title`, `title_vi`; P5 Rủi ro nói "khi metadata có" mà không nói ai đọc |
| `doc.pages` của bài chưa dịch | a:192 | Không | `RecentEntry.total_pages` chỉ có sau khi dịch |
| Bài "Chưa dịch" trong thư viện | a:192 | Không | Recents chỉ được thêm khi đã có bản dịch (`controller.ts:325,338`); bộ lọc và nhãn "Chưa dịch" không có dữ liệu |
| Bìa HTML giả | a:408-413 | Có: P5 YC9 | |
| `doc.titleVi` | a:159 | Có: P2 YC5, P3 | |
| `lastPage`, `lastRead` | a:159, a:906-907 | Một phần: P3 YC3 lưu `last_page` | Thời điểm đọc lần cuối: `opened_at` chỉ đổi khi mở |
| Tiền tăng dần khi dịch | a:577-578 | Có: P2 YC1, P3 | |
| Ước tính tiền của job ("trên khoảng X") | a:513, a:523 | Không | P3 không lưu ước tính vào job |
| Phần trăm tổng 3 bước (trọng số 0/0,25/0,75) | a:414-420 | Không | Cần quy tắc, ví dụ theo tỉ lệ thời gian của lịch sử |
| `error.title/detail/hint` (429, QPS) | a:191 | Không | Lõi chỉ trả `message` và `log_path` |
| Số đoạn dịch lại vì thuật ngữ (`terms*3`), 20 giây / 0,01 USD | a:842-843, a:1855-1858 | Một phần: P9 YC2 dùng `run-stats.ts` | Số đoạn chứa thuật ngữ đếm được từ bản đồ đoạn; plan không nói |
| Kết quả tìm có trích đoạn | a:1110-1127 | Không | `pdf/search.ts` không trả danh sách |
| Mục lục tự tạo (`heads`) | a:161-188 | Có: P6 YC6 | |
| Ảnh trang thu nhỏ | a:1085-1091 | Có: P7 YC4 | |
| Gợi ý câu hỏi chat (BERT) | a:1287 | Không | |
| Câu trả lời chat, Giải thích (`DEFINITIONS`, `explainText`) | a:138-148, a:1338-1370 | Có: trợ lý thật (giữ) | |
| Bản sửa bị từ chối và lý do | a:317-320 | Có: `override_rejected` | |
| Cảnh báo "đoạn giống hệt ở 3 chỗ" gắn cứng `h5` | a:1655-1657 | Có: `sameSourceCount` (giữ) | |
| Màn chào: "Tìm thấy OPENROUTER_API_KEY", "Model phản hồi sau 1,4 giây", "Xong sau 18 giây · 0,02 USD" | a:1930, a:1936, a:1949 | Một phần: P12 YC2-3 | Không có lệnh gọi thử model; `EnvCheck` không trả tên biến key đã tìm thấy |
| Cài đặt: đường dẫn .env, "uv run pdf-translate · bản trong repo" | i:422, i:427 | Có: `settings.envFile`, `core.info` | |
| Ghi chú, thuật ngữ mẫu | a:207-229 | Có: file thật | |

---

## 12. Gaps (xếp theo mức quan trọng)

1. **Thẻ Giải thích: Esc và bấm ra ngoài có đóng không.** App hiện cố ý chỉ đóng bằng ✕ để không hủy câu trả lời đang chạy khi người dùng chọn chữ khác (`ExplainCard.tsx:34-38`, test `explain-card.test.tsx:147`). Prototype đóng bằng Esc và bấm ra ngoài (a:2556-2565, a:2698-2707); P8 YC6 viết "Esc đóng thẻ nổi" mà không nêu là đảo quyết định cũ. Cách sửa: hỏi anh, rồi thêm vào P8 YC6 một câu chốt, ví dụ "Thẻ Giải thích đang stream không đóng bằng Esc hay bấm ra ngoài (giữ hợp đồng của `ExplainCard`); khi đã trả lời xong thì Esc đóng như các thẻ khác." Áp cùng câu cho thẻ ghi chú (app giữ chữ khi bấm ra ngoài, prototype đóng).
2. **Hai cách ước tính và hằng số BERT còn trong code.** `translate/estimate.ts` dùng hằng số `DEFAULT_*` từ bài BERT và học hệ số theo số chữ từ các phần cùng model của cuốn sách; P3 YC6 lại làm ước tính theo trang từ lịch sử cùng model; P10 cấm hằng số nhưng không nói gì về `estimate.ts`. Cách sửa: thêm P10 YC6: "Một nguồn ước tính duy nhất cho hộp Dịch, xem trước dựng lại và màn chào: có phần cùng model trong sách thì dùng hệ số theo chữ của `estimate.ts`; không có thì dùng trung bình mỗi trang cùng model từ `run-stats.ts`; không có cả hai thì `null` ('Chưa có số liệu'). Xóa `DEFAULT_CHARS`, `DEFAULT_USD`, `DEFAULT_SECONDS`, `IMAGE_PAGE_CHARS` dựa trên BERT; giữ cờ 'ước lượng thô' khi có trang ảnh." Sửa test `translate-options.test.tsx:121` và `estimate.test.ts` theo.
3. **Số liệu thống kê sai sau dựng lại và dịch dần.** Sau `--rebuild` `result.json` mang usage/cost của lần dựng lại và dời lần dịch đầu vào `first_run` (`pipeline.py:314,338`); sách dịch dần có `segments`. Cách sửa: thêm vào P3 YC5: "`list_run_stats` trả một bản ghi cho mỗi lượt chạy thật: lần dịch đầu (`first_run` nếu có, không thì gốc), mỗi `segments[i]`, mỗi lần dựng lại có tiền khác 0; không đếm trùng trang. Test với một `result.json` đã dựng lại và một sách hai phần." Thêm vào P7 YC5: "Tab Bản dịch hiện chi phí lần dịch đầu và cộng riêng các lần dựng lại."
4. **Khung bản dịch khi bài chưa dịch, đang dịch, đang chờ, lỗi.** Prototype luôn có hai khung và hiện trạng thái trống ở khung dịch (a:716-732); app thu khung phải về 0. Cách sửa: thêm P6 YC10: "Khi bài chưa có bản dịch, khung bản dịch hiện `empty`: 'Chưa có bản dịch', ước tính (nguồn ở gap 2), nút 'Dịch tài liệu này'; đang dịch hoặc đang chờ: câu giải thích và thẻ tiến độ 3 bước dùng chung với hàng đợi; lỗi: thẻ lỗi của P5 YC6. Vạch chia ẩn và không kéo được trong các trạng thái này."
5. **Thư viện không có bài "Chưa dịch".** Recents chỉ được thêm khi đã có bản dịch (`controller.ts:325,338`), nên bộ lọc "Chưa dịch", nhãn "Chưa dịch", thẻ bài vừa mở đều không có dữ liệu. Cách sửa: thêm P3 YC8: "Mở một PDF là thêm vào recents với `status: 'new'`, chưa có `out_dir`; `RecentView` có `total_pages` đọc từ PDF khi dựng bìa." Nếu muốn hàng đợi và lỗi còn sau khi tắt app thì ghi rõ; nếu không, ghi "hàng đợi chỉ sống trong phiên".
6. **Lớp `pt-ui` cho thành phần nổi mới.** Thả chuột lên phần tử không mang `pt-ui` làm overlay coi là chọn chữ mới và xóa vùng chọn (`floating.tsx:24-28`); test `pt-ui.test.tsx` bị xóa ở P4/P7 mà không chỗ nhận. Cách sửa: thêm P4 YC10: "Toast (`sonner`), `sheet`, `drawer`, `dropdown-menu`, `popover`, `dialog`, thanh trang và nút thoát Tập trung mang `pt-ui`; chuyển `pt-ui.test.tsx` sang `reader/floating/` và thêm ca cho toast và drawer."
7. **Điều kiện chặn phím tắt chữ trần.** F, H, N, E, ?, ←/→, Space, ⇧Space, PageUp/PageDown mới thêm; prototype chặn khi đang gõ, khi hộp thoại mở, khi có Alt, và ←/→ khi focus trên tablist, nhóm nút hay vạch chia (a:2691-2743). Cách sửa: thêm vào P4 YC7: "Phím không có ⌘ chỉ chạy khi không có ô nhập hay hộp thoại đang focus, không có Alt; ←/→ không chạy khi focus trên cột tab, `toggle-group`, vạch chia; Space không chạy trên nút. ⌘/ không mở bảng khi hộp thoại đang mở. Thêm PageUp/PageDown, ⇧Space." Kèm test.
8. **Màu của Highlight nhanh.** Prototype đặt 4 ô màu ngay trên thanh bôi chọn và H dùng màu gần nhất (i:214-219, a:2412, KEYS a:1909); P8 YC1 có một nút Highlight, P8 YC3 "dùng vàng". Cách sửa: hỏi anh chọn một; nếu theo prototype thì sửa P8 YC1 "Bốn ô màu Highlight thay cho một nút; màu dùng gần nhất được đánh dấu và lưu trong phiên" và P8 YC3 "H và highlight mới dùng màu gần nhất, mặc định vàng".
9. **Thẻ lỗi hàng đợi không có nguồn "câu dễ hiểu" và "cách xử lý".** Prototype bịa lỗi 429 với gợi ý QPS (a:191). Cách sửa: thêm vào P5 YC6: "`state/error-explain.ts` ánh xạ `message` và đuôi nhật ký của lõi sang nguyên nhân và cách xử lý cho các lỗi đã biết (thiếu key, key sai 401, quá tải 429, mất mạng, PDF hỏng, hết tiền); không khớp thì hiện nguyên văn. Dòng phụ 'Dừng ở bước N/3 · đã dịch X/Y trang · đã tốn' lấy từ sự kiện `progress` cuối (`current/total`) và `cost_usd`." Có test với các thông báo thật lấy từ `run.log`.
10. **Việc xong, đã dừng, dựng lại, dịch thêm trong hàng đợi.** P5 chỉ tả việc đang chạy, đang chờ, lỗi. Cách sửa: thêm P5 YC10: "Việc xong rời hàng đợi và hiện toast 'Đã dịch xong “tên” · X USD' có 'Mở'; việc đã dừng rời hàng đợi kèm toast 'Đã dừng… phần đã dịch được giữ tạm'; việc dựng lại và dịch thêm có nhãn `badge` riêng; thẻ lỗi có nút ✕ 'Bỏ khỏi hàng đợi' với toast Hoàn tác; việc đang chạy có 'Đọc bản gốc'; việc đang chờ ghi 'thứ N trong hàng đợi'."
11. **"Tiền đã tốn so với ước tính" và phần trăm tổng.** P3 không lưu ước tính vào job, không nói cách gộp phần trăm 3 bước. Cách sửa: thêm vào P3 bảng File dòng `queue.ts`: "lưu `estimateUsd`, `estimateSeconds` lúc xếp việc (từ nguồn ở gap 2, có thể `null`)", và P3 YC9: "Phần trăm tổng = tổng có trọng số theo tỉ lệ thời gian từng bước trong lịch sử cùng model; không có lịch sử thì chỉ hiện phần trăm của bước đang chạy. Bước OCR 'bỏ qua' khi sự kiện đầu tiên là `glossary`."
12. **Nhãn trạng thái thẻ tài liệu còn thiếu.** P5 YC7 có 5 nhãn; prototype còn "Đang chờ dịch", "Đã dịch trang X–Y", "Không thấy file gốc" (thẻ không mở được), và app có "Thiếu file kết quả". Cách sửa: sửa P5 YC7 thành 8 nhãn: Đã dịch, Đã dịch trang X–Y (từ `pages`), Đang dịch · N%, Đang chờ dịch, Lỗi khi dịch, Chưa dịch, Cần dịch lại (gồm thiếu file kết quả), Không thấy file gốc (thẻ tắt, chỉ còn Quên). Định nghĩa bốn bộ lọc của P5 YC1 theo các nhãn này.
13. **Tác giả không có nguồn.** Ô tìm, bìa và meta thẻ dùng tác giả. Cách sửa: thêm vào P5 YC9: "`doc-cover.ts` khi dựng bìa đọc luôn `getMetadata().info.Author` và `numPages` bằng PDF.js, cache cùng ảnh bìa; ô tìm dùng giá trị này khi có." Không cần sửa lõi.
14. **Danh sách kết quả tìm có trích đoạn.** `pdf/search.ts` chỉ dùng find controller (đếm và vị trí). Cách sửa: thêm vào P7 YC3: "Danh sách kết quả dựng từ `getTextContent` từng trang của khung đang tìm (dùng chung cache với bộ đếm chữ của `use-book-plan`), trích 50 ký tự trước và 70 sau; bấm một kết quả gọi find controller để tô trên trang. Không thấy thì có nút 'Thử tìm trong bản gốc/bản dịch'."
15. **Xem trước dựng lại thiếu nhãn nút động, kiểu mục và toast xong.** Cách sửa: thêm vào P9 YC2: "Nút chính ghi 'Dựng lại N mục'; bỏ chọn hết thì thành 'Hủy mọi chỗ sửa' kiểu destructive. Mục 'về bản máy dịch' và bốn kiểu thuật ngữ (sửa, về bản máy rút, thêm mới, xóa đã thêm) như a:1867-1871. Số đoạn sẽ gọi LLM lại = số đoạn trong bản đồ có chữ gốc chứa thuật ngữ đã sửa. Xong thì toast 'Đã dựng lại: áp N đoạn sửa tay, dịch lại M đoạn · X USD' từ `proxy_stats.override`, `llm_items`, `cost_usd`."
16. **Lý do của từng chỗ lượt soát sửa.** Prototype hiện lý do (a:1839); `review.jsonl` `changed` không có. Cách sửa: thêm vào P9 YC3: "Chỉ hiện lý do khi dòng có `reason` (hiện chỉ 'reference kept verbatim', ghi là 'Giữ nguyên văn tài liệu tham khảo'); không thêm lý do vào lõi."
17. **Thời gian từng lượt và các dòng của InfoBar.** `timing` không tách nháp và soát; token, "nguồn của đoạn", thời gian OCR, câu "số tiền do nhà cung cấp báo, là ước tính" mất chỗ khi xóa InfoBar; P4 YC3 lại ghi InfoBar thành toast. Cách sửa: sửa P4 YC3 bỏ InfoBar khỏi danh sách toast; thêm vào P7 YC5: "Mục Chi phí và thời gian hiện tiền theo ba lượt, thời gian OCR, rút thuật ngữ, dịch và soát (gộp), tổng; token vào/ra từng lượt và nguồn đoạn (`paragraphSources`) trong `collapsible`; dòng 'Thuật ngữ: N mục · M bạn sửa'; ghi chú tiền là số nhà cung cấp báo."
18. **Lỗi bền thành toast.** `ErrorBanner` ở lại tới khi đóng; toast tự tắt sẽ làm mất lỗi. Cách sửa: thêm vào P3 YC7: "Toast lỗi không tự tắt, có nút đóng và 'Xem nhật ký'; toast thường 5 giây, có nút đóng." Thêm `ParmapHint` (bản đồ đoạn hỏng) vào danh sách P4 YC3.
19. **Nhật ký khi đang chạy.** `LogPanel` hiện stderr trực tiếp và "Mở nhật ký trong Finder". Cách sửa: thêm vào P4 YC3: "Hộp thoại nhật ký mở được cả khi việc đang chạy (từ chi tiết hàng đợi và từ nút trạng thái), cập nhật trực tiếp, có 'Mở trong Finder'."
20. **Màn hẹp ≤760px.** Thiếu nút Gốc/Dịch trên thanh tiêu đề, vuốt trackpad, giữ chỗ trong trang khi chuyển khung, gợi ý vuốt một lần, nhảy tới đoạn tự chuyển khung. Cách sửa: thêm vào P4 YC6: "Ở ≤760px thanh tiêu đề thay Song song/Song ngữ bằng `toggle-group` Gốc/Dịch; vuốt hai ngón trên trackpad (wheel `deltaX`) cũng chuyển khung; chuyển khung giữ cùng vị trí trong trang; lần đầu thấy màn hẹp hiện toast gợi ý vuốt (xếp sau toast nhớ chỗ đọc); nhảy tới đoạn ở khung kia thì tự chuyển khung."
21. **Điểm ngắt 1180 và 1024.** Cách sửa: thêm vào P4 YC8: "≤1180px ẩn dòng phụ của tên bài; ≤1024px khung thanh bên 248px và ẩn cụm zoom trên thanh trang (⌘+/−/0 vẫn dùng); ≤900px ẩn tên bài trên thanh tiêu đề."
22. **Nút trạng thái và nút Dịch.** Cách sửa: thêm vào P4 YC2: "Thứ tự ưu tiên: đang dịch lại > đang dựng lại > dựng lại đã xếp hàng > Dựng lại · N > N chỗ sửa bị từ chối; khi đang chạy, bấm vào mở chi tiết có nút Dừng (bấm hai lần, như P5 YC5) và 'Xem nhật ký'; ghi 'Đang dừng…' khi đang dừng." Thêm vào P4 YC1: "Nút Dịch ghi 'Dịch lại' khi đã có bản dịch, là nút chính khi chưa có; khóa kèm lý do khi bài đang trong hàng đợi hoặc chưa có lõi; Song song/Song ngữ khóa khi chưa có bản dịch hoặc thiếu file song ngữ; Cuộn đồng bộ khóa ở Song ngữ, có toast bật/tắt."
23. **Hộp Dịch thiếu chặn và luồng sau khi bấm.** Cách sửa: thêm vào P10: "YC7: giữ `translateBlocker` (thiếu file hoặc key thì khóa nút và nêu lý do). YC8: giữ tách 'dịch thêm' với 'Dịch lại cả bản' của `TranslateOptions`, chương có mục con và trạng thái 'dịch một phần'. YC9: switch Soát lấy mặc định từ `settings.noReview` và ghi lại khi đổi. YC10: Enter trong ô trang bắt đầu dịch; sau khi bắt đầu hiện toast 'Bắt đầu dịch N trang' hoặc 'Đã thêm vào hàng đợi', ở trình đọc có 'Xem hàng đợi'. YC11: `page-set` trả lý do lỗi (sai định dạng, ngoài 1–N, khoảng ngược) để `FieldError` ghi đúng câu."
24. **Cài đặt: lưu ngay hay bấm Lưu, và các dòng đang có.** Cách sửa: sửa P10 YC5: "Giữ áp ngay từng ô như hiện tại (nút chân ghi 'Xong'), hoặc nếu theo prototype thì đóng mà không Lưu là bỏ thay đổi: chọn một. Giữ kiểm lại file khi mở, thông báo lỗi key/model, nguồn model, các giá trị chỉ đọc trong file, lõi đang dùng (lệnh, nguồn, phiên bản, đường bỏ qua), 'Về tự tìm', và lệnh cài lõi với 'Sao chép lệnh' khi chưa tìm thấy lõi."
25. **Sửa bản dịch: ba điểm chưa chốt.** Cách sửa: thêm vào P9 YC1: "Hàng 'Giữ nguyên:' với nút chèn lại thẻ bị xóa chuyển sang hộp mới. 'Về bản máy dịch' điền lại ô bằng bản máy dịch (theo prototype), lưu mới có hiệu lực. Bỏ 'Lưu và dựng lại' và 'Chỉ lưu', thay bằng toast 'Xem và dựng lại'; ⌘Enter là Lưu; sửa test `edit-paragraph.test.tsx:127-157` theo."
26. **Bấm vào đoạn bên dịch.** App hiện cho "Sửa đoạn" ở mọi đoạn bên dịch (`use-reading.ts:245`); P8 YC2 chỉ nói "đoạn đã sửa". Cách sửa: hỏi anh; ghi vào P8 YC2 "Bấm vào đoạn bên dịch không có highlight thì thanh nổi chỉ có Sửa bản dịch (mọi đoạn)" hoặc "chỉ đoạn đã sửa; đoạn khác sửa qua bôi chọn".
27. **Nhãn "Cần xem lại" trùng nghĩa.** Highlight bị chuyển thành cả đoạn sau dịch lại có badge "Cần xem lại" (`NotesTab.tsx:243-247`), trùng tên màu xanh. Cách sửa: thêm vào P7 YC7: "Đổi badge `needs_review` thành 'Đã chuyển thành cả đoạn' kèm tooltip cũ."
28. **Màn chào bước 2 và nút Tiếp.** Cách sửa: sửa P12 YC2: "Ba dòng: lõi (`core_info`), file và key (`check_env_file`, hiện tên model và biến key còn thiếu nếu có), model trả lời (tùy chọn, gọi trợ lý với một câu rất ngắn, báo trước có tốn tiền; nếu bỏ thì chỉ hai dòng)." Thêm P12 YC6: "Nút Tiếp ghi 'Sang bước kiểm tra', 'Sang bước dịch thử', 'Vào Thư viện'; khóa khi chưa chọn file, chưa kiểm xong, hoặc đang dịch thử; xong hiện toast 'Đã sẵn sàng…'."
29. **Gợi ý câu hỏi chat.** Prototype gắn cứng câu về BERT. Cách sửa: thêm vào P7 YC8: "Gợi ý không phụ thuộc bài: 'Tóm tắt trang này', 'Ý chính của bài là gì?', và 'Giải thích “X”' với X là một thuật ngữ trong bảng thuật ngữ của bài (bỏ câu thứ ba khi chưa có bảng)."
30. **Ghi chú và xuất.** Cách sửa: thêm vào P7 YC7: "Số highlight trên nút tab Ghi chú; sửa ghi chú mở thẻ ghi chú nổi của P8 (theo prototype) hay sửa tại chỗ: chọn một; Xuất PDF giữ chọn bên, hộp lưu macOS, số annotation và lý do bỏ qua; ghi chú hiện bằng markdown an toàn."
31. **Thẻ Giải thích giữ các nút hiện có.** Cách sửa: thêm vào P8 YC4: "Giữ Stop, lỗi khi trợ lý chết, Sao chép, 'Thử lưu lại'; lưu thành ghi chú xong hiện toast có 'Xem' mở tab Ghi chú."
32. **Thống kê thiếu trạng thái trống và câu gợi ý.** Cách sửa: thêm vào P11: "YC8: dưới 3 tháng dữ liệu thì thay biểu đồ cột bằng câu liệt kê các tháng đang có; chưa có bài nào thì `empty` dẫn về Thư viện. YC9: câu gợi ý dưới Chi phí theo lượt (phần của lượt soát và số tiền tiết kiệm nếu tắt) và dưới So sánh model, tính từ số thật. YC10: nhãn 'thấp nhất', 'N bài · M trang' mỗi model, so sánh model dùng toàn bộ lịch sử. YC11: logo model từ `design/assets/icons` kèm `icons-credits.json`, hoặc ghi rõ là bỏ."
33. **Thư viện thiếu vài hành vi nhỏ.** Cách sửa: thêm vào P5: "Ô 'Đang đọc dở' bấm được: lọc Đang đọc và cuộn tới lưới. Hàng Đọc tiếp tối đa 3 bài, có thanh tiến độ đọc; thẻ trong lưới cũng có 'Đang đọc trang X/Y'. Tiêu đề mục 'Đang dịch' và 'Tài liệu' có số đếm. Tìm không phân biệt dấu (giữ `state/library.ts`)."
34. **Kéo thả và Mở PDF.** Cách sửa: sửa P4 YC9: "Thả PDF: mọi file vào hàng đợi (theo prototype) hoặc giữ cách hiện tại (một file khi rảnh thì mở): chọn một; file không phải PDF hiện toast 'Chỉ nhận file PDF.'; sau khi thêm hiện toast 'Đã thêm N file vào hàng đợi'." Thêm P5 YC11: "Mở PDF chưa dịch thì mở bài và mở luôn hộp Dịch" nếu theo prototype.
35. **Trình đọc: phản hồi khi nhảy tới và dấu đoạn đã sửa.** Cách sửa: thêm vào P6: "YC11: nhảy tới đoạn hay trang (từ tìm, ghi chú, mục lục, Cần kiểm tra, Các chỗ lượt soát) thì đoạn hoặc trang nhấp nháy 1,4 giây (`pdf-layer.css`, tắt khi giảm chuyển động). YC12: đoạn đã sửa chưa dựng lại có gạch đứt màu nhấn (giữ dấu `edited` của `overlay.setMarks`)."
36. **Thanh trang và vạch chia: chi tiết bàn phím.** Cách sửa: thêm vào P4 YC4: "Thanh trang không ẩn khi focus nằm trong nó; zoom giữ trang đang đọc; ô trang Esc trả về trang hiện tại." Thêm vào P4 YC6: "Enter trên vạch chia về 50%; `aria-valuetext` 'Bản gốc N%, bản dịch M%'."
37. **Thanh bên: trạng thái trống và đổi tab.** Cách sửa: thêm vào P7: "Mục lục trống có nút 'Mở tab Các trang'; mở bài chưa dịch mà tab đang là Thuật ngữ hay Ghi chú thì về Mục lục; Các trang có chú giải màu và chấm 'cần kiểm tra' cho trang có mục trong tab Bản dịch; Thuật ngữ kiểm trùng khi thêm và báo 'đã có trong bảng', lọc rỗng có câu báo, toast 'Đã thêm'; lỗi `glossary-user.csv` hỏng hiện trong tab."
38. **Thanh bôi chọn: các toast và lý do khóa Highlight.** Cách sửa: thêm vào P8 YC1: "Highlight xong hiện toast 'Đã highlight: <nhãn màu>.' có 'Thêm ghi chú'; nút Highlight khóa kèm lý do như `highlightBlocked` hiện có (Song ngữ một khung, ghi chú chưa nạp, `notes.json` hỏng)."
39. **"Xem thêm/Thu gọn" trong câu trả lời và nút "Danh sách" của ClickToolbar.** Cả hai biến mất không ghi. Cách sửa: ghi một dòng "bỏ" vào P7 YC8 (câu trả lời thật là markdown, không có khối 'Câu gốc tương ứng') và P8 YC2 (tab Ghi chú đã ở cột icon).
40. **Thời điểm đọc lần cuối.** "đọc lúc …" ở Đọc tiếp cần thời điểm đổi trang, `opened_at` chỉ đổi khi mở. Cách sửa: thêm vào P3 YC3: "Lưu `last_read_at` cùng `last_page` (gộp ghi qua `write-queue.ts`)."
