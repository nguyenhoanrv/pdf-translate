---
title: Plan dịch Nhật sang Việt
date: 2026-11-27
summary: Lập plan 7 phase thêm nguồn tiếng Nhật; spike BabelDOC là cổng
---

# Plan dịch Nhật sang Việt

## What happened

Lập plan `plans/261127-0641-dich-nhat-sang-viet/` từ bản chốt `plans/reports/brainstorm-261127-1337-dich-nhat-sang-viet.md`. Ba agent nghiên cứu và rà mã (báo cáo trong `research/` của plan).

Phát hiện chính:
- BabelDOC 0.7.1 gần như bỏ qua `--lang-in`; chèn dấu cách ở mỗi chỗ xuống dòng kể cả giữa chữ CJK (lõi Rust, `layout_helper.rs:661-720`), nên thuật ngữ vắt dòng không vào prompt; bỏ qua đoạn dưới 5 ký tự.
- PP-OCRv6 small đọc được tiếng Nhật nhưng repo tự lọc (`rapid_engine.py:109,120`) và cứng `eng` (`ocr.py:62`); RapidOCR trả mỗi ký tự một khung trên dòng có kanji.
- pdf.js 6.5 chưa có `cMapUrl`; CSP `connect-src` thiếu `'self'`.
- Chưa có mã backend đồng bộ trong repo, nên plan không có phần đồng bộ.

## Decision

Một đường dịch có tham số `source_lang`; chuẩn hóa dấu cách CJK và bổ sung glossary trong proxy soát. Người dùng chốt: bảng ngành Nhật do LLM dựng rồi duyệt mẫu, thuật ngữ kèm gốc tiếng Anh, tham khảo giữ nguyên văn, làm tuần tự.

## Next steps

Phase 1 (spike trên `samples/ja/jxiv-932.pdf`, `jxiv-936.pdf`) để người dùng duyệt bố cục và chọn font trước khi làm tiếp.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
