---
phase: 5
title: "Chọn chương và ước tính"
status: completed
priority: P1
effort: "2d"
dependencies: [4]
---

# Phase 5: Chọn chương và ước tính

## Goal

Hộp Dịch cho chọn một hay nhiều chương hoặc mục từ mục lục (hoặc gõ dải trang khi sách không có mục lục), luôn hiện ước tính số trang, USD và thời gian, và bấm Dịch là chạy.

## Files to Create / Modify

- Create: `app/src/pdf/chapters.ts` (từ cây mục lục ra danh sách chương có dải trang)
- Create: `app/src/translate/estimate.ts` (ước tính USD và thời gian)
- Modify: `app/src/ui/TranslateOptions.tsx` (danh sách chương có ô chọn, ô dải trang, dòng ước tính)
- Modify: `app/src/App.tsx`, `app/src/state/controller.ts` (mở hộp Dịch với chương chọn sẵn; gọi `appendPages`)
- Modify: `app/src/App.css`
- Create tests: `app/src/pdf/chapters.test.ts`, `app/src/translate/estimate.test.ts`, `app/src/ui/translate-options.test.tsx`; fixture mục lục `app/src/pdf/fixtures/optimization-toc.json`

## Tasks & Steps

1. <!-- Red team: mục lục của bản gốc, ranh giới giữa trang, phần đầu sách -->**Chương từ mục lục:**
   - luôn đọc mục lục của **bản gốc** (khung trái), không đọc của bản dịch;
   - mục có `page` trong `[1, numPages]` phủ từ trang của nó tới `max(start, nextStart - 1)`, với `nextStart` là trang của mục kế tiếp cùng cấp hoặc cấp cao hơn; nếu mục kế tiếp bắt đầu giữa trang (cùng trang với mục này hoặc với trang cuối của mục này) thì trang đó thuộc cả hai mục;
   - mục cuối phủ tới hết sách; các trang trước mục đầu tiên là một chương giả "Phần đầu sách";
   - hiện cấp 1, mở ra được cấp 2; bỏ mục không có trang hay có trang ngoài khoảng;
   - mỗi dòng có trạng thái đã dịch, dịch một phần hay chưa dịch (theo `page-set` và `result.pages`).
2. **Hộp Dịch:**
   - có mục lục: hiện danh sách chương; chọn nhiều chương thì hợp các dải; chương đã dịch hết thì không chọn được;
   - luôn có ô dải trang để gõ tay; dải gõ tay và chương đã chọn được hợp lại; không có mục lục thì chỉ có ô này;
   - nút chính là "Dịch N trang" (dịch thêm) hoặc "Dịch" (lần đầu), bị khóa khi N bằng 0; "Dịch lại cả bản" theo phase 4 bước 4.
3. <!-- Red team: một bộ đếm chữ, phần cố định, giá không rõ -->**Ước tính** (`estimate.ts`, hàm thuần):
   - đếm chữ bằng **một bộ đếm duy nhất**: pdf.js `getTextContent` trên bản gốc ở khung trái, có cache theo trang, dùng cho cả trang được chọn lẫn trang của các phần đã dịch (đếm lại trong app, không lấy số đếm của lõi);
   - USD = `glossary_usd` trung bình mỗi phần + chữ × (`translate_usd` / chữ của các phần trước cùng model);
   - thời gian = `setup_s` trung bình + chữ × (`translate_s` / chữ);
   - chưa có phần nào cùng model thì dùng hệ số mặc định đo từ lần BERT (0,2734 USD, 5,1 phút), với số chữ của BERT đếm bằng cùng bộ đếm pdf.js; hệ số ghi trong code kèm nguồn;
   - phần có USD `null` thì bỏ khỏi phép tính USD; không còn phần nào có giá thì hiện "chưa biết giá";
   - trang ảnh (không có lớp chữ) tính theo số trang với hệ số riêng, và dòng ước tính ghi "ước lượng thô";
   - hiện dạng "34 trang · khoảng 0,45 USD · khoảng 6 phút"; đang đọc chữ thì hiện "đang ước tính…".
4. Bấm Dịch thì gọi `appendPages(spec)` (phase 4) và đóng hộp, không hỏi thêm.
5. Cache chữ theo trang và danh sách chương thuộc về tài liệu đang mở: đổi tài liệu, hay nạp lại sau dịch thêm hoặc dựng lại, thì tính lại.

## Verification

- `npm test` qua, có test cho:
  - `chapters.ts` trên fixture mục lục của `optimization.pdf` (rút từ `get_toc()` của bản gốc): chương 1 phủ đúng dải; "Minima" và "Optimality Conditions" cùng trang 30 đều có trang 30; "Phần đầu sách" là trang 1–14; mục cuối phủ tới trang 634; mục lỗi hay ngoài khoảng bị bỏ;
  - `estimate.ts`: dùng hệ số của `segments` khi có; mặc định khi không; bỏ phần có giá `null`; hiện "chưa biết giá" khi không phần nào có giá; có trang ảnh thì đánh dấu thô;
  - hộp Dịch: chọn hai chương cho đúng spec hợp; chương đã dịch bị khóa; ô gõ tay hợp với chương; nút gọi `appendPages` với spec đúng; N bằng 0 thì khóa.
- `npx tsc --noEmit` sạch.
