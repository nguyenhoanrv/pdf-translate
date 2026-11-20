---
phase: 4
title: "Trình đọc: mục lục, tìm kiếm, zoom, chế độ dual"
status: completed
priority: P1
effort: "4d"
dependencies: [3]
---

# Phase 4: Trình đọc: mục lục, tìm kiếm, zoom, chế độ dual

## Goal

Trình đọc dùng được cho một bài báo hay sách: mục lục nhảy cả hai khung, tìm kiếm trong khung gốc hoặc khung dịch, điều hướng trang, zoom, và chế độ xem bản dual một khung.

## Context

- PDF.js 6.5.438 (đã đối chiếu kiểu và mã nguồn gói): `pdfDocument.getOutline()` cho cây mục, `getDestination(name)` cho đích theo tên, `getPageIndex(ref)` đổi ref thành chỉ số trang; `PDFLinkService.goToDestination(dest)` nhảy trong viewer có tài liệu đó; `PDFFindController` nhận lệnh qua `eventBus.dispatch('find', { type, query, highlightAll, findPrevious })` với `type: ''` cho tìm mới và `'again'` cho kết quả tiếp, rồi phát `updatefindmatchescount` (đếm) và `updatefindcontrolstate` (trạng thái FOUND/NOT_FOUND/WRAPPED). Viewer phát `pagechanging`, `scalechanging`, `updateviewarea` dùng cho đồng bộ.
- Mục lục của mono trỏ vào trang của mono; khung gốc đi theo bằng đồng bộ trang, không cần dest riêng.

## Files to Create / Modify

- Create: `app/src/pdf/outline.ts`: lấy outline từ mono (dự phòng từ gốc nếu mono không có), chuyển `dest` thành số trang qua `pdfDocument.getPageIndex(ref)`.
- Create: `app/src/pdf/search.ts`: bọc find controller của từng viewer; API `find(query, pane)`, `next()`, `prev()`, `clear()`, `onCount(cb)`.
- Create: `app/src/ui/Sidebar.tsx` (tab Mục lục, tab Tìm kiếm, tab Thuật ngữ chỉ xem đọc từ `<tên>.glossary.csv`), `app/src/ui/SearchBox.tsx` (ô nhập, chọn khung gốc/dịch, số kết quả, nút trước/sau).
- Modify: `app/src/ui/Toolbar.tsx`: ô nhập trang, nút zoom (vừa chiều rộng, vừa trang, phần trăm), nút bật/tắt đồng bộ, nút đổi chế độ hai khung / dual một khung.
- Modify: `app/src/pdf/sync-scroll.ts`: hỗ trợ nhảy trang có chủ đích (`goToPage(n)` cho cả hai khung) tách khỏi đồng bộ cuộn thường.
- Create: `app/src/ui/shortcuts.ts`: Cmd+O mở, Cmd+F tìm, Cmd+G / Cmd+Shift+G kết quả sau/trước, Cmd+= / Cmd+- zoom, Cmd+0 vừa chiều rộng.

## Tasks & Steps

- [x] Mục lục: dựng cây từ `getOutline()`, bấm mục → `goToPage` cả hai khung, tô mục đang đọc theo trang hiện tại.
- [x] Tìm kiếm: chạy trên viewer của khung được chọn, tô sáng tất cả, hiện `n/m`, Enter đi tiếp, Esc xóa; đồng bộ khung còn lại theo trang của kết quả.
- [x] Điều hướng và zoom: ô trang, phím tắt; zoom áp cho cả hai khung cùng lúc (quyết định: một mức zoom chung để đồng bộ đơn giản).
- [x] Chế độ dual: nút chuyển sang một khung mở `<tên>.vi.dual.pdf` với zoom vừa chiều rộng; chuyển ngược lại nhớ trang đang đọc.
- [x] Tab Thuật ngữ: đọc CSV (cột `source,target`), lọc theo chữ nhập; chỉ xem, có nút "Mở file CSV" bằng Finder để sửa tay rồi dịch lại.
- [x] Kiểm tra với Attention (có outline) và BERT (không outline: tab Mục lục ghi "Tài liệu không có mục lục").

## Verification

- Attention + mono: mục lục 22 mục; bấm mục "3 Model Architecture" đưa cả hai khung tới cùng trang; mục đang đọc được tô khi cuộn tới.
- Tìm "chú ý" trong khung dịch: có kết quả, `n/m` đúng với số lần xuất hiện đếm bằng `pdftotext`/pypdfium2 trên mono (chênh không quá 1 do ngắt dòng), Cmd+G đi tiếp và khung gốc theo trang.
- Tìm "attention" trong khung gốc chạy tương tự.
- Nhập trang 10 → cả hai khung tới trang 10; zoom đổi áp cho cả hai, đồng bộ vẫn đúng.
- Chế độ dual mở đúng file, quay lại hai khung ở trang đang đọc.
- Tab Thuật ngữ hiện số dòng bằng số dòng CSV trừ tiêu đề.

## Risk & Rollback

- `dest` trong outline có thể là tên (named destination) chứ không phải mảng: dùng `pdfDocument.getDestination(name)` trước khi lấy ref.
- Tìm kiếm chữ Việt bị ảnh hưởng bởi ngắt giữa từ của BabelDOC (lỗi đã biết): chấp nhận chênh nhỏ, ghi trong README phần hạn chế.

## Ghi chú thực hiện (2026-11-20)

- Đã kiểm: mục lục Attention giải ra đủ 22 mục, trang đúng thứ tự (test chạy PDF.js trên file thật); tìm "chú ý" trong WKWebView thật ra 76 kết quả so với 75 đến 76 khi đếm độc lập bằng pypdfium2 (trong dung sai ±1); tab Mục lục của BERT hiện "Tài liệu không có mục lục"; tab Thuật ngữ hiện 56 dòng bằng số dòng CSV; chế độ dual và nhớ trang có trong mã, chưa thử bằng tay.
- Kiểm bằng tay lần hai (2026-11-20) trên Attention kèm bản dịch thật: bấm mục "Model Architecture" đưa cả hai khung tới trang 2 và tô mục; tìm "attention" ở khung gốc ra 97 kết quả (đếm độc lập bằng pypdfium2 cũng 97), Cmd+G và Cmd+Shift+G đi tiếp và lùi đúng (7→9→8); tìm "chú ý" ở khung dịch ra 76 kết quả có tô sáng, khung gốc theo trang; cuộn bằng sự kiện cuộn thật ở khung nào thì khung kia đi theo, cả hai chiều; nhập trang 10 đưa cả hai khung tới trang 10; Cmd+= tăng zoom cả hai khung (64%→78%) vẫn đồng bộ; chế độ song ngữ mở đúng trang đang đọc và quay lại hai khung vẫn ở trang đó. **Chưa thử**: cuộn bằng trackpad vật lý và kéo thanh cuộn (chỉ thử sự kiện cuộn do công cụ phát).
- Khác kế hoạch: `goToPage` nằm ở `reader.ts` (nơi giữ cả hai khung) chứ không ở `sync-scroll.ts`; số kết quả tìm kiếm lấy từ cả `updatefindmatchescount` lẫn `updatefindcontrolstate`.
