---
phase: 6
title: "Cắt gói không được nạp, đo kết quả, cập nhật tài liệu"
status: pending
priority: P1
effort: "3h"
dependencies: [5]
---

# Phase 6: Cắt gói không được nạp, đo kết quả, cập nhật tài liệu

## Goal

Cắt các gói mà không đường nào của lõi nạp (theo bản ghi module của mọi đường), đo lõi cuối cùng trong app đã build, và ghi kết quả vào tài liệu.

## Bối cảnh

- Bản ghi module ở báo cáo brainstorm (ba đường `translate`) cho khoảng 75 MB gói không được nạp: `tokenizers` (đã rời ở phase 3), `hf_xet`, `huggingface_hub`, `narwhals`, `rapidfuzz`, `gradio_pdf`, `azure`, `fsspec`, `rtree`, `fastapi`, `websockets`, `langcodes`, `joblib`, `pytz`, `typer`, `uvicorn`, `starlette`, `deepl`, `xinference_client`, `tencentcloud`, `pydub`, `Levenshtein`, `marisa_trie`... Danh sách thật phải lấy lại sau phase 5, từ cả năm nhóm lệnh của phase 1.
- `build-core.sh` đã có cách cắt theo danh sách `PRUNE_PACKAGES` kèm lời giải thích vì sao từng gói không cần; giữ cách đó thay vì cắt tự động theo bản ghi lúc build (cắt tự động phụ thuộc vào việc bài kiểm phủ đủ, khó soát khi đọc script).
- Đích của plan: lõi ≤ 700 MB thô và ≤ 320 MB nén gzip.

## Files to Create / Modify

- Modify: `app/scripts/build-core.sh` — thêm các gói vào `PRUNE_PACKAGES` theo nhóm, mỗi nhóm một dòng ghi chú (ai kéo vào, vì sao lõi không cần); sửa lời ghi chú đầu file (kích thước, các thứ đã cắt, thư mục `core-shims`).
- Modify: `README.md`, `app/README.md` — kích thước lõi mới, lần mở đầu chậm thêm vài giây, các giới hạn mới (không có font dự phòng CJK, không có Bedrock).
- Modify: báo cáo `plans/reports/eval-<ngày>-giam-kich-thuoc-loi-dong-goi.md` — bảng kích thước qua từng phase, thời gian, đánh đổi, việc chưa làm.

## Tasks & Steps

1. Chạy `TRACE=1 zsh tests/bundled-core-check.sh` trên lõi cuối phase 5; lấy danh sách gói không được nạp. Với mỗi gói định cắt, `grep` tên module trong mã của pdf2zh_next, BabelDOC, litellm, OCRmyPDF, RapidOCR và `pdf_translate` để biết nó được import ở đâu (thường là nhánh một nhà dịch khác, giao diện web, hay một tính năng lõi không bật); ghi một dòng lý do. Gói được import ở một nhánh mà lõi có thể đi tới (ví dụ xử lý lỗi, cờ người dùng đặt được trong Cài đặt) thì giữ.
2. Thêm vào `PRUNE_PACKAGES`, dựng lại lõi, chạy bài kiểm phase 1 ở cả hai chế độ. Chạy thêm các bài kiểm của lõi trên repo vẫn đạt (không bị ảnh hưởng, vì cắt chỉ xảy ra ở lõi đóng gói): `tests/progress-json-smoke.py`, `tests/progress-json-smoke.py --scan`, `tests/assist-smoke.py`, `tests/annotate-check.py`, `tests/check-command-check.py`.
3. Build app: `app/scripts/install-local.sh` (hoặc build không cài nếu app đang mở), rồi `CORE="<đường tới PDF Translate.app>/Contents/Resources/core" zsh tests/bundled-core-check.sh`. `cd app/src-tauri && cargo test`.
4. Mở app đã build, dịch một trang PDF mẫu bằng LLM giả qua hộp Cài đặt (cách kiểm giao diện ghi ở memory dự án). Nếu không kiểm được bằng giao diện, báo cáo ghi rõ chưa kiểm.
5. Đo và ghi: kích thước lõi thô và nén gzip, kích thước `PDF Translate.app`, thời gian lần mở đầu và lần hai của đường dịch PDF có chữ. So với đích; nếu chưa đạt, liệt kê các khối lớn nhất còn lại thay vì cắt thêm bằng cách làm hỏng tính năng.
6. Cập nhật README, `app/README.md`, lời ghi chú đầu `build-core.sh`.

## Verification

```bash
app/scripts/build-core.sh
TRACE=1 zsh tests/bundled-core-check.sh
cd app/src-tauri && cargo test
```

Mọi đường `ok`; lõi ≤ 700 MB thô và ≤ 320 MB nén gzip; `cargo test` đạt; báo cáo có bảng kích thước qua từng phase.

## Risks

- **Một gói bị cắt chỉ được import ở đường hiếm** mà bài kiểm không chạy (ví dụ một nhà cung cấp LLM cụ thể của litellm): giữ gói khi `grep` cho thấy nhánh đó đi tới được từ cấu hình người dùng; ghi các gói đã giữ vì lý do này vào báo cáo.
- **Nâng pdf2zh_next, BabelDOC hay litellm-core sau này** làm danh sách cắt sai: thêm một dòng vào README (phần đóng gói) yêu cầu chạy `TRACE=1 zsh tests/bundled-core-check.sh` sau mỗi lần nâng các gói này.

## Todo

- [x] Danh sách gói không được nạp từ cả năm nhóm lệnh, mỗi gói có lý do
- [x] `PRUNE_PACKAGES` cập nhật, lõi dựng lại, bài kiểm phase 1 và các bài kiểm của lõi đạt
- [x] App build, bài kiểm phase 1 trên lõi trong app, `cargo test` đạt; kiểm giao diện ghi là chưa kiểm trong báo cáo
- [ ] Kiểm bằng giao diện app (mở app, dịch qua hộp Dịch)
- [x] Số đo cuối so với đích, vào báo cáo
- [x] README, `app/README.md`, ghi chú đầu `build-core.sh`
