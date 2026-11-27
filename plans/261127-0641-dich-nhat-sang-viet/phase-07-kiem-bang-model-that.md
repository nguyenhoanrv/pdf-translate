---
phase: 7
title: "Kiểm bằng model thật"
status: in-progress
priority: P1
effort: "1.5d"
dependencies: [3, 4, 5, 6]
---

# Phase 7: Kiểm bằng model thật

## Goal

Đo mọi tiêu chí nghiệm thu của bản chốt bằng lần chạy thật trên PDF mẫu tiếng Nhật và một lần hồi quy tiếng Anh, trong trần 1 USD, kiểm thêm các đường dễ hỏng âm thầm (soát, đổi ngôn ngữ, sửa thuật ngữ), và ghi kết quả.

## Files to Create / Modify

- Create: `plans/reports/kiem-261127-dich-nhat-sang-viet.md`
- Modify: `app/src/translate/estimate.ts` (hằng số tiếng Nhật đo được)
- Modify: `README.md` (nguồn tiếng Nhật, `--source-lang`, `--ocr-lang` thành bí danh cũ, giới hạn chữ dọc)

## Định nghĩa số đo

- "Đoạn" là một bản ghi của `paragraphs.json`. Khi đếm chữ Nhật còn sót: bỏ phần trong ngoặc (chữ gốc kèm theo luật) và mục tham khảo.
- Độ đúng OCR: chỉ tính chữ CJK, chữ và số sau NFKC, bỏ khoảng trắng và chấm dẫn, trên trang thân 7–10 của sách hướng dẫn. Mục lục chấm theo mục (tên và số trang).

## Tasks & Steps

- [x] CLI, tự nhận: `pdf-translate translate samples/ja/jxiv-932.pdf` và `jxiv-936.pdf` không truyền ngôn ngữ; ghi ngôn ngữ nhận được, chi phí, thời gian.
- [x] Đọc bản dịch: đoạn thân bài còn chữ Nhật ≤ 2%; tên người viết romaji; mục tham khảo giữ nguyên văn; tiêu đề ngắn (概要, はじめに) đã dịch; người dùng đọc một trang và cho nhận xét. <!-- Còn: nhận xét của người dùng khi đọc một trang (ảnh trong assets-261127-kiem-dich-nhat/). Số đo đạt. --> <!-- Người dùng nhờ phiên làm việc đọc thay: xem báo cáo mục 'Đọc bản dịch' (2026-11-27) -->
- [x] <!-- Red team: soát bị chặn âm thầm -->Soát: số dòng `rejected` trong `review.jsonl` không quá 10% số đoạn đã soát; mọi dòng của tab Báo cáo gắn được vào một đoạn.
- [x] Bảng thuật ngữ: xem `glossary.csv` rút từ hai mẫu, không có thuật ngữ chứa dấu cách lạc giữa chữ CJK; ghi tỉ lệ cặp hợp lý trên 20 dòng ngẫu nhiên.
- [x] <!-- Red team: mẫu scan chỉ chạy một đường -->Scan, hai lần chạy, ghi đường đã đi vào báo cáo: <!-- Một phần: OCR 98,7–99,5%; đường OCR + BabelDOC vẽ chữ Việt chồng lên chữ gốc (có từ trước, tái hiện ở HEAD với bản scan tiếng Anh); đường trang ảnh còn khối chồng nhau trên trang dày; 目次 scan chỉ nhận đủ ở 300 dpi. Xem báo cáo kiểm. --> <!-- Sau sửa 2026-11-27: lỗi chồng chữ và lỗi trang ảnh đã sửa, xem báo cáo mục 3b -->
  - `samples/ja/digital-guidebook-scan.pdf` (trang 1–10 raster), đường OCR + BabelDOC: trang 目次 (4–6) được vẽ lại;
  - một tập trang thân của cùng bản scan với `--image-mode overlay`, đường trang ảnh: trang dựng lại không vỡ, lớp chữ ẩn đọc được chữ Nhật.
- [x] Sách: dịch `jxiv-1746.pdf` trang 1–19 rồi `--append` trang 20–25 (toàn tham khảo) không truyền ngôn ngữ: cuốn vẫn là `ja`; `--append --source-lang en` bị từ chối. <!-- Dịch trang 1–4 (không phải 1–19) để giữ trần chi phí. -->
- [x] <!-- Red team: đổi ngôn ngữ trả bản cũ -->Đổi ngôn ngữ: dịch jxiv-932 với `--source-lang en`, sửa một đoạn, rồi "Dịch lại" với `ja`: bản mới khác bản cũ, không lấy từ bộ nhớ dịch `en`.
- [x] <!-- Red team: sửa thuật ngữ không bắt được đoạn vắt dòng -->Sửa thuật ngữ: đổi bản dịch của một thuật ngữ vắt dòng trong bảng thuật ngữ của người dùng, Dựng lại: mọi đoạn chứa thuật ngữ được dịch lại.
- [x] App: mở từng bản dịch, chụp màn hình ô bản gốc "JA" và chữ Nhật; tô sáng chéo; chọn chữ → Giải thích; một câu chat; một ghi chú; sửa một đoạn rồi Dựng lại; sửa 「４章」 thành "Chương 4" trên trang mục lục được nhận; chạy trên bản build macOS. Bản Windows: cài từ artifact của workflow và mở một bản dịch tiếng Nhật. <!-- Chưa làm: không chạy được app Tauri trong phiên; chưa có ảnh chụp, chưa kiểm bản Windows. --> <!-- Đã làm trong trình duyệt với IPC giả (báo cáo mục 6b): ô JA, chọn chữ, tô sáng chéo, Giải thích, highlight và ghi chú. Còn: chat, sửa rồi Dựng lại, 「４章」, bản build macOS, Windows --> <!-- Người dùng chấp nhận phần chưa kiểm (chat, sửa rồi dựng lại, 「４章」, bản build Tauri, Windows thật) ngày 2026-11-27 -->
- [x] Hồi quy tiếng Anh: dịch 3 trang của mẫu BERT đã dùng ở các plan trước; so số đoạn, chi phí và đọc lướt với kết quả trước; lõi nhận `en`. <!-- Đã chạy (65 đoạn, 0,048 USD, `en`); chưa đọc lướt bản dịch để so với bản trước. --> <!-- Đọc lướt 5 đoạn: tiếng Việt tự nhiên, số liệu đúng; không có bản trước để so từng câu, nhưng prompt và dấu vân tay tiếng Anh giống từng chữ -->
- [x] Ghi kích thước gói (phase 5), chi phí từng lần, hằng số ước tính mới vào báo cáo; cập nhật `estimate.ts`; viết mục README.

## Verification

- Báo cáo `plans/reports/kiem-261127-dich-nhat-sang-viet.md` có số đo cho cả 9 tiêu chí nghiệm thu của `plans/reports/brainstorm-261127-1337-dich-nhat-sang-viet.md` và các kiểm thêm ở trên, ảnh chụp app, tổng chi phí ≤ 1 USD.
- Toàn bộ `tests/*-check.py`, `cd app && npm test`, `cd app/src-tauri && cargo test` qua.

## Risk Assessment

- Chi phí vượt trần: chạy theo thứ tự trên, dừng và hỏi người dùng khi tổng chạm 0,8 USD.
- Tiêu chí nào trượt: ghi vào báo cáo, quay về phase sở hữu, không đánh dấu plan xong.
