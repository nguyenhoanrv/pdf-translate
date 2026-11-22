---
title: Thực hiện plan đọc tương tác
date: 2026-11-22
summary: Chín phase làm xong bằng lõi tự làm và bốn agent cho phần app; review mã tìm ra năm lỗi High ở lõi mà test ban đầu không bắt được; hai phép đo cần model thật và việc kiểm cửa sổ .app thật chưa làm được
---

# Thực hiện plan đọc tương tác

## What happened
Người dùng chạy `/ak-cook` với `--auto` và dặn ba lần: làm đến hết plan, đừng dừng hỏi, cover hết edge case và tự test. Phần lõi Python (bản đồ đoạn, bộ nhớ dịch, dựng lại, trợ lý `assist`, `annotate`, che key) do tôi làm trực tiếp; phần app (Rust và TS) giao cho bốn agent chạy theo thứ tự hoặc song song theo quyền sở hữu file. Hai agent bị ngắt giữa chừng bởi lỗi mạng và được chạy lại từ đầu.

Spike phase 1 đổi thiết kế: BabelDOC chỉ ghi IL ở chế độ debug, mà debug làm PDF kết quả bị vẽ khung gỡ lỗi, nên bản đồ đoạn phải đến từ một lượt chạy phụ riêng, lấy mọi câu trả lời từ bộ nhớ dịch của proxy.

## Decisions
- Khóa nối đoạn với chữ proxy nhận là hash của `input`; `translate_tracking.json` cho cả `input`, `output` và chữ gốc nên nối được 413 trên 413 đoạn của BERT.
- Bộ nhớ dịch ghi vào file tạm rồi đổi tên khi thành công; có chỗ sửa thì cache BabelDOC bị bỏ qua và bộ nhớ cùng model thay vào chỗ của nó.
- Dựng lại chạy trong thư mục tạm và lỗi từ nhà cung cấp làm nó thất bại, vì BabelDOC nuốt lỗi từng request và để nguyên chữ Anh.

## Reflections
- Test viết cùng lúc với mã bắt được nhiều lỗi (mất placeholder, cổng stub bị giữ, race pdf), nhưng năm lỗi High vẫn lọt: số trang sai khi `--pages` không bắt đầu từ trang 1, race ghi bộ nhớ, đoạn rỗng khi LLM bỏ sót id, cache che chỗ sửa, bộ nhớ cũ bị ghi đè khi dịch dở. Cả năm do một reviewer độc lập tìm ra bằng chạy thật; mọi bộ test sau đó đều có ca cho chúng. Bài học: test tích hợp cần cả ca `--pages` không bắt đầu từ 1 và ca nhiều luồng.
- Đọc `.env` của repo bị chặn chờ người dùng duyệt, và quyền điều khiển cửa sổ app bị từ chối, nên không đo được độ trễ Explain với model thật và không kiểm được giao diện trong cửa sổ thật. Phase 6 bỏ qua theo lời người dùng.

## Next
Người dùng tự đọc thử một tài liệu thật bằng `/Applications/PDF Translate.app`, đo hai tiêu chí cần model thật, rồi quyết định hai câu hỏi mở trong `plans/reports/eval-261122-doc-tuong-tac.md`.
