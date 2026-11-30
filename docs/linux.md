# Twinlex PDF trên Linux

Trạng thái: bản Linux x86_64 đang được dựng và kiểm thử, **chưa có trong Release**. CI dựng AppImage và `.deb` và chỉ tải lên dưới dạng artifact. Kế hoạch: `plans/261130-0740-ban-linux/`.

## Hệ thống hỗ trợ

x86_64, glibc 2.35 trở lên (dựng trên Ubuntu 22.04): Ubuntu 22.04 và mới hơn, Debian 12, Fedora, Arch. Lõi Python đã thử khởi động và nạp đủ thư viện trong container sạch của Ubuntu 22.04 và 24.04, Debian 12, Fedora 42 và Arch (x86_64 giả lập trên Mac). Giao diện và AppImage thật chưa được thử.

## Cài đặt

- **AppImage** (tự cập nhật trong app): `chmod +x Twinlex.PDF_*_amd64.AppImage` rồi chạy. Cần FUSE 2 (`libfuse2`; Ubuntu 24.04 không cài sẵn). Không có FUSE thì chạy `./Twinlex.PDF_*.AppImage --appimage-extract-and-run`.
- **.deb**: `sudo apt install ./Twinlex.PDF_*_amd64.deb`. Bản này **không tự cập nhật**: Cài đặt hiện "tải bản mới ở trang Releases", hãy cài lại bằng tay.

## Giới hạn đã biết

- Lõi nặng khoảng 865 MB (chưa đo kích thước AppImage nén).
- Wayland trên một số GPU NVIDIA có thể ra cửa sổ trắng; nếu gặp, chạy với `WEBKIT_DISABLE_DMABUF_RENDERER=1`. Chưa kiểm trên máy thật.
- Mở PDF trên đĩa ngoài được cho phép ở `/media/<user>`, `/run/media/<user>` và `/mnt`; thư mục khác ngoài `$HOME` thì chọn qua hộp thoại mở tệp.
- Chạy từ AppImage, bộ nhớ đệm bytecode nằm ở `~/.cache/twinlex/` (thư mục `core-<mã>` là liên kết tới nơi AppImage đang được gắn; bản cũ tự bị xóa).
