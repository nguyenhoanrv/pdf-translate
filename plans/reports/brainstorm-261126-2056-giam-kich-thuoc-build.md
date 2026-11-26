# Giảm kích thước bản build của app

Ngày 2026-11-26. Chỉ phân tích và đo, chưa sửa mã. Mọi con số đo trên lõi đóng gói hiện tại (`app/src-tauri/resources/core`, dựng bởi `app/scripts/build-core.sh`) và trên một bản sao đã cắt thử trong scratchpad.

## Kết luận

Gần như toàn bộ dung lượng là lõi Python: app Tauri cũ (chưa có lõi) chỉ 6 MB, còn lõi nặng **1.344 MB** (nén gzip 573 MB, xz 435 MB). Cắt thử trên bản sao theo các hướng dưới đây đưa lõi xuống **671 MB** (nén gzip **291 MB**), tức giảm khoảng một nửa, mà không bỏ tính năng nào. Thay `litellm` bằng SDK `openai` thì xuống thêm khoảng 107 MB nữa.

Nên làm theo ba bậc: bậc 1 chỉ đổi `build-core.sh`; bậc 2 cần vá nhỏ trong lõi và chạy lại các bài kiểm chức năng; bậc 3 là quyết định kiến trúc, cần anh chọn.

## Lõi đang nặng ở đâu

| Khối | MB | Ghi chú |
|---|---:|---|
| Font của BabelDOC | 256 | 220 MB là font Trung, Nhật, Hàn; dịch sang tiếng Việt chỉ dùng họ font EN (Noto Sans/Serif, GoNotoKurrent: 34 MB) |
| `.pyc` biên dịch sẵn | 160 | nằm cạnh 146 MB `.py`, tức mỗi module có hai bản |
| `litellm` | 165 | chỉ khoảng 52 MB được nạp; 21 MB là giao diện web quản trị của proxy; phần lõi Rust (37 MB) có được dùng |
| Thư viện nhị phân `.so`/`.dylib` | 468 | chưa strip ký hiệu cục bộ: `strip -x` bớt được 69 MB |
| `scipy` + `skimage` + `networkx` | 99 | BabelDOC chỉ dùng đúng một hàm `structural_similarity` của skimage (ở `rust_scan_service.py`), skimage kéo theo scipy và networkx |
| Model RapidOCR | 30 | có hai bản giống hệt (cùng md5): một trong wheel `rapidocr/models`, một trong `models/rapidocr` |
| Gói không bao giờ được nạp | ~75 | `tokenizers`, `huggingface_hub`, `hf_xet`, `narwhals`, `rapidfuzz`, `gradio_pdf`, `fastapi`, `uvicorn`, các SDK dịch khác của pdf2zh_next... |
| Model bố cục DocLayout | 72 | cần thiết, không đụng |
| `onnxruntime` | 83 | cần thiết; có 10 MB công cụ dev (`transformers`, `tools`, `quantization`) |
| `cv2` | 66 | cần thiết; 26 MB là thư viện ffmpeg đi kèm, không bỏ riêng được vì `cv2.abi3.so` liên kết động tới chúng |

Danh sách gói không được nạp lấy từ một lần chạy có ghi `sys.modules` (kể cả tiến trình con) qua ba đường: PDF có lớp chữ, PDF scan với `--ocr force`, và trang ảnh (slide). Chưa chạy `assist`, `annotate`, `glossary`, `check` với bản ghi này.

## Kết quả cắt thử (đo trên bản sao)

| Bước | Lõi (MB, thô) |
|---|---:|
| Ban đầu | 1.344 |
| Bỏ font CJK | 1.124 |
| Bỏ bản model RapidOCR trùng | 1.094 |
| Bỏ pip, tkinter/tcl/tk, idlelib, ensurepip của Python di động | 1.071 |
| Bỏ công cụ dev của onnxruntime, UI quản trị litellm, file `.c`/`.h` | 1.030 |
| Bỏ gói không được nạp | 973 |
| Bỏ skimage, scipy, networkx (cần hàm SSIM thay thế) | 864 |
| `strip -x` thư viện nhị phân | 807 (gzip 337) |
| Không gói `.pyc` | **671 (gzip 291)** |

Đây là con số dung lượng. Bản sao này chưa chạy được như bản thật: bỏ font CJK và bỏ skimage mà không vá lõi thì BabelDOC sẽ đòi tải lại font và lỗi lúc import (xem bậc 2).

## Bậc 1: chỉ đổi `build-core.sh`, không đổi hành vi (giảm khoảng 290 MB)

1. **Không gói `.pyc`, biên dịch vào thư mục cache của người dùng ở lần chạy đầu.** Bỏ bước `compileall`; trong lệnh khởi chạy thay `PYTHONDONTWRITEBYTECODE=1` bằng `PYTHONPYCACHEPREFIX="$HOME/Library/Caches/pdf-translate/pycache"`. Đo: nạp các module nặng mất 2,1 s với `.pyc` gói sẵn, 5,2 s ở lần đầu khi phải biên dịch, 2,1 s từ lần thứ hai. Tức chậm thêm khoảng 3 giây một lần duy nhất; cache tạo ra khoảng 56 MB trên máy người dùng. Cách ngược lại (giữ `.pyc`, bỏ `.py`) tiết kiệm tương đương nhưng traceback mất dòng mã và vài thư viện đọc mã nguồn của chính nó, nên không nên chọn.
2. **`strip -x` mọi `.so`/`.dylib` rồi ký ad-hoc lại.** Đã thử: strip xong mà không ký lại thì macOS giết tiến trình ngay khi import `cv2`; ký lại bằng `codesign --force --sign -` thì `onnxruntime`, `cv2`, `pymupdf`, `litellm` nạp bình thường. Bớt 57-69 MB.
3. **Bỏ bản model RapidOCR trùng** trong `site-packages/rapidocr/models` (30 MB). `rapid_engine.py` đã trỏ `model_root_dir` vào `models/rapidocr`; cần chạy lại đường scan để chắc RapidOCR không tìm bản trong wheel.
4. **Bỏ phần thừa của Python di động** (pip, tkinter, tcl/tk, idlelib, ensurepip: 23 MB) và **công cụ dev của onnxruntime, thư mục `litellm/proxy/_experimental/out`, file `.c`/`.h`** (41 MB). Thêm vào `PRUNE_PACKAGES` hoặc một danh sách cắt mới.

## Bậc 2: vá nhỏ trong lõi, phải kiểm chức năng (giảm thêm khoảng 380 MB)

5. **Chỉ mang họ font EN của BabelDOC (−220 MB).** Không thể chỉ xoá file: BabelDOC (1) gộp font của mọi ngôn ngữ vào danh sách fallback của nhau ngay lúc import (`__add_fallback_to_font_family`), rồi `FontMapper` mở từng font trong danh sách; (2) mỗi lần dịch, `warmup()` kiểm đủ mọi font trong `EMBEDDING_FONT_METADATA` và tải về nếu thiếu, không có mạng thì thoát. Cách làm: trong `pdf_translate`, trước khi BabelDOC dùng tới, xoá tại chỗ các tên font CJK khỏi `EMBEDDING_FONT_METADATA` và khỏi các danh sách trong `ALL_FONT_FAMILY`. Phải chắc bản vá cũng chạy trong tiến trình con nếu pdf2zh_next chạy BabelDOC bằng `multiprocessing` kiểu spawn. Đánh đổi: nếu PDF gốc tiếng Anh có chữ Hán/Kana/Hangul trong đoạn được dựng lại (tên riêng trong trích dẫn), chữ đó không còn font dự phòng. Lợi phụ không đáng kể: băm SHA3 bộ font mỗi lần dịch giảm từ 0,28 s xuống 0,03 s.
6. **Thay skimage bằng một hàm SSIM nhỏ, bỏ skimage, scipy, networkx, imageio, tifffile (−109 MB).** BabelDOC import `from skimage.metrics import structural_similarity` ở đầu `high_level.py`, nên phải có một module `skimage.metrics` giả trong lõi (chỉ cho bản đóng gói) cài bằng numpy và `cv2.blur` với viền phản chiếu, cùng cửa sổ 7 và `data_range` như mặc định của skimage. Kèm một bài kiểm so kết quả với skimage thật trên ảnh ngẫu nhiên và ảnh trang PDF (sai số dưới 1e-6). scipy chỉ bị kéo vào qua skimage (đã soát mọi import của babeldoc, pdf2zh_next, rapidocr, ocrmypdf, pdf_translate).
7. **Cắt các gói không được nạp (−57 MB)** dựa trên bản ghi `sys.modules`. Trước khi cắt, chạy thêm bản ghi đó cho `assist`, `annotate`, `glossary`, `check`, và gắn bài kiểm "chạy cả năm đường trên lõi đóng gói sạch" (`spike/ocr-scan/run-bundled-core.sh` mở rộng) vào quy trình build, vì một bản nâng cấp pdf2zh_next hay litellm có thể bắt đầu import một gói đã bị cắt.

## Bậc 3: quyết định kiến trúc (cần anh chọn)

8. **`litellm` → `litellm-core` (−30 đến −40 MB, rủi ro thấp).** Cùng namespace `litellm`, cùng `acompletion`, `cost_per_token`, `completion_cost`; bỏ UI quản trị và các phụ thuộc bắt buộc `boto3`, `tokenizers`, `huggingface-hub`. Có bản 1.110.1 cho macOS arm64 (wheel 33 MB so với 40 MB). Chỉ `pdf-translate` phụ thuộc litellm trong `uv.lock`, nên đổi được trong `pyproject.toml`. Lưu ý: hai gói không được cài cùng nhau.
9. **Bỏ litellm, gọi thẳng SDK `openai` (−107 MB nữa, rủi ro trung bình).** `openai` đã có sẵn vì pdf2zh_next dùng nó. Mất: tiền tố nhà cung cấp kiểu `anthropic/...`, `gemini/...` tự đổi định dạng, và bảng giá để tính `cost_usd`. OpenRouter, OpenAI, DeepSeek, Ollama, LM Studio đều nói giao thức OpenAI; Anthropic và Gemini có endpoint tương thích OpenAI. OpenRouter trả chi phí trong `usage`. Phải sửa `llm.py`, lệnh `check`, cách đọc tên model trong `.env` và hộp Cài đặt.
10. **Tách lõi ra khỏi app, tải ở lần mở đầu.** App còn khoảng 6 MB, lõi (khoảng 290 MB nén sau bậc 1-2) tải từ GitHub Releases vào `~/Library/Application Support`, kiểm sha256. Lợi: cập nhật giao diện không bắt tải lại lõi. Hại: lần đầu cần mạng (dù dịch vẫn cần mạng cho LLM), thêm mã tải, tiếp tục khi đứt mạng, và quản lý phiên bản lõi khớp với app. Tổng dung lượng người dùng tải không đổi.
11. **Phát hành bằng DMG nén LZMA (ULMO).** `bundle.targets` hiện chỉ là `app`. Nếu phát hành `.dmg`, chuyển bằng `hdiutil convert -format ULMO`: trên lõi hiện tại xz nhỏ hơn gzip khoảng 24% (435 so với 573 MB), mở DMG chậm hơn một chút. Không đổi dung lượng sau khi cài.

## Không nên làm

- Lượng tử hoá hay đổi model DocLayout (72 MB) và model RapidOCR: đổi chất lượng bố cục và OCR, mà các lựa chọn hiện tại đã được đo và chốt.
- Tự build OpenCV không có ffmpeg để bớt 26 MB: tốn công dựng và giữ một bản build riêng, lợi ít.
- Nén `site-packages` thành zip để `zipimport`: các thư viện nhị phân không nạp được từ zip, phần còn lại đã nhỏ sau bậc 1.

## Đề xuất

Làm bậc 1 và bậc 2 trong một kế hoạch (đích khoảng 670 MB thô, khoảng 290 MB nén), kèm bài kiểm chạy năm đường trên lõi đóng gói sạch. Chuyển sang `litellm-core` cùng lúc vì rủi ro thấp. Các hướng 9, 10, 11 để anh quyết sau khi biết đích kích thước là gì.

## Câu hỏi còn mở

- Đích của anh là dung lượng tải về, dung lượng sau khi cài, hay cả hai, và con số mong muốn là bao nhiêu? Câu này quyết định có cần hướng 9 (bỏ litellm) và hướng 10 (tách lõi) hay không.
- Có chấp nhận lần mở đầu chậm thêm khoảng 3 giây để bỏ `.pyc` (hướng 1) không?
- Có chấp nhận mất font dự phòng cho chữ Hán/Kana/Hangul trong PDF tiếng Anh (hướng 5) không?
