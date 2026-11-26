---
title: "Giảm kích thước lõi đóng gói của app"
description: "Đưa lõi Python đóng gói trong app từ 1.344 MB xuống khoảng 670 MB (nén khoảng 290 MB) bằng cách cắt phần không dùng ở bước build, vá nhỏ để BabelDOC chỉ cần font tiếng Anh và không cần skimage, và đổi litellm sang litellm-core, không mất tính năng."
status: pending
priority: P1
effort: "17h"
branch: main
tags: [packaging, infra, backend]
blockedBy: []
blocks: []
created: 2026-11-26
---

# Giảm kích thước lõi đóng gói của app

## Overview

Phase 4 của plan `261126-0321-linux-dong-goi-core-toc-do-ocr` đặt mục tiêu ≤ 700 MB nhưng lõi ra 1.344 MB (nén gzip 573 MB, xz 435 MB); app Tauri không có lõi chỉ 6 MB. Báo cáo `plans/reports/brainstorm-261126-2056-giam-kich-thuoc-build.md` đã đo từng khối và cắt thử trên một bản sao: còn 671 MB thô, 291 MB nén. Plan này biến các bước cắt thử đó thành thay đổi thật, kèm vá để lõi vẫn chạy và bài kiểm chứng minh không mất đường nào.

Bằng chứng chính (đo 2026-11-26 trên lõi hiện tại): font CJK 220 MB không dùng khi dịch sang tiếng Việt; `.pyc` 160 MB nằm cạnh `.py`; skimage + scipy + networkx 99 MB chỉ để BabelDOC gọi `structural_similarity`; `strip -x` bớt 69 MB nhưng phải ký ad-hoc lại (không ký thì macOS giết tiến trình khi import `cv2`); model RapidOCR có hai bản cùng md5 (30 MB); khoảng 75 MB gói không được nạp ở ba đường dịch.

## Goals

| # | Goal | Priority |
|---|------|----------|
| 1 | Lõi đóng gói ≤ 700 MB thô và ≤ 320 MB nén gzip (đích khoảng 670 và 290) | P1 |
| 2 | Lõi đóng gói vẫn chạy đủ các đường: dịch PDF có chữ, PDF scan, trang ảnh; `glossary`, `ocr`, `annotate`, `assist`, `check`; môi trường sạch, chặn mạng | P1 |
| 3 | Thời gian chạy không xấu đi ngoài lần mở đầu (chậm thêm ≤ 5 giây một lần do biên dịch `.pyc`) | P2 |

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Bài kiểm lõi đóng gói sạch và bản ghi module](./phase-01-bai-kiem-loi-dong-goi-sach.md) | Pending |
| 2 | [Cắt gọn trong build-core.sh](./phase-02-cat-gon-trong-build-core.md) | Pending |
| 3 | [Đổi sang litellm-core](./phase-03-doi-sang-litellm-core.md) | Pending |
| 4 | [Chỉ mang font tiếng Anh của BabelDOC](./phase-04-chi-mang-font-tieng-anh.md) | Pending |
| 5 | [Thay skimage bằng hàm SSIM nhỏ](./phase-05-thay-skimage-bang-ssim.md) | Pending |
| 6 | [Cắt gói không được nạp, đo kết quả, cập nhật tài liệu](./phase-06-cat-goi-khong-nap-va-do-ket-qua.md) | Pending |

Phụ thuộc: phase 1 trước tất cả (mọi phase sau kiểm bằng nó). Phase 2 đến 5 làm tuần tự vì cùng sửa `app/scripts/build-core.sh`. Phase 6 làm cuối vì bản ghi module chỉ đúng sau khi phụ thuộc (phase 3) và gói bị thay (phase 5) đã chốt.

## Không làm trong plan này

- Bỏ hẳn litellm để gọi thẳng SDK `openai`, tách lõi ra tải ở lần mở đầu, phát hành `.dmg` nén LZMA: là quyết định kiến trúc riêng, chờ người dùng chốt đích kích thước.
- Ký, notarize, bản universal hay Intel, bản Linux của app.
- Lượng tử hoá hay đổi model DocLayout và RapidOCR; tự build OpenCV không có ffmpeg; nén `site-packages` thành zip.

## Success Criteria

- [ ] `tests/bundled-core-check.sh` đạt mọi đường trên lõi cuối cùng, cả khi trỏ vào lõi nằm trong `PDF Translate.app` đã build.
- [ ] Kích thước lõi cuối ≤ 700 MB thô, ≤ 320 MB nén gzip; số đo từng phase ghi trong báo cáo.
- [ ] Các bài kiểm có sẵn của lõi và `cargo test` trong `app/src-tauri` vẫn đạt.
- [ ] Bài kiểm mới: bảng font chỉ còn họ tiếng Anh và vẫn đủ glyph tiếng Việt; hàm SSIM thay thế khớp skimage trong sai số 1e-9.
- [ ] README, `app/README.md` và đầu `build-core.sh` ghi kích thước mới và các thứ đã cắt.

## Rủi ro chính

- **Bản vá font phải tới tiến trình con.** pdf2zh_next chạy BabelDOC trong tiến trình con `multiprocessing` (macOS mặc định spawn). Phase 4 kiểm điều này trước khi làm tiếp và có đường dự phòng.
- **Gói bị cắt nhưng có đường hiếm vẫn import.** Chỉ cắt gói không được nạp ở mọi đường trong bài kiểm; bài kiểm chạy lại sau mỗi lần nâng pdf2zh_next, BabelDOC hay litellm.
- **Mất font dự phòng cho chữ Hán, Kana, Hangul** trong PDF tiếng Anh. Phase 4 thử một trang có chữ Hán để chắc lần dịch không lỗi, và ghi rõ đánh đổi.

## Validation Log

### Session 1 — 2026-11-26
**Trigger:** cổng kiểm định sau khi soạn plan
**Questions asked:** 4 (hai câu hỏi lại sau khi người dùng hỏi rõ "biên dịch" và trường hợp tài liệu tiếng Nhật)

#### Questions & Answers

1. **[Đánh đổi]** Bỏ `.pyc` khỏi gói thì lần mở đầu chậm thêm khoảng 3 giây; chọn cách nào?
   - Options: Bỏ .pyc | Giữ .pyc, bỏ .py | Giữ nguyên cả hai
   - **Answer:** Bỏ .pyc (sau khi được giải thích: Python có sẵn trong app tự biên dịch, máy người dùng không cần cài Python)
2. **[Phạm vi]** Bỏ 220 MB font Trung/Nhật/Hàn của BabelDOC?
   - Options: Bỏ font CJK | Giữ font Nhật, bỏ phần còn lại | Giữ toàn bộ font CJK
   - **Answer:** Bỏ font CJK (sau khi được giải thích: lõi chỉ dịch Anh→Việt; mở ngôn ngữ nguồn mới thì thêm đúng font cần vào danh sách giữ lại)
3. **[Kiến trúc]** Bản cắt bảng font áp cho cả chạy từ repo hay chỉ lõi đóng gói?
   - Options: Cả repo và lõi gói | Chỉ lõi đóng gói
   - **Answer:** Cả repo và lõi gói
4. **[Phạm vi]** Giữ đích 700/320 MB hay thêm việc bỏ litellm?
   - Options: Giữ đích 700/320 | Thêm bỏ litellm
   - **Answer:** Giữ đích 700/320

#### Confirmed Decisions
- Bytecode: không gói `.pyc`, biên dịch vào `~/Library/Caches` ở lần đầu — tiết kiệm lớn nhất mà không đổi hành vi.
- Font: chỉ giữ 10 font họ tiếng Anh, áp cả repo và lõi gói — hai cách chạy dựng PDF giống nhau.
- litellm: dùng `litellm-core`; bỏ hẳn litellm để quyết sau.

#### Impact on Phases
- Phase 2, 3, 6: không đổi (đúng như đã soạn).
- Phase 4: thêm ghi chú cách thêm lại font khi mở ngôn ngữ nguồn mới.

<!-- slug: giam-kich-thuoc-loi-dong-goi -->
