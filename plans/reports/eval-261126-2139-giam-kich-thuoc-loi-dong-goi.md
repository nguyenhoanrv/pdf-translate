# Giảm kích thước lõi đóng gói: kết quả

Ngày 2026-11-26. Plan: `plans/261126-1409-giam-kich-thuoc-loi-dong-goi/`. Phân tích trước đó: `plans/reports/brainstorm-261126-2056-giam-kich-thuoc-build.md`.

## Kết luận

Lõi đóng gói từ **1.344 MB xuống 674 MB** (nén gzip -6 từ **573 xuống 293 MB**), đạt đích ≤ 700 và ≤ 320 MB. `PDF Translate.app` đã cài lại với lõi này nặng 681 MB. Mọi đường lệnh của lõi chạy được trong môi trường sạch, chặn mạng, cả với lõi nằm trong app đã cài. Lần dịch đầu tiên chậm thêm 3,2 giây vì Python biên dịch bytecode, các lần sau như cũ. Chưa kiểm bằng giao diện app.

Bản đầu tiên (667 MB, chỉ 10 font) làm mất im lặng ký hiệu mà LLM thêm vào bản dịch (→ ≤ ∈ ✓ ●); reviewer tìm ra và tái hiện được. Đã sửa bằng cách giữ thêm `SourceHanSansCN-Regular` (10 MB) làm font dự phòng, có bài kiểm từ đầu tới cuối (xem "Lỗi ký hiệu" dưới).

## Kích thước qua từng bước

Đo bằng `tests/bundled-core-check.sh` (dòng "MB thô" và "MB nén gzip -6"); mọi lần đo đều chạy đủ các đường.

| Bước | Thô (MB) | Nén (MB) | Ghi chú |
|---|---:|---:|---|
| Nền (HEAD `27a4839`) | 1.344 | 573 | |
| Phase 2: cắt trong `build-core.sh` | 1.002 | 457 | bỏ `.pyc`, strip và ký lại, bỏ model RapidOCR trùng, pip/Tk/idle, công cụ dev của onnxruntime, UI quản trị litellm, file `.c`/`.h` |
| Phase 3 và 4: `litellm-core`, chỉ font họ EN | 773 | 323 | font 337 → 117 MB; `litellm-core` chỉ bớt 9 MB (`tokenizers`), xem dưới |
| Phase 5: SSIM thay skimage | 696 | 296 | `site-packages` 597 → 520 MB |
| Phase 6: cắt gói không được nạp | 667 | 288 | còn 8,3 MB gói không được nạp, giữ có chủ đích |
| Sửa sau review: giữ font ký hiệu | **674** | **293** | font BabelDOC 117 → 127 MB |

Lõi cuối: Python 28 MB, `site-packages` 490 MB, model RapidOCR 30 MB, BabelDOC 127 MB (DocLayout 72 MB, 11 font 44 MB, cmap, tiktoken).

## Các đường đã kiểm

`tests/bundled-core-check.sh`, `PATH=/usr/bin:/bin`, `HOME` rỗng, proxy trỏ vào cổng đóng, LLM giả cục bộ: `translate --help`; `translate` PDF có chữ (BERT trang 1), PDF scan `--ocr force`, slide ảnh (Apple Vision); `glossary`; `ocr`; `annotate`; `assist` (Explain và chat); `check`. Đạt ở lõi trong repo sau từng phase và ở lõi trong `/Applications/PDF Translate.app`. Bài cũng kiểm lõi không có file `.pyc` nào sau khi chạy.

Bài kiểm khác: `tests/babeldoc-fonts-check.py` (bảng font đúng 11 font, không họ nào có loại rỗng; tám font Noto đủ 146 chữ tiếng Việt dựng sẵn; font dự phòng có đủ 54 ký hiệu hay gặp; một PDF có chữ Hán dịch xong khi chỉ có các font giữ lại, `HOME` rỗng, chặn mạng, và 6 ký hiệu LLM giả chèn vào đều có trong chữ của PDF dịch), `tests/ssim-shim-check.py` (khớp skimage tới 12 chữ số trên ảnh ngẫu nhiên và trang PDF thật), `tests/llm-retry-check.py`, `tests/provider-routing-check.py`, `tests/check-command-check.py`, `tests/assist-smoke.py`, `tests/annotate-check.py`, `tests/glossary-trim-check.py`, `tests/progress-json-smoke.py`, `tests/toc-page-check.py`, `cargo test` (115 đạt) đều đạt; `progress-json-smoke`, `toc-page-check`, `ssim-shim-check` chạy lại sau khi sửa font ký hiệu vẫn đạt.

## Lỗi ký hiệu (tìm ra khi review)

Họ font tiếng Anh gần như không có ký hiệu: so với cả 34 font, 10 font giữ lại thiếu 690 ký hiệu (0/31 mũi tên, 3/112 toán tử, 0/128 kẻ khung, 0/47 dingbat, 20/160 chữ số khoanh tròn). `FontMapper` của BabelDOC chỉ dùng font loại "normal" khi khớp đậm/nhạt và có chân/không chân, còn font "fallback" thì dùng bất kể kiểu; trước khi cắt, ký hiệu được vẽ bằng font Source Han trong danh sách "normal" đã gộp. Không còn font nào có glyph thì BabelDOC bỏ ký tự đó khỏi PDF, không có dòng log nào. Ký hiệu đã có trong font của PDF gốc thì không bị ảnh hưởng (BabelDOC dùng lại font gốc), nên lỗi chỉ xảy ra với ký hiệu do LLM thêm.

Cách sửa: giữ `SourceHanSansCN-Regular` và thêm vào cuối danh sách "fallback" của mọi họ. Font này có đúng tập ký hiệu như các font Source Han khác: 54/58 ký hiệu hay gặp, cùng 4 ký hiệu thiếu (✔ ✗ ✘ ►) như trước khi cắt. Đánh đổi còn lại: ký hiệu và chữ Hán trong đoạn dựng lại luôn vẽ bằng Source Han Sans thường, kể cả trong đoạn đậm hay có chân; chữ nghiêng mất font LXGW WenKai. Đã kiểm: đặt lại cấu hình cũ thì `tests/babeldoc-fonts-check.py` thất bại ở 4 kiểm (6 ký hiệu chèn vào mất khỏi PDF), cấu hình mới thì đạt.

Câu "chữ Hán, Kana, Hangul không còn font dự phòng" trong bản trước của README và module là sai: GoNotoKurrent phủ đủ Kana, Hangul và khoảng 57% chữ Hán; thứ thật sự mất là ký hiệu. Đã sửa cả hai.

Các mục khác reviewer nêu đã sửa: bài kiểm từ chối chạy khi cổng LLM giả đang bận và chỉ dừng đúng PID của stub mình bật (trước đó `pkill` theo tên có thể giết stub của lần chạy khác); hết giờ ở một đường thì giết cả process group và chuyển sang đường sau; bản ghi module ghi ngay lúc import (audit hook) thay vì lúc thoát, vì tiến trình con của BabelDOC có khi thoát bằng `os._exit` (bản ghi mới thấy 23 tiến trình thay vì 15, danh sách gói không được nạp không đổi); `trim_font_tables` báo lỗi khi một loại font của một họ thành rỗng; `uv pip install --link-mode copy` để bước strip và ký không lan vào cache của uv. Không làm: đưa mã bản build vào đường dẫn cache bytecode, vì Python đã so thời gian sửa và kích thước file nguồn (khác nhau giữa các lần uv giải nén), còn mỗi phiên bản một thư mục thì để lại khoảng 60 MB mỗi lần nâng app.

## Phát hiện

- **Bỏ bytecode**: lần dịch BERT trang 1 đầu tiên 22,3 s, lần hai và ba 19,1 và 19,0 s; cache `~/Library/Caches/pdf-translate/pycache` 57 MB. `translate --help` 0,2 s ở cả lần đầu.
- **Strip bắt buộc ký lại**: đã kiểm lại khi build; mỗi `.so`/`.dylib` được `codesign --verify` sau khi ký, sai một file là build lỗi.
- **Bản vá font tới được tiến trình con**: chứng minh bằng lần dịch chặn mạng chỉ có các font giữ lại (cả ở repo lẫn lõi đóng gói); bản vá chạy qua finder cài lúc import `pdf_translate`, không cần `sitecustomize.py` dự phòng.
- **Hàm SSIM thay thế được gọi thật**: bước `DetectScannedFile` của BabelDOC gọi nó ở mọi lần dịch (BERT 2 trang: 2 lần, ảnh 842×596), không chỉ import.
- **`litellm-core` bớt ít hơn ước tính** (9 MB so với 30-40 MB trong báo cáo brainstorm): giao diện quản trị 21 MB đã được cắt ở phase 2, mã SDK còn lại giống hệt litellm. Bản khoá là 1.110.4.
- **Lỗi Vision một lần**: ở phase 5, đường slide lỗi `e5rtError` của Apple Vision khi một bài kiểm khác cũng dùng Vision chạy song song; chạy lại riêng thì đạt, và đạt ở mọi lần sau. Không liên quan đến thay đổi nào.
- **Bài kiểm đầu tiên ghi `.pyc` vào bundle** (python của lõi chạy driver và pikepdf): đã sửa (`-B`, `PYTHONDONTWRITEBYTECODE`), xoá 113 file đã ghi trong app, và thêm kiểm "lõi không có `.pyc`".

## Có sẵn từ trước, không do plan này

- litellm tải bảng giá từ GitHub mỗi lần một tiến trình nạp nó (khi chặn mạng thì thử ba lần rồi dùng bản có sẵn), nên mỗi lệnh có thể chậm thêm vài giây khi mạng chậm, và mỗi lần chạy có một request ra GitHub. Đặt `LITELLM_LOCAL_MODEL_COST_MAP=True` trong lệnh khởi chạy sẽ tránh được.
- Bảng giá có sẵn của cả `litellm` 1.110.1 lẫn `litellm-core` 1.110.4 không có `openrouter/deepseek/deepseek-chat` (cùng 4.877 model): khi không tải được bảng giá từ GitHub, chi phí của model mặc định là "không biết giá".
- `codesign --verify --deep` trên app báo "code has no resources but signature indicates they must be present" cho file chạy chính: file đó được ký ad-hoc lúc liên kết và bundle không ký (không có `_CodeSignature`). Plan này không đụng tới file đó.

## Đánh đổi đã chấp nhận

- Ký hiệu và chữ Hán trong đoạn được dựng lại vẽ bằng Source Han Sans thường, không theo đậm/nhạt hay có chân của đoạn; chữ nghiêng mất font LXGW WenKai (áp cho cả repo và lõi gói). Mở ngôn ngữ nguồn khác thì thêm họ font đó vào `KEEP_FONTS` trong `src/pdf_translate/babeldoc_fonts.py`.
- Lần dịch đầu tiên chậm thêm khoảng 3 giây.
- Gói giữ lại dù không được nạp ở bài kiểm (8,3 MB): `azure`, `fastapi`, `starlette`, `websockets`, `opentelemetry`, `jsonschema`, `filelock`, `dateutil` và vài gói nhỏ hơn, vì litellm đi tới chúng tuỳ cấu hình người dùng (model `azure/`, lỗi guardrail).

## Chưa làm

- Chưa kiểm bằng giao diện app (mở app, dịch qua hộp Dịch). Phần Rust và giao diện không đổi; lõi trong app đã qua mọi đường của bài kiểm.
- Chưa thử trên máy khác (Gatekeeper, quarantine).

## Câu hỏi còn mở

- Có thêm `LITELLM_LOCAL_MODEL_COST_MAP=True` vào lệnh khởi chạy (bỏ request ra GitHub mỗi lần chạy, giá lấy theo bảng có sẵn trong gói) không?
