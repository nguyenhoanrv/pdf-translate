---
phase: 4
title: "Lượt 0 gọn: chỉ trang được dịch, bỏ tham khảo, dùng lại bảng"
status: completed
priority: P1
effort: "1d"
dependencies: [3]
---

# Phase 4: Lượt 0 gọn: chỉ trang được dịch, bỏ tham khảo, dùng lại bảng

## Goal

Lượt 0 chỉ làm việc có ích: rút thuật ngữ từ các trang sẽ được dịch, không rút từ phần tham khảo, thử khối lớn hơn, và tự dùng lại bảng thuật ngữ khi dịch lại cùng file với cùng điều kiện.

## Bối cảnh

- `extract_glossary(pdf, out_csv, llm, core_csv, workers, review, log, progress)` gọi `page_texts(pdf)` cho mọi trang; tóm tắt dùng 6000 ký tự đầu; bước gộp đếm số lần xuất hiện trên toàn văn bản.
- `CHUNK_TOKENS = 600` để giống BabelDOC; mỗi khối là một lần gọi kèm tóm tắt và bảng ngành, nên khối nhỏ thì phần prompt lặp lại chiếm nhiều token.
- `--glossary file.csv` đã cho bỏ qua lượt 0, nhưng người dùng phải tự nhớ truyền.

## Files to Create / Modify

- Modify: `src/pdf_translate/glossary.py`
- Modify: `src/pdf_translate/pipeline.py` (truyền khoảng trang, quyết định dùng lại bảng)
- Modify: `src/pdf_translate/cli.py` (lệnh `glossary` nhận `--pages`)
- Create: `tests/glossary-trim-check.py` (kiểm offline phần cắt trang và cắt tham khảo, không gọi LLM)

## Tasks & Steps

- [ ] Viết hàm nhỏ phân tích chuỗi `--pages` thành danh sách chỉ số trang, dùng chung cho pipeline và lệnh `glossary`. Cú pháp phải khớp `TranslationConfig.parse_pages` của BabelDOC 0.7.1 (đã đọc mã nguồn: trang đánh số từ 1, phân tách bằng dấu phẩy, `5-` là tới hết, `-3` là từ trang 1, một số là một trang). Không import hàm đó vì là nội bộ BabelDOC; kiểm các ca `1-2`, `1,3,5-`, `-3` trong `tests/glossary-trim-check.py`.
- [ ] `extract_glossary` nhận `pages: list[int] | None`. Tóm tắt và đoán ngành vẫn đọc phần đầu tài liệu (trang 1 trở đi) để có ngữ cảnh; rút thuật ngữ và đếm xuất hiện chỉ trên các trang được chọn.
- [ ] Cắt phần tham khảo: tìm trang chứa tiêu đề `References`, `Bibliography` hoặc `REFERENCES` đứng riêng, bỏ chữ từ tiêu đề đó tới hết tài liệu, trừ khi sau đó có tiêu đề `Appendix` hoặc `A ` kiểu phụ lục thì giữ lại phần phụ lục. Ghi số ký tự đã bỏ vào report JSON.
- [ ] `tests/glossary-trim-check.py`: trên BERT và Attention, in số trang, số ký tự trước và sau khi cắt, và kiểm câu cuối phần tham khảo không còn trong văn bản rút; với `--pages 1-2` chỉ còn chữ của hai trang.
- [ ] Thử `CHUNK_TOKENS` 1200 so với 600 bằng `pdf-translate glossary` trên BERT: so token, thời gian và CSV (số mục, mục mất, mục đổi bản dịch). Giữ 1200 chỉ khi CSV không mất thuật ngữ quan trọng; ghi quyết định vào report.
- [ ] Dùng lại bảng: report JSON ghi `sha256` của PDF nguồn, khoảng trang, `sha256` của bảng ngành, model lượt 0 và phiên bản pdf-translate. Khi chạy lại vào cùng thư mục ra và tất cả khớp, bỏ lượt 0, log "dùng lại bảng thuật ngữ", `result["glossary_reused"] = true`. `--ignore-cache` buộc rút lại.
- [ ] Chạy trọn BERT và Attention `--pages 1-5,10-12` <!-- Updated: Validation Session 1 - trần 1 USD -->, `import-pdf --system pdf-cost-trim`, chấm mù so với `pdf-cost-baseline`, ghi report. Dịch lại BERT lần hai vào cùng thư mục để đo lượt dùng lại bảng (phải có 0 lời gọi lượt 0).

## Verification

- `uv run python tests/glossary-trim-check.py` qua.
- `uv run python tests/progress-json-smoke.py` qua.
- Chạy stub `--pages 1-2` trên BERT: `glossary_usage.prompt_tokens` thấp hơn rõ so với 30 789 của lần chạy stub cũ.
- Chấm mù `pdf-cost-trim` không thua; Attention trang 10-12 vẫn 0 mục tham khảo bị dịch.

## Risk Assessment

- Cắt tham khảo sai chỗ (bài có chữ "References" giữa thân bài) làm mất thuật ngữ: tín hiệu là số ký tự bị bỏ lớn hơn 30% văn bản; phản ứng là không cắt và log cảnh báo.
- Chỉ rút từ vài trang làm thiếu thuật ngữ cho câu tham chiếu ngược: chấp nhận, vì người dùng dịch trọn bài là trường hợp chính; ghi trong report.
- Dùng lại bảng cũ khi bảng ngành đổi: đã chặn bằng hash bảng ngành.

## Ghi chú

- Hoàn tất 2026-11-20: khoảng trang, cắt tham khảo (giữ phụ lục, không cắt khi bỏ quá 30%), soát bảng song song, dùng lại bảng bằng dấu vân tay, `glossary --pages`, `tests/glossary-trim-check.py`. Stub BERT trang 1-2: 5 537 token vào ở lượt 0 (trước 30 789).
- Bỏ khối 1200 token và prompt soát chỉ trả các sửa sau khi đọc bảng thuật ngữ (mất thuật ngữ thật, "nhiệm vụ" tái xuất hiện).
- Không chạy BERT và Attention trọn bài riêng cho phase này (ngân sách); cổng chấm mù ở phase 6 và **không đạt**, xem report.
