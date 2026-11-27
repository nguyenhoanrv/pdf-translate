---
title: Spike BabelDOC với nguồn tiếng Nhật
date: 2026-11-27
summary: Phase 1 chạy xong; bố cục tốt, ba phát hiện đổi phase 3; Gate chờ người dùng duyệt
---

# Spike BabelDOC với nguồn tiếng Nhật

## What happened

Chạy pipeline thật với `--lang-in ja --min-text-length 1` trên `jxiv-932.pdf` và `jxiv-936.pdf` (mười lần chạy, 0,516 USD, nhiều hơn ước tính dưới 0,1 USD vì chạy thêm biến thể chuẩn hóa, chèn glossary và font). Mã nằm ở `spike/tieng-nhat/`; báo cáo `plans/reports/spike-261127-babeldoc-tieng-nhat.md`.

Phát hiện:
- Bố cục dựng lại tốt ở cả hai mẫu; không tràn trang, chữ co trung bình 4%.
- Lượt 0 hiện tại cho bảng thuật ngữ không có thuật ngữ Nhật nào, nên BabelDOC không khớp được thuật ngữ trong văn bản Nhật.
- Ngưỡng tỉ lệ độ dài 0,5–1,7 của lượt soát chặn 14 trên 36 lần sửa; tỉ lệ bản dịch/nguồn thực tế là 1,8–2,4.
- Dấu cách lạc giữa chữ CJK có ở 31/42 và 57/172 đoạn; chuẩn hóa trong proxy xóa sạch (0 đoạn còn lại gửi LLM).
- `GoNotoKurrent` đã có kana và kanji cả chữ thường lẫn đậm nhưng dáng Trung Quốc; JP font chỉ đổi dáng chữ.
- pdf.js không có `cMapUrl` đọc 0 chữ Nhật ở 3 trong 4 PDF mẫu.
- Cache BabelDOC khiến lần chạy lặp lại tốn 0 và không qua proxy; đo biến thể phải dùng `--ignore-cache`.

## Decision

Chưa quyết phần nào. Chờ người dùng duyệt bố cục, chọn font (A giữ nguyên, B thêm JP-Regular, C thêm cả Bold; đề xuất C) và phép đo "chữ Nhật còn sót" (loại chữ trong 「」).

## Next steps

Sau khi người dùng duyệt: phase 2 (ngôn ngữ nguồn trong lõi). Phase 3 cần đổi lượt 0 để nguồn là chữ Nhật, ngưỡng lượt soát so với bản nháp, chuẩn hóa dấu cách và chèn glossary trong proxy theo định dạng request đã ghi trong báo cáo.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
