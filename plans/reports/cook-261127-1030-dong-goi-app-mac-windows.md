# Đóng gói app cho macOS chip Apple và Windows: kết quả

Plan: [plans/261126-1629-dong-goi-app-mac-windows/plan.md](../261126-1629-dong-goi-app-mac-windows/plan.md)

## Kết quả

Workflow `.github/workflows/build.yml` trên repo private `nguyenhoanrv/pdf-translate` đã chạy xanh trên `macos-15` và `windows-latest` trong cùng một commit. Mỗi lần chạy ra hai file cài không ký, lưu làm artifact 7 ngày:

| Nền | File | Cỡ | Lõi (thô / nén gzip) |
|---|---|---|---|
| macOS chip Apple, macOS 15+ | `PDF Translate_0.1.0_aarch64.dmg` | 318 MB | 695 MB / 314 MB |
| Windows 10/11 x64 | `PDF Translate_0.1.0_x64-setup.exe` (NSIS, cài cho người dùng hiện tại) | 244 MB | 732 MB / 315 MB |

Trên máy build của từng nền, lõi vừa dựng qua đủ 10 đường lệnh trong môi trường sạch, trước khi đóng file cài. Các đường gồm dịch PDF có chữ (có `--progress-json`, JSONL tiếng Việt UTF-8), PDF scan qua OCR, slide ảnh, hủy bằng cách đóng stdin, glossary, ocr, annotate, assist và check. Kết quả test trên máy build:

| Nền | `npm test` | `cargo test` |
|---|---|---|
| macOS | 738 đạt | 115 đạt |
| Windows | 738 đạt | 91 đạt (24 test dùng lõi giả bằng shell script, symlink hay FIFO chỉ chạy trên Unix) |

Trên Mac này còn đạt thêm: 16 test tích hợp Rust (`--ignored`), `assist-smoke`, `progress-json-smoke`, `rebuild-check`, `append-check`, `cancel-deferred-check`. Bài kiểm lõi cũng đạt trên chính lõi nằm trong app của file `.dmg` tải từ CI.

## Những gì đã đổi

- **Lõi:**
  - `app/scripts/build-core.py` (Python, macOS và Windows) thay `build-core.sh`.
  - Lệnh khởi chạy là `python -B -s launch.py`. Nó đặt môi trường rồi chạy `python -m pdf_translate.cli`: chạy `runpy` trong cùng tiến trình thì Python ghi `.pyc` vào bundle trước khi kịp đặt thư mục bytecode.
  - Windows kèm DLL runtime Visual C++, vì wheel onnxruntime và opencv không mang theo `msvcp140.dll`.
- **Lõi Python trên Windows:**
  - `filelock` thay `fcntl`.
  - Nối cache BabelDOC bằng junction.
  - Trợ lý đọc stdin bằng luồng riêng, đọc bằng `os.read`.
  - `translate --cancel-on-stdin-eof`: app xin dừng êm bằng cách đóng stdin, vì Windows không có SIGTERM.
  - Lời hủy đến giữa lúc đổi chỗ bộ file được giữ tới cuối, trên cả hai nền.
  - OCRmyPDF luôn chạy bằng Python của chính lõi.
- **App:**
  - `proc_tree.rs`: Unix dùng process group như cũ; Windows dùng Job Object `KILL_ON_JOB_CLOSE` có số thế hệ, để lệnh buộc dừng hẹn giờ không chạm job mới cùng pid.
  - `NUL` thay `/dev/null`; PATH và `.exe` theo nền.
  - Từ chối reparse point; dùng `same-file` và `dunce`; mở file qua `tauri-plugin-opener`.
  - Không bật cửa sổ console.
  - Giao diện: đường dẫn `C:\…` và nhãn Ctrl.
- **Đóng gói:**
  - `tauri.conf.json`: dmg, nsis, macOS tối thiểu 15.0. Wheel opencv, orjson, pikepdf cho chip Apple chỉ có từ macOS 15.
  - `signingIdentity: "-"`: ký ad-hoc cả bundle. Thiếu bước này, `spctl` báo chữ ký không niêm phong tài nguyên, và macOS coi app tải về là bị hỏng thay vì cho Vẫn mở.

## Khác với plan

- **Không dùng `process-wrap`.** Mã hiện có dừng lõi theo pid từ nhiều chỗ (hàng đợi, trợ lý, khi thoát app), còn `process-wrap` cần giữ handle của tiến trình con. Job Object gọi thẳng qua `windows-sys` gọn hơn.
- **Cỡ thô của lõi giờ đo bằng tổng cỡ file**, ra 642 MB trên Mac này. Cách đo cũ là `du`, tính theo khối đĩa, ra 674 MB.
- **Bài kiểm Python của repo chỉ chạy trên Mac**, vì nhiều bài cần Apple Vision hoặc `samples/`. Trên Windows, lõi được kiểm bằng bài kiểm lõi đóng gói trong CI.

## Chưa kiểm được

- **Giao diện trên Windows:** chưa ai mở app trên máy Windows thật.
- **Máy Windows sạch:** máy build đã cài sẵn Visual C++ Redistributable, nên CI không chứng minh được DLL kèm theo là đủ.
- **Mở `.dmg` qua Gatekeeper và dịch qua giao diện:** việc này cần người bấm. Đã kiểm `codesign --verify --deep --strict` của bản ký ad-hoc, và lõi bên trong app tải từ CI.

## Câu hỏi còn mở

- Ai sẽ thử bản Windows trên một máy thật, theo danh sách: cài, mở, chọn file cấu hình, dịch thử trang 1, bấm Dừng giữa chừng, xuất ghi chú?
