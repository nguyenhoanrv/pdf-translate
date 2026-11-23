# Sửa chỗ khó dùng: ghi chú ngay trên trang, lưu và dựng lại một bước

Ngày 2026-11-23. Người dùng chọn phần "Highlight, sửa, dựng lại" nhưng không nêu chỗ cụ thể. Dữ liệu của lần dùng thật ngày 2026-11-22 cho thấy cả 2 highlight đều không có ghi chú, nên tôi chọn hai chỗ phải đi nhiều bước nhất.

## Đã đổi

1. **Ghi chú ngay trên trang.** Thanh công cụ khi bôi đen có thêm nút "Ghi chú": tạo highlight và mở một ô ghi chú nổi ngay cạnh vùng chọn (`app/src/ui/NoteComposer.tsx`). Bấm vào một highlight có sẵn thì thanh công cụ có nút "Ghi chú" (hoặc "Sửa ghi chú" khi đã có), mở cùng ô đó. Cmd+Enter để lưu, Esc để đóng mà không lưu. Ô ghi chú mới lưu được cả khi để trống (khi đó chỉ tạo highlight). Lưu hỏng thì ô vẫn mở, giữ nguyên chữ và báo lý do. Trước đây muốn ghi chú phải mở tab Ghi chú ở thanh bên rồi bấm "Thêm ghi chú".
2. **Lưu và dựng lại.** Hộp sửa đoạn có nút chính "Lưu và dựng lại": lưu, đóng hộp rồi dựng lại PDF ngay. Nút "Chỉ lưu" vẫn còn, dùng khi sửa nhiều đoạn rồi dựng lại một lần. Cmd+Enter làm như "Lưu và dựng lại". Lưu hỏng thì không dựng lại.

## Đã kiểm

- `tsc` sạch; `npm test`: 24 file, 319 test đều qua (trước là 297). Có thêm 4 test cho ô ghi chú, 2 cho nút ghi chú trên hai thanh công cụ và 2 cho "Lưu và dựng lại".
- Bản release build được (1 phút 6 giây) và đã cài vào `/Applications/PDF Translate.app` ngày 2026-11-23, sau khi người dùng thoát app.
- Chưa thử trong cửa sổ app thật. Phần nối trong `use-reading.ts` (mở ô từ vùng chọn hay từ highlight, lưu qua `saveHighlight` hay `setNote`) không có test đơn vị riêng.

## Câu hỏi chưa giải

1. Ô ghi chú đứng yên khi cuộn trang, để không mất chữ đang gõ; nếu anh muốn ô đóng khi cuộn thì cần đổi.
