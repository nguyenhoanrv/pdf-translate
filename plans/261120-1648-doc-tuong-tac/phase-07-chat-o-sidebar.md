---
phase: 7
title: "Chat ở sidebar"
status: completed
priority: P2
effort: "1.5d"
dependencies: [5]
---

# Phase 7: Chat ở sidebar

## Goal

Thêm tab Chat vào sidebar để hỏi nhiều lượt về đoạn đang chọn. Mỗi tài liệu có một lịch sử chat riêng.

## Requirements

- **Mở tab Chat** bằng một trong hai cách:
  - nút Hỏi của thanh công cụ: vùng chọn thành thẻ trích dẫn ở đầu ô nhập;
  - nút Hỏi tiếp của thẻ Explain: lượt đầu gồm vùng chọn và lời giải thích.
- **Ngữ cảnh:** mỗi tin nhắn của người dùng gắn với đoạn đang làm ngữ cảnh (`paragraph_id`). Bấm vào thẻ trích dẫn trong lịch sử thì nhảy tới đoạn đó và làm sáng nó.
- **Trong lúc trả lời:** câu trả lời chạy ra dần, có nút Stop, và có nút Sao chép cho từng câu trả lời. Câu trả lời hiển thị như thẻ Explain: chữ thường, hoặc markdown đã tắt HTML và ảnh.
- **Lịch sử:**
  - Mỗi tài liệu có một luồng chat, lưu ở `<out>/chat.json` qua `sidecar_files.rs` của phase 5.
  - Nút "Xóa lịch sử" có hỏi xác nhận trước khi xóa.
  - Chỉ 20 tin gần nhất được gửi cho LLM.
- **Bật lại hai nút đã ẩn ở phase 5:** Hỏi trên thanh công cụ và Hỏi tiếp trong Explain.

## Files

- Create: `app/src/ui/ChatTab.tsx`, `app/src/state/chat.ts`, `app/src/state/chat.test.ts`
- Modify: `app/src/ui/Sidebar.tsx`, `app/src/ui/SelectionToolbar.tsx`, `app/src/ui/ExplainCard.tsx`, `app/src/state/store.ts`, `app/src-tauri/src/sidecar_files.rs` (thêm `chat.json`), `app/src-tauri/src/lib.rs`, `app/src/App.css`

## Steps

1. `chat.ts`: tin nhắn, giới hạn 20 tin, nạp và lưu, xóa lịch sử; viết test.
2. `ChatTab.tsx`, dùng lại `assist.ts` với `mode: "chat"`.
3. Nối nút Hỏi và nút Hỏi tiếp.
4. Kiểm bằng tay trên BERT: hỏi 3 lượt liên tiếp, đóng rồi mở lại app, lịch sử vẫn còn.

## Verification

- `cd app && npm test`.
- Lịch sử còn nguyên sau khi mở lại app; bấm vào trích dẫn thì nhảy đúng đoạn.

## Risk Assessment

Lịch sử dài làm tăng số token gửi đi, nên giới hạn ở 20 tin. Nếu người dùng thấy thiếu ngữ cảnh thì tăng sau.

<!-- Updated: Red Team 2026-11-21 - mỗi tài liệu một luồng, bỏ nút "Cuộc mới" và chuyển luồng, bỏ lưu câu trả lời chat thành ghi chú, ghi file qua sidecar_files.rs, hiển thị an toàn -->
