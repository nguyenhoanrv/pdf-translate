---
title: Nguồn tiếng Nhật, phase 2 đến 7
date: 2026-11-27
summary: Lõi và app nhận được tiếng Nhật; đường văn bản đạt, đường scan và kiểm GUI chưa đạt hết
---

# Nguồn tiếng Nhật, phase 2 đến 7

## What happened

Sau khi người dùng duyệt Gate (font C), làm phase 2 đến 6 và đo phase 7 bằng model thật (0,543 USD). Báo cáo: `plans/reports/kiem-261127-dich-nhat-sang-viet.md`.

- Lõi: `--source-lang auto|en|ja` giải một lần ở đầu lần dịch (kể cả scan), rebuild và append kế thừa ngôn ngữ của bản cũ; `cjk.py` là định nghĩa chữ CJK duy nhất; khóa cache mang ngôn ngữ.
- Proxy: chuẩn hóa dấu cách giữa chữ CJK và chèn thuật ngữ vắt dòng chỉ ở chữ gửi LLM; khóa bộ nhớ, `review.jsonl` và `paragraphs.json` vẫn theo chữ BabelDOC gửi. Ngưỡng độ dài lượt soát so với bản nháp.
- OCR RapidOCR giữ chữ Nhật và gom khung ký tự thành từ; trang 目次 nhận được và vẽ lại; font JP Regular và Bold (+11,5 MB).
- App: hộp thoại ngôn ngữ, nhãn JA, ước tính theo ngôn ngữ, Rust truyền `--source-lang` chỉ ở dịch thường, pdf.js có CMap.
- Lỗi chỉ lộ ra khi chạy thật: mục tham khảo kiểu IEICE bị dịch (thiếu tín hiệu nhận diện); mục lục tiếng Nhật không vẽ lại được vì Noto thiếu chữ số toàn chiều rộng và vì số trang nằm ngoài lề đối xứng.
- Chưa đạt: đường OCR + BabelDOC vẽ chữ Việt chồng lên chữ gốc (có từ trước, tái hiện ở HEAD); đường trang ảnh còn khối chồng nhau; chưa chạy GUI; chưa đẩy CI.

## Decision

Giữ phạm vi: một đường dịch có tham số ngôn ngữ. Không sửa lỗi dựng lại scan ở đây vì có từ trước và cần điều tra riêng. Bảng ngành `ai-vi.ja.csv` chờ người dùng duyệt.

## Next steps

Người dùng duyệt bảng ngành; đồng ý đẩy CI cho macOS và Windows; chạy app thật và chụp ảnh; điều tra riêng lỗi chồng chữ của đường scan.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
