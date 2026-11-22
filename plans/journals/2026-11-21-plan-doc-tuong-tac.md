---
title: Plan đọc tương tác trong trình đọc song song
date: 2026-11-21
summary: Người dùng muốn thêm cả 8 tính năng đọc tương tác; lập plan 9 phase quanh một bản đồ đoạn chung, rà soát phản biện 4 góc nhìn tìm ra lỗ hổng key và thiết kế dựng lại
---

# Plan đọc tương tác trong trình đọc song song

## What happened
Ba plan trước đã đóng. Người dùng thấy trình đọc "vẫn chưa đủ" và chọn làm cả 8 tính năng:

- làm sáng chéo theo đoạn;
- thanh công cụ khi bôi đen;
- thẻ Explain theo ảnh mẫu, chỉ có Stop và nút đóng; sau khi trả lời có Lưu ghi chú, Hỏi tiếp, Sao chép;
- chat ở sidebar;
- highlight và ghi chú;
- sửa bản dịch rồi dựng lại;
- Cài đặt với Keychain và bản .app chỉ cho máy này;
- thư viện.

Plan `plans/261120-1648-doc-tuong-tac/` có 9 phase, khoảng 22 ngày. Phase 1 là spike, làm cổng cho cả plan.

Bốn agent rà soát phản biện tìm ra 39 điểm, gộp còn 15, và người dùng nhận cả 15. Những điểm nặng nhất:

- Lõi tự nạp `.env` ở thư mục làm việc. Một file `.env` cạnh PDF có thể đặt `OPENROUTER_API_BASE` và kéo key Keychain sang máy chủ khác.
- Trang mục lục gọi LLM thẳng (`tocpage/translate.py:63`) nên không đi qua proxy.
- Bật debug của BabelDOC đổi tên file kết quả thành `*.debug.vi.*.pdf` và ghi IL vào `~/.cache/babeldoc/working/<tên file>`.
- Chưa có khóa nối giữa đoạn trong IL và chữ nguồn mà proxy nhận (chữ đó có `{vN}`).
- Thuật ngữ người dùng sửa bị lượt 0 ghi đè khi chạy lại.
- Một ô job duy nhất, gắn với tài liệu đang mở, làm hỏng hàng đợi.

## Decision
- Bản đồ đoạn (`paragraphs.json`, có `source_key`) là nền chung cho mọi tính năng.
- Trợ lý là một tiến trình lõi thường trực, `assist --stdio`, bất đồng bộ, model đi kèm từng request. Lý do: nạp LiteLLM mất 2 giây.
- Dựng lại gồm `--rebuild`, `--ignore-cache` cho BabelDOC, và proxy trả lời từ bộ nhớ dịch. Chỗ sửa nằm trong `overrides.json` và `glossary-user.csv`, áp ở mọi lần chạy.
- Webview là phía không tin cậy:
  - key chỉ nằm trong Rust;
  - môi trường của lõi được dọn sạch và luôn truyền `--env-file`;
  - mọi việc ghi file qua `sidecar_files.rs`;
  - bật CSP chặt;
  - câu trả lời LLM hiển thị dạng chữ thường hoặc markdown an toàn.
- Quyết định khi kiểm duyệt: thư viện chỉ gồm tài liệu trong app; một model cho cả dịch và soát; lần "Dựng lại" chen lên đầu hàng đợi.

## Next steps
Chạy `/ak-cook` từ phase 1. Phase 2 và phase 4 có thể làm song song với phase 1.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
