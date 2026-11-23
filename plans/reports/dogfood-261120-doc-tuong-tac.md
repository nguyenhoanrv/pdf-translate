# Phase 6: đọc thử một bài thật (chưa làm được, cần người dùng)

Ngày 2026-11-22.

## Kết luận

Bước này cần người dùng tự đọc một tài liệu thật bằng `/Applications/PDF Translate.app`, nên **chưa thực hiện**. Người dùng đã bảo "chỗ nào cần thì skip", và khi tôi xin quyền điều khiển cửa sổ app để tự thử, hộp thoại bị từ chối (`user_denied`). Phase 7, 8, 9 vẫn được làm đầy đủ theo plan; không có thay đổi phạm vi nào được suy ra từ bước này.

## Đã kiểm thay cho lần đọc thử (không phải GUI thật của `.app`)

- App đã build bản release và cài vào `/Applications/PDF Translate.app` bằng `app/scripts/install-local.sh` (build 65 giây).
- PDF.js chạy đúng dưới CSP của `tauri.conf.json`: một trang kiểm riêng nạp `pdfjs-dist` cùng worker, dựng canvas và text layer cho `bert.pdf`, bản mono BERT (font Noto nhúng) và slide chỉ có ảnh, kèm đúng header CSP của app (chỉ thay `connect-src` để nạp byte qua `fetch`, vì app thật đưa byte qua IPC). Cả ba PDF hiện chữ (33 332, 29 081 và 14 765 điểm tối, 160 và 142 span chữ ở hai PDF có lớp chữ), không có sự kiện `securitypolicyviolation` nào.
- Giao diện đã được chụp ảnh bằng Chrome headless với shim Tauri (sáng chéo, thanh công cụ, Explain, ghi chú, chat, sửa đoạn, thanh thay đổi, thư viện và hàng đợi); chi tiết ở các báo cáo `phase03-05-07-ui-…` và `phase08-09-app-…`. Việc đó tìm ra và sửa 7 lỗi.
- Các đường Rust và lõi (dịch, hủy, dựng lại, hàng đợi, assist, xuất annotation) được kiểm bằng test tích hợp với lõi thật qua máy chủ LLM giả.

## Chưa kiểm, cần người dùng khi rảnh

- Dịch một bài thật bằng model thật rồi đọc: độ chính xác sáng chéo trên 40 đoạn (tiêu chí 1), thời gian tới chữ đầu của Explain (tiêu chí 2). Hai phép đo này cần key thật; việc đọc file `.env` của repo bị chặn chờ người dùng duyệt nên tôi không đo.
- Hộp thoại lưu của macOS, mở bằng Preview, kéo thả nhiều file, Dựng lại từ giao diện với lõi thật.
- Cảm nhận dùng thật: tính năng nào dùng nhiều hay ít, điều muốn đổi ở phase 7 đến 9.

## Cách tự thử nhanh

1. Mở app, vào Cài đặt (`Cmd+,`), chọn file env có key, nhập model.
2. Mở PDF, dịch, rồi bôi đen một câu để thử Highlight, Hỏi, Explain.
3. Sửa một đoạn (bấm vào đoạn bên dịch, chọn Sửa), bấm Dựng lại và xem chi phí 0 USD trong thông tin lần chạy.

## Cập nhật 2026-11-23: người dùng đã dùng app thật

Người dùng báo "anh dùng được rồi". Dữ liệu của app (`recents.json`, thư mục kết quả) cho thấy ngày 2026-11-22 người dùng đã:

- dịch `Opus-5.5-Effort-Levels.pdf` (3 trang, cả 3 trang chỉ có ảnh, đi qua Apple Vision) bằng model thật `openrouter/deepseek/deepseek-chat`; lượt đầu tốn khoảng 0,003 USD cho glossary;
- bấm Dựng lại: 7 giây, `llm_items` 0, `cost_usd` 0, 80 đoạn trả từ bộ nhớ dịch;
- tạo 2 highlight và ghi chú (`notes.json`); không có lịch sử chat.

Vậy tiêu chí 6 (mở `.app`, dịch, đọc không cần terminal) đã có bằng chứng dùng thật. Vẫn chưa có lần đọc một bài báo khoa học có lớp chữ bằng model thật, nên tiêu chí 1 (sáng chéo trên bài thật) và tiêu chí 2 (thời gian tới chữ đầu của Explain) vẫn chưa đo trên dữ liệu thật.

## Câu hỏi chưa giải

1. Người dùng đã thử Explain và chat chưa, chữ đầu hiện có nhanh không?
2. Có chỗ nào khó dùng hay sai cần sửa không?
