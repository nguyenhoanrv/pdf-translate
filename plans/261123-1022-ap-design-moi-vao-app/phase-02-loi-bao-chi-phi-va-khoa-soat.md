---
phase: 2
title: "Lõi: sổ lần chạy, chi phí trực tiếp, nhật ký soát, tiêu đề, dịch tiếp"
status: pending
priority: P1
effort: "16h"
dependencies: []
---

# Phase 2: Lõi: sổ lần chạy, chi phí trực tiếp, nhật ký soát, tiêu đề, dịch tiếp

## Mục tiêu

Lõi Python cung cấp đủ dữ liệu thật cho giao diện mới: tiền đã tốn trong lúc dịch, sổ ghi mọi lần chạy, nhật ký lượt soát gắn với đoạn và lần chạy, tiêu đề bài, mục lục từ nhãn bố cục, và dịch tiếp sau lỗi không trả tiền hai lần. Kèm lệnh kiểm kết nối cho Màn chào và lệnh xuất highlight 4 màu.

## Bối cảnh đã kiểm (red team 2026-11-24)

- Lõi ghi đè `cost_usd`, `usage`, `finished_at` ở gốc `result.json` sau mỗi lần dựng lại hoặc dịch thêm (`pipeline.py:306-314`, `330-336`, `book.py:286-301`); lần chạy lỗi không để lại số tiền (`pipeline.py:663`, `181-183`). Vì vậy cần sổ lần chạy riêng.
- `Progress` tạo ở `cli.py:55`, trước khi `_translate` tạo ba `LLM` (`pipeline.py:549-552`); dịch thêm phát sự kiện "Ghép trang…" sau khi `_run` trả về (`book.py:207-212`).
- `review.jsonl` mở chế độ ghi nối, không bao giờ xóa (`review.py:231`, `pipeline.py:647`), dịch thêm nối file cũ (`book.py:265-268`), dựng lại toàn bộ thay cả file (`pipeline.py:291-300`). Có năm chỗ ghi dòng `changed`/`rejected` (`review.py:255, 268, 270, 287, 304`); chỗ 304 là đường soát một đoạn, không ghi `reason`.
- `proxy_stats.reviewed`/`rejected` đếm theo lô, `changed` đếm theo đoạn (`review.py:240-246, 300-306`).
- Bộ nhớ dở dang bị xóa khi lỗi hoặc hủy (`pipeline.py:197, 208`).
- Tiêu đề: dòng chữ lớn nhất trang 1 thường là dấu arXiv xoay dọc; tiêu đề BERT trải hai dòng. BabelDOC đã gắn `layout_label: "title"` cho đoạn tiêu đề và tiêu đề mục (36 mục với BERT).

## File

- Sửa: `src/pdf_translate/events.py`: `progress` và `stage` mang thêm `cost_usd`. Giữ câu "Trường mới chỉ được thêm" (đây là trường thêm).
- Sửa: `src/pdf_translate/pipeline.py`, `src/pdf_translate/book.py`, `src/pdf_translate/llm.py`: bộ cộng chi phí theo lần chạy; sổ `runs.jsonl`; tiêu đề; giữ bộ nhớ dở dang.
- Sửa: `src/pdf_translate/review.py`: `run_id`, `source_key` ở cả năm chỗ ghi; `reason` cho đường soát một đoạn; bộ đếm theo đoạn.
- Sửa: `src/pdf_translate/parmap.py`: mỗi đoạn trong `paragraphs.json` có `layout_label`.
- Sửa: `src/pdf_translate/annotate.py`: `notes.json` `version: 2`, màu theo `color`.
- Sửa: `src/pdf_translate/cli.py`: lệnh con `check`.
- Sửa: `README.md` (gốc): hợp đồng sự kiện, `result.json`, `runs.jsonl`, `review.jsonl`, lệnh `check` (theo yêu cầu ở `app/src/translate/client.ts:2`).
- Sửa: test trong `tests/`, gồm `tests/annotate-check.py` và kiểm sự kiện của `progress-json-smoke.py`.

## Yêu cầu

1. **Chi phí trực tiếp.** `Progress` có setter `set_cost_source(fn)`; `_translate` đăng ký hàm đọc tổng `cost_usd` của ba `LLM` (đúng công thức ở `pipeline.py:663-669`) ngay sau khi tạo chúng, và khi xong thì chốt tổng thành số cố định. Lớp `book` phát mọi sự kiện sau `_run` bằng tổng đã chốt. Đọc `usage` không lấy `_lock` (`_throttle` ngủ khi giữ khóa); phép cộng đã có khóa. `cost_usd` không giảm qua các sự kiện; sự kiện cuối trước `done` bằng `result.cost_usd`. `null` khi nhà cung cấp không báo giá.
2. **Sổ lần chạy `runs.jsonl`** trong thư mục kết quả, chỉ ghi nối, không bao giờ xóa. Mỗi lần chạy (dịch, dịch thêm, dựng lại, lỗi, bị hủy) ghi đúng một dòng trong `finally`: `run_id`, `kind` (`translate|append|rebuild`), `status` (`ok|error|cancelled`), `started_at`, `finished_at`, `model`, `review_model`, `pages` (chuỗi trang), `page_count`, `chars` (số chữ nguồn đã gửi dịch), `usage` ba lượt (`glossary`, `draft`, `review`, mỗi lượt có token và `cost_usd`), `cost_usd`, `timing` từng bước (`ocr_s`, `glossary_s`, `translate_s`, `map_s`), `reviewed_items`, `changed_items`. `result.json` ghi thêm `run_id` của lần chạy tạo ra nó và `run_ids`: danh sách các lần chạy còn góp vào bản dịch hiện tại (dịch thường đặt lại danh sách; dịch thêm và dựng lại nối thêm), để app lọc `review.jsonl` đúng bản đang mở.
3. **`review.jsonl`**: mọi dòng có `run_id`; dòng `changed` và `rejected` có `source_key` ở cả năm chỗ ghi (chỗ 304 lấy khóa từ đoạn nguồn đang soát); đường soát một đoạn ghi `reason` như đường theo lô. Dịch thường (không phải dịch thêm) xóa file ở đầu lần chạy. Dựng lại toàn bộ nối log mới vào log cũ thay vì `os.replace`, như `book.py` làm.
4. **Bộ đếm theo đoạn**: `proxy_stats` thêm `reviewed_items` và `changed_items` (đếm theo đoạn), giữ các trường cũ.
5. **`paragraphs.json`** ghi `layout_label` cho mỗi đoạn (lấy từ IL của BabelDOC).
6. **Tiêu đề**: `result.json` có `title` (ghép các đoạn `layout_label: "title"` liền nhau đầu tiên trên trang 1; không có thì metadata PDF nếu khác tên file; không có nữa thì `null`) và `title_vi` (phần dịch của chính các đoạn đó, `null` khi không có). Không gọi LLM thêm. <!-- Updated: Validation Session 1 - lõi ghi tên bài tiếng Việt -->
7. **Dịch tiếp sau lỗi hoặc hủy** (anh chốt 2026-11-24): không xóa bộ nhớ dở dang. Lõi lưu các đoạn đã dịch xong (và các khối thuật ngữ đã rút xong) vào thư mục kết quả kèm dấu vân tay của lần chạy (`fingerprint` hiện có: PDF, trang, bảng thuật ngữ, model, lượt soát). Lần chạy sau cùng dấu vân tay dùng lại chúng trước khi gọi LLM, kể cả khi có chỗ sửa tay và khi dịch thêm theo chương. Khác dấu vân tay hoặc bật "Dịch lại từ đầu" thì bỏ phần dở dang. Khi lần chạy xong thì xóa phần dở dang.
8. **Lệnh `pdf-translate check --env-file <file> [--model <m>]`**: đọc cấu hình, gọi một yêu cầu rẻ nhất tới model qua LiteLLM, in một dòng JSON `{ok, model, latency_s, price_known, error}`; `error` đã qua `redact`. Không in key.
9. **Ghi chú 4 màu**: `notes.json` lên `version: 2`, mỗi highlight có `color` bắt buộc (`yellow|blue|red|green`); `annotate.py` từ chối phiên bản khác với thông báo rõ, đặt màu chú thích PyMuPDF đúng RGB của token phase 1.

## Bước làm

1. Dò `pipeline.py` (`_run`, `_translate`, `_rebuild`, `_rebuild_nothing`), `book.py` (`_commit`, `segment_of`), `review.py` (năm chỗ ghi) trước khi sửa.
2. Làm theo thứ tự yêu cầu 1 → 9, mỗi khối một commit.
3. Test: chuỗi sự kiện JSONL có `cost_usd` không giảm và khớp `result.json` cho dịch thường, dịch thêm, dựng lại theo trang; `runs.jsonl` có dòng cho lần chạy lỗi và bị hủy (giả lập lỗi giữa chừng); `review.jsonl` có `run_id`/`source_key` ở cả năm đường, bị xóa khi dịch thường, được nối khi dựng lại; tiêu đề lấy đúng từ fixture có `layout_label`; dịch tiếp: chạy hủy giữa chừng rồi chạy lại cùng dấu vân tay thì số lần gọi LLM giảm đúng bằng phần đã xong; `check` với model giả trả JSON đúng dạng và không lộ key.

## Nghiệm thu

- `uv run pytest` qua.
- Chạy thật `uv run pdf-translate <bài ngắn> --pages 1 --progress-json` (báo anh số tiền ước tính trước): `cost_usd` tăng dần, dòng cuối khớp `result.json` và dòng trong `runs.jsonl`.
- Hủy một lần chạy thật giữa chừng rồi chạy lại: tổng tiền hai lần xấp xỉ một lần chạy trọn.

## Rủi ro

- Nhà cung cấp không trả giá: `cost_usd` là `null`, app hiện "chưa rõ". Không ước lượng thay.
- Dịch tiếp dựa vào cache SQLite của pdf2zh_next cho phần dựng PDF; nếu cổng proxy đổi làm trượt cache thì vẫn đúng nhờ bộ nhớ đoạn của lõi, chỉ chậm hơn. Dấu hiệu hỏng: lần chạy lại gọi LLM cho đoạn đã có trong phần dở dang; khi đó dừng và báo anh.
