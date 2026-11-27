---
phase: 5
title: "Luật rào đón cho nguồn Nhật"
status: done
priority: P2
effort: "4h"
dependencies: [4]
---
<!-- Updated: Validation Session 1 - người dùng chọn thêm luật cho prompt tiếng Nhật trong cùng plan -->

# Phase 5: Luật rào đón cho nguồn Nhật

## Goal

`system-vi.ja.txt` có luật giữ mức độ khẳng định và luật đổi tham chiếu 図/表/式 nhất quán, đo trên đoạn mẫu tiếng Nhật với cùng các cổng của plan.

## Files to Create / Modify

- Create: `eval/prompts/ja-current.txt`, `eval/prompts/ja-rules.txt`
- Modify: `eval/blind-eval.py` (đoạn mẫu tiếng Nhật trong `PASSAGES`, lấy từ `samples/ja/jxiv-932.pdf`, `jxiv-936.pdf`, `jxiv-1746.pdf`, giấy phép CC BY 4.0 như `tests/fixtures/ja/`)
- Modify: `eval/style-check.py` (nhãn `hedge` và `refs` cho nguồn Nhật)
- Modify: `src/pdf_translate/prompts/system-vi.ja.txt`

## Tasks & Steps

1. Tìm trong ba bài jxiv 6-8 đoạn có dấu rào đón tiếng Nhật (かもしれない, と考えられる, 可能性がある, 示唆する, と思われる), có 本研究/我々 (dịch "chúng tôi" hoặc "nghiên cứu này") và có 図N/表N/式(N). Kiểm `page_text` của `blind-eval.py` cho ra chữ Nhật đúng (không có bước nối gạch nối nào làm hỏng chữ); sai thì thêm nhánh riêng cho nguồn Nhật.
2. `ja-current.txt`: phần system là nguyên văn `system-vi.ja.txt`; `ja-rules.txt`: thêm luật rào đón và luật 図N là "Hình N", 表N là "Bảng N", 式(N) là "Phương trình (N)". Không thêm ví dụ trừ khi phase 3 cho thấy ví dụ có ích; phần chênh tối đa 400 token như prompt tiếng Anh.
3. `style-check.py`: `hedge` cho nguồn Nhật nhận diện dấu rào đón từ chữ Nhật trong nguồn; `refs` đếm 図/表/式 kèm số.
4. Dịch đoạn mẫu bằng hai prompt, chạy `style-check`, chấm mù A/B bằng subagent như phase 3.
5. Qua cổng thì chép phần system vào `system-vi.ja.txt`; chạy `tests/japanese-text-check.py` (các chuỗi "romaji", "Hepburn", "nguyên văn", "tiếng Nhật" phải còn). Dịch thật `jxiv-932.pdf` hai trang có rào đón và kiểm trang tham khảo không bị dịch nếu ngân sách còn.
6. Ghi kết quả vào cùng report của phase 4.

## Verification

- `uv run python eval/style-check.py eval/outputs/ja-rules.json` thoát mã 0.
- `uv run python eval/blind-eval.py score --round N`: `ja-rules` không thua `ja-current`.
- `uv run python tests/japanese-text-check.py` qua.

## Risks

- Ba bài jxiv có thể không đủ câu rào đón; khi đó ghi cỡ mẫu thật vào report và hỏi người dùng có chốt với mẫu nhỏ hay không.
