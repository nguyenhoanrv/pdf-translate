---
title: "Cải tổ repo thành monorepo Turborepo: xong và đã merge vào main"
date: 2026-11-29
summary: "10 phase (cộng 4b) chạy tự động trong khoảng 24 giờ, merge 08d549e, bộ test từ 50 phút xuống khoảng 10 phút"
---

# Cải tổ repo thành monorepo Turborepo: xong và đã merge vào main

## What happened

Plan `plans/261128-0333-cai-to-monorepo-turborepo` chạy hết bằng `/ak-cook --auto`, mỗi phase giao cho agent riêng, từ tag `pre-restructure` (70477b9) tới merge `08d549e` vào `main` (thêm `3fd4762` ghi nghiệm thu). Kết quả: bố cục `apps/ packages/ tools/ docs/`, npm workspaces + Turborepo, gói `packages/contracts` (13 schema cho 12 hợp đồng, mã sinh cho Python/Rust/TS), `pipeline.py` tách thành gói `pipeline/` với `RunContext` và `RunResult`, ruff + pyright 0 lỗi, comment và docs bằng tiếng Anh, CI Linux chạy mọi push.

Số đo chính:
- Bộ test Python: 49 phút 58 giây tuần tự xuống khoảng 10 phút 35 giây (6 shard song song); job CI dài nhất 20 phút 52 giây xuống 10 phút 19 giây.
- Golden khớp từng byte ở mọi phase (17 ca trên macOS, 11 ca trên Linux); 1977 lượt kiểm ở bộ shard.
- Chạy thật BERT trang 1-2 với model rẻ: bản mới và bản `pre-restructure` cùng 32 khóa `result.json` theo cùng thứ tự, cùng 23 đoạn, tổng khoảng 0,03 USD.
- `build.yml` ra `.dmg` 344 MB và bộ cài NSIS 264 MB.

## Decisions and what surprised us

- Phase 4b (tăng tốc test) do người dùng đòi giữa chừng: "không lần nào test cũng mất 1 tiếng, cùng lắm 15 phút". Phân tích đo thật cho thấy không có "mã test chậm": thời gian = số lần gọi CLI nặng (105 lần, mỗi lần khoảng 28 giây) và chạy tuần tự trên một nhân. Chia shard theo node id thắng pytest-xdist (626 giây so với 874 giây); CoreML tắc khi song song nên test dùng CPU provider trên macOS, còn golden darwin vẫn chạy CoreML.
- Mã sinh chỉ mô tả hình dạng. Một số struct Rust và dict Python giữ viết tay có chủ đích vì kiểu sinh ra sẽ làm bên đọc chặt hơn hoặc đổi `null` thành vắng khóa trên IPC; mỗi chỗ có test khóa.
- typify luôn sắp field theo alphabet nên không ghi file bằng kiểu sinh ra (đổi thứ tự khóa là đổi file). Quy tắc áp dụng cho cả ba ngôn ngữ: không đổi một byte của file nào.
- Công cụ `check-comment-only-diff.py` (AST cho Python, esbuild cho TS, so dòng comment cho Rust/YAML/TOML/CSS) cho phép dịch 9.000+ dòng comment qua 7 agent song song mà vẫn chứng minh không đổi mã.

## Lessons

- Golden so cả thứ tự khóa nên bắt được nhiễu thật: `imagepage-cache.json` ghi theo thứ tự trang dịch xong (thread pool). Sửa ở golden (so không theo thứ tự đúng ở đường `$.entries`), không đổi mã sản phẩm. Lần sửa đầu sót nhánh "khác định dạng" và chỉ lộ khi chạy đầy đủ.
- `build.yml` Windows hỏng một lần ở lần chạy tay đầu vì checkout CRLF làm hỏng test khóa byte của corpus; sửa bằng `.gitattributes`. CI Linux không thể thấy lớp lỗi này. Tái hiện ở máy bằng `git clone -c core.autocrlf=true --no-checkout` rồi checkout (nếu clone rồi mới `checkout HEAD~1` thì file không đổi sẽ không bị chuyển CRLF).
- Agent song song trên cùng cây làm việc chỉ an toàn khi file không chồng nhau; chồng phạm vi (tools/build-core/checks) do mình giao trùng. Với phase 7 phải dùng worktree riêng.
- Máy ngủ giữa chừng làm bộ shard "đóng băng" cả tiếng; đồng hồ tường chạy mà CPU không.
- Hook bảo vệ `.env` chặn lệnh có nhắc `.env`; mỗi lần duyệt chỉ dùng được một lần, kể cả khi lệnh lỗi trước khi chạy (lệnh sai lệnh con, `noclobber`). Viết đường dẫn tuyệt đối đầy đủ, không dùng biến shell, và dọn file log trước.

## Open items (chưa sửa, không thuộc phạm vi cải tổ)

- SIGTERM đúng lúc pdf2zh_next đang khởi động bị ghi là lỗi thay vì huỷ; `events.cancel_deferred` chỉ chặn SIGTERM ở luồng gọi.
- Điều kiện skip của `test_image_page_in_new_part` (`"Vision" in stderr`) che mọi lỗi Vision.
- Chưa kiểm GUI của app đã đóng gói (dịch qua stub, highlight còn sau khi mở lại, PDF tiếng Nhật): phiên không có công cụ điều khiển giao diện.
- Docs: backend đồng bộ ghi "nhắm tới Cloudflare" chỉ dựa trên một dòng trong plan cũ; `tocpage` nói scan bỏ qua trang mục lục nhưng README cũ nói có vẽ lại: một trong hai đã cũ.
- Quyết định chờ người dùng: bỏ ngoại lệ viết tay của `RunRecord`/`ReviewEntry`/`RecentEntry` hay giữ (bỏ thì Rust đọc chặt hơn).

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
