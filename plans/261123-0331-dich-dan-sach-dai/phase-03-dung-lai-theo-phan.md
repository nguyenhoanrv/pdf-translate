---
phase: 3
title: "Dựng lại theo trang bị ảnh hưởng"
status: completed
priority: P1
effort: "2d"
dependencies: [2]
---

# Phase 3: Dựng lại theo trang bị ảnh hưởng

## Goal

<!-- Red team: đơn vị dựng lại là trang, không phải cả phần -->
`--rebuild` chỉ chạy lại các trang có đoạn mà bản dịch trong PDF khác bản dịch đáng có (sửa tay, khôi phục, thuật ngữ đã sửa), mở rộng theo quy tắc ranh giới của spike, rồi ghép vào cuốn sách qua đường của phase 2. Trang không bị ảnh hưởng giữ nguyên file.

## Files to Create / Modify

- Modify: `src/pdf_translate/pipeline.py` (`_rebuild`)
- Modify: `src/pdf_translate/edits.py` (tính trang bị ảnh hưởng)
- Modify: `tests/rebuild-check.py`
- Modify: `README.md:50` (mô tả dựng lại)

## Tasks & Steps

1. <!-- Red team: chỗ sửa cũ, khôi phục, thiếu bản đồ -->Tính tập trang bị ảnh hưởng bằng cùng quy tắc với `pendingChanges` của app (`app/src/state/edits.ts:192-213`), để số "thay đổi chưa dựng lại" và việc lõi làm luôn khớp nhau:
   - đoạn có chỗ sửa tay mà `dst_raw` trong `paragraphs.json` khác bản sửa (chỗ sửa đã áp rồi thì không tính);
   - đoạn không có chỗ sửa mà `dst_raw` khác bộ nhớ dịch (đã khôi phục bản máy dịch);
   - đoạn có chữ nguồn chứa thuật ngữ trong `changed_terms(user, applied)`, cùng cách so với `TranslationMemory.drop_matching`;
   - mọi đoạn khác có cùng `source_key` với các đoạn trên (chỗ sửa khóa theo chữ nguồn).
2. `paragraphs.json` thiếu, hỏng, hoặc `book_rev` không khớp `result.json`: coi mọi trang đã dịch là bị ảnh hưởng (dựng lại toàn bộ như hiện nay). Không bao giờ ghi `glossary-user.applied.json` mà không dựng lại trang chứa thuật ngữ.
3. Mở rộng tập trang theo quy tắc ranh giới của spike, rồi chạy phần đó bằng đường của phase 2 với bộ nhớ phát lại (`replay_memory`), ghép và commit một lần. Lần này được ghi `applied` (chỉ dựng lại mới dùng hết chỗ sửa thuật ngữ).
4. Không có trang nào bị ảnh hưởng: không chạy BabelDOC; chỉ ghi `applied` khi không có thuật ngữ nào đổi, và ghi `result.json`.
5. `segments` không đổi khi dựng lại (chi phí của lần đầu không bị thay bằng chi phí phát lại gần 0); `first_run` lấy từ `segments[0]` khi có `segments`.
6. Bản dịch chỉ có một phần (tài liệu ngắn, bản dịch cũ) vẫn qua cùng đường; kết quả phải như dựng lại hiện nay.

## Verification

- `tests/rebuild-check.py` thêm các ca, trên bản dịch hai phần (trang 1–2 và 3–4 của BERT):
  - sửa một đoạn ở trang 1 rồi dựng lại: chỉ trang chứa đoạn đó (mở rộng theo quy tắc ranh giới) chạy BabelDOC; chữ trang 3–4 giữ nguyên (mã của lần chạy cũ còn nguyên); `llm_items` 0;
  - sửa thêm một đoạn ở trang 3 rồi dựng lại lần nữa: chỉ trang 3 chạy lại, trang 1 không chạy lại vì chỗ sửa đã áp;
  - khôi phục bản máy dịch cho đoạn ở trang 1: trang 1 chạy lại, và sau đó không còn thay đổi nào đang chờ;
  - thuật ngữ chỉ có ở trang 3–4: chỉ các trang đó chạy lại;
  - xóa `paragraphs.json` rồi dựng lại: mọi trang đã dịch chạy lại;
  - dịch thêm rồi dựng lại: `first_run` và `segments` đúng.
- Mọi ca cũ của `rebuild-check.py` vẫn qua.

## Risk Assessment

- Đoạn cùng chữ nguồn nằm ở nhiều trang (tiêu đề chạy): mọi trang đó được dựng lại; đúng nhưng chậm hơn. Ghi vào docs.
- Quy tắc của lõi lệch với `pendingChanges` của app: test dùng chung một bộ ca (fixture JSON) cho cả `rebuild-check.py` và `edits.test.ts`.
