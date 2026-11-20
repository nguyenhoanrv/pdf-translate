"""Đường dịch riêng cho trang chỉ có ảnh: Apple Vision đọc chữ, dịch từng khối, rồi vẽ lại chữ dịch lên ảnh đã xóa chữ.

vision.py (đọc), layout.py (gộp khối, nhận dạng kiểu chữ), translate.py (dịch qua lớp tiếng Việt hiện có),
render.py (vẽ lại và xuất PDF). Ngoài macOS hoặc khi thiếu pyobjc, pipeline dùng đường cũ (Tesseract + BabelDOC).
"""
