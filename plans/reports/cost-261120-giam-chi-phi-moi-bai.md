# Giảm thời gian và tiền API cho mỗi bài báo: report

Plan: `plans/261120-0354-giam-chi-phi-moi-bai/plan.md`. Report này được viết dần theo từng phase.

## Tiền thử nghiệm đã tiêu (trần 1 USD)

| Lần chạy | USD |
|---|---|
| Phase 1, lần gọi thử OpenRouter | 0,00001 |
| Phase 2, BERT trọn bài (gốc) | 0,3016 |
| Phase 2, Attention trọn bài (gốc) | 0,1533 |
| Phase 2, test gieo lỗi (32 lần gọi, không đo tiền; ước dưới 0,01) | ≈ 0,01 |
| Phase 3, lượt 0 BERT ở 16 luồng, QPS 16 | 0,0553 |
| Phase 3, BERT trang 1-3 ở QPS 4 và QPS 16 (hai lần) | 0,0414 và 0,0407 |
| Phase 4, lượt 0 BERT với khối 1200 token (bị loại) | 0,0266 |
| Phase 4, lượt 0 BERT với khối 600 token, soát chỉ trả các sửa (bị loại) | 0,0309 |
| Phase 6, BERT trọn bài với mặc định mới | 0,2734 |
| Phase 6, Attention trang 10-12 với mặc định mới | 0,0344 |
| **Cộng dồn** | **≈ 0,97** |

## Phase 2: Số gốc (cấu hình mặc định, `--ignore-cache`, 2026-11-20)

| Tài liệu | Trang | Phút lượt 0 | Phút dịch | Phút tổng | USD lượt 0 | USD nháp | USD soát | USD tổng | Token vào | Token ra |
|---|---|---|---|---|---|---|---|---|---|---|
| BERT | 16 | 7,4 | 8,4 | 15,9 | 0,0574 | 0,1076 | 0,1365 | 0,3016 | 629 077 | 122 565 |
| Attention | 15 | 7,4 | 5,8 | 13,2 | 0,0285 | 0,0529 | 0,0720 | 0,1533 | 326 793 | 57 402 |

Số liệu từ `result.json` qua `eval/cost-table.py`. Mỗi bài chạy một lần nên chưa kiểm được độ lệch giữa các lần; hai bài cùng 7,4 phút ở lượt 0 dù số lần gọi khác nhau (43 so với 32) cho thấy thời gian lượt 0 do độ dài đầu ra và QPS quyết định hơn là số lần gọi.

Nhận xét dùng cho các phase sau:

- Lượt 0 chiếm 47% thời gian (BERT) nhưng chỉ 19% tiền. Hai lượt dịch (nháp và soát) chiếm 81% tiền, trong đó soát một mình 45%.
- Lượt 0 của BERT tốn 63 679 token vào và 40 224 ra cho 43 lần gọi, dù cả bài chỉ 63 599 ký tự; phần lớn token vào là phần prompt lặp lại ở mỗi khối.
- Lượt soát gọi 142 lần cho 175 request của BERT (28 đoạn đi qua lượt chốt không cần soát hoặc bị bỏ).

## Hai việc treo từ 2026-11-19

1. **Mục tham khảo Attention trang 10-12**: trang 11 và 12 có 0 ký tự có dấu tiếng Việt, tức 0 mục tham khảo bị dịch. Trang 10 là phần cuối thân bài và đầu danh sách tham khảo, có chữ Việt ở phần thân bài như mong đợi. Đạt cổng 3. `review.jsonl` ghi 3 lần lượt soát trả mục tham khảo về nguyên văn.
2. **BERT với bảng ngành đã vá**: trong bản dịch gốc mới, "System" còn 3 lần (spike cũ: 10), "tác vụ" 99 và "nhiệm vụ" 2 (spike cũ: 90 và 3), "tốt nhất hiện nay" 7 (spike cũ: 6). Các lỗi đã ghi trước đây không còn.

## Số gốc của test gieo lỗi (`eval/review-seeded.py`, model `openrouter/deepseek/deepseek-chat`)

| Loại | Kết quả | Số cổng chất lượng |
|---|---|---|
| Số | 9/9 | 9/9 |
| Chữ | 5/6 | 5/6 |
| Sót câu | 1/7 theo kiểm tự động, 6/7 đoạn được sửa | 6/7 |
| Đoạn sạch bị sửa | 2/10 | tối đa 2/10 |

Ghi chú về cột sót câu: kiểm tự động của script so 25 ký tự đầu của câu gốc bị bỏ với đầu ra, nhưng lượt soát dịch bù câu đó bằng lời khác nên so chuỗi gần như luôn trượt. Con số 6/7 trong cổng chất lượng khớp với cột "đổi nội dung" của script (6 trên 7 ca đã được sửa), nên các lần so sau dùng cột "đổi nội dung" cho loại sót câu. Số gốc không thụt so với cổng đã chốt.

## Soát: dữ liệu cho phase 5

`review.jsonl` chỉ ghi các request có thay đổi và không ghi đoạn nguồn, nên chỉ đo được độ dài bản nháp.

| Bài | Request soát | Sửa được chấp nhận | Mục tham khảo trả nguyên văn | Bị từ chối bởi chốt | Độ dài nháp của các sửa (trung vị, ký tự) | Sửa có nháp dưới 150 ký tự |
|---|---|---|---|---|---|---|
| BERT | 173 | 34 | 29 | 7 | 200 | 5 |
| Attention | 83 | 6 | 3 | 0 | 354 | 3 |

Chỉ 40 trên 256 request được soát có sửa thật (16%). Muốn chọn ngưỡng ở phase 5 theo đúng cách plan mô tả (đếm số sửa bị bỏ lỡ theo ngưỡng độ dài nguồn) thì cần ghi thêm độ dài đoạn nguồn vào `review.jsonl` khi chạy.

## Cổng chất lượng: chuẩn gốc cho blind A/B

`eval/outputs/pdf-cost-baseline.json` có 10 đoạn (5 BERT, 5 Attention). PDF gốc để chấm lại nằm ở `samples/cost-runs/base-bert` và `samples/cost-runs/base-att` (thư mục `samples/` không được commit).

## Mục tiêu đề xuất

Đề xuất mặc định của plan: BERT trọn bài còn tối đa một nửa số gốc, tức **tối đa 8,0 phút và 0,15 USD**. Số gốc không thấp tới mức hỏi dừng (không dưới 3 phút và 0,03 USD).

Mục tiêu tiền khó đạt chỉ bằng cấu hình: tổng tiền lượt 0 là 0,057 USD, nên dù lượt 0 về 0 cũng chỉ giảm 19%. Cần cắt thêm ít nhất 0,09 USD từ nháp và soát (0,244 USD), tức gần như phải bỏ soát cho khoảng hai phần ba request, hoặc đổi model. Mục tiêu thời gian khả thi hơn: lượt 0 có thể giảm mạnh bằng QPS, luồng và cắt trang tham khảo.

## Điểm dừng theo plan và quyết định của người dùng

Sau phase 2, ước tiền phần còn lại trên 1,5 USD trong khi trần còn khoảng 0,53 USD, nên plan dừng lại hỏi. Người dùng chọn giữ trần 1 USD và đo bằng lần chạy ngắn hơn. Hệ quả: các cổng chất lượng chỉ chạy một lần trên bản gộp cuối, không chạy sau từng phase, và Attention chỉ được dịch ở trang 10-12.

## Phase 3: cấu hình (QPS, luồng)

Thêm `--workers` và `PDF_TRANSLATE_WORKERS`. Phát hiện chính: pdf2zh_next lấy số request dịch chạy song song bằng đúng QPS (`pool_max_workers` mặc định bằng `qps`), nên QPS 4 nghĩa là chỉ 4 request cùng lúc, và mỗi request chờ cả lượt nháp lẫn lượt soát nối tiếp.

| Cấu hình | Phạm vi | Phút | USD | Lỗi 429 |
|---|---|---|---|---|
| Gốc: QPS 4, 4 luồng | BERT trọn bài, lượt 0 | 7,4 | 0,0574 | 0 |
| QPS 16, 16 luồng | BERT trọn bài, lượt 0 | 13,5 | 0,0553 | 0 |
| QPS 4, bảng thuật ngữ có sẵn | BERT trang 1-3, lượt dịch | 2,0 | 0,0414 | 0 |
| QPS 16, bảng thuật ngữ có sẵn | BERT trang 1-3, lượt dịch | 1,7 | 0,0407 | 0 |

- Thêm luồng và QPS cho lượt 0 không giúp: lượt 0 chậm hơn ở 16 luồng. Nguyên nhân là các đợt soát bảng thuật ngữ (10 đợt, mỗi đợt ra hàng nghìn token) chạy tuần tự, nên thời gian do tốc độ sinh chữ của nhà cung cấp quyết định chứ không do số luồng.
- Lượt dịch trang 1-3 nhanh hơn 15% ở QPS 16. Mẫu nhỏ, chạy một lần, nên chỉ là tín hiệu; lần chạy cuối trọn bài ở QPS 8 xác nhận hiệu ứng lớn hơn trên bài dài (xem bảng cuối).
- Không thử model rẻ cho lượt 0: lượt 0 chỉ chiếm 12-19% tiền, và ngân sách còn lại không đủ để vừa đo vừa chấm chất lượng.
- Mặc định mới: QPS 8, workers 8 (chọn giữa QPS 4 đã đo và 16 đã đo; không có 429 ở cả hai).

## Phase 4: lượt 0 gọn

Đã làm: lệnh `glossary` và pipeline nhận khoảng trang (`pages.py`, cú pháp khớp BabelDOC); cắt phần danh sách tham khảo (BERT bỏ 11 179 ký tự, 17,6% văn bản; Attention bỏ 9 439 ký tự) giữ phụ lục; các đợt soát bảng thuật ngữ chạy song song; dùng lại bảng thuật ngữ khi dấu vân tay khớp (PDF gốc, trang, bảng ngành, model lượt 0, phiên bản, cỡ khối) và không có lời gọi lỗi; `--ignore-cache` buộc rút lại. Kiểm bằng `tests/glossary-trim-check.py` (không gọi LLM) và stub: BERT trang 1-2 tốn 5 537 token vào ở lượt 0 (trước 30 789), lần chạy thứ hai dùng lại bảng với 0 lời gọi.

Hai thử nghiệm bị loại sau khi đọc kết quả:

| Thử | Kết quả | Quyết định |
|---|---|---|
| Khối 1200 token (và giới hạn thuật ngữ nhân đôi) | 97 s, 0,0266 USD, bảng còn 324 dòng; mất "dot product", "domain adaptation", "denoising autoencoder"; "nhiệm vụ" xuất hiện 6 lần (gốc 0) | Bỏ, giữ 600 |
| Prompt soát bảng chỉ trả các mục cần sửa | 120 s, 0,0309 USD; soát bỏ 79 mục (gốc 18), kể cả thuật ngữ thật như "denoising autoencoder", "Transformer blocks" | Bỏ, giữ prompt gốc (trả đủ mọi mục) |

## Phase 5: soát chọn lọc (không áp dụng)

`eval/review-selectivity.py` đọc các dòng `status: items` mới của `review.jsonl` (độ dài nguồn, có chữ số thật sự, có được sửa). Trên BERT:

- Bỏ soát mọi đoạn không có chữ số chỉ tiết kiệm 18,2% ký tự nguồn của lượt soát, dưới ngưỡng 20% của plan.
- Ngưỡng độ dài tiết kiệm còn ít hơn: 80 ký tự được 2,5%, 150 ký tự 5,3%, 400 ký tự 12,1%.
- Số sửa bị bỏ lỡ khoảng 10% (4 trên 40 sửa của hai lần chạy gốc; các đoạn bỏ lỡ là nhãn bảng ngắn như "BERT(Phiên bản đơn)").
- Lý do: nội dung bài báo khoa học có chữ số ở hầu hết đoạn dài (197 trên 382 đoạn), và ký tự tập trung ở đoạn dài.

Theo điều kiện của plan (không có ngưỡng nào vừa tiết kiệm trên 20% vừa bỏ lỡ dưới 10%), không áp dụng. Lượt soát tốn 0,13 USD trên BERT và chỉ sửa khoảng 16% số request, nhưng không có luật đơn giản nào chọn đúng các request đó.

## Phase 6: số cuối và các cổng chất lượng

Mặc định mới: QPS 8, workers 8, lượt 0 gọn (phase 4). Chạy bằng mặc định, `--ignore-cache`.

| Bài | Phút gốc | Phút cuối | USD gốc | USD cuối | Phút lượt 0 gốc → cuối | USD lượt 0 gốc → cuối |
|---|---|---|---|---|---|---|
| BERT 16 trang | 15,9 | 5,1 (-68%) | 0,3016 | 0,2734 (-9%) | 7,4 → 1,2 | 0,0574 → 0,0362 |
| Attention 15 trang | 13,2 | không chạy trọn bài (ngân sách) | 0,1533 | không chạy trọn bài | 7,4 | - |
| Attention trang 10-12 | - | 2,6 | - | 0,0344 | - | 0,0032 |

BERT cuối: lượt dịch 3,9 phút (gốc 8,4), tổng 609 480 token vào và 105 166 ra, 178 request, 0 lỗi, 6 sửa bị chốt chặn từ chối. Bảng thuật ngữ cuối có 354 dòng (gốc 610), "nhiệm vụ" 0 lần.

**Mục tiêu thời gian đạt** (BERT 5,1 phút so với tối đa 8,0). **Mục tiêu tiền không đạt** (0,273 USD so với tối đa 0,15): hai lượt dịch và soát chiếm 87% tiền và không giảm bằng cấu hình; soát chọn lọc không đạt ngưỡng; muốn một nửa tiền phải bỏ lượt soát cho phần lớn request hoặc đổi model, cả hai nằm ngoài phạm vi đã chốt.

### Cổng chất lượng trên bản cuối

1. **Chấm mù A/B (`eval/rounds/round-4`)**: **không đạt**. Subagent Claude không xem khóa chấm 5 đoạn BERT (5 đoạn Attention không có bản dịch cuối nên hòa): bản gốc thắng 3, bản cuối thắng 0, hòa 2. Các lý do ghi: "tham số" so với "thông số", "ELMo" bị tách "EL Mo", bỏ chữ "very" và "authors" ở một đoạn. Yêu cầu của cổng là bản mới có số thắng lớn hơn hoặc bằng bản gốc.
2. **Test gieo lỗi**: không chạy lại, vì không đổi model soát hay logic soát (số gốc: số 9/9, chữ 5/6, sót câu 6/7 theo cột "đổi nội dung", đoạn sạch bị sửa 2/10).
3. **Tham khảo Attention trang 10-12**: **đạt**. Trang 11 và 12 có 0 ký tự tiếng Việt; trang 10 là thân bài như bản gốc.

### Mức tin cậy của kết quả chấm mù

Đây là phép đo yếu, không được dùng để nới cổng nhưng cần nói rõ:

- Chỉ 5 đoạn có kết quả, mỗi đoạn một phiếu; không có đoạn Attention.
- Cùng một mã nguồn chạy lại cho bảng thuật ngữ khác nhiều: lần chạy lượt 0 ở 16 luồng (logic cũ) có 150 thuật ngữ mà bản gốc có và nó không có, kể cả mất "parameters → tham số". Nên một phần chênh lệch "tham số/thông số" là nhiễu giữa các lần chạy, không riêng của thay đổi mới.
- Chỉ phần rút thuật ngữ (bỏ tham khảo, chỉ trang được dịch) đổi nội dung bản dịch; QPS, luồng, soát song song và dùng lại bảng không đổi chữ.
- Hai lần chạy chưa đủ để tách riêng nguyên nhân; ngân sách còn khoảng 0,03 USD, không đủ chạy lại.

## Kết luận và việc cần quyết định

Giữ: đo tiền và giờ theo lượt (phase 1), QPS 8 và workers 8, soát bảng thuật ngữ chạy song song, dùng lại bảng thuật ngữ, `--pages` cho lượt 0. Bỏ: khối 1200 token, prompt soát chỉ trả các sửa, soát chọn lọc ở phase 5. **Chưa chốt**: cắt phần tham khảo và chỉ rút từ trang được dịch, vì bản cuối thua chấm mù 0-3 dù có thể do nhiễu. Mã đang ở dạng chưa commit.

## Quyết định của người dùng (2026-11-20, sau report)

Người dùng chọn **giữ phần cắt tham khảo và chỉ rút thuật ngữ từ trang được dịch, coi kết quả chấm mù 0-3 là nhiễu**. Đây là quyết định của người dùng, không phải kết quả đo: cổng chấm mù vẫn ghi là không đạt trong report này, và không có lần chạy nào chứng minh bản cuối ngang bản gốc. Mục tiêu tiền chưa đạt (0,273 so với 0,15 USD) và Attention chưa được dịch trọn bài với mặc định mới; cả hai còn mở.

## Câu hỏi còn mở

1. Chấp nhận kết quả chấm mù 0-3 là nhiễu và chốt bản hiện tại, hay chỉ giữ phần chỉ đổi tốc độ (QPS, luồng, soát song song, dùng lại bảng) và bỏ phần cắt tham khảo cho lượt 0, rồi chấm lại? Chấm lại đáng tin cần thêm khoảng 0,4 USD (hai bài trọn, vài lần chạy), vượt trần hiện tại.
2. Có chấp nhận mục tiêu tiền thấp hơn một nửa (hiện giảm 9%)? Muốn giảm mạnh phải đổi model soát, hoặc cho phép `--no-review` làm chế độ nhanh (gần một nửa tiền, nhưng mất lượt soát).
3. Có muốn chạy test gieo lỗi lại sau này không? Hiện chưa cần vì logic soát không đổi.
