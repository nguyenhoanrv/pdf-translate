---
title: Plan trình đọc PDF song song gốc/dịch
date: 2026-11-19
summary: "Phỏng vấn chốt Tauri 2 + PDF.js, lõi gọi qua CLI --progress-json, v1 có mục lục/tìm kiếm/mở lại; plan 6 phase với spike cổng"
---

# Plan trình đọc PDF song song gốc/dịch

## Chuyện gì đã xảy ra

Lập plan cho trình đọc PDF song song của pdf-translate tại `plans/261119-1547-trinh-doc-song-song/` (plan.md và sáu phase, 36 việc, qua `ak plan validate`). Trước khi hỏi, kiểm tra lõi bằng pypdfium2 trên `spike/out/`: bản mono cùng số trang và khổ với gốc, bản dual là trang đôi khổ rộng, outline giữ nguyên ở cả hai (Attention 22 mục). Đọc mã pdf2zh_next 2.10.2: CLI chỉ vẽ thanh tiến độ rich nên log qua pipe không có tiến độ; API `do_translate_async_stream` phát `progress_update` có phần trăm và giai đoạn.

Phỏng vấn người dùng từng câu: Tauri 2 + PDF.js (React + TypeScript, mã trong `app/`); app spawn `pdf-translate translate --progress-json` và đọc JSONL trên stdout; tiến độ lấy từ API Python trong tiến trình; v1 có mục lục, tìm kiếm, mở lại bản đã dịch, không có màn hình nhập key; v1 chỉ chạy từ mã nguồn; không sửa tại chỗ.

## Quyết định

Phase 1 là spike ba ngày làm cổng: hai PDF cuộn đồng bộ trên Tauri + PDF.js với tiêu chí đo được (lệch dưới 20 px, PDF 300 trang mở dưới 3 giây, bộ nhớ dưới 600 MB, outline 22 mục, tìm "chú ý" có kết quả). Không đạt thì dự phòng SwiftUI + PDFKit. Hợp đồng JSONL app ↔ lõi cố định để v2 có thể đổi cách tìm lõi sang sidecar đóng gói.

Lưu ý khi scaffold: `ak plan create` tự thêm timestamp riêng (`261119-1547`) khác với timestamp hook gợi ý; chấp nhận tên CLI đặt. zsh có `noclobber` nên `cat >` vào file stub thất bại im lặng, phải dùng `>|`.

## Việc tiếp theo

Chạy phase 1 (cần cài Rust bằng rustup; máy có Node 24, chưa có pnpm nên plan dùng npm). Phase 2 (Python, `--progress-json`) có thể làm song song với phase 1.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
