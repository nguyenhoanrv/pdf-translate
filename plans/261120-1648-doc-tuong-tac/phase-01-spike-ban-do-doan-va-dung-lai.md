---
phase: 1
title: "Spike bản đồ đoạn và dựng lại"
status: completed
priority: P1
effort: "1.5d"
dependencies: []
---

# Phase 1: Spike bản đồ đoạn và dựng lại

## Goal

Trả lời bằng số đo các câu hỏi mà phase 3 và phase 8 phụ thuộc: lấy khung đoạn của cả hai bên từ đâu, nối một đoạn trong bản đồ với chữ nguồn mà proxy nhận bằng khóa nào, và dựng lại sau khi sửa có thể không gọi LLM hay không.

## Đã biết khi lập plan (không cần đo lại)

- Cache BabelDOC khóa theo cả prompt gửi LLM (`babeldoc/translator/translator.py:148-150`), không theo từng đoạn. Với `--ignore-cache`, BabelDOC bỏ qua cả `cache.get` lẫn `cache.set` (`translator.py:127-138`), nên dựng lại phải dựa vào proxy chứ không dựa vào cache BabelDOC.
- Bật debug thì BabelDOC đổi tên file kết quả thành `<tên>.debug.vi.mono.pdf` (`babeldoc/format/pdf/high_level.py:945-962`). Pipeline (`pipeline.py:252,260,371,380-385`) và `recents.rs:69-72` đang tìm đúng `<tên>.vi.*.pdf`.
- Ở chế độ debug, thư mục làm việc là `~/.cache/babeldoc/working/<tên file>` (`translation_config.py:311-317`): dùng chung cho mọi file cùng tên, không bao giờ bị xóa.
- Chữ nguồn proxy nhận (`input` trong lô, `review.py:119-123`) chứa placeholder `{vN}` và thẻ `<style>` (`review.py:61,68`). Prompt được dựng trong phần Rust của BabelDOC, không nằm trong IL.

## Câu hỏi phải trả lời

1. Chạy BERT (`samples/bert/bert.pdf`, 16 trang) với `-- --debug` qua stub LLM (`tests/stub-llm.py`): IL (`il_translated.json`, `typsetting.json`) có đủ khung đoạn gốc, chữ gốc, chữ dịch và khung sau khi xếp chữ dịch không? Tọa độ có cùng hệ với trang của `*.vi.mono.pdf` không (gốc tọa độ, đơn vị, CropBox)?
2. Bật debug còn làm gì khác ngoài đổi tên file: vẽ thêm khung gỡ lỗi vào PDF, ghi thêm file, tốn thêm bao nhiêu thời gian? So `pdftotext` và ảnh render trang 1, 5, 10 với một lần chạy không debug.
3. Có lấy được IL mà **không** bật `debug` không (truyền `working_dir` riêng hoặc stage capture qua pdf2zh_next)? Nếu bắt buộc phải bật debug: đặt được thư mục làm việc riêng cho từng lần chạy (`<out>/.babeldoc-work/`) không?
4. **Khóa nối:** chữ đoạn trong IL có giống từng byte với `input` mà proxy nhận không? Nếu không, nối hai bên bằng cách nào (thứ tự đoạn trong trang, bỏ placeholder rồi so, hay để proxy ghi `source_key` rồi `parmap` khớp theo vị trí)?
5. Phương án dự phòng khi IL không dùng được: dựng bản đồ từ lớp chữ của hai PDF (`pymupdf` `get_text("blocks")`) rồi ghép theo vị trí. Đo tỷ lệ đúng trên 3 trang.
6. Dựng lại với `--ignore-cache`, proxy trả mọi đoạn từ một bộ nhớ dịch trong tiến trình (bản vá tạm trong `review.py`): mất bao lâu trên BERT, có request nào tới LLM không, và chữ nguồn có giữ nguyên giữa hai lần chạy không (placeholder có bị đánh số lại không)?
7. Bảng thuật ngữ nằm trong prompt của mọi lô hay chỉ các thuật ngữ khớp với lô? (Xem request bằng `--dump` của proxy.)

## Files

- Create: `plans/reports/spike-261121-ban-do-doan-va-dung-lai.md` (báo cáo, số đo, quyết định)
- Create tạm, không commit: script thử trong scratchpad
- Không sửa mã trong `src/` hay `app/` ở phase này. Bản vá thử `review.py` phải được hoàn tác.

## Steps

1. Bật stub LLM, chạy BERT hai lần (debug và không debug) vào hai thư mục kết quả khác nhau, ghi thời gian.
2. Ghi lại đường dẫn thư mục làm việc, đọc cấu trúc IL (khóa cấp trên, một đoạn mẫu).
3. Viết script nhỏ vẽ khung đoạn từ IL lên ảnh trang gốc và trang mono (trang 1, 5, 10), xem bằng mắt.
4. So PDF debug và không debug, liệt kê file thừa và chênh lệch thời gian.
5. Ghi `input` của từng lô bằng `--dump`, so với chữ đoạn trong IL, trả lời câu 4.
6. Vá tạm proxy trả từ bộ nhớ, chạy lại với `--ignore-cache`, đo thời gian và đếm request tới LLM, rồi hoàn tác.
7. Viết báo cáo cùng các quyết định ở mục dưới.

## Quyết định phải chốt trong báo cáo

- Nguồn bản đồ đoạn: IL (có hoặc không bật debug), ghép theo vị trí, hay kết hợp. Trang ảnh lấy từ `imagepage-cache.json`, trang mục lục lấy từ các hàng của `tocpage`.
- Cách lấy IL an toàn: thư mục làm việc riêng mỗi lần chạy và cách đổi tên file `*.debug.*` nếu phải bật debug.
- Khóa nối giữa đoạn trong bản đồ và `input` của proxy (`source_key`).
- Cách dựng lại: `--ignore-cache` cộng proxy trả từ bộ nhớ dịch và ghi đè (mặc định của plan), hay cách khác nếu số đo bác bỏ.
- Đoạn nào bị coi là bị ảnh hưởng khi sửa thuật ngữ (đoạn chứa thuật ngữ nguồn, không phân biệt hoa thường).

## Verification

- Báo cáo có số đo cho cả 7 câu hỏi, cùng ảnh khung đoạn trên 3 trang.
- `git status` không có thay đổi trong `src/` và `app/`.

## Risk Assessment

- IL không có khung của chữ dịch sau khi xếp: dùng khung đoạn gốc cho cả hai bên (bản dịch đặt trong khung gốc). Đo độ lệch trên 3 trang.
- Dựng lại không cần LLM nhưng vẫn quá 2 phút (layout model chạy lại): ghi số đo vào báo cáo. Phase 8 giữ tiêu chí 2 phút và dừng để hỏi người dùng nếu không đạt.
- Không nối được đoạn với `input` của proxy: dừng plan, hỏi người dùng, vì sửa tay (phase 8) phụ thuộc vào khóa này.
- Không có cách nào lấy bản đồ đáng tin (IL không dùng được và ghép vị trí dưới 95%): dừng plan, hỏi người dùng.

<!-- Updated: Red Team 2026-11-21 - thêm câu hỏi về đổi tên file debug, thư mục làm việc, khóa nối source_key -->
