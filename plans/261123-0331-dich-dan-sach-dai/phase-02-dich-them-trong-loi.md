---
phase: 2
title: "Dịch thêm trong lõi"
status: completed
priority: P1
effort: "3.5d"
dependencies: [1]
---

# Phase 2: Dịch thêm trong lõi

## Goal

Thêm `pdf-translate translate <pdf> --append --pages P --out DIR`: dịch các trang `P` chưa dịch và ghép vào bản dịch có sẵn ở `DIR`, nguyên tử, chỉ gọi LLM cho trang mới, không đụng tới chỗ sửa đang chờ.

## Files to Create / Modify

- Modify: `src/pdf_translate/cli.py` (cờ `--append`, kiểm tham số, docstring usage ở đầu file và help)
- Modify: `src/pdf_translate/pipeline.py` (`_append`, bước commit riêng; chặn lần dịch thường ghi đè cuốn sách)
- Create: `src/pdf_translate/splice.py` (ghép trang mono/dual và dựng lại mục lục theo cách spike chọn)
- Modify: `src/pdf_translate/glossary.py` (rút thuật ngữ trang mới ra CSV tạm, gộp vào bảng của cuốn; dấu vân tay không còn `pages`)
- Modify: `src/pdf_translate/parmap.py`, `src/pdf_translate/memory.py` (gộp)
- Modify: `src/pdf_translate/pages.py` (giới hạn dải trong `[1, total]` trước khi lặp; hợp, hiệu, chuỗi spec chuẩn hóa)
- Modify: `tests/stub-llm.py` (chế độ trả thuật ngữ theo chữ nguồn và gắn mã riêng của mỗi lần chạy vào bản dịch)
- Create: `tests/append-check.py`
- Modify docs: `README.md` (bảng cờ ở dòng 46–50, lệnh app ở dòng 90–91), `app/README.md:18`

## Trạng thái của cuốn sách

<!-- Red team: hợp đồng result.json và vòng đời từng file -->
`result.json`:
- `pages`: spec chuẩn hóa (ví dụ `"1-4"`, không bao giờ `"1-2,3-4"`) của mọi trang đã dịch. `null` là cả cuốn; hợp phủ hết mọi trang thì cũng ghi `null`. Giữ nghĩa này để dựng lại, thư viện và app cũ vẫn đúng.
- `segments`: `[{pages, model, finished_at, translate_s, setup_s, glossary_usd, translate_usd}]`. `setup_s` là phần thời gian không tỷ lệ với số chữ (lượt 0, khởi động BabelDOC, bản đồ đoạn); USD là `null` khi nhà cung cấp không báo giá. Bản dịch cũ không có `segments` thì coi là một phần duy nhất. Không lưu tổng của cả cuốn: app tự cộng (phase 4).
- `input`, `total_pages`, thêm `source_sha256` của PDF gốc.
- `first_run` giữ như hiện nay; khi có `segments`, dựng lại lấy `first_run` từ `segments[0]` (phase 3).
- `book_rev`: số tăng mỗi lần commit; cũng ghi vào `paragraphs.json`, để app và lõi biết hai file thuộc cùng một lần commit.

Vòng đời các file trong `out_dir` khi dịch thêm:

| File | Cách xử lý |
|---|---|
| `*.vi.mono.pdf`, `*.vi.dual.pdf` | Ghép trang mới vào bản sao, rồi thay |
| `paragraphs.json` | `merge_records(cũ, mới, replace_pages=trang mới)`; bản đồ mới hỏng thì cả lần dịch thêm hỏng, bản cũ còn nguyên |
| `translations.json` | Nạp hết bộ nhớ cũ (không qua `expect_model`), thêm mục mới, ghi lại |
| `<name>.glossary.csv`, `.report.json` | Gộp: hàng cũ giữ nguyên, thêm hàng mới; report giữ tóm tắt và ngành của phần đầu |
| `glossary-user.applied.json` | **Giữ nguyên bản cũ** |
| `overrides.json`, `glossary-user.csv`, `notes.json`, `chat.json` | Không đụng (`REBUILD_KEEP`) |
| `review.jsonl` | Nối thêm |
| `imagepage-cache.json` | Gộp theo khóa |
| `run.log` | Của lần chạy mới |
| `result.json` | Ghi sau cùng |

## Tasks & Steps

1. <!-- Red team: kiểm đầu vào, dải trang trống, PDF lạ -->**Kiểm đầu vào của `--append`:**
   - phải có `--out` và `--pages` không rỗng; không nhận `--rebuild` hay `--ignore-cache` cùng lúc;
   - `out_dir` phải có `result.json` trạng thái ok, `translations.json`, `paragraphs.json`, và PDF mono hoặc dual;
   - PDF đưa vào phải trùng `input` của bản dịch, có cùng `source_sha256` (bản dịch cũ chưa có thì tính và so với `pdf_sha256` trong report của lượt 0), và cùng `total_pages`;
   - `--pages` được giới hạn trong `[1, total_pages]`; trừ đi các trang đã dịch mà không còn trang nào thì báo lỗi.
   - <!-- Red team: bản dịch cũ thiếu bộ nhớ -->Bản dịch làm trước khi có bộ nhớ dịch và bản đồ đoạn (như `~/Documents/optimization-vi`) thì từ chối, kèm lời nhắn dịch lại phần đó trước.
2. <!-- Red team: dịch lại thường ghi đè cuốn sách -->**Chặn lần dịch thường ghi đè cuốn sách:** lần dịch thường vào một `out_dir` đã có hơn một phần thì phải có `--pages` phủ mọi trang đã dịch (hoặc không có `--pages`, tức cả cuốn); thiếu thì báo lỗi và gợi ý `--append`.
3. **Chạy phần mới trong thư mục tạm** `.<out>.append-XXXX` cạnh `out_dir`. Seed vào đó: bảng thuật ngữ của cuốn, `overrides.json`, `glossary-user.csv`, `glossary-user.applied.json`, `translations.json`. Chạy `_run` với `pages` = các trang mới.
4. <!-- Red team: đường đi của bảng thuật ngữ -->**Bảng thuật ngữ lớn dần:** `extract_glossary(..., out_csv=<work>/new.glossary.csv, pages=<trang mới>)`; gộp vào bảng của cuốn theo `norm`, hàng đã có thắng; truyền bảng đã gộp làm `opts.glossary` cho lần chạy BabelDOC. Dấu vân tay của bảng không còn khóa `pages`. Lần dịch thường đầu tiên không đổi.
5. <!-- Red team: chỗ sửa thuật ngữ đang chờ -->**Không dùng hết chỗ sửa đang chờ:** ở chế độ dịch thêm, bỏ qua `changed_terms`/`drop_matching` và không gọi `save_applied`. Chỗ sửa thuật ngữ vẫn áp cho trang mới qua bảng hiệu lực (`merge_glossary`), nhưng vẫn được tính là đang chờ cho các trang cũ cho tới khi dựng lại.
6. **Bộ nhớ dịch:** nạp `translations.json` cũ cho mọi lần dịch thêm, không qua `expect_model`. Proxy trả bản dịch đã có cho chữ nguồn trùng (tiêu đề chạy, chân trang). `model` của file là model của lần dịch thêm mới nhất (ghi trong docstring); `segments` ghi model từng phần.
7. <!-- Red team: request lỗi -->**Request lỗi:** `proxy_stats.errors > 0` thì lần dịch thêm hỏng (như dựng lại, `pipeline.py:248-253`); cuốn sách giữ nguyên, trang đó vẫn chưa dịch.
8. **Ghép trong thư mục tạm:** `splice.py` thay đúng các trang mới trong bản sao mono và dual của cuốn, dựng lại mục lục theo cách spike chọn, lưu nén. Gộp các file theo bảng vòng đời ở trên. Mọi việc ghép và lưu xong trước bước đổi chỗ.
9. <!-- Red team: tắt cứng giữa lúc đổi chỗ -->**Commit:** trong vùng chặn SIGTERM chỉ còn các lệnh `os.replace`; `result.json` (có `book_rev` mới) đổi chỗ sau cùng. Lúc bắt đầu mỗi lần dịch thêm hay dựng lại, xóa các thư mục `.<out>.append-*` và `.<out>.rebuild-*` còn sót. Nếu `book_rev` của `paragraphs.json` khác của `result.json`, lõi báo trong `result.json` (`book_rev_mismatch`) để app cảnh báo.
10. **Sự kiện:** vẫn chỉ các `stage` ocr, glossary, translate; bước ghép thuộc stage translate và kéo phần trăm tới 100 ở cuối.
11. **Docs:** thêm `--append` và các trường mới vào `README.md` (dòng 46–50 và 90–91), `app/README.md:18` và docstring ở `cli.py:3`.

## Verification

- `uv run python tests/append-check.py` (stub LLM ở cổng riêng 9916, chế độ có thuật ngữ và mã của mỗi lần chạy) kiểm:
  - dịch trang 1–2 của BERT, rồi `--append --pages 3-4`: mono và dual có trang 1–4 tiếng Việt; chữ trang 1–2 giống hệt trước khi thêm (mã của lần chạy thứ nhất còn nguyên); mục lục PDF giống bản gốc;
  - log của stub không có request nào cho chữ nguồn chỉ có ở trang 1–2;
  - `paragraphs.json` có bản ghi trang 1–4; `translations.json` có mọi `source_key` của chúng; `result.json` có `pages` là `"1-4"`, hai `segments` và `book_rev` tăng;
  - bảng thuật ngữ: hàng của lần đầu giữ nguyên bản dịch kể cả khi trang 3 rút ra cùng thuật ngữ với bản dịch khác, và hàng mới được thêm;
  - có chỗ sửa thuật ngữ đang chờ trước khi dịch thêm: sau đó `glossary-user.applied.json` không đổi, các mục của trang 1–2 vẫn trong bộ nhớ, và chỗ sửa vẫn được tính là đang chờ;
  - bị từ chối: `--pages` rỗng, trùng hết trang đã dịch, PDF khác cuốn (khác đường dẫn hay khác sha256), bản dịch thiếu bộ nhớ, lần dịch thường thiếu trang đã dịch;
  - stub trả lỗi cho một request thì lần dịch thêm hỏng và mọi file cũ còn nguyên;
  - hủy (SIGTERM) và hỏng giữa chừng: mọi file cũ còn nguyên, không còn thư mục tạm; thư mục tạm còn sót từ lần trước bị dọn;
  - tài liệu trộn trang ảnh và trang chữ; trang mục lục nằm trong phần mới.
- `tests/progress-json-smoke.py`, `tests/rebuild-check.py`, `tests/parmap-check.py`, `tests/toc-page-check.py` vẫn qua.

## Risk Assessment

- Đoạn vắt trang ở ranh giới: áp quy tắc spike; `append-check` có ca riêng cho trang ranh giới.
- Trang ảnh (`_overlay_step`) viết mono và dual riêng: kiểm ghép cho cả hai đường.
- Lần dịch thêm bị app tắt cứng (SIGKILL) trong lúc đổi chỗ vẫn có thể để lại hai file khác lần commit; `book_rev` cho phép phát hiện, không cho phép tự sửa. Ghi rõ giới hạn này trong docs.
