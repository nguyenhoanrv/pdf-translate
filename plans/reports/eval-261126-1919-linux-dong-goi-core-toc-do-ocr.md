# Kết quả: tăng tốc OCR, sửa lệch tô sáng, lõi chạy trên Linux, đóng gói lõi vào app

Ngày 2026-11-26. Kế hoạch: `plans/261126-0321-linux-dong-goi-core-toc-do-ocr/`. Chưa commit gì.

## Tóm tắt

| Việc | Kết quả |
|---|---|
| 1. Tăng tốc OCR | Đạt: `Rec.rec_batch_num` 6 → 1, giảm 33–40% thời gian OCR 12 trang, cùng model và cùng chữ; chốt chặn `scan-ab.py gate tess-deskew prod` đạt cả 7 nhóm. Chi tiết ở `eval-261125-2133-duong-scan-rapidocr.md`, mục "Tăng tốc OCR". |
| 2. Lệch tô sáng trang nghiêng | Đạt: lệch trung vị 4,1 pt → 0,6 pt ở trang nghiêng ±1° (mục tiêu ≤ 1 pt). |
| 3. Lõi chạy trên Linux | Đạt: trang ảnh dùng RapidOCR khi không có Vision; chạy thật trong container Debian arm64 không có Tesseract. Chất lượng so với Vision có nhóm còn kém (xem dưới). |
| 4. Đóng gói lõi vào .app | Đạt phần lõi: bản .app 1,25 GiB, lõi trong gói chạy với môi trường sạch, HOME rỗng, mạng bị chặn. Chưa mở app bằng giao diện. Vượt mục tiêu kích thước 700 MB. |

## 2. Lệch tô sáng

- Khung trái của app mở PDF gốc của người dùng (`panes.tsx`: `leftPath = doc.path` ở chế độ chia đôi), còn `src_box` nằm trong khung ảnh đã xoay thẳng.
- Plugin ghi góc từng trang (số trang lấy từ tên file `000003_rasterize.png` của OCRmyPDF 17) vào file do `ocr_pdf` đặt tên qua biến `PDF_TRANSLATE_DESKEW_LOG`; `parmap.unrotate_src_boxes` xoay ngược `src_box`, giữ nguyên `dst_boxes`; trang có /Rotate hay không có góc không đổi.
- `tests/deskew-box-check.py`: xoay ngược khớp Pillow (sai ≤ 0,03 px), 430 từ so với vị trí thật: trung vị 0,61 pt sau xoay ngược so với 4,07 pt trước đó (+1°) và 0,60 so với 4,13 (−1°); cả pipeline với LLM giả gọi xoay ngược đúng một lần, IoU của ô với hộp bao chữ thật 0,97 so với 0,91.
- Hộp bao của ô đã xoay rộng hơn chữ một chút (nghiêng 1°: vài pt ở đoạn rộng); chấp nhận như kế hoạch.

## 3. Linux

- Mã: `rapid_engine.py` (engine dùng chung), `imagepage/rapid.py` (cấu hình đã chốt ở báo cáo Linux), `vision.image_backend()` chọn engine, biến `PDF_TRANSLATE_IMAGE_OCR=vision|rapid`, thông báo giai đoạn nêu tên engine thật.
- Ngưỡng trang dày chữ: RapidOCR cho scan 50–150 dòng, slide tối đa 34 dòng (một slide có dòng trung vị 1,64%), nên ngưỡng 20 dòng của Vision làm slide bị nhận nhầm; RapidOCR dùng 40 dòng (đo trên cả 105 ảnh bộ mẫu, `spike/ocr-scan/measure-dense.py`).
- Chốt chặn `score.py --gate vision:prod-rapid` **không đạt**, đúng điểm yếu đã ghi ở báo cáo Linux: 8 chỉ số kém hơn Vision, tất cả ở slide nền ảnh chụp (từ đúng 95,5 → 94,0; dò ra chữ 99,9 → 96,9; khung dòng khớp 99,2 → 96,3; lỗi ký tự 4,6 → 5,8), slide nền tối (khung dòng khớp 97,9 → 96,1, dòng gộp sai 0,8 → 1,8), nền pastel (từ đúng 97,3 → 96,3) và khung dòng của trang bài báo (85,9 → 83,5). Hơn Vision ở phần còn lại: scan thật 85,6 → 98,1% từ đúng, bài báo 94,4 → 97,7%, slide sáng và gradient. Số đo khớp từng số với bản chốt của báo cáo Linux, nên mã sản phẩm tái hiện đúng cấu hình đó. Thử hạ ngưỡng dò (`Det.thresh` 0,2, `Det.box_thresh` 0,4) không cải thiện nền ảnh chụp, không đổi.
- Dịch thử trên Mac ép RapidOCR, LLM giả: cảnh báo bố cục 7 so với 5 của Vision trên 3 bộ slide (báo cáo Linux: 7 so với 6); scan Attention đi đường OCR + BabelDOC ở cả hai engine.
- Trong container Debian arm64 (Python 3.12, không Tesseract, không Vision; `spike/ocr-linux/run-core-linux.sh`): `imagepage-rapid-check`, `ocr-rapid-check`, `deskew-box-check` đạt; dịch slide ảnh bằng RapidOCR (`image_pages [1, 2, 3]`, 82 và 38 đoạn, 1 và 4 cảnh báo bố cục) xong với `status ok`. Chạy x86_64 và các bản Linux khác chưa thử.
- Ba bài kiểm `imagepage-layout-check`, `imagepage-render-check`, `imagepage-vision-check` đã không đạt trước khi sửa (kiểm bằng `git stash`: cùng lỗi), không do thay đổi này.

## 4. Đóng gói

`app/scripts/build-core.sh` dựng `app/src-tauri/resources/core` (không commit, giữ `.gitkeep`): CPython di động của uv, thư viện theo `uv.lock` (`uv pip install --target`, không editable), cắt `gradio`, `gradio_client`, `pandas`, `sklearn`, `PyObjCTest`, `boto3`, `botocore`, `s3transfer`, `language_data`, `bin/` và thư mục `tests`, biên dịch sẵn, model RapidOCR, font + model bố cục BabelDOC, `bin/pdf-translate` (đặt PYTHONPATH và đường tới model theo vị trí của chính nó) và file mẫu cấu hình. Dựng mất khoảng 20 giây khi đã có cache tải về.

| Phần | MB |
|---|---|
| Python di động | 69 |
| thư viện (site-packages) | 926 |
| model RapidOCR | 30 |
| font + model BabelDOC | 337 |
| tổng lõi | 1361 |
| .app sau khi Tauri đóng gói | 1,25 GiB (≈ 1280) |

Lớn nhất trong thư viện: litellm 183, onnxruntime 86, scipy 68, cv2 67, pymupdf 60, rapidocr 32, skimage 28, openai 28. Không cắt thêm: scipy và skimage do BabelDOC nạp lúc import, litellm là đường gọi LLM, và cắt tiếp chỉ có cách làm hỏng một đường. Font BabelDOC 254 MB phần lớn là font CJK không dùng cho Anh → Việt, nhưng BabelDOC kiểm đủ cả bộ trước mỗi lần dịch và thoát lỗi nếu thiếu một font khi không có mạng (đã thử với chỉ Noto: lỗi), nên đóng đủ bộ.

Cách chọn đã ghi vào quyết định:

- Model BabelDOC: cache của BabelDOC cố định ở `~/.cache/babeldoc` theo thư mục nhà, không đổi được bằng biến môi trường, nên lõi nối các thư mục con của bộ đóng gói vào đó bằng liên kết mềm (`bundled_assets.py`), không chép 340 MB; thư mục thật người dùng đã có được giữ nguyên, liên kết trỏ vào nơi không còn tồn tại được nối lại.
- Model RapidOCR: `PDF_TRANSLATE_RAPIDOCR_MODELS` do `bin/pdf-translate` đặt, thư mục chỉ đọc, không khoá tải. App không phải truyền biến nào (README nói app xoá `PDF_TRANSLATE_*` khỏi môi trường lõi; launcher đặt sau khi đã xoá).
- `ocr.py` chạy `python -m ocrmypdf` khi không có tệp lệnh `ocrmypdf`.
- Tauri chép thư mục `core` vào `Contents/Resources/core` và bỏ qua liên kết mềm bằng cách chép nội dung (an toàn, Python vẫn chạy).
- `core_locator.rs`: `CoreSource::Bundled` đứng sau đường dẫn người dùng đặt và trước `uv run` của repo; `template_path` lấy file mẫu cấu hình trong gói khi không có repo. Người phát triển muốn chạy mã repo thì đặt đường dẫn lõi trong Cài đặt.

Đã kiểm:

- `env -i PATH=/usr/bin:/bin ... bin/pdf-translate translate --help` thoát 0, nhắc `--progress-json`.
- Môi trường sạch (PATH tối thiểu, HOME rỗng, proxy trỏ vào cổng đóng, `HF_HUB_OFFLINE=1`), lõi nằm trong `Contents/Resources/core` của bản .app: dịch PDF có chữ (BERT trang 1), PDF scan `--ocr force` (Attention trang 1) và slide ảnh (2 trang) đều `status ok`; không tạo `~/.cache/pdf-translate` (model OCR đọc từ gói). Đã gặp và sửa một lỗi nhờ kiểm này: xoá file `*.pyi` làm hỏng `skimage` (lazy_loader cần chúng).
- `cargo test`: 115 đạt, 0 lỗi (thêm 4 bài cho `Bundled`: thứ tự, thiếu, hỏng thì chuyển sang ứng viên kế, lõi thật vừa dựng).

## Chưa làm, chưa kiểm

- Chưa mở bản .app bằng giao diện để xem app chọn lõi đóng gói và dịch một PDF; chưa chạy `install-local.sh` (sẽ ghi đè app đang cài ở /Applications). Phần Rust chọn lõi được kiểm bằng `cargo test` với lõi thật, không phải bằng GUI.
- Chưa thử sau khi tải .app về từ nơi khác (quarantine) hay trên máy khác; chưa ký, chưa notarize, không có Intel/universal, không có .dmg.
- Chưa tải thử bản gói trên Mac không có mạng thật (đã chặn mạng bằng proxy đóng).
- Chưa kiểm container Linux x86_64.
- Kích thước 1,25 GiB vượt mục tiêu 700 MB đã ghi trong kế hoạch.

## Câu hỏi còn mở

- Có chấp nhận ~1,3 GB cho gói app không, hay muốn thử cắt font BabelDOC bằng cách vá BabelDOC (nhỏ hơn khoảng 220 MB nhưng gắn chặt vào nội bộ BabelDOC)?
- Có chạy `install-local.sh` để cài bản mới vào /Applications và kiểm bằng giao diện không?
