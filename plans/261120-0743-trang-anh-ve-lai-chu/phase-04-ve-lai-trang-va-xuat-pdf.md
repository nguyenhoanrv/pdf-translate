---
phase: 4
title: "Vẽ lại trang và xuất PDF"
status: completed
priority: P1
effort: "2d"
dependencies: [3]
---

# Phase 4: Vẽ lại trang và xuất PDF

## Goal

Xóa sạch chữ gốc khỏi ảnh và vẽ chữ dịch đúng kiểu, vừa vật chứa, rồi xuất `<tên>.vi.mono.pdf` và `<tên>.vi.dual.pdf` theo đúng hợp đồng app đang đọc.

## Files to Create / Modify

- Create: `src/pdf_translate/imagepage/render.py`
- Create: `src/pdf_translate/data/fonts/` với Noto Sans và Noto Serif (Regular, Bold) cùng giấy phép OFL; `pyproject.toml` đưa chúng vào package data
- Create: `tests/imagepage-render-check.py`

## Tasks & Steps

1. **Xóa chữ**: vật chứa phẳng thì tô khung dòng bằng màu nền của nó; vật chứa không phẳng thì inpaint OpenCV với mặt nạ là điểm ảnh chữ (khung từ của Vision, nới vài pixel, ngưỡng theo khoảng cách màu tới nền). Chỉ xóa khối sẽ được vẽ lại.
2. **Vẽ chữ**: PyMuPDF `insert_htmlbox` hoặc `insert_textbox` với font chọn ở phase 2, màu chữ, căn lề, giãn dòng theo khoảng cách dòng gốc. Chữ là lớp chữ thật, chọn và tìm kiếm được.
3. **Cho vừa**: khung đích bắt đầu bằng khung khối gốc; nếu chữ Việt dài hơn thì nới ra trong vật chứa (sang phải với căn trái, hai bên với căn giữa, xuống dưới nếu còn trống và không đè khối khác), rồi mới giảm cỡ chữ từng bước tới 70% cỡ gốc. Vẫn không vừa thì ghi cảnh báo theo trang vào `result.json` và vẽ ở 70% có ngắt dòng; không bao giờ tràn khỏi vật chứa.
4. **Xuất**: mono giữ đúng số trang và khổ trang gốc, mỗi trang ảnh là ảnh đã xóa chữ cộng chữ vẽ lại; trang có lớp chữ (tài liệu trộn) lấy từ kết quả BabelDOC ở phase 5. Dual là trang đôi chiều ngang (gốc bên trái, dịch bên phải) như BabelDOC làm. Ảnh nén lại bằng PNG hoặc JPEG chất lượng cao, giữ độ phân giải gốc; dung lượng file không quá 1,5 lần bản gốc.
5. **Kiểm sau khi vẽ** (chạy mỗi lần dịch, không chỉ trong test): không khung chữ nào ra ngoài vật chứa hay đè khung khác, cỡ chữ ≥ 70% gốc; vi phạm thì ghi vào `result.json` mục `layout_warnings`.

## Verification

- `uv run python tests/imagepage-render-check.py` trên 3 slide (dùng bộ nhớ đệm dịch của phase 3, không gọi LLM): 0 vi phạm tràn và đè; mono 3 trang khổ 960×540; dual khổ 1920×540; `get_text()` của mono chứa chữ dịch.
- Ảnh so sánh gốc và bản dịch của 3 trang ghi vào thư mục báo cáo của plan để duyệt bằng mắt: không ô trắng, không chữ gốc lòi ra, tiêu đề serif, tiêu đề thẻ đậm, màu chữ trên nút đúng.
- Mở mono trong app (`npm run tauri dev`): hiển thị, cuộn đồng bộ và tìm kiếm chạy bình thường.
