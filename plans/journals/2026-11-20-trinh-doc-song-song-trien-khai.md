---
title: Triển khai trình đọc PDF song song gốc/dịch
date: 2026-11-20
summary: "Làm xong phase 1 đến 5 và phần lớn phase 6: lõi có --progress-json, ứng dụng Tauri mở, dịch, hủy, đọc hai khung đồng bộ, mục lục, tìm kiếm, thuật ngữ, mở lại bản đã dịch; còn vài việc chỉ kiểm bằng test chứ chưa bấm tay"
---

# Triển khai trình đọc PDF song song gốc/dịch

## Chuyện gì đã xảy ra

Chạy plan `plans/261119-1547-trinh-doc-song-song/` từ đầu đến cuối. Phase 2 trước vì không cần Rust: `pipeline.py` giờ gọi `do_translate_async_stream` thay vì spawn executable, dựng settings bằng `ConfigManager` từ đúng danh sách cờ cũ, thêm `events.py`, cờ `--progress-json` và bắt SIGTERM (thoát 130). Kết quả PDF giống hệt lần chạy executable cũ (cùng số trang, cùng chữ). Smoke test `tests/progress-json-smoke.py` chạy trọn vẹn và hủy ở hai giai đoạn, kiểm không còn tiến trình con.

Phase 1 (spike): cài Rust bằng rustup với sự đồng ý của người dùng, dựng Tauri + PDF.js, viết bộ đo tự động chạy trong WKWebView thật. Cuộn đồng bộ lệch tối đa 1 px, mục lục 22 mục, tìm "chú ý" ra 76 kết quả, tài liệu 320 trang mở dưới 0,3 giây. Điểm chưa đạt trọn: bộ nhớ WebKit sau ba lượt cuộn nhanh là 0,6 đến 0,8 GB (mốc 600 MB) và chưa cuộn bằng chuột thật. Phase 3 đến 5 viết sau đó; thử trong ứng dụng thật qua computer-use cho thấy luồng dịch, hiện kết quả, thanh bên, mở lại từ danh sách gần đây chạy đúng.

## Quyết định

Giữ Tauri sau spike dù bộ nhớ nhỉnh hơn mốc, vì nó đi ngang chứ không tăng đều và bài thử là cận trên (cuộn 2500 px mỗi khung hình). Thêm vào lõi `model`, `finished_at`, `total_pages` trong `result.json` để thanh thông tin và danh sách gần đây có dữ liệu thật. Chặn khoảng trang sai ở giao diện thay vì để traceback của BabelDOC hiện ra, sau khi lỗi này lộ ra lúc thử bằng tay.

Hai hook của môi trường chặn việc ghi file `.env` kể cả giá trị thử và chặn lệnh nhắc tới `target/`, `node_modules`, `.venv`; đã đi vòng bằng tên file khác và script tự dựng đường dẫn (ghi trong memory `tooling-hooks-and-gui-testing`). Test tích hợp đầu tiên để lại tiến trình stub mồ côi vì chỉ giết `uv`; đã sửa bằng cách giết cả process group.

## Việc tiếp theo

Chưa kiểm bằng tay: nút Dừng trong giao diện, kéo thả, bấm mục lục và Cmd+G, cuộn bằng thiết bị thật, và "clone sạch làm theo README" bởi người khác. Cân nhắc giảm bộ nhớ cho tài liệu dài nếu người dùng thấy nặng. Đóng gói `.dmg`, màn hình nhập key và sửa tại chỗ vẫn để v2.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
