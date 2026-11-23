---
phase: 1
title: "Spike ghép trang"
status: completed
priority: P1
effort: "1.5d"
dependencies: []
---

# Phase 1: Spike ghép trang

## Goal

Chứng minh rằng trang do BabelDOC dịch cho một dải con ghép được vào PDF mono và dual của cả cuốn mà chữ, mục lục PDF, link, kích thước file và bản đồ đoạn đều đúng, trước khi viết phần còn lại.

## Files to Create / Modify

- Create: `spike/ghep-trang/splice-spike.py` (script thử, không vào package)
- Create: `plans/reports/spike-261123-ghep-trang.md`

`optimization.pdf` nằm ở `~/Documents/`, ngoài repo; script nhận đường dẫn qua tham số và không chép file vào repo.

## Tasks & Steps

1. Chạy pipeline thật với stub LLM (`tests/stub-llm.py`) trên `optimization.pdf` vào các thư mục riêng: chương 1 (dải theo mục lục), chương 2, và một lần liền hai chương (`--pages` gộp). Ghi thời gian từng lần.
2. <!-- Red team: thay trang làm hỏng mục lục -->Thử hai cách ghép, cả hai đều làm trên bản sao trong thư mục tạm:
   - **a.** Cách của `tocpage/render.py` (`delete_page` + `insert_pdf(..., links=False)` + `restore_links`), sau đó dựng lại mục lục bằng `set_toc(<toc của bản gốc>)` và gắn lại các link trỏ vào trang đã thay. PyMuPDF 1.28.2 xóa mục lục và link trỏ tới trang bị xóa (đã thấy khi rà soát trên `optimization.vi.mono.pdf`).
   - **b.** Thay nội dung tại chỗ: giữ nguyên đối tượng trang, chỉ thay `/Contents` và `/Resources`, để mục lục và link trỏ vào trang không bị đụng.
3. Đo trên file ghép của từng cách:
   - số trang và kích thước mỗi trang bằng bản gốc;
   - chữ (`get_text`) của mọi trang chương 1 giống hệt file chương 1, của chương 2 giống file chương 2, các trang còn lại giống file trước khi ghép;
   - **mục lục PDF giống hệt bản gốc** (`get_toc()` so từng mục, kể cả số trang);
   - link: so với số link của file trước khi ghép (BabelDOC tự bỏ phần lớn link của bản gốc, nên mốc là file trước khi ghép, không phải bản gốc); link trên trang không thay vẫn trỏ đúng;
   - <!-- Red team: kích thước sau 29 chương -->kích thước file sau 1, 2, 3, 5 lần ghép, rồi ngoại suy tới 29 chương; thử `garbage=3/4`, `deflate` và `subset_fonts()` khi lưu;
   - file mở được bằng PyMuPDF và bằng pdf.js của app (script Node nạp `pdfjs-dist` như kiểm CSP trước đây).
4. Gộp `paragraphs.json` của hai lần bằng `parmap.merge_records(..., replace_pages=<trang chương 2>)` và kiểm mọi bản ghi của chương 2 có `source_key` trong `translations.json` gộp.
5. <!-- Red team: ranh giới giữa trang -->Ranh giới: so lần dịch riêng với lần dịch liền ở (a) ranh giới chương 1 / chương 2, (b) một ranh giới mục cấp 2 nằm giữa trang (ví dụ "Minima" / "Optimality Conditions" cùng trang 30), (c) một ranh giới giữa hai dải gõ tay (ví dụ 50–55 rồi 56–60). Ghi các đoạn khác nhau (BabelDOC gộp đoạn qua trang: `parmap.py:101,115` có `cross_page`).
6. Đo thời gian ghép và lưu trên 634 trang.

## Gate (đạt hết thì làm cách B; trượt thì lùi về cách A)

- Có ít nhất một cách ghép cho chữ, số trang, **mục lục PDF** và link đúng như bước 3; file mở được bằng PyMuPDF và pdf.js.
- Kích thước ngoại suy sau 29 chương không lớn hơn 1,5 lần file dịch liền một lần cùng các trang đó.
- Ghép và lưu mất dưới 30 giây.
- Ranh giới: viết được một quy tắc đơn giản cho đoạn vắt trang (ví dụ phần mới luôn dịch lại trang ranh giới, hoặc ranh giới luôn ở đầu trang); ghi quy tắc vào báo cáo.

## Verification

- `uv run python spike/ghep-trang/splice-spike.py <đường dẫn optimization.pdf>` in từng mục của Gate và kết quả.
- Báo cáo `plans/reports/spike-261123-ghep-trang.md` ghi số đo, cách ghép được chọn, quyết định B hay A, và quy tắc ranh giới.

## Risk Assessment

- Chỉ dual trượt (đổi chỗ hai nửa): dùng `_first_is_source` (`tocpage/render.py:283`); không phải lý do lùi về A.
- Cả hai cách đều không giữ được mục lục: dựng lại mục lục từ bản gốc ở bước cuối mỗi lần ghép (`set_toc`) là đủ cho app; chỉ lùi về A nếu cả cách đó cũng hỏng.
