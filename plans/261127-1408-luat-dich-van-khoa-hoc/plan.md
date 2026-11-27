---
title: "Luật dịch văn khoa học và chữ trong hình"
description: "Thêm vào prompt Anh và Nhật các luật giữ mức độ khẳng định, dịch đúng \"we\" và đổi Hình/Bảng/Phương trình nhất quán, rồi dịch và vẽ lại chữ trong hình bitmap, mỗi phần chỉ chốt khi qua cổng đo."
status: completed
priority: P2
effort: 5d
branch: main
tags: [backend, feature, experimental]
blockedBy: []
blocks: []
created: 2026-11-27
---

# Luật dịch văn khoa học và chữ trong hình

## Overview

Plan có hai phần học ý từ repo `kiencang/Luka-Loop` (MIT): phần A (phase 1-5) là luật dịch văn khoa học trong prompt; phần B (phase 6-8) là dịch chữ trong hình bitmap rồi vẽ lại lên hình. Chỉ học ý, viết lại bằng mã và lời của mình, không chép nguyên văn.

### Phần A: luật dịch

Thêm vào `src/pdf_translate/prompts/system-vi.txt` các luật giữ mức độ khẳng định, dịch đúng hai nghĩa của "we", đổi Figure/Table/Eq. nhất quán và vài cặp ví dụ, chỉ chốt khi chấm mù không thua và tiền token tăng trong ngưỡng. Ý tưởng lấy từ `si_academic_html.md` của Luka-Loop.

Sự thật đã kiểm khi lập plan (2026-11-27):

- Prompt đi qua `source_lang.system_prompt("en")` (`source_lang.py:41-51`) vào `--custom-system-prompt` (`pipeline.py:474`), trang mục lục (`pipeline.py:535`) và trang ảnh (`imagepage/translate.py:123`). Lượt soát nhận lại cả yêu cầu gốc (`review.py:21`, `:424`, `:470`), nên luật mới tự áp vào lượt soát.
- Prompt gửi kèm mọi request: BERT trọn bài có 178 request, 609 480 token vào, 0,273 USD (`plans/reports/cost-261120-giam-chi-phi-moi-bai.md:125-127`). Prompt hiện dài 1 840 byte. Mỗi 100 token thêm vào prompt là khoảng 17 800 token vào mỗi bài.
- `tests/japanese-text-check.py:74` khóa hash của prompt tiếng Anh trong `EN_HASHES`; đổi prompt phải cập nhật hash này.
- `memory.py` khóa bản dịch theo chữ nguồn, không theo prompt: chạy thật phải dùng thư mục ra mới hoặc `--ignore-cache`, nếu không sẽ đọc lại bản dịch cũ.
- Hai bài mẫu AI (BERT, Attention) có nhiều "Figure/Table" và "we" nhưng gần như không có câu rào đón ("may be beneficial" ở Attention trang 9 là một trong số ít). Cần thêm một bài mở giấy phép thuộc khoa học hoặc y sinh.
- `eval/blind-eval.py` dịch đoạn mẫu bằng `eval/prompts/TÊN.txt` (system, `---USER---`, mẫu có `{text}`) và ghi số token; rẻ hơn nhiều so với dịch trọn PDF.

### Phần B: chữ trong hình

Luka-Loop ghi các cặp "nhãn gốc → dịch" dưới chú thích hình; người dùng chọn cách khác: vẽ chữ dịch ngay lên hình trong PDF, dùng lại đường `imagepage/` đang vẽ lại trang ảnh. Sự thật đã kiểm:

- Hình vector có lớp chữ thật thì BabelDOC đã dịch (BERT Hình 1); hình bitmap thì không (Attention Hình 1 và 2 vẫn tiếng Anh). Phạm vi phần B chỉ là hình bitmap trong trang thường; trang chỉ có ảnh đã có đường riêng.
- `render_page` đặt chữ theo `PageScan.origin` và `pt_per_px`, nên có thể vẽ lên một vùng hình cắt ra; phase 6 kiểm điều này trước khi viết mã.
- `tocpage/` đã có khuôn sửa PDF mono và song ngữ sau BabelDOC (`pipeline.py:526-542`), bước hình làm theo khuôn đó.

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Bộ chấm và bài mẫu mới](./phase-01-bo-cham-va-mau-moi.md) | Pending |
| 2 | [Viết luật và hai biến thể prompt](./phase-02-viet-luat-va-hai-bien-the.md) | Pending |
| 3 | [Chấm và chọn biến thể](./phase-03-cham-va-chon-bien-the.md) | Pending |
| 4 | [Áp vào lõi và chạy thật](./phase-04-ap-vao-loi-va-chay-that.md) | Pending |
| 5 | [Luật rào đón cho nguồn Nhật](./phase-05-luat-ro-don-cho-nguon-nhat.md) | Pending |
| 6 | [Thử chữ trong hình bitmap](./phase-06-thu-chu-trong-hinh-bitmap.md) | Pending |
| 7 | [Bước dịch chữ trong hình ở lõi](./phase-07-buoc-dich-chu-trong-hinh-o-loi.md) | Pending |
| 8 | [Chạy thật chữ trong hình](./phase-08-chay-that-chu-trong-hinh.md) | Pending |

Thứ tự: phần A đi 1 → 5 theo thứ tự. Phase 6 chỉ cần bài mẫu của phase 1 và không gọi LLM, nên làm được song song với phase 2-5. Phase 7 chờ phase 4 (luật mới tự áp vào nhãn trong hình) và phase 6.

## Cổng chất lượng phần A

1. **Chấm mù A/B** trên toàn bộ đoạn mẫu (cũ và mới): biến thể được chọn không thua prompt hiện tại (số thắng lớn hơn hoặc bằng). Người chấm là subagent Claude không xem khóa.
2. **Kiểm máy** (`eval/style-check.py`, phase 1): mọi đoạn có nhãn đạt, xem điều kiện ở phase 1.
3. **Test gieo lỗi** `eval/review-seeded.py` không tụt so với số gốc (số 9/9, đảo từ 5/6, sót câu 6/7, sửa nhầm đoạn sạch tối đa 2/10), và bắt được lỗi gieo mới về rào đón.
4. **Tham khảo**: Attention trang 10-12 có 0 mục tham khảo bị dịch.
5. **Tiền**: prompt mới thêm tối đa 400 token mỗi request (khoảng +0,02 USD mỗi bài BERT theo giá DeepSeek 0,28 USD/M token vào). Đo bằng đếm token phần system nhân số request, rồi đối chiếu với số token vào của các lần chạy thật vài trang; không dịch trọn BERT vì một lần đã tốn khoảng 0,27 USD.

## Cổng chất lượng phần B

6. **Chọn hình**: trên các mẫu của phase 6, mọi hình bitmap có nhãn được nhận; ảnh chụp không chữ, trang chỉ có ảnh và hình vector không bị đụng.
7. **Vẽ**: nhãn dịch nằm trong khung hình, không còn chữ gốc thừa, không đè nét hình; tên riêng và số giữ nguyên (đọc tay theo bảng nhãn ở phase 8).
8. **An toàn**: lỗi ở bước hình không làm mất PDF của BabelDOC; `--no-figure-labels` cho ra PDF giống hệt khi chưa có bước này.
9. **Tiền và giờ**: phần hình tối đa 0,1 USD; ghi thời gian thêm mỗi bài.

Thay đổi nào hỏng một cổng thì bỏ hoặc sửa thay đổi đó; không nới cổng.

## Ràng buộc

- Tiền API: phần A tối đa 0,3 USD (gồm cả phase 5), phần B tối đa 0,1 USD, cả plan 0,4 USD; cộng dồn trong report sau mỗi lần chạy. Dự trù phần A: đoạn mẫu và gieo lỗi khoảng 0,05 USD, chạy thật vài trang khoảng 0,2 USD.
- Không đọc `.env`; chạy bằng `uv run` trong thư mục gốc như các plan trước.
- Tải bài mẫu mới cần người dùng đồng ý (tên file, nguồn, dung lượng) trước khi tải.
- Không đổi model, không sửa BabelDOC. Prompt tiếng Nhật `system-vi.ja.txt` chỉ đổi ở phase 5, sau khi prompt tiếng Anh đã chốt.

## Không làm

Đổi đơn vị Anh sang mét, đổi dấu thập phân hay định dạng số và tiền tệ (làm câu dài thêm và dễ hỏng công thức); danh sách nhãn "gốc → dịch" trong app; nút bật tắt bước hình trong app; sửa chữ vỡ trong hình vector BabelDOC đã dịch; đổi glossary `ai-vi.csv`; đổi prompt soát `review.py`.

## Success Criteria

- [ ] `system-vi.txt` có luật mới, cả năm cổng đạt, số đo ghi trong `plans/reports/eval-261127-luat-dich-van-khoa-hoc.md`.
- [ ] `system-vi.ja.txt` có luật rào đón và tham chiếu 図/表/式, qua cổng 1, 2, 4 và 5 trên đoạn mẫu tiếng Nhật.
- [ ] `tests/japanese-text-check.py` qua với hash mới.
- [ ] Nhãn trong Hình 1 và 2 của Attention và trong hình bitmap của bài mẫu mới được vẽ lại bằng tiếng Việt, qua cổng 6-9; `tests/figure-labels-check.py` qua.

## Validation Log

### Session 1 — 2026-11-27
**Trigger:** kiểm các con số do người lập plan tự đặt, trước khi thực thi.
**Questions asked:** 3

1. **[Constraints]** Trần tiền API cho cả plan? Options: 0,5 USD (Recommended) | 1 USD | 0,3 USD. **Answer:** 0,3 USD. **Hệ quả:** bỏ lần dịch trọn BERT; cổng tiền đo bằng đếm token; phase 4 chỉ chạy thật vài trang.
2. **[Tradeoffs]** Trần token thêm vào prompt mỗi request? Options: 400 (Recommended) | 200 | 800. **Answer:** 400 token.
3. **[Scope]** Thêm luật rào đón vào `system-vi.ja.txt` trong cùng plan? Options: Để plan sau (Recommended) | Thêm luôn. **Answer:** Thêm luôn. **Hệ quả:** thêm phase 5.

### Session 2 — 2026-11-27
**Trigger:** người dùng yêu cầu gộp phần dịch chữ trong hình vào cùng plan.
**Questions asked:** 3

1. **[Architecture]** Hiện bản dịch chữ trong hình bitmap thế nào? Options: Vẽ lại lên hình (Recommended) | Danh sách nhãn trong app | Cả hai. **Answer:** Vẽ lại lên hình. **Hệ quả:** dùng lại `imagepage/`, không đổi app.
2. **[Scope]** Bật sẵn hay phải chọn? Options: Bật sẵn, có cờ tắt (Recommended) | Bật sẵn, thêm nút trong app | Tắt sẵn. **Answer:** Bật sẵn, cờ `--no-figure-labels`.
3. **[Constraints]** Trần tiền phần hình? Options: Thêm 0,1 USD (Recommended) | Chung 0,3 USD. **Answer:** thêm 0,1 USD, cả plan 0,4 USD.
