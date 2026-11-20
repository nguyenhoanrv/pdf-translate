---
title: "Giảm thời gian và tiền API cho mỗi bài báo"
description: "Đo thời gian và USD theo từng lượt của pdf-translate, chốt mục tiêu từ số gốc thật, rồi giảm bằng cấu hình, lượt 0 gọn và soát chọn lọc mà chất lượng tiếng Việt không tụt."
status: completed
priority: P1
effort: 5d
branch: main
tags: [backend, performance, experimental]
blockedBy: []
blocks: []
created: 2026-11-20
---

# Giảm thời gian và tiền API cho mỗi bài báo

## Overview

Đo thời gian và USD theo từng lượt của pdf-translate, chốt mục tiêu từ số gốc thật, rồi giảm bằng cấu hình, lượt 0 gọn và soát chọn lọc mà chất lượng tiếng Việt không tụt. Phạm vi và cổng chất lượng đã chốt trong phiên `/ak-advise` ngày 2026-11-20 (memory `pdf-translate-cost-optimization-decision`). Đối tượng đo: bài báo 10-16 trang có lớp chữ, cụ thể `samples/bert/bert.pdf` (16 trang) và `samples/attention/attention-is-all-you-need.pdf` (15 trang).

Sự thật đã kiểm khi lập plan (2026-11-20):

- `llm.py` đếm token theo lượt nhưng không tính tiền; `result.json` có `usage.glossary/draft/review` và một `elapsed_s` tổng.
- Bảng giá của LiteLLM 1.110.1 không có `openrouter/deepseek/deepseek-chat` (chỉ có `deepseek/deepseek-chat`: 0,28 USD/M vào, 0,42 USD/M ra), nên `litellm.completion_cost` không dùng được cho model mặc định.
- `extract_glossary` không nhận khoảng trang: lượt 0 luôn đọc cả PDF kể cả phần tham khảo (bản chạy stub 2 trang BERT vẫn tốn 30 789 token vào cho lượt 0).
- QPS mặc định 4, lượt 0 dùng 4 luồng; proxy soát mọi request trừ mục tham khảo.

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Đo tiền và giờ theo từng lượt](./phase-01-do-chi-phi-theo-luot.md) | Completed |
| 2 | [Đo gốc thật và chốt mục tiêu](./phase-02-do-goc-that.md) | Completed |
| 3 | [Chỉnh cấu hình: QPS, luồng, model lượt 0](./phase-03-chinh-cau-hinh.md) | Completed |
| 4 | [Lượt 0 gọn: chỉ trang được dịch, bỏ tham khảo, dùng lại bảng](./phase-04-luot-0-gon.md) | Completed |
| 5 | [Soát chọn lọc (chỉ khi chưa đạt mục tiêu)](./phase-05-soat-chon-loc.md) | Skipped |
| 6 | [Chốt mặc định, tài liệu và report](./phase-06-chot-mac-dinh.md) | Completed (cổng chấm mù và mục tiêu tiền còn mở, xem report) |

Thứ tự là bắt buộc: mỗi phase sau đo so với số của phase trước. Phase 5 bị bỏ qua nếu sau phase 4 đã đạt mục tiêu; khi đó ghi lý do vào report. Sáu phase vì mỗi nhóm cách giảm phải đo riêng, không gộp được mà vẫn biết cái nào có tác dụng.

## Cổng chất lượng (áp cho phase 3, 4, 5, 6)

1. **Chấm mù A/B**: `eval/blind-eval.py import-pdf` nạp đoạn từ PDF dịch của bản mới và của bản gốc (phase 2), `render` rồi `score`. Bản mới không được thua (số thắng của bản mới lớn hơn hoặc bằng số thắng của bản gốc). Người chấm là một subagent Claude không xem khóa, như các vòng trước; file HTML vẫn để người dùng chấm lại nếu muốn.
2. **Test gieo lỗi**: `uv run python eval/review-seeded.py` không tụt so với số gốc: số 9/9, đảo từ 5/6, sót câu 6/7, sửa nhầm đoạn sạch tối đa 2/10. Chỉ chạy lại khi phase đổi model soát hoặc logic soát.
3. **Tham khảo**: Attention trang 10-12 có 0 mục tham khảo bị dịch.

Thay đổi nào làm hỏng một cổng thì bỏ thay đổi đó và ghi lại lý do; không nới cổng.

## Ràng buộc và điều kiện dừng

- Chỉ dùng API công khai của pdf2zh_next (`pdf2zh-next>=2.10.2,<2.11`); không sửa BabelDOC.
- Không đọc file `.env`; chạy thật bằng `uv run pdf-translate ... ` trong thư mục gốc, nơi người dùng đã đặt file cấu hình.
- Tổng tiền thử nghiệm của cả plan tối đa 1 USD (người dùng chốt khi validate); theo dõi bằng cột `cost_usd` sau mỗi lần chạy và cộng dồn trong report.
- Để vừa trần tiền: phase 2 và phase 6 dịch trọn cả hai bài; phase 3-5 chỉ dịch trọn BERT (đo thời gian và tiền) cộng Attention `--pages 1-5,10-12` (đủ cho 5 đoạn chấm mù của Attention và phần kiểm tham khảo). So model lượt 0 bằng lệnh `pdf-translate glossary`, không dịch.
- Dừng và hỏi người dùng khi: một lỗi không giải thích được; tổng tiền vượt 1 USD, hoặc phần còn lại của trần không đủ cho các lần chạy còn lại của phase đang làm; một thay đổi thua chấm mù mà vẫn cần để đạt mục tiêu; cần đổi model dịch chính.

## Không làm

Đổi stack, model cục bộ, sửa nội bộ BabelDOC, sửa lỗi ngắt dòng giữa từ, đóng gói, tính năng mới cho app ngoài phần tiền và token trên thanh thông tin (người dùng yêu cầu thêm ngày 2026-11-20; không hiện ở danh sách Gần đây hay lúc đang dịch), bắt đầu dịch trước khi lượt 0 xong, gộp nháp và soát vào một lần gọi, đổi model dịch chính.

## Validation Log

### Session 1 — 2026-11-20
**Trigger:** kiểm các con số do người lập plan tự đặt, trước khi thực thi.
**Questions asked:** 3

#### Questions & Answers

1. **[Constraints]** Trần tiền API cho toàn bộ các lần chạy thử của plan là bao nhiêu? Vượt trần thì dừng và hỏi.
   - Options: 3 USD (Recommended) | 1 USD | 5 USD
   - **Answer:** 1 USD
   - **Rationale:** quyết định số lần chạy trọn bài được phép ở mỗi phase.
2. **[Assumptions]** Ai chấm mù A/B ở các phase 3-6?
   - Options: Subagent Claude (Recommended) | Bạn tự chấm | Cả hai, chỉ vòng cuối
   - **Answer:** Subagent Claude
   - **Rationale:** quyết định phase có phải dừng chờ người dùng không.
3. **[Tradeoffs]** Ở phase 5, chấp nhận bỏ lỡ tối đa bao nhiêu phần trăm số sửa có ích của lượt soát gốc?
   - Options: 10%, đọc tay (Recommended) | 0% | 20%
   - **Answer:** 10%, đọc tay
   - **Rationale:** ngưỡng của luật soát chọn lọc.

#### Confirmed Decisions
- Trần tiền: 1 USD cho cả plan — chặt hơn đề xuất, nên giảm số lần dịch trọn bài.
- Người chấm: subagent Claude không xem khóa; HTML vẫn để người dùng chấm lại.
- Bỏ lỡ ở phase 5: tối đa 10% và đọc tay từng sửa bị bỏ lỡ.

#### Impact on Phases
- Phase 2: thêm bước kiểm trần tiền sau lần chạy gốc.
- Phase 3, 4, 5: chỉ dịch trọn BERT, Attention chỉ `--pages 1-5,10-12`.
- Phase 6: giữ dịch trọn cả hai bài.

### Session 2 — 2026-11-20
**Trigger:** người dùng yêu cầu hiển thị tiền và số token trên app.
**Questions asked:** 1

#### Questions & Answers

1. **[Scope]** Bạn muốn thấy tiền và số token ở những chỗ nào trong app?
   - Options: Thanh thông tin (Recommended) | Danh sách Gần đây | Trực tiếp lúc đang dịch
   - **Answer:** Thanh thông tin
   - **Rationale:** chỉ đọc `result.json` đã có, không đổi hợp đồng JSONL hay kho Gần đây bên Rust.

#### Confirmed Decisions
- Hiển thị tiền và token: chỉ ở thanh thông tin, có chi tiết từng lượt khi bấm vào.

#### Impact on Phases
- Phase 1: thêm `run-cost.ts`, test, sửa `InfoBar` và CSS; effort 4h lên 6h.
- Mục Không làm: bỏ dòng cấm hiển thị tiền trên giao diện, ghi rõ chỉ thanh thông tin.

### Session 3 — 2026-11-20
**Trigger:** số gốc thật (BERT 0,30 USD, Attention 0,15 USD) khiến các lần chạy trọn bài ở phase 3-5 vượt trần 1 USD; điều kiện dừng của plan chạm.
**Questions asked:** 1

#### Questions & Answers

1. **[Constraints]** Nâng trần lên 3 USD, hay giữ 1 USD và đo bằng lần chạy ngắn hơn?
   - **Answer:** Giữ 1 USD, đo bằng lần chạy ngắn hơn.
   - **Rationale:** người dùng chọn giữ trần; còn khoảng 0,53 USD sau phase 2.

#### Confirmed Decisions
- Trần giữ 1 USD. Phase 3 đo tốc độ giai đoạn dịch bằng BERT `--pages 1-3` có `--glossary` (bỏ lượt 0) và đo lượt 0 bằng lệnh `glossary`; phase 4 đo lượt 0 gọn bằng lệnh `glossary`, kiểm cắt trang bằng test offline và stub.
- Cổng chấm mù và tham khảo chạy một lần trên bản gộp (cuối phase 5 hoặc phase 4 nếu bỏ phase 5) thay vì sau từng phase, vì chạy bài cho 10 đoạn chấm cũng tốn ≈ 0,1 USD. Hậu quả: nếu bản gộp thua cổng thì không còn tiền để tách từng thay đổi; khi đó báo người dùng.
- Phase 6 chạy BERT trọn bài một lần với mặc định mới (số đo cuối và nguồn đoạn BERT cho chấm mù), Attention `--pages 1-5` (nguồn đoạn Attention). Bảng số cuối của Attention trọn bài được ước tính từ hệ số của BERT, ghi rõ là ước tính.

## Success Criteria

- [x] `result.json` của mỗi lần chạy có `cost_usd` và `elapsed_s` cho từng lượt (glossary, draft, review) và tổng.
- [x] Thanh thông tin của app hiện tổng tiền, tổng token và thời gian của bản dịch đang mở, bấm vào thấy từng lượt; bản dịch cũ chỉ có token thì ghi "chưa rõ giá", bản không có token thì thanh thông tin giữ như trước.
- [ ] `plans/reports/` có report với bảng số gốc và số sau tối ưu cho BERT và Attention trọn bài. (BERT có; Attention chỉ có trang 10-12 vì trần tiền)
- [ ] Đạt mục tiêu đã chốt ở phase 2 cho cả thời gian lẫn tiền. (Thời gian đạt: 5,1 phút so với 8,0; tiền chưa: 0,273 so với 0,15 USD)
- [ ] Qua cả ba cổng chất lượng trên bản cuối. (Tham khảo đạt; chấm mù không đạt, 0-3, người dùng chọn coi là nhiễu và giữ thay đổi; test gieo lỗi không cần chạy lại)
- [x] Mặc định mới nằm trong `src/pdf_translate/config.py` và `.env.example`; README ghi thời gian và chi phí tiêu biểu.

<!-- slug: giam-chi-phi-moi-bai -->
