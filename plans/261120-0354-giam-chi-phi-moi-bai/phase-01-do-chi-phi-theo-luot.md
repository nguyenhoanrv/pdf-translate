---
phase: 1
title: "Đo tiền và giờ theo từng lượt"
status: completed
priority: P1
effort: "6h"
dependencies: []
---

# Phase 1: Đo tiền và giờ theo từng lượt

## Goal

Mỗi lần chạy, `result.json` ghi `cost_usd` và `elapsed_s` cho lượt 0, nháp, soát và tổng, để mọi phase sau có số đo mà không cần mở dashboard OpenRouter. Thanh thông tin của app hiện tổng tiền, tổng token và thời gian của bản dịch đang mở, bấm vào thì thấy từng lượt. <!-- Updated: Validation Session 2 - hiển thị tiền và token trên app -->

## Bối cảnh

- `LLM.complete` ([llm.py](../../src/pdf_translate/llm.py)) cộng `prompt_tokens`, `completion_tokens`, `calls` vào `self.usage`; không có tiền.
- `pipeline._translate` ([pipeline.py](../../src/pdf_translate/pipeline.py)) ghi `result["usage"]` từ ba đối tượng `LLM` và một `elapsed_s` tổng.
- LiteLLM 1.110.1 không có giá cho `openrouter/deepseek/deepseek-chat`. OpenRouter trả tiền thật của mỗi lần gọi trong `usage.cost` khi request có `usage: {"include": true}` `[UNVERIFIED: kiểm bằng một lần gọi thật ở bước 1; nếu OpenRouter đã trả cost mặc định thì không cần tham số]`.

## Files to Create / Modify

- Modify: `src/pdf_translate/llm.py` (thêm `cost_usd` vào usage, nguồn giá theo thứ tự ưu tiên)
- Modify: `src/pdf_translate/pipeline.py` (đo `elapsed_s` từng lượt, tổng `cost_usd`, log dòng cuối có USD)
- Modify: `src/pdf_translate/glossary.py` (report JSON có `cost_usd` của lượt 0, đi theo `llm.usage`)
- Modify: `tests/stub-llm.py` (trả `usage.cost` giả để test offline đi qua nhánh OpenRouter)
- Modify: `app/src/translate/client.ts` (thêm `usage`, `cost_usd`, `cost_note`, `timing` dạng tùy chọn vào `TranslateResult`)
- Create: `app/src/ui/run-cost.ts` (hàm thuần định dạng tiền, token, thời gian và chi tiết từng lượt từ `TranslateResult`)
- Create: `app/src/ui/run-cost.test.ts`
- Modify: `app/src/ui/Notices.tsx` (`InfoBar` thêm tóm tắt chi phí và phần chi tiết bấm mở)
- Modify: `app/src/App.css` (kiểu cho phần chi tiết trong `.infobar`)
- Create: `eval/cost-table.py` (đọc một hoặc nhiều `result.json`, in bảng Markdown phút và USD theo lượt)

## Tasks & Steps

- [ ] Gọi thật một lần qua OpenRouter (một câu ngắn, model mặc định) và in `resp.usage` để biết `cost` có sẵn hay cần `extra_body={"usage": {"include": True}}`. Ghi kết quả vào phần Ghi chú của phase này.
- [ ] Trong `LLM.complete`, lấy tiền theo thứ tự: `resp.usage.cost` nếu có; nếu không thì `litellm.completion_cost(completion_response=resp)` bọc trong try; nếu vẫn không có thì `None` và đặt cờ `self.cost_known = False`. Cộng vào `self.usage["cost_usd"]` (giữ 6 chữ số thập phân). Không viết bảng giá cứng trong code.
- [ ] Trong `pipeline._translate`, ghi thời điểm bắt đầu và kết thúc của OCR, lượt 0 và giai đoạn dịch. Ghi `result["timing"] = {"ocr_s", "glossary_s", "translate_s"}`. Nháp và soát chạy đan xen trong giai đoạn dịch nên chỉ có một thời gian chung; tiền vẫn tách riêng.
- [ ] Ghi `result["cost_usd"]` là tổng ba lượt, hoặc `null` kèm `result["cost_note"]` khi một lượt không biết giá. Dòng log cuối thêm `| ≈ X USD`.
- [ ] `tests/stub-llm.py`: thêm `"cost"` vào `usage` theo độ dài văn bản, để test offline thấy `cost_usd` khác 0.
- [ ] `eval/cost-table.py <result.json>...`: in một hàng mỗi file với cột tài liệu, số trang dịch, phút từng giai đoạn, USD từng lượt, tổng phút, tổng USD, token vào/ra.
- [ ] Thêm vào `TranslateResult` trong `client.ts`: `usage?: Record<"glossary" | "draft" | "review", { prompt_tokens: number; completion_tokens: number; calls: number; cost_usd?: number | null }>`, `cost_usd?: number | null`, `cost_note?: string`, `timing?: { ocr_s?: number; glossary_s?: number; translate_s?: number }`.
- [ ] `app/src/ui/run-cost.ts`: `summarizeCost(result)` trả về chuỗi tóm tắt kiểu "≈ 0,042 USD · 182 345 token vào / 61 020 ra · 6 phút 12 giây" (định dạng số `vi-VN`; tiền 3 chữ số có nghĩa, dưới 0,001 USD thì ghi "< 0,001 USD") và `costRows(result)` trả về một hàng cho mỗi lượt có lời gọi (Thuật ngữ, Nháp, Soát: token vào, token ra, số lần gọi, USD) cộng các dòng thời gian. Khi `cost_usd` là `null` hoặc không có (các `result.json` tạo trước phase này có `usage` nhưng không có `cost_usd`, ví dụ `samples/bert/bert-vi/`): tóm tắt ghi "chưa rõ giá" thay cho số tiền, vẫn hiện token. Khi `result.json` không có `usage` (bản rất cũ, ví dụ `spike/out/`): trả về chuỗi rỗng và không hàng nào, để thanh thông tin giữ như hiện nay. Lượt bị bỏ qua (dùng lại bảng thuật ngữ, `--no-review`) không có hàng.
- [ ] `InfoBar` trong `Notices.tsx`: nối tóm tắt sau phần ngày, model, trang hiện có; bọc trong `<details>` để bấm vào thì hiện bảng `costRows`. Không thêm màn hình, nút hay cài đặt mới. Ghi chú nhỏ trong bảng: số tiền lấy từ nhà cung cấp, là ước tính.
- [ ] `run-cost.test.ts`: kết quả đủ ba lượt, kết quả `cost_usd: null`, kết quả có `usage` nhưng không có `cost_usd`, kết quả không có `usage`, kết quả `--no-review` (không có hàng Soát), và định dạng số nhỏ.
- [ ] Chạy `uv run python tests/progress-json-smoke.py` và một lần stub hai trang theo README để kiểm không vỡ hợp đồng JSONL.

## Verification

- `uv run python tests/progress-json-smoke.py` qua.
- Chạy stub theo mục Phát triển của README, rồi `uv run python eval/cost-table.py /tmp/thu/result.json` in một hàng có cột USD khác 0 và ba cột thời gian.
- `cd app && npm test` (gồm `run-cost.test.ts`) và `npx tsc --noEmit` qua.
- Trong app thật (`npm run tauri dev`), mở bản dịch stub vừa tạo: thanh thông tin hiện tóm tắt tiền, token và thời gian; bấm vào hiện bảng ba lượt. Mở `samples/bert/bert-vi/` (có token, không có tiền): thanh thông tin hiện token và "chưa rõ giá", không vỡ.

## Risk Assessment

- Nếu OpenRouter không trả cost và LiteLLM không biết giá: cột USD là `null`. Phản ứng đã định: cho phép giá tùy chọn qua biến môi trường `PDF_TRANSLATE_PRICE_IN` / `PDF_TRANSLATE_PRICE_OUT` (USD mỗi triệu token) chỉ khi bước 1 chứng minh cần; ghi lý do trong Ghi chú.
- `extra_body` có thể bị `drop_params` bỏ với nhà cung cấp khác: chỉ gửi khi tiền tố model là `openrouter/`.

## Ghi chú

- Gọi thật ngày 2026-11-20: OpenRouter trả `usage.cost` mặc định (5,55e-06 USD cho lần gọi thử), kèm `cost_details`; thêm `extra_body={"usage": {"include": true}}` không đổi kết quả. Vì vậy không gửi `extra_body` và không cần biến giá `PDF_TRANSLATE_PRICE_IN/OUT`.
- `LLM._cost_of`: `usage.cost` của nhà cung cấp, rồi `litellm.completion_cost`, không có thì `None` và `cost_known = False`.
- Kiểm: stub 2 trang cho `cost_usd` 0,0122 và ba cột thời gian; `progress-json-smoke.py` qua; `npm test` 28 test qua (gồm `run-cost.test.ts` và `info-bar.test.tsx`); `tsc --noEmit` qua.
- Kiểm giao diện: `tauri dev` biên dịch và chạy được, nhưng không điều khiển được cửa sổ bản dev bằng computer-use (không phải app có bundle). Thay bằng `info-bar.test.tsx`, dựng `InfoBar` bằng `renderToStaticMarkup` với state thật; chưa xem bằng mắt trong cửa sổ app.
