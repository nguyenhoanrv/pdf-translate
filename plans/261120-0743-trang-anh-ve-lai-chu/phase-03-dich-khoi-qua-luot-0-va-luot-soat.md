---
phase: 3
title: "Dịch khối qua lượt 0 và lượt soát"
status: completed
priority: P1
effort: "1d"
dependencies: [2]
---

# Phase 3: Dịch khối qua lượt 0 và lượt soát

## Goal

Dịch mọi khối bằng đúng lớp tiếng Việt hiện có (bảng thuật ngữ, prompt hệ thống, nháp, soát, chốt chặn), không viết lại logic nào của `review.py` hay `glossary.py`.

## Files to Create / Modify

- Create: `src/pdf_translate/imagepage/translate.py`
- Create: `src/pdf_translate/prompts/image-page-vi.txt` (luật thêm cho slide: nhãn ngắn dịch ngắn, giữ số và ký hiệu, độ dài gần bản gốc vì phải vừa khung)
- Modify (nếu cần): `src/pdf_translate/review.py` chỉ để xuất một hàm dựng request dùng chung, không đổi hành vi proxy

## Tasks & Steps

1. Ghi lại một request batch thật của BabelDOC bằng `pdf-translate proxy --dump` khi dịch một trang BERT, để dựng request của đường mới cùng cấu trúc: mảng JSON `{"id", "input", "layout_label"}` sau `BATCH_MARKER`. Nhờ vậy `ProxyState.handle` nhận dạng là batch và chạy đủ nháp, soát, chốt chặn số và độ dài.
2. Một request cho mỗi trang (mọi khối của trang cùng lúc, đúng thứ tự đọc) để mô hình thấy ngữ cảnh slide; trang quá dài thì chia theo ngưỡng token như BabelDOC. `layout_label` lấy từ phase 2 (`title`, `text`, `button`, `table_cell`, `label`).
3. Thuật ngữ: đọc `glossary.csv` từ lượt 0, chỉ đưa vào prompt các mục xuất hiện trong trang (như BabelDOC làm).
4. Bộ nhớ đệm `imagepage-cache.json` trong thư mục đầu ra, khóa theo (model, model soát, bản prompt, bảng thuật ngữ, chữ nguồn của trang). Dịch lại sau khi chỉnh cách vẽ không gọi LLM; `--ignore-cache` bỏ qua nó.
5. Gọi song song theo `settings.qps` qua `LLM` hiện có; đếm token và tiền vào `draft` và `review` như đường cũ; lỗi một trang thì báo lỗi rõ, không để trang đó trắng.
6. Kiểm: khối trả về đủ id, không khối nào rỗng; khối còn nguyên tiếng Anh được liệt kê để người duyệt xem có phải tên riêng không.

## Verification

- Chạy `translate.py` trên 3 slide mẫu với model mặc định: in bảng nguồn → đích; không khối chữ thường nào còn tiếng Anh ngoài tên riêng và thuật ngữ giữ nguyên ("Opus 5.5", "Terminal-Bench", "Claude Code").
- `tests/stub-llm.py` chạy được đường này ngoại tuyến (stub trả mảng JSON cùng id).
- Chi phí 3 slide ≤ 0,018 USD (1,2 lần 0,0147).
