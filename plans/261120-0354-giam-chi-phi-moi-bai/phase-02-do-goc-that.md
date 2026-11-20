---
phase: 2
title: "Đo gốc thật và chốt mục tiêu"
status: completed
priority: P1
effort: "3h"
dependencies: [1]
---

# Phase 2: Đo gốc thật và chốt mục tiêu

## Goal

Có số gốc thật (phút và USD theo lượt) cho BERT và Attention trọn bài bằng cấu hình hiện tại, kiểm luôn hai việc còn treo từ 2026-11-19, rồi chốt mục tiêu bằng số trong report.

## Files to Create / Modify

- Create: `plans/reports/cost-261120-giam-chi-phi-moi-bai.md` (report của cả plan; phase này viết phần Số gốc và Mục tiêu)
- Create: `eval/outputs/pdf-cost-baseline.json` (đoạn trích từ PDF dịch gốc, cho chấm mù về sau)
- Không sửa code.

## Tasks & Steps

- [ ] Chạy gốc, mỗi lệnh một thư mục ra riêng, có `--ignore-cache` để cache BabelDOC không làm số đẹp giả:
  - `uv run pdf-translate translate samples/bert/bert.pdf --out /tmp/cost/base-bert --ignore-cache`
  - `uv run pdf-translate translate samples/attention/attention-is-all-you-need.pdf --out /tmp/cost/base-att --ignore-cache`
- [ ] `uv run python eval/cost-table.py /tmp/cost/base-*/result.json`, chép bảng vào report. Cộng dồn tổng USD đã tiêu vào report (trần 1 USD cho cả plan).
- [ ] Kiểm trần tiền <!-- Updated: Validation Session 1 - trần 1 USD -->: ước tiền phần còn lại = 4 lần BERT trọn bài cộng 4 lần Attention `--pages 1-5,10-12` cộng 2 lần trọn cả hai bài ở phase 6 cộng vài lần chỉ chạy lượt 0. Nếu tổng ước cộng số đã tiêu vượt 1 USD, dừng và hỏi người dùng trước khi sang phase 3.
- [ ] Kiểm việc treo 1, mục tham khảo: trong `/tmp/cost/base-att/review.jsonl` và chữ của trang 10-12 bản mono, đếm mục tham khảo bị dịch; mục tiêu là 0.
- [ ] Kiểm việc treo 2, BERT với bảng ngành đã vá: so `bert.glossary.csv` mới với lỗi đã ghi trong `plans/reports/spike-261119-1621-pdf2zh-vietnamese-spike.md` ("System" giữ tiếng Anh, "nhiệm vụ" thay "tác vụ"); ghi kết quả vào report.
- [ ] `uv run python eval/blind-eval.py import-pdf --system pdf-cost-baseline --map samples/bert/bert.pdf=/tmp/cost/base-bert/bert.vi.mono.pdf --map samples/attention/attention-is-all-you-need.pdf=/tmp/cost/base-att/attention-is-all-you-need.vi.mono.pdf`. Chép thư mục `/tmp/cost/base-*` vào chỗ bền nếu cần chấm lại (thư mục `/tmp` có thể bị xóa); không commit PDF.
- [ ] Chạy `uv run python eval/review-seeded.py` một lần để có số gốc của test gieo lỗi với model hiện tại; ghi vào report.
- [ ] Phân tích `review.jsonl` của hai bài: tỷ lệ request được soát có thay đổi, và độ dài đoạn nguồn của các thay đổi đó (dùng cho phase 5).
- [ ] Viết phần Mục tiêu: đề xuất mặc định là tổng phút và tổng USD của BERT trọn bài đều còn tối đa một nửa số gốc. Nếu số gốc đã dưới 3 phút và 0,03 USD, ghi rõ trong report và hỏi người dùng có tiếp tục plan không.

## Verification

- Report có bảng hai hàng gốc với đủ cột phút và USD, tổng tiền đã tiêu, kết quả hai việc treo, số gieo lỗi gốc và một mục tiêu bằng số.
- `eval/outputs/pdf-cost-baseline.json` có đoạn cho cả hai bài (lệnh in số đoạn).

## Risk Assessment

- 429 hoặc 402 từ OpenRouter: dừng, báo người dùng, không chạy lại vòng lặp.
- Mục tham khảo vẫn bị dịch: ghi là lỗi riêng trong report, không sửa trong plan này trừ khi người dùng đồng ý (nó thuộc chất lượng, không thuộc chi phí).
- Thời gian phụ thuộc tải OpenRouter: nếu hai lần chạy cùng cấu hình lệch nhau hơn 20%, chạy BERT thêm một lần và dùng trung vị cho thời gian.


## Ghi chú

- Hoàn tất 2026-11-20: số gốc, hai việc treo, số gieo lỗi gốc và mục tiêu đề xuất nằm trong `plans/reports/cost-261120-giam-chi-phi-moi-bai.md`. BERT 15,9 phút và 0,3016 USD; Attention 13,2 phút và 0,1533 USD; đã tiêu ≈ 0,47 USD.
- Bước kiểm trần tiền chạm điều kiện dừng: ước phần còn lại trên 1,5 USD so với trần còn khoảng 0,53 USD. Phase 3 chưa bắt đầu; đang chờ người dùng quyết định trần hoặc số lần chạy.
- Ở bước gieo lỗi, loại sót câu phải đọc cột "đổi nội dung" (6/7), không phải kiểm so chuỗi tự động (1/7); lý do ghi trong report.
- `review.jsonl` không ghi đoạn nguồn, nên phase 5 cần thêm độ dài nguồn vào log nếu muốn đo ngưỡng theo nguồn.
