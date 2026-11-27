---
phase: 1
title: "Bộ chấm và bài mẫu mới"
status: done
priority: P2
effort: "4h"
dependencies: []
---

# Phase 1: Bộ chấm và bài mẫu mới

## Goal

Có đủ đoạn mẫu chứa câu rào đón, hai nghĩa của "we" và tham chiếu Hình/Bảng/Phương trình, một script kiểm máy các luật đó, và số gốc của prompt hiện tại.

## Files to Create / Modify

- Create: `samples/<slug-bai-moi>/<ten>.pdf` và `samples/<slug-bai-moi>/LICENSE.txt` (nguồn, giấy phép CC BY, URL)
- Create: `eval/prompts/vi-current.txt` (phần system là nguyên văn `src/pdf_translate/prompts/system-vi.txt`; phần `---USER---` lấy từ `eval/prompts/vi-layer-v1.txt` bỏ mục "## Luật" trùng lặp, giữ glossary, đầu ra và `{text}`)
- Create: `eval/style-check.py`
- Modify: `eval/blind-eval.py` (danh sách `PASSAGES` dòng 24-36: thêm đoạn mới, mỗi đoạn có nhãn kiểm)
- Modify: `eval/review-seeded.py` (thêm loại lỗi gieo `hedge`)

## Tasks & Steps

1. Chọn một bài khoa học hoặc y sinh giấy phép CC BY (PLOS ONE, eLife hay PMC open access), 8-15 trang, có lớp chữ, có câu rào đón ("may", "suggest", "likely", "associated with"), có "we" theo cả hai nghĩa và có tham chiếu Figure/Table. Hỏi người dùng trước khi tải (tên file, nguồn, dung lượng).
2. Thêm 8-10 đoạn vào `PASSAGES`: ít nhất 4 đoạn rào đón hoặc tương quan, 2 đoạn "we" là nhóm tác giả, 2 đoạn "we" dẫn người đọc (lấy được từ Attention trang 9 "we observe" hoặc bài mới), 2 đoạn có "Figure/Table/Eq.". Gắn nhãn kiểm cho từng đoạn trong một dict riêng trong `style-check.py`, khóa bằng id đoạn, để không đổi khuôn `passages.json` mà các lệnh `render`/`score` đang dùng.
3. `uv run python eval/blind-eval.py build` để tạo lại `eval/passages.json`; kiểm tra mười đoạn cũ không đổi chữ.
4. Viết `eval/style-check.py <outputs.json>`: với mỗi đoạn có nhãn, kiểm:
   - `hedge`: bản dịch chứa ít nhất một dấu rào đón tiếng Việt ("có thể", "cho thấy", "gợi ý", "nhiều khả năng", "có liên quan", "có vẻ") và không chứa từ khẳng định quá mức ("chứng minh", "khẳng định", "gây ra" khi nguồn là "associated with"/"correlat").
   - `we-author`: có "chúng tôi", không có "chúng ta".
   - `we-reader`: không có "chúng tôi" (chấp nhận "ta", "chúng ta" hoặc câu không chủ ngữ).
   - `refs`: số lần "Hình N"/"Bảng N"/"Phương trình N" bằng số lần "Figure/Fig. N"/"Table N"/"Eq./Equation N" trong nguồn, và không còn "Figure"/"Table" tiếng Anh.
   - Tỉ lệ độ dài ký tự bản dịch so với nguồn, in trung bình.
   In bảng đạt/không đạt theo đoạn và tổng số đạt; thoát mã 1 khi có đoạn không đạt.
5. Thêm loại lỗi gieo `hedge` vào `review-seeded.py`: với bản đúng có "có thể" thì bỏ "có thể", với bản đúng có "cho thấy" thì đổi thành "chứng minh"; ca đạt khi bản sau soát có lại dấu rào đón.
6. Chạy số gốc: `blind-eval.py translate --system vi-current`, `style-check.py eval/outputs/vi-current.json`, `review-seeded.py --system vi-current`. Ghi số token vào mỗi đoạn và tiền vào report.

## Verification

- `uv run python eval/blind-eval.py build` in đủ số đoạn, không có dòng "KHÔNG TÌM THẤY".
- `uv run python eval/style-check.py eval/outputs/vi-current.json` chạy được và in bảng; prompt hiện tại được phép trượt (đó là số gốc).
- `uv run python eval/review-seeded.py --system vi-current` có thêm dòng cho loại `hedge`; các loại cũ không tụt so với số trong `plan.md`.

## Risks

- Bài mới có thể làm lượt 0 rút thuật ngữ y sinh không có trong glossary AI; không ảnh hưởng chấm đoạn vì `blind-eval` dùng glossary viết sẵn trong phần user.
- Nhãn kiểm bằng từ khóa có thể bắt nhầm; khi một ca không đạt, đọc tay trước khi coi là lỗi của prompt và ghi lại vào report.
