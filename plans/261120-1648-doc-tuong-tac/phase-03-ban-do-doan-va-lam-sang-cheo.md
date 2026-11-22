---
phase: 3
title: "Bản đồ đoạn và làm sáng chéo"
status: completed
priority: P1
effort: "3d"
dependencies: [1]
---

# Phase 3: Bản đồ đoạn và làm sáng chéo

## Goal

Lõi ghi `paragraphs.json` cho mỗi lần dịch. App dùng file này để làm sáng chéo theo đoạn: bôi đen hoặc bấm vào một đoạn ở bên này thì đoạn tương ứng bên kia sáng lên.

## Định dạng `paragraphs.json`

```json
{
  "version": 1,
  "source_pdf": "bert.pdf",
  "run_started_at": "2026-11-21T10:00:00+07:00",
  "paragraphs": [
    {
      "id": "p3-07-1a2b3c",
      "page": 3,
      "kind": "body | toc | image",
      "src_box": [x0, y0, x1, y1],
      "dst_boxes": [[x0, y0, x1, y1]],
      "src_text": "…",
      "dst_text": "…",
      "source_key": "…"
    }
  ]
}
```

- **Tọa độ** được chuẩn hóa về 0..1 theo kích thước trang, gốc ở góc trên trái.
- **`id`** ghép số trang, thứ tự của đoạn trong trang và hash ngắn của `src_text`. Thứ tự tránh trùng mã khi cùng một chữ lặp lại trên một trang (công thức chỉ còn `{v1}`, chú thích "Table 1", tiêu đề chạy). Không dùng `debug_id` của BabelDOC.
- **`dst_boxes`** là danh sách, vì một đoạn nguồn có thể ứng với nhiều khung đích.
- **`source_key`** là khóa nối với chữ nguồn mà proxy nhận, theo quyết định của phase 1. Phase 8 dùng nó để sửa tay.

## Requirements

- **Nguồn dữ liệu** theo quyết định của phase 1. Trang ảnh lấy khối từ `imagepage-cache.json`. Trang mục lục lấy hàng từ `tocpage`, mỗi hàng là một đoạn `kind: "toc"`.
- **Nếu dùng IL debug:**
  - Đặt thư mục làm việc riêng cho mỗi lần chạy (`<out>/.babeldoc-work/`), xóa nó lúc bắt đầu chạy.
  - Bỏ qua file IL nào cũ hơn `run_started_at`.
  - Đổi tên `*.debug.vi.*.pdf` về `<tên>.vi.*.pdf` ngay sau `run_pdf2zh`, trước mọi lệnh glob trong pipeline.
  - Xóa thư mục làm việc khi chạy xong.
- **Ghi file:** bản đồ được ghi ở cuối `pipeline._translate` theo kiểu nguyên tử (file tạm rồi đổi tên), không thêm stage mới. `result.json` thêm khóa `paragraph_map` (đường dẫn) và `paragraph_count`. Lỗi khi dựng bản đồ chỉ ghi cảnh báo, không làm hỏng lần dịch.
- **App:** nạp bản đồ khi mở bản dịch. Không có bản đồ (bản dịch cũ) thì tắt sáng chéo và gợi ý dịch lại.
- **Tương tác:**
  - Bấm vào một đoạn (không kéo) thì đoạn đó sáng ở cả hai bên.
  - Bôi đen thì lấy đoạn chứa phần lớn vùng chọn, rồi làm sáng đoạn tương ứng bên kia.
  - Nếu đoạn bên kia đang nằm ngoài màn hình thì bên đó tự cuộn tới.
  - Bấm ra ngoài hoặc nhấn Esc để tắt.
- **Lớp sáng** vẽ trong một lớp riêng phía trên text layer của PDF.js. Lớp này vẽ lại khi trang được render và khi đổi zoom, và không chặn việc chọn chữ.
- Chế độ xem dual (một PDF song ngữ) chưa cần sáng chéo; chỉ cần ở chế độ chia hai khung.

## Files

- Create:
  - `src/pdf_translate/parmap.py`
  - `tests/parmap-check.py`: PDF tổng hợp và một mẫu IL nhỏ cố định, không cần API.
  - `app/src/pdf/parmap.ts`
  - `app/src/pdf/parmap.test.ts`
- Modify:
  - `src/pdf_translate/pipeline.py`: gọi `parmap`, thư mục làm việc riêng và đổi tên file nếu dùng debug.
  - `src/pdf_translate/imagepage/__init__.py`, `src/pdf_translate/tocpage/__init__.py`: trả khối và hàng cho bản đồ.
  - `app/src/pdf/reader.ts`: lớp sáng, sự kiện bấm và chọn.
  - `app/src/translate/client.ts`: kiểu `ParagraphMap`.
  - `app/src/App.css`
  - `README.md`: mục file trong thư mục kết quả, và `result.json` có thêm `paragraph_map`, `paragraph_count`.

## Steps

1. `parmap.py`: hàm thuần nhận dữ liệu theo nguồn phase 1 đã chọn, trả về danh sách đoạn đã chuẩn hóa, rồi ghi file. Test với PDF tổng hợp có 2 cột và chữ lặp lại trên cùng trang.
2. Nối vào pipeline, chạy BERT qua stub, kiểm số đoạn và vài đoạn mẫu. Thêm vào `tests/progress-json-smoke.py` một bước kiểm rằng tên file kết quả không đổi khi bật bản đồ.
3. `parmap.ts`: `hitTest(page, x, y)`, `fromSelection(range)`, `counterpart(id)`; test logic với bản đồ giả.
4. Lớp sáng trong `reader.ts`, dùng lại cách `sync-scroll.ts` quy đổi trang và tỉ lệ.
5. Chạy BERT thật: người dùng tự chạy, hoặc đồng ý chi khoảng 0,27 USD. Chọn ngẫu nhiên 40 đoạn bằng script có seed cố định, chụp ảnh hai bên cho mỗi đoạn, đếm đúng sai.

## Verification

- `uv run python tests/parmap-check.py`, `cd app && npm test`.
- Đúng ít nhất 38/40 đoạn BERT theo cả hai chiều. Ảnh lưu trong `plans/reports/assets-261121-ban-do-doan/`.
- `uv run python tests/progress-json-smoke.py` vẫn qua: không có stage mới, tên file kết quả giữ nguyên.
- Sau khi dịch, `~/.cache/babeldoc/working/` không còn thư mục của lần chạy đó.

## Risk Assessment

- Đoạn kéo sang trang sau (bắt đầu cuối trang này, hết ở đầu trang sau): làm sáng cả hai phần nếu IL tách thành hai đoạn; nếu không thì chấp nhận chỉ sáng phần trên trang đang chọn.
- Nâng cấp BabelDOC đổi cấu trúc IL: mẫu IL cố định trong `tests/parmap-check.py` sẽ bắt được thay đổi.

<!-- Updated: Red Team 2026-11-21 - mã đoạn có thứ tự trong trang, source_key, dst_boxes, thư mục làm việc riêng, đổi tên file debug, ghi nguyên tử, README thay cho docs/cli.md -->
