# Tốc độ bộ test Python: thời gian đi đâu và nên sửa ở đâu

Ngày: 2026-11-28. Chỉ đọc: không file nào của cây làm việc chính bị đổi. Mọi phép đo chạy trong một worktree riêng ở commit `185f4e1` (trước khi dời thư mục), venv Python 3.12 riêng, `samples/` nối tắt tới cây chính để đo cả biến thể `bert`. Máy: macOS arm64, 10 lõi, 24 GB. Cách đánh dấu: **[ĐO]** là số đo được, **[ƯỚC]** là suy ra từ số đo, **[DOC]** là lấy từ tài liệu.

Mục tiêu của người dùng: cả bộ test ≤ 15 phút trên máy dev (có `samples/` và macOS), mỗi job CI ≤ 15 phút trên `ubuntu-latest`, không bỏ kiểm nào.

## 0. Kết luận ngắn

| | Hiện nay | Sau thay đổi đề xuất | Đạt 15 phút? |
|---|---:|---:|---|
| Máy dev, cả bộ (141 test, 1805 lượt kiểm) | 2997 s (49:57) [ĐO] | **626 s và 630 s (10:26-10:30)** [ĐO, 2 lần chạy cách nhau 1,5 giờ, mọi test đạt] | Có, dư ~4,5 phút |
| CI, job dài nhất (sau thay đổi có thêm ca `test_edits_and_glossary`, hiện bị bỏ ở push/PR) | `core` 20:52, chưa có ca đó [ĐO] | **~8,4 phút** (job `edits`), các job pytest khác 6,2-6,4 phút, golden 3,1 phút [ƯỚC từ số đo CI + 4 shard chạy thử ở máy dev: 400 s] | Có, dư ≥ 3,6 phút |

Ba phát hiện quyết định:

1. **Thời gian của bộ test = số lần gọi CLI nặng × thời gian một lần gọi.** Bộ đầy đủ ở máy dev có 105 lần gọi CLI chạy BabelDOC (trên 8 s) cộng 65 lần gọi nhẹ lỗi sớm (0,1-0,2 s); 2997 s / 105 = 28,5 s mỗi lần gọi nặng (trung bình 2-6 trang, cả biến thể `bert`, trong lần chạy của người dùng; một lần 3 trang lúc yên tĩnh là 22,9 s với CoreML). Chạy tuần tự 5 test chậm nhất lúc yên tĩnh với CPU provider: tổng thời gian CLI = thời gian test (686 s). Phần Python của test (đọc PDF, so chuỗi, ghi file) dưới 1 s mỗi test. Không có "mã test chậm" để tối ưu; chỉ có số lần gọi, chi phí mỗi lần, và cách xếp chúng chạy song song.
2. **Chi phí mỗi lần gọi phần lớn là cố định** (máy yên tĩnh, 3 trang: 15,6 s với CPU provider; mô hình `9,5 s + 1,8 s × số trang`), và trên macOS còn thêm **~7,3 s do CoreML** (22,9 s) vì mô hình bố cục được biên dịch ở cả hai lượt BabelDOC (4,6 s mỗi lượt). CoreML hầu như chờ (0,44 lõi trung bình, so với 1,21 lõi của CPU provider) nên khi chạy song song nó **tắc**: 6 shard chạy cùng lúc mất 1085-1090 s với CoreML, 626-630 s với CPU provider.
3. **Chạy song song an toàn được sau khi sửa 1 điểm thật và 1 điểm mong manh** (mục 4.1): `test_pages_from_three` so danh sách thư mục dùng chung `~/.cache/babeldoc/working` nên hỏng khi có tiến trình khác chạy cùng lúc (2/2 lần chạy xdist chưa vá); hai test trong `test_cancel_deferred.py` hỏng nếu pytest được khởi chạy với SIGINT bị bỏ qua (job nền `cmd &` của shell không tương tác), kể cả chạy tuần tự. Không thấy khóa dùng chung, cổng đụng nhau gây lỗi, hay lỗi sqlite.

Đề xuất gọn (chi tiết ở mục 7):

1. Chia bộ test thành shard theo node id (một file khai báo, dùng chung cho máy dev và ma trận CI), shard cuối là "phần còn lại" để không ca nào rơi mất.
2. Chạy các shard song song bằng một script nhỏ ở máy dev; ma trận job ở CI. Không cần pytest-xdist.
3. macOS: cho tiến trình CLI của test dùng CPU provider của onnxruntime (shim ~20 dòng, chỉ bật khi import onnxruntime). Bắt buộc, vì thiếu nó 6 shard mất 18:05-18:10.
4. Sửa `test_pages_from_three` (hỏng thật khi song song) và làm `test_cancel_deferred` không phụ thuộc cách khởi chạy (cả hai sửa trong file test).
5. CI: ma trận 4 job pytest + 1 job golden; bỏ `--deselect` của `test_edits_and_glossary`.
6. Tùy chọn, bỏ ~145 s chờ vô ích trong `test_edits_and_glossary` (LLM không với tới).

Việc **không làm** ở mục 7.3. Độ không chắc chắn ở mục 7.5 và 8.

## 1. Cách đo, và độ tin cậy

- Worktree `185f4e1` + `uv sync` + `uv pip install pytest-xdist` (chỉ trong venv của worktree). Cuốn thử tổng hợp 10 trang dựng bằng `tests/support/books.py`. Stub LLM chạy như test thật (`tests/support/stub_llm.py`).
- Một lần gọi CLI được đo như test gọi: `python -m pdf_translate.cli translate ... --model openai/stub --api-base <stub>` (`sys.executable`, không `uv run`), `cwd` là gốc repo. Công cụ đo nằm ở scratchpad: `runcli.py` (mốc thời gian từng sự kiện `--progress-json`, CPU-giây qua `getrusage`), `phases.py` (cắt theo mốc trong `run.log`), `tracecli.py` (plugin pytest ghi từng lần gọi tiến trình con của test: loại, thời gian, mã thoát), `rss-sampler.py` (RSS cả cây tiến trình mỗi giây).
- **Nhiễu, và một sửa lại quan trọng**: agent khác chạy pytest ở cây chính trong cả buổi (load average 1,4-7 ở nhiều thời điểm). Bộ đo từng lần gọi đầu tiên (18:27-19:12) vì thế **bị thổi phồng khoảng 1,6 lần** (3 trang: 24,6 s CPU provider, 29,9 s CoreML) và đã được **đo lại lúc máy yên tĩnh** (22:19-22:26, không tiến trình nào khác, 3 lần lặp, độ lệch ≤ 0,03 s): **15,6 s** và **22,9 s**. Mọi bảng giải phẫu ở mục 2 dùng số yên tĩnh; số bị nhiễu chỉ được nhắc khi cần. Với các lần chạy cả bộ test cũng vậy: cùng cấu hình mà hai lần cách nhau ~2,5 giờ cho `-n 2` 632 s và 445 s, `-n 4` 547 s và 392 s (chênh tới 40%, các test của lần đầu chậm đều ~1,5×); lần nào có thể bị nhiễu thì ghi trong bảng. Thời gian chờ cố định (ngủ khi thử lại) không bị ảnh hưởng.
- Python 3.12.13 ở venv đo; CI dùng 3.13 (theo `ci-baseline.md`). Chưa đo khác biệt.
- Ba hiện tượng là do chính cách đo, được dùng ở mục 4 làm bằng chứng chứ không làm số đo: (i) shim đầu tiên import onnxruntime ở mọi tiến trình nên làm hỏng `test_sigterm_inside_block` (onnxruntime sinh luồng); (ii) `heavyfirst` với lịch `load` của xdist xếp các ca nặng nối đuôi nhau (665 s); (iii) các lần chạy được khởi chạy bằng `cmd &` trong script bash, tức SIGINT bị bỏ qua và kế thừa, làm hai test `thread_cancel` của `test_cancel_deferred.py` hỏng (đã tái hiện: chạy tuần tự, không xdist, bản gốc: 2 hỏng, 1 đạt; chạy foreground: 3 đạt).

## 2. Giải phẫu một lần gọi CLI (Q1)

Mọi số của mục này đo lúc máy yên tĩnh (xem mục 1), CoreML = mặc định của macOS, "CPU provider" = `onnxruntime` không thấy CoreML (giống Linux CI). Cuốn thử tổng hợp, stub LLM, `--no-review`, `--no-toc`.

### 2.1 Theo loại lệnh, 3 trang (giây) [ĐO, ba lần lặp cho dòng đầu, các dòng sau một lần]

| Loại | CoreML | CPU provider | Ghi chú |
|---|---:|---:|---|
| dịch lần đầu `--pages 1-3 --ignore-cache` | 22,9 / 23,3 / 22,7 | 15,6 / 15,6 / 15,6 | CPU provider: 18,9 CPU-giây, 1,21 lõi; CoreML: 10,2 CPU-giây, **0,44 lõi** (hầu hết là chờ) |
| `--rebuild` không có gì chờ | 0,07 | 0,07 | `_rebuild_nothing`, không import nặng |
| `--rebuild` sau khi sửa một đoạn | 21,1 | 12,7 | chạy lại cả hai lượt BabelDOC, không có lượt rút thuật ngữ |
| `--rebuild` sau khi đổi thuật ngữ | 22,7 | 14,6 | 7 mục gọi LLM thật (stub) |
| `--append --pages 4-5` | 20,8 | 12,4 | 2 trang mới; cộng bước ghép (không đáng kể) |
| bị từ chối sớm (`refused`, thiếu bản dịch, sai số trang) | 0,1-0,2 | 0,1-0,2 | không import litellm |

Theo số trang (dịch lần đầu, yên tĩnh):

| Số trang | 1 | 2 | 3 | 6 | 10 | Hồi quy |
|---|---:|---:|---:|---:|---:|---|
| CPU provider (s) | 11,2 | 12,9 | 15,6 | 20,3 | 27,2 | `9,5 + 1,8 × trang` |
| CoreML (s) | 19,7 | 21,0 | 22,9 | 26,1 | 31,3 | `18,5 + 1,3 × trang` |

CoreML nhanh hơn 0,5 s mỗi trang nhưng mất 9 s cố định; hòa vốn ở ~19 trang [ƯỚC ngoại suy], nên với mọi test (2-6 trang, bert 16 trang không dịch cả) CPU provider thắng. Với 2-6 trang, **chi phí cố định chiếm 47-73%** thời gian một lần gọi (CPU provider).

### 2.2 Một lần dịch 3 trang, chia theo giai đoạn (giây) [ĐO, yên tĩnh]

| Giai đoạn | CPU provider | CoreML | Cách đo |
|---|---:|---:|---|
| (a) `uv run` + khởi động trình thông dịch | 0,02 (`uv run --help` 0,07 s so với 0,05 s gọi thẳng venv) | như bên | 3 lần |
| (b) import tới sự kiện đầu: `litellm` 1,67 (riêng), `pdf2zh_next` 0,56, `babeldoc` 0,53, `pymupdf` 0,08, `onnxruntime` 0,07, `pdf_translate.cli` 0,04 | 1,43 | 1,42 | `import X` riêng 3 lần mỗi mô-đun; sau `pdf2zh_next` thì `litellm` thêm 1,2 s; sự kiện `glossary` đầu |
| lượt 0 rút thuật ngữ qua stub | 0,42 | 0,42 | `glossary` → `translate` |
| (c) lượt 1: dựng cấu hình, mở `cache.v1.db`, kiểm tài sản | 0,34 | 0,33 | log "Using translation engine" |
| (c) lượt 1: sinh tiến trình con + import lại | 0,49 | 0,49 | "translate in subprocess" → "Using OpenAI translator" |
| (c) lượt 1: **tạo phiên ONNX** (mô hình bố cục) | **0,15** | **4,57** | "Loading ONNX model" → "start to translate" |
| lượt 1: BabelDOC làm việc (gồm (d) (e) (f)) | 4,90 | 4,18 | "start to translate" → "finish translate" |
| lượt 1: chờ kết thúc, dọn | 0,35 | 0,35 | → "cleanup temp files" |
| giữa hai lượt: nhãn hình, mục lục (`toc_s` 0,0-0,1), chuẩn bị lượt phụ | 0,79 | 0,81 | `figures_s` 0,4 |
| lượt 2 (lấy bản đồ đoạn: chạy lại BabelDOC với `--debug`): cấu hình + ONNX | 0,19 | **4,67** | cùng cách đo |
| lượt 2: BabelDOC làm việc (chỉ mono) | 5,56 | 4,86 | |
| lượt 2: dọn + (g) hậu xử lý (ghi `result.json`, sổ `runs.jsonl`) | 0,39 | 0,13 | |
| **Tổng** | **15,2** (15,6 đo ngoài) | **22,4** (22,9 đo ngoài) | |

Trong "BabelDOC làm việc" của lượt 1 (3 trang, sự kiện tiến độ) [ĐO]: đọc PDF 0,35; nhận diện scan 0,34; **(d) bố cục 0,76 s** với CPU provider, **0,23 s** với CoreML (~0,25 s/trang so với ~0,08 s/trang); đoạn văn 0,36; công thức/kiểu chữ 0,34; **(e) dịch qua proxy + stub 0,94** (23 đoạn, 13 request); xếp chữ 0,52; thêm font 0,18; **(f) ghi PDF: sinh lệnh vẽ 0,36 + cắt font 0,24 + lưu PDF 1,40 = 2,0 s**. Lượt 2 chiếm ~40% một lần gọi (6,1 s); BabelDOC tổng cộng (hai lượt) khoảng 70%.

### 2.3 Trả lời các câu hỏi của Q1

- **`--rebuild` có làm lại nhận diện bố cục không?** Có. `_rebuild` gọi lại `_run` với `replay_memory=True`: chạy lại **cả hai lượt BabelDOC** (lượt dịch và lượt phụ lấy bản đồ) trên các trang bị ảnh hưởng cộng hai trang kề. Không có lớp lưu trạng thái bố cục nào giữa các lần chạy; chỉ phần dịch được lấy từ `translations.json` (không gọi LLM). Khi không có gì chờ, `_rebuild_nothing` trả trong 0,07 s. [đọc `pipeline._rebuild` + đo K2/K3]
- **Chi phí cố định lớn nào có thể bỏ hợp lý mà không đổi hành vi sản phẩm?**
  - **CoreML trên macOS** (4,6 s × 2 lượt, chủ yếu chờ dịch vụ biên dịch của hệ điều hành): chỉ do `onnxruntime` chọn provider. Với CPU provider thì BabelDOC làm việc chậm hơn ~0,7 s mỗi lượt nhưng tạo phiên chỉ 0,15 s; ròng **−7,3 s mỗi lần gọi** (22,9 → 15,6 s). Kết quả giống hệt: 3 trang (21/21 đoạn, cùng id, chữ, ô, sai khác khung = 0) và **`golden compare` với CPU provider khớp cả 17 ca của `baseline-darwin`** (ghi bằng CoreML), mất 148 s so với 204 s. Ở mức test là bỏ được (mục 7, ưu tiên 2); ở mức sản phẩm là câu hỏi riêng, ngoài phạm vi báo cáo này: người dùng app trên macOS cũng trả ~7 s mỗi lần dịch tài liệu nhỏ.
  - **Import `litellm` (1,2-1,7 s)** xảy ra cả ở `--rebuild` không gọi LLM nào. Dời sang import lười là đổi mã sản phẩm (`llm.py`): ~1,5 s mỗi lần `--rebuild` thuần bộ nhớ, 16 lần ở bộ CI ≈ 24 s, ~1% thời gian. **Đổi mã sản phẩm, không đáng.**
  - **Lượt phụ lấy bản đồ đoạn (~6,1 s, 40% mỗi lần gọi)** chạy lại toàn bộ BabelDOC chỉ để lấy IL debug; PDF debug phải tách khỏi kết quả chính nên không dùng chung được. Đây là thiết kế của `pipeline._map_pass`, không phải lãng phí của test. **Không đụng trong phạm vi này.**
  - Sinh tiến trình con + import lại (0,5 s) và dựng cấu hình pdf2zh_next (0,3 s) là cố hữu của pdf2zh_next.
  - Mở `~/.cache/babeldoc/cache.v1.db`: 12 KB, không đáng kể (log "openai translate cache call count: 0").

## 3. Năm test chậm: số lần gọi, tổng và sàn tuần tự (Q2)

Chạy tuần tự (`E0`, CoreML mặc định, đo lại hôm nay): tổng thời gian CLI của mỗi test **bằng thời gian test đến 0,5 s**. [ĐO, có plugin `tracecli`]

| Test | Gọi nặng (loại × số lần) | Gọi nhẹ | Tổng thời gian CLI | Thời gian test |
|---|---|---:|---:|---:|
| `test_edits_and_glossary[synthetic]` | dịch × 7 (1 bị hủy sớm, 10,7 s), dựng lại × 7 (1 bị hủy sớm, 10,9 s; **1 LLM không với tới: 157 s**) | 5 | 508 s | 507,8 s |
| `test_rebuild_by_page[synthetic]` | dịch × 1, thêm × 2, dựng lại × 6 | 2 | 249 s | 248,9 s |
| `test_book_ledger[synthetic]` | dịch × 3 (1 lỗi 401 sớm), thêm × 5 (1 lỗi 401, 1 bị hủy 16,6 s), dựng lại × 2 | 0 | 257 s | 257,1 s |
| `test_append.py::test_book[synthetic]` | dịch × 1, thêm × 5 (1 lỗi 401, 1 hủy) | 14 (bị từ chối sớm, 0,1-0,2 s) | 171 s | 171,6 s |
| `test_rebuild.py::test_toc_rows` | dịch × 2, dựng lại × 2 | 0 | 120 s* | 120,1 s |

\* `test_toc_rows` đo 50-72 s ở các lần khác; lần này một lần dựng lại mất 48 s (có nhiễu nền).

Thời gian một lần gọi nặng đầy đủ trong các test này, trung bình theo loại, CoreML tuần tự (`E0`, 19:12-19:34, có thể có nhiễu nền): dịch 22,9-27,3 s, dựng lại 27,3-28,2 s, thêm 26,7-28,6 s; trung bình 29,0 s trên 35 lần gọi. Chạy lại tuần tự với CPU provider lúc yên tĩnh (`E0s2`): **13,5 s** trung bình trên 35 lần gọi; test dài nhất 317 s (508 s ở `E0`), `test_book_ledger` 131 s (257 s), `test_rebuild_by_page` 120 s (249 s), `test_book` 80 s (172 s), `test_toc_rows` 39 s (120 s); tổng 686 s so với 1306 s. Tổng toàn bộ CI: 49 lần gọi nặng (21 dịch, 16 dựng lại, 12 thêm); bộ đầy đủ ở máy dev: 105 (49 dịch, 31 dựng lại, 25 thêm). [ĐO, `tracecli`]

### 3.1 Sàn tuần tự và chỗ nào thật sự phụ thuộc

"Sàn" là số lần gọi nặng trên chuỗi phụ thuộc dài nhất × 13,5 s (CPU provider, trung bình đo được trong chính các test này) hay × ~21-23 s (CoreML, đo một lần gọi lúc yên tĩnh); chưa tính khoản chờ 145 s của `test_edits_and_glossary` (mục 5). Trên CI mỗi lần gọi ~25 s (480 s của `edits` trừ 145 s, chia 13).

| Test | Gọi nặng đầy đủ | Chuỗi phụ thuộc dài nhất | Sàn nếu chỉ chia theo phụ thuộc thật [ƯỚC] |
|---|---:|---|---:|
| `test_edits_and_glossary` | 11 + 2 hủy + 1 chờ 150 s | S0 → (S3 → S5 → S6 → S7) = 5 | ~70 s nếu bỏ khoản chờ; ~160 s nếu giữ (nhánh LLM không với tới: S0 + 145 s) [CPU provider] |
| `test_rebuild_by_page` | 9 | gần như một dây: dịch 1-2 → thêm 3-4 → dựng (p1) → dựng (p1+p3) → khôi phục p1 → thuật ngữ → dựng cả bản → thêm 5-6 → dựng (p5) | ~8 lần ≈ 107 s (hiện 120 s; chỉ tách được "mất bản đồ") |
| `test_book_ledger` | 10 | số dòng `runs.jsonl` (1..9) và `run_ids` nối tiếp nhau là điều kiện kiểm | ~8-9 lần ≈ 105-120 s (hiện 131 s; chỉ tách được bản tham chiếu `ref` và nhánh hủy/chạy tiếp) |
| `test_append.py::test_book` | 6 + 14 nhẹ | dịch → thêm 3-4 → thêm 5-6,9 → thêm phần còn lại = 4; "lỗi 401" và "hủy" chỉ đọc trạng thái | 4 lần ≈ 53 s (hiện 80 s) |
| `test_toc_rows` | 4 | dịch → sửa hàng → dịch lại → sửa thuật ngữ | 4 lần ≈ 39 s (hiện 39 s; một dây) |

**Phụ thuộc thật của `test_edits_and_glossary`** (đọc từng bước):
- Chỉ phụ thuộc bản dịch đầu (S0, kèm file `overrides.json`/`glossary-user.csv` ghi trước): S1 (sửa đoạn → dựng lại), S2 (bản sửa bị chốt chặn: nhẹ, 0,4 s vì không có gì mới), S8, S9 (hai lần "dịch lại thường" với model khác / bản sửa hỏng), hủy dựng lại (S13), hủy dịch (S14), LLM không với tới (S15), ba lỗi nhẹ.
- Phụ thuộc bước trước (phải giữ thứ tự): S3 → S4 (nhẹ) → S5 → S6 → S7 (ảnh chụp thuật ngữ đã áp `glossary-user.applied.json` thay đổi dần), và S10 → S11 → S12 (model ghi trong `translations.json`).
- Bốn lần dựng lại sau S0 không dùng trạng thái của lần trước ngoài hai chuỗi đó, nên có thể chia thành 4-5 nhánh từ một bản chép của S0. Sàn lý thuyết cho test này khi tách là 5 lần gọi nặng (~70 s với CPU provider, ~125 s trên CI) thay vì 14.

**Phần không thể dưới sàn tuần tự**: nếu giữ nguyên cấu trúc một test dài, thời gian bị chặn bởi chuỗi của chính nó. Với CPU provider đo được `test_edits_and_glossary` 328-351 s khi chạy cùng các worker khác (mục 4.2), trong đó 144-146 s là khoản chờ LLM không với tới.

## 4. Chạy song song (Q3)

### 4.1 Rà soát trạng thái dùng chung

| Hạng mục | Kết quả | Chứng cứ |
|---|---|---|
| Cổng | Stub dùng cổng 0 (OS chọn). Proxy của lõi mặc định 8765, **bận thì tự lấy cổng khác** (`review.Proxy`); không test nào kiểm số cổng. | `conftest.StubFactory`, `review.py:716-722`, `grep 8765 tests/` rỗng |
| Thư mục tạm | `tmp_path` riêng từng test; không có đường dẫn cứng ngoài `~/.cache`. | `grep` toàn bộ `tests/` |
| `~/.cache/babeldoc/cache.v1.db` (sqlite WAL) | Dùng chung, không có lỗi "database is locked" trong ~15 lần chạy song song (tối đa 44 tiến trình); file chỉ 12 KB. | log |
| `~/.cache/babeldoc/{fonts,models,cmap,tiktoken}` | Chỉ đọc. | |
| `~/.cache/babeldoc/working` | **Hỏng khi song song (điểm thật)**: `test_pages_from_three` so danh sách thư mục trước/sau và đòi không còn `*.map-*`; lượt phụ của test khác đang chạy cùng lúc hiện ra như rác. Tên thư mục là `<tên-file>.map-<uuid>`, mà mọi worker đều dùng `paper.pdf`. Cũng hỏng nếu hai phiên pytest (hoặc app đang dịch) chạy cùng lúc trên cùng máy. | thất bại trong 2/2 lần chạy xdist chưa vá (`F1s`, `F2s`); đạt 6/6 lần chạy song song sau khi vá |
| `~/.cache/pdf-translate/rapidocr` | `FileLock` khi dựng mô hình lần đầu; model đã có sẵn nên không tranh chấp. | `rapid_engine.py:45-46` |
| Môi trường, `os.environ` | Chỉ qua `monkeypatch`; `_clean_env` theo phiên. | |
| Tín hiệu / luồng trong tiến trình pytest | **Mong manh, không phải lỗi xdist**: `test_thread_cancel_inside_block` và `test_thread_cancel_outside_block` dùng `_thread.interrupt_main()`, mà lệnh này không làm gì nếu SIGINT đang bị bỏ qua. Khi pytest chạy như job nền của shell không tương tác (`cmd &` trong script; cách script bash chạy shard sẽ dùng), SIGINT bị bỏ qua và kế thừa: tái hiện tuần tự, bản gốc, không xdist (2 hỏng, 1 đạt); chạy foreground thì 3 đạt. Một shard runner viết bằng `subprocess.Popen` của Python hoặc bước foreground của CI không dính; script bash `&` thì dính. Đã thử và loại trừ: SIGINT của worker xdist sạch là mặc định, và không test nào đổi handler SIGINT (đo theo từng test, 81 test nhanh). `test_sigterm_inside_block` cần trình thông dịch một luồng: chỉ hỏng khi shim import onnxruntime ngay khi khởi động (bản shim đầu), đã sửa bằng móc import lười | `F1s`, `F2s`, `R1s` (đều khởi chạy bằng `&`); tái hiện riêng ở mục 1; xem "Phát hiện" trong `pytest-migration.md` về giới hạn đa luồng của `cancel_deferred` |
| Thời gian | `test_assist` (chữ đầu < 3 s, EOF thoát < 3 s), `progress_json` hủy (ngủ 1,5 s để tiến trình con kịp sinh ra, thoát < 10 s), `toc_page` song song (0,3 s trễ giả). Không thất bại trong các lần chạy 4-6 song song; nhưng ngưỡng 3 s có thể sát trên CPU 2 lõi bị bão hòa. | |
| Apple Vision | `test_figure_labels` (và các test `macos`) gọi Vision: một lần chạy 4 shard (mỗi shard một tiến trình pytest) bị **treo > 9 phút** trong `VNCRImageReaderDetector`; chạy riêng thì 5,6 s, và 8 lần chạy song song khác đều đạt (34 s khi có tranh chấp so với 5-7 s một mình). Nguyên nhân chưa xác định (có thể do tôi đã `pkill` pytest giữa chừng ở phiên đo trước). | `sample` của tiến trình treo; xem mục 8 |
| macOS CoreML | Dịch vụ biên dịch của hệ điều hành bị xếp hàng: xem 4.3 | |

### 4.2 Số đo chạy song song [ĐO]

5 test = bốn test chậm nhất cộng `test_toc_rows`. Hai bảng sau lấy cơ sở từ các lần chạy tuần tự của người dùng (`clone.log`, `full.log`).

**Năm test chậm (synthetic).** Hai lần chạy ở mỗi cấu hình khi có; lần đánh dấu † chạy lúc agent khác đang dùng máy nên chậm hơn (tất cả test trong lần đó chậm ~1,3-1,5×).

| Cấu hình | Thời gian | Tăng tốc | RSS đỉnh cả cây | Kết quả |
|---|---:|---:|---:|---|
| tuần tự, CoreML (`E0`) † | 1306 s | cơ sở cũ | 2,4 GB | đạt |
| tuần tự, CPU provider (`E0s2`, yên tĩnh) | **686 s** | 1,90 so với `E0` | 1,9 GB | đạt; test dài nhất 317 s |
| xdist `-n 2`, CPU provider (`E3s` †, `E3s2`) | 632 s †, **445 s** | 1,54 so với `E0s2` | 4,8 / 3,5 GB | đạt cả hai |
| xdist `-n 4`, CPU provider (`E4s` †, `E4s2`) | 547 s †, **392 s** | 1,75 so với `E0s2` | 8,4 GB | đạt cả hai |
| xdist `-n 5`, CPU provider (`E2` †, `E2b`) | 545 s †, **356 s** | 1,93 so với `E0s2` | 9,2 / 7,9 GB | đạt cả hai |
| xdist `-n 5`, CoreML (`E1` †, `E1b`) | 778 s †, **593 s** | 1,67× chậm hơn `E2b`; 2,20 so với `E0` | 8,6 GB | đạt cả hai |

Cơ sở CoreML yên tĩnh cho cùng 5 test chưa đo; ước ~1000 s [ƯỚC: 686 s × 22,9/15,6]. Với năm test thì từ `-n 4` trở lên thời gian bị chặn bởi `test_edits_and_glossary` (317 s một mình; 355 s khi chạy cùng 4 test khác ở `E2b`), không phải bởi số worker: `-n 4` 392 s, `-n 5` 356 s.

**Bộ CI (96 test, 1120 lượt kiểm, gồm cả `test_edits_and_glossary`).** Cơ sở: 1651 s tuần tự trên bản clone sạch (`clone.log`). Từ đây dùng CPU provider.

| Cấu hình | Thời gian | Tăng tốc | RSS đỉnh | Kết quả |
|---|---:|---:|---:|---|
| xdist `-n 4`, chưa vá, lịch `load` (`F1s`) | 651 s | 2,5 | 7,8 GB | **4 test hỏng**: 2 `thread_cancel` (SIGINT bị bỏ qua do chạy `&`), `sigterm` (shim đầu), `pages_from_three` (thật) |
| xdist `-n 6`, chưa vá (`F2s`) | 419 s | 3,9 | 9,8 GB | **4 test hỏng**, cùng bốn test |
| xdist `-n 6`, đã vá, `heavyfirst` + lịch `load` (`R1s`) | 665 s | 2,5 | 9,8 GB | 2 hỏng (`thread_cancel`: bản vá đầu chưa đặt lại SIGINT); ca nặng xếp nối đuôi trên cùng worker |
| xdist `-n 6`, đã vá, `heavyfirst` + `--dist worksteal` (`W1s`) | 487 s | 3,4 | 8,9 GB | đạt |
| xdist `-n 4`, đã vá, như trên (`W2s`) | 475 s | 3,5 | 7,8 GB | đạt |
| **4 shard theo node id** chạy cùng lúc (`SH1s` lần b, lần c) | **400 s, 391 s** | **4,1-4,2** | 6,8 GB | đạt cả hai lần; tổng lượt kiểm **1120/1120**, 24 file, **0 file lệch** so với tuần tự (lần b). Shard `edits` 400/390 s, hai shard giữa 264-265/250-254 s, shard còn lại 308/276 s |
| 4 shard (`SH1s` lần a) | shard 1-3 xong 368/232/232 s; shard 4 treo ở Vision (mục 4.1) | | | bỏ, thay bằng lần b |

**Bộ đầy đủ ở máy dev (141 test gồm `samples` và `macos`, 1805 lượt kiểm).** Cơ sở: 2997 s tuần tự (`full.log`).

| Cấu hình | Thời gian | Tăng tốc | RSS đỉnh | Kết quả |
|---|---:|---:|---:|---|
| xdist `-n 6`, đã vá, CPU provider, `heavyfirst` + `worksteal` (`W4s`) | 874 s | 3,4 | 10,1 GB | đạt, nhưng `edits[bert]` (407 s) bị xếp sau `edits[synthetic]` (462 s) trên cùng worker |
| **6 shard theo node id, CPU provider** (`SH2s` lần a, lần b) | **626 s, 630 s** | **4,8** | 10,5 GB | **139 đạt + 2 skip = 141, mọi shard đạt, cả hai lần**. Shard 1-6: 577/519/625/543/576/617 s (a), 567/520/609/524/588/628 s (b) |
| 6 shard theo node id, **CoreML** (`SH2`, lần a, lần b) | 1085 s, 1090 s | 2,7 | 10,1 GB | đạt, nhưng 18:05-18:10, tức vượt mốc 15 phút |

Tổng lượt kiểm của 6 shard (`SH2s`) cộng lại 1805/1805; so với lần chạy tuần tự `full.log` (1801/1801) khác duy nhất ở `test_append.py` (116 so với 112): bốn lượt của `test_image_page_in_new_part` hôm nay chạy (Apple Vision sẵn sàng) còn lần tuần tự trước đó bị skip. Không file nào mất lượt kiểm.

### 4.3 Cái gì chặn việc mở rộng

1. **Số đơn vị độc lập và ca dài nhất.** Với bộ CI chỉ có 5 test ≥ 50 s; chuỗi dài nhất `test_edits_and_glossary` (328-400 s CPU provider). Từ khoảng 4 worker trở lên thời gian đứng yên (`W2s` 475 s ≈ `W1s` 487 s; `E4s2` 392 s ≈ `E2b` 356 s).
2. **Xếp lịch của xdist.** `--dist load` chia lát liên tiếp cho từng worker; `heavyfirst` chỉ đẩy các ca nặng lên đầu danh sách nên chúng rơi vào cùng lát đầu. `worksteal` lấy từ cuối hàng đợi nên ca nặng nằm đầu hàng đợi vẫn chờ. Ở bộ đầy đủ máy dev, `edits[bert]` chờ 462 s sau `edits[synthetic]` (W4s). Shard theo node id không có vấn đề này vì mỗi ca nặng được gán sẵn.
3. **CoreML tắc khi chạy song song.** Cùng 6 shard: 1085 s với CoreML (CPU trung bình ps ≈ 148%, tức hầu hết chờ) và 626 s với CPU provider (≈ 600%). Tổng thời gian các shard 6104 s với CoreML so với 3455 s với CPU provider. Mỗi lần gọi nặng trung bình 55 s ở `-n 5` CoreML (`E1`) so với 28-44 s ở `-n 5` CPU provider (`E2`); một mình lúc yên tĩnh là 21-23 s (CoreML) và 13-16 s (CPU provider).
4. **Lõi CPU.** Mỗi lần gọi nặng dùng 1,21 lõi trung bình (18,9 CPU-giây trong 15,6 s; 1,7 lõi ở 10 trang). Máy 10 lõi bão hòa quanh 6-8 tiến trình; ở 6 shard mỗi test chậm đi ~1,4 lần so với chạy một mình [ƯỚC: tổng thời gian các shard 3455 s so với ~2460 s cho tuần tự CPU provider, tính từ 2997 s × tỉ lệ 15,6/22,9 ≈ 2040 s cộng ~20% dự phòng; chưa đo tuần tự CPU provider cả bộ].
5. **Bộ nhớ.** Mỗi lần gọi nặng đỉnh 1,6-1,9 GB (log BabelDOC "Peak memory usage"). 6 shard: 10,5 GB trong 24 GB (44 tiến trình). Trên runner CI 8 GB thì tối đa khoảng 3 lần gọi nặng cùng lúc (xem mục 6).
6. **Khóa dùng chung**: không thấy. Không có "database is locked", không chờ `FileLock`.

## 5. Lãng phí không phải thời gian sản phẩm (Q4)

| # | Khoản | Giây (đo) | Nên động vào? |
|---|---|---:|---|
| 1 | **Chờ LLM không với tới** trong `test_edits_and_glossary` (`UNREACHABLE = http://127.0.0.1:1/v1`, `tests/test_rebuild.py:254`): 51-66 request lỗi, mỗi request thử 3 lần với ngủ 2 s + 4 s (`llm.py:148-161`) và BabelDOC thử lại; CPU trung bình 0,23-0,26 lõi (toàn chờ) | 144-157 s mỗi biến thể (5 lần đo trong test: 144, 145, 146, 153, 157; 206 và 211 s khi đo riêng trên cuốn 5 trang) = **41% của test với CPU provider (351 s), 31% với CoreML (508 s)** | **Có, nếu người dùng đồng ý** (mục 7, ưu tiên 6). Có 3 cách; không cách nào bỏ kiểm "LLM hỏng thì dựng lại báo lỗi, giữ bản cũ" |
| 2 | CoreML biên dịch ở mỗi lượt BabelDOC (macOS) | ~9,2 s chờ mỗi lần gọi nặng (2 × 4,6 s), ròng 7,3 s sau khi trừ phần BabelDOC chạy nhanh hơn (22,9 → 15,6 s); 105 lần gọi nặng ở bộ đầy đủ ⇒ ~770 s thời gian tường tuần tự [ƯỚC]; dưới tranh chấp song song thì nhân lên (1085 so với 626 s) | **Có** (ưu tiên 2). Nếu không, 6 shard mất 18:05-18:10 |
| 3 | Gọi `uv run` mỗi lần | 0 s: mọi lệnh gọi CLI của test dùng `sys.executable -m pdf_translate.cli`. Đo yên tĩnh: `uv run pdf-translate --help` 0,07 s so với 0,05 s trực tiếp | **Không**. Không có gì để đổi |
| 4 | Khởi động stub LLM | 0,07 s mỗi stub; ~1-3 stub mỗi test | Không |
| 5 | Dựng cuốn thử tổng hợp | ~0,1 s một lần mỗi phiên (`book` có scope session) | Không |
| 6 | `time.sleep` và vòng chờ trong test | tổng khoảng 20 s trong 3000 s: `progress_json` hủy (1,5 + 1,0 s mỗi ca hủy), `assist` (2,5 s), `cancel_deferred` (~3 s), vòng `.resume.json` 0,2 s | **Không**: một phần là chờ tiến trình con kịp sinh ra (cần để kiểm đúng) |
| 7 | Lần gọi thừa tạo lại cùng một trạng thái | `test_edits_and_glossary`: S10 ("chuẩn bị" `--model stub-khac --ignore-cache`) tạo lại đúng trạng thái của S8 vì S9 chen giữa đã đổi model. Đảo S9 lên trước S8 thì bỏ được S10 | **Tùy chọn**, ~25 s mỗi biến thể (7%). Rủi ro nhỏ nhưng là đổi trình tự của kiểm; chỉ làm cùng lúc với việc 1 |
| 8 | `--ignore-cache` | Không có hệ quả thời gian: `test_pipeline_map[cache]` 25,3 s so với `[ignore-cache]` 28,2 s (bản clone); `cache.v1.db` chỉ 12 KB | Không |
| 9 | Biến thể `bert` lặp lại logic của `synthetic` | ~1450 s của 2997 s (48%) ở máy dev (`full.log`, các ca `[bert]`) | **Không bỏ**: số liệu khác (cuốn sách thật 16 trang, ngưỡng của script cũ). Song song hóa lấy lại phần thời gian này |
| 10 | Test nhẹ khác (`check_command` 10,6 s, `assist` 20-28 s, `source_lang` 19-23 s) | tổng ~60 s | Không |

## 6. CI (Q5)

**Máy chạy.** Log không in số vCPU/RAM (chỉ "Hosted Compute Agent", Azure `eastus2`, image `ubuntu-26.04`, 20261122.9.1). Theo tài liệu GitHub, runner chuẩn Linux cho repo private là **2 vCPU, 8 GB RAM, 14 GB SSD, x64** [DOC: docs.github.com, "GitHub-hosted runners reference"]. Nên thêm một bước `nproc; free -m` để xác nhận (một dòng).

**Dòng thời gian một job `core` hôm nay** (lần chạy 46132262722) [ĐO]: setup job 1 s → checkout 1 s → `setup-uv` 13 s (gồm khôi phục cache) → `uv sync` 3 s → khôi phục cache model 2 s → làm ấm model 5 s → **pytest 17:42** (báo 1058 s) → golden 2:41 → kiểm dữ liệu cá nhân <1 s. Chuẩn bị trước pytest = **25 s**. Cache lạnh: lần chạy đầu (27:53, có cả ca 480 s) so với 20:52 + ~8:00 cho cache ấm = ~28:50: chênh lệch nằm trong nhiễu của thời gian test, nên chưa tách được phần tải model; tính dự phòng +2 phút cho mỗi job.

**CPU thực dùng trên 2 vCPU** [ƯỚC từ số đo ở máy dev]: một lần gọi nặng dùng ~1,2 lõi; hai worker cần ~2,4 lõi trên máy 2 lõi ⇒ tăng tốc tối đa ~1,65-1,7 lần. RAM: `-n 2` đỉnh 4,8 GB (vừa), `-n 4` đỉnh 8,4 GB (**vượt 8 GB**). Kết luận: xdist trong một job CI chỉ có thể là `-n 2`, tăng tốc ≲ 1,7×, không đủ (xem bên dưới) và làm các ca nhạy thời gian (ngưỡng 3 s của `test_assist`) dễ hỏng hơn. **Không dùng xdist trong job CI.**

### 6.1 Cách chia

Thời gian từng test ở CI lấy từ `--durations` của lần chạy 46132262722; `test_edits_and_glossary` (480 s) từ lần chạy 46128484608, đang bị bỏ ở push/PR.

| Job | Gồm | Thời gian test [ĐO ở CI] | + setup 25 s | Chạy thử cùng bố cục ở máy dev (4 shard cùng lúc, CPU provider) |
|---|---|---:|---:|---:|
| `edits` | `test_rebuild.py::test_edits_and_glossary` | 480 s | **505 s = 8,4 phút** | 400 s |
| `ledger` | `test_runs_ledger.py::test_book_ledger` 255 + `progress_json::test_text_runs[synthetic]` 48 + `parmap::test_pipeline_map` ×2 48 | 352 s | 377 s = 6,3 phút | 264 s |
| `rebuild` | `test_rebuild.py::test_rebuild_by_page` 253 + `test_toc_rows` 65 + `test_assist` 28 | 346 s | 371 s = 6,2 phút | 265 s |
| `rest` | mọi test còn lại (`--deselect` ba nhóm trên): `append::test_book` 156, `toc_page_in_new_part` 54, `toc_map` 32, `end_to_end` 23, `check_command` 18, `babeldoc_fonts` 17, `pages_from_three` 16, ... | 361 s | 386 s = 6,4 phút | 308 s |
| `golden` | `golden.py compare --baseline baseline-linux` (11 ca) | 161 s | 186 s = 3,1 phút | |
| `desktop` (như hiện nay) | | 217 s | | |

- **Lớn nhất 8,4 phút**, dư ≥ 3,6 phút so với mốc 12 phút an toàn; nếu cache lạnh và cộng dự phòng 2 phút vẫn ~10,4 phút. Nếu bỏ khoản chờ 145 s của mục 5 (việc 6), job `edits` còn ~5,9 phút.
- Tổng lượt kiểm 4 job pytest phải bằng 1120 (đã kiểm ở máy dev với đúng cách chia này: 400/264/265/308 s, 1120/1120, 24/24 file).
- Phần "rest" là **ca bắt mọi thứ còn lại**: định nghĩa bằng `--deselect` đúng các node id của ba job kia, nên test mới tự rơi vào đó; không có cách nào để một test bị bỏ sót. Thêm job kiểm `pytest --collect-only -q` của cả bốn job ghép lại bằng danh sách thu thập đầy đủ nếu muốn có chốt chặn thứ hai.
- `golden` tách thành job riêng, chạy song song; có thể chia tiếp bằng `--only text` và `--only toc,ja` (hai job ~90 s) nếu cần.
- **Chi phí phút Actions** (repo private, tính tròn từng job lên phút): hôm nay `core` 21 + `desktop` 4 = ~25 phút mỗi push; sau chia: 9 + 7 + 7 + 7 + 4 + 4 = ~38 phút (+50%). Cần cân với hạn mức phút của gói.
- `fail-fast: false` để thấy hết thất bại; nếu có "required status check" thì cần một job tổng hợp (`needs:` tất cả) vì tên job đổi.

## 7. Xếp hạng, thay đổi cụ thể, danh sách "không làm", dự kiến

### 7.1 Bảng xếp hạng (giây tiết kiệm / rủi ro và công sức)

| # | Việc | Tiết kiệm máy dev | Tiết kiệm CI | Rủi ro cho độ phủ | Công sức |
|---|---|---:|---:|---|---|
| 1 | **Chạy các shard cùng lúc** (một file khai báo shard + script chạy song song; ma trận CI dùng cùng file) | 2997 → 1085 s (CoreML) → 626 s cùng việc 2 | một job gồm cả ca `edits` và golden ~1725 s (28,7 phút) → job lớn nhất 505 s | Không mất kiểm nếu shard cuối là "phần còn lại"; đối chứng bằng tổng lượt kiểm theo file | Thấp-vừa |
| 2 | **CPU provider cho tiến trình CLI của test trên macOS** | 1085 → 626 s khi kèm song song; −7,3 s mỗi lần gọi một mình (~−770 s tuần tự [ƯỚC]); `E0` → `E0s2` tuần tự 1306 → 686 s | 0 (Linux vốn dùng CPU) | Đường CoreML không còn được pytest chạy; golden darwin (17 ca, CoreML) vẫn chạy nó. Kết quả giống hệt trên 3 trang (xem 7.4: golden với CPU provider) | Thấp |
| 3 | **Sửa `test_pages_from_three`** (bắt buộc) và **làm `test_cancel_deferred` không phụ thuộc SIGINT** (bắt buộc nếu script chạy shard dùng `&` của bash) | bắt buộc cho 1 | `pages_from_three` không ảnh hưởng CI (một tiến trình mỗi job) | Không đổi số kiểm (3 + 3 kiểm giữ nguyên) | Thấp |
| 4 | Ma trận CI + bỏ `--deselect` ca 480 s | | job dài nhất 1252 s (không có ca `edits`) → 505 s (có ca `edits`) | Thêm độ phủ (ca `edits` chạy ở mọi push/PR) | Thấp |
| 5 | Chia `golden` thành job riêng | −226 s nếu chạy cùng lúc thay vì nối đuôi | −161 s ra khỏi đường chính | Không | Rất thấp |
| 6 | Bỏ khoản chờ 145 s (LLM không với tới) | −145 s mỗi biến thể, ~−290 s máy dev (nhưng shard `edits[bert]` 577 s → ~430 s) | −145 s ở job `edits` (505 → 360 s) | Phụ thuộc cách làm (xem dưới) | Thấp-vừa |
| 7 | Tách `test_edits_and_glossary` thành 4-5 test độc lập từ một bản chép S0 | chỉ có ý nghĩa nếu muốn < ~8 phút (shard `edits[bert]` 577 s → ~150-250 s) | giảm job `edits` 480 → ~170 s [ƯỚC] | **Cao nhất**: đổi cấu trúc ca 270 dòng, phải chứng minh lại từng kiểm | Cao |
| 8 | Import lười `litellm` ở `--rebuild` (mã sản phẩm) | ~−24 s (16 lần gọi × 1,5 s) | ~−24 s | Thấp | Thấp; **không đáng** |
| 9 | Bỏ lượt phụ lấy bản đồ bằng cách thu IL ở lượt chính (mã sản phẩm) | −40% mỗi lần gọi | −40% | Thiết kế lại `_map_pass`; không nên trong phạm vi này | Cao |
| 10 | pytest-xdist | 626 → 874 s (kém hơn shard, mục 4.3) | không dùng được (mục 6) | Mất bảng "lượt kiểm" nếu không sửa `conftest`; thêm phụ thuộc vào `uv.lock` | Vừa |

### 7.2 Thay đổi cụ thể

**(1) Shard.** Một file khai báo (đề xuất `tests/shards.toml`) liệt kê các nhóm node id nặng; nhóm cuối không liệt kê gì mà là "mọi thứ còn lại" bằng `--deselect` của các nhóm trước. Một script (đề xuất `tools/run-test-shards.py`, ~40 dòng) đọc file đó, chạy các shard bằng `subprocess` cùng lúc, in từng shard, cộng bảng "lượt kiểm" của từng shard theo file, thoát khác 0 nếu có shard hỏng. Ma trận CI dùng cùng file để lấy `pytest ...` của từng job.

Hai bố cục đã chạy thử (đều đạt):

```
CI (4 shard, bộ "not samples and not macos", gồm edits):
  1: tests/test_rebuild.py::test_edits_and_glossary[synthetic]
  2: tests/test_runs_ledger.py::test_book_ledger[synthetic]
     tests/test_progress_json.py::test_text_runs[synthetic]  tests/test_parmap.py::test_pipeline_map
  3: tests/test_rebuild.py::test_rebuild_by_page[synthetic]  tests/test_rebuild.py::test_toc_rows  tests/test_assist.py
  4: phần còn lại  (--deselect của các node id trên)

Dev (6 shard, bộ đầy đủ):
  1: test_edits_and_glossary[bert]
  2: test_edits_and_glossary[synthetic]  test_toc_rows
  3: test_rebuild_by_page[bert]  test_book_ledger[bert]
  4: test_append.py::test_book[bert]  test_book_ledger[synthetic]  test_toc_page_in_new_part[bert]
  5: test_rebuild_by_page[synthetic]  test_append.py::test_book[synthetic]  test_image_pages  test_text_runs  test_image_runs
  6: phần còn lại
```

Đo ở bố cục dev: shard 1-6 mất 577/519/625/543/576/617 s; shard 3 là chặn (hai ca ~270 s): đổi `test_rebuild_by_page[bert]` hoặc `test_book_ledger[bert]` sang shard 2 (còn 519 s) sẽ dưới 580 s [ƯỚC].

**(2) CPU provider cho tiến trình CLI (chỉ macOS).** Thêm `tests/support/cpu-layout/sitecustomize.py` (đoạn dưới) và để `_clean_env` (session) `monkeypatch.setenv("PYTHONPATH", <thư mục đó>[:PYTHONPATH cũ])` khi `sys.platform == "darwin"` và `PDF_TRANSLATE_TEST_COREML` chưa đặt. Phải dùng móc import lười: bản đầu tiên (import onnxruntime ngay khi khởi động) làm `test_sigterm_inside_block` hỏng vì onnxruntime sinh luồng trong trình thông dịch vốn cần một luồng.

```python
# Chỉ dùng cho test: ẩn CoreML với onnxruntime (CPU provider như Linux), và CHỈ trong tiến trình nào import onnxruntime.
import importlib.abc, importlib.util, sys

class _Hook(importlib.abc.MetaPathFinder):
    def find_spec(self, name, path, target=None):
        if name != "onnxruntime":
            return None
        sys.meta_path.remove(self)
        spec = importlib.util.find_spec(name)
        orig = spec.loader.exec_module

        def exec_module(module):
            orig(module)
            real = module.get_available_providers
            module.get_available_providers = lambda: [p for p in real() if p != "CoreMLExecutionProvider"]

        spec.loader.exec_module = exec_module
        return spec

sys.meta_path.insert(0, _Hook())
```

`test_babeldoc_fonts` dựng `env` riêng không có `PYTHONPATH` nên vẫn chạy CoreML (một test, 20 s); chấp nhận được, hoặc thêm `PYTHONPATH` vào `env` của nó.

**(3) Hai sửa trong file test.**
- `tests/test_parmap.py:521-541` (`test_pages_from_three`): chép PDF thành một tên riêng (ví dụ `tmp_path / "pagesfromthree.pdf"`) và đổi kiểm thành `not any(n.startswith("pagesfromthree.map-") for n in work_dirs())`. Giữ nguyên ý nghĩa ("lượt phụ của lần chạy này đã dọn thư mục làm việc"), không phụ thuộc test khác. Đã chạy ở worktree: đạt trong 6/6 lần chạy song song sau khi vá.
- `tests/test_cancel_deferred.py:42-60`: đưa hai test dùng `_thread.interrupt_main()` vào trình thông dịch mới như `test_sigterm_inside_block` đã làm, **kèm** `signal.signal(signal.SIGINT, signal.default_int_handler)` ở đầu kịch bản (nếu pytest được khởi chạy với SIGINT bị bỏ qua thì tiến trình con kế thừa điều đó và `interrupt_main()` không có tác dụng). Số kiểm giữ 3. Đã chạy ở worktree: 3/3 đạt tuần tự foreground, tuần tự dạng job nền `&`, và với `-n 3`; bản gốc hỏng 2/3 ở dạng job nền. Nếu script chạy shard viết bằng Python `subprocess.Popen` (không bỏ qua SIGINT) thì việc này chỉ là gia cố, không bắt buộc.

**(4) CI** (`.github/workflows/ci.yml`): thay bước "Test lõi" bằng ma trận 4 phần tử (`strategy.fail-fast: false`, `matrix.include` có `name` và `args`), mỗi phần tử chạy `uv run pytest -m "not samples and not macos" -v --durations=20 ${{ matrix.args }}`; bỏ `DESELECT`. Job `golden` riêng (`uv sync`, cache model, `golden.py compare`). Mỗi job lặp lại `uv sync` và khôi phục cache model (25 s). Để cache model không bị ghi bốn lần khi cache lạnh, thêm một job `models` làm ấm cache rồi để các job kia `needs: models` (tùy chọn).

**(6) Khoản chờ 145 s.** Ba cách, theo thứ tự nên chọn:
- **(A)** Giữ nguyên kiểu lỗi (cổng 1 không có gì nghe) nhưng làm ít đoạn phải gọi LLM: kiểm này chỉ cần *một* request lỗi để thấy "lỗi báo ra, bản cũ còn nguyên". Hiện thuật ngữ `busy_term` (`"model"`) ép 51-66 request; thời gian chờ tỉ lệ với số request (~3-4 s mỗi request tuần tự). Dùng một thuật ngữ chỉ khớp 1-3 đoạn ở trang 1-3 thì chờ còn ~10-20 s. **Thử nghiệm trên cuốn 5 trang với thuật ngữ `tokenizer` vẫn mất 206 s (51 request)**, nên cần chọn thuật ngữ cẩn thận; chưa đo cách này trên đúng test.
- **(B)** Đổi sang stub trả 401 (`fail401=True`, lỗi xác thực là "fatal" nên không thử lại): dùng lại đường mà `test_book_ledger`/`test_book` đã dùng. Mất một chút độ phủ: "kết nối bị từ chối" không còn được thử qua lõi (vẫn còn `test_check_command` kiểm cổng đóng).
- **(C)** Thêm một biến môi trường trong `llm.py` để đặt thời gian ngủ giữa các lần thử (mã sản phẩm).

### 7.3 Danh sách "không làm" (nhìn hấp dẫn nhưng không giúp hoặc làm mất kiểm)

- Không bỏ biến thể `bert` hay giảm số trang của cuốn tổng hợp: hai thứ này kiểm dữ liệu thật và ngưỡng của script cũ; chạy song song đã lấy lại thời gian (mỗi trang chỉ ~2 s, giảm 3 → 2 trang chỉ −2 s trên 25 s).
- Không thay `uv run` bằng đường dẫn tới venv: test đã dùng `sys.executable`; `uv run` chỉ thêm 0,02 s.
- Không rút ngắn `time.sleep` hay bỏ vòng chờ: ~20 s cả bộ, và là chờ cần thiết cho tiến trình con.
- Không giả BabelDOC hoặc bỏ lượt phụ lấy bản đồ trong test: mất kiểm đường thật (mà đó là chủ đích của bộ test).
- Không dùng xdist trong job CI 2 vCPU: tối đa `-n 2`, tăng tốc ≲ 1,7×, RAM sát 8 GB ở `-n 4`, ngưỡng thời gian dễ hỏng hơn.
- Không dùng pytest-xdist ở máy dev nếu không muốn xử lý lịch: ở bộ đầy đủ `-n 6` chậm hơn shard theo node id 40% (874 so với 626 s) do các ca nặng xếp nối đuôi.
- Không cache `~/.cache/babeldoc/working` hay `~/.cache/pdf2zh_next` (đã ghi trong `ci.yml`: làm test bỏ qua proxy soát).
- Không áp CPU provider cho `golden compare` của darwin: dù đã kiểm nó khớp 17/17 ca (mục 7.4), nên để golden darwin tiếp tục chạy CoreML, vì đó là chỗ duy nhất đường CoreML còn được kiểm; và không đưa CPU provider vào mã sản phẩm trong phạm vi này.
- Không tách `test_edits_and_glossary` chỉ vì "đẹp": phải có lý do thời gian cụ thể (ưu tiên 7).
- Không chạy bộ test trên cây chính khi agent khác đang dời thư mục; và không chạy hai bản của bộ test song song trong cùng thư mục cache nếu chưa vá `pages_from_three`.

### 7.4 Bằng chứng không mất kiểm

| Việc | Cách chứng minh | Kết quả đã có |
|---|---|---|
| Sharding | Tổng bảng "lượt kiểm" theo file của các shard bằng bảng của một lần chạy tuần tự | CI: 1120/1120, 24 file, 0 file lệch (so với `clone.log`). Dev: 1805/1805 so với 1801/1801, khác duy nhất `test_append.py` 116 so với 112 do 4 lượt `test_image_page_in_new_part` chạy hôm nay. Số test: 139 đạt + 2 skip = 141 = số test thu thập |
| Vá `test_cancel_deferred` | Số kiểm của file giữ nguyên | 3/3 |
| Vá `test_pages_from_three` | Số kiểm giữ nguyên (3) và đạt ở mọi lần song song | đạt |
| CPU provider | Cùng kết quả với CoreML | 3 trang: 21/21 đoạn, cùng id, chữ, ô; sai khác khung 0. **`golden compare` với CPU provider (shim đặt qua `PYTHONPATH` của tiến trình con): 17/17 ca khớp `baseline-darwin`** (baseline ghi bằng CoreML), 148 s so với 204 s khi CoreML (cả hai chạy lúc yên tĩnh) |
| xdist (nếu vẫn chọn) | Bảng "lượt kiểm" **biến mất** dưới xdist (mỗi worker giữ `_TOTALS` riêng, bộ điều khiển in rỗng; đã thấy ở `E1`/`E2`); cần gom qua `pytest_testnodedown` | cần thêm ~15 dòng ở `conftest.py` |

### 7.5 Dự kiến thời gian cuối, và độ không chắc chắn

| | Hôm nay | Chỉ ưu tiên 1+2+3 | Thêm ưu tiên 6 | Ghi chú |
|---|---:|---:|---:|---|
| Máy dev, cả bộ | 2997 s (49:57) | **626 s và 630 s (10:26-10:30)** [ĐO, 2 lần, cách nhau 1,5 giờ] | ~520-550 s [ƯỚC: shard `edits[bert]` 567-577 s trừ ~145 s thì shard 3/6 (609-628 s) thành chặn; cần cân lại một ca sang shard khác] | `golden` darwin (204 s tuần tự, 148 s với CPU provider) chạy như shard thứ 7: không đo cùng lúc với 6 shard; 6 shard dùng ~6 lõi trên 10 nên dự kiến chen vào mà không kéo dài quá ~1 phút [ƯỚC] |
| CI, job dài nhất | `core` 20:52 (chưa gồm ca 480 s) | **~8,4 phút** [ƯỚC từ CI] | ~5,9 phút | chưa đo trên runner thật; cache lạnh +~2 phút |
| CI, tổng phút tính tiền | ~25 | ~38 | ~36 | |

Độ không chắc chắn:
- **Máy dev**: cấu hình đề xuất đo hai lần ra 626 và 630 s, nên độ lặp lại cao khi máy yên tĩnh. Nhưng cùng ngày các cấu hình khác nhau đã lệch tới 40% giữa hai lần chạy khi có tải nền (mục 1). Biên 4,6 phút (44%) đủ chịu một tải nền như vậy nhưng không thừa: 626 × 1,4 = 877 s = 14,6 phút.
- **CI**: không đo trên runner thật. Cơ sở là thời gian từng test lấy từ CI. So với máy dev chạy tuần tự lúc yên tĩnh (CPU provider), CI chậm ~1,5-2,1 lần (`edits` 480 so với 317 s; `ledger` 255 so với 131 s; `by_page` 253 so với 120 s; `test_book` 156 so với 80 s; `toc_rows` 65 so với 39 s), không phải vì thiếu lõi mà vì mỗi lõi chậm hơn; do đó số CI trong bảng 6.1 là số lấy thẳng từ CI, không phải từ máy dev. Bốn shard chạy thử ở máy dev (391-400 s) chỉ để chứng minh cách chia chạy đúng, đủ lượt kiểm. Runner 2 vCPU chạy một job một test tuần tự nên không có tranh chấp giữa các test; độ lệch ±15% của thời gian CI là giả định.
- **Nếu không giảm độ phủ thì 15 phút đạt được ở cả hai nơi; không còn khoảng cách cần bù.** Khoảng cách chỉ xuất hiện nếu bỏ việc 2 trên máy dev (18:05-18:10, đo hai lần) hoặc nếu gộp CI lại thành một job (~1725 s ≈ 28,7 phút gồm ca `edits` và golden; với xdist `-n 2` còn ~17 phút [ƯỚC], vẫn trên mốc).

## 8. Câu hỏi còn mở

1. Số vCPU/RAM thật của runner không có trong log; mục 6 dựa vào tài liệu. Thêm `nproc; free -m` ở CI để chốt.
2. Apple Vision treo một lần (9+ phút trong `VNCRImageReaderDetector`) khi 4 shard chạy cùng lúc; không tái hiện ở 8 lần chạy song song khác. Cần theo dõi; nếu tái hiện thì thêm `--timeout` hoặc đặt các test `macos` vào một shard riêng.
3. Có chấp nhận CPU provider cho tiến trình CLI của pytest trên macOS không? Đổi lại: đường CoreML chỉ còn được golden darwin kiểm. (Một câu hỏi sản phẩm tách riêng: người dùng app trả ~7 s CoreML mỗi lần dịch.)
4. Khoản chờ 145 s: chọn (A), (B) hay (C)?
5. xdist hay shard theo node id? Đo cho thấy shard tốt hơn (626 so với 874 s; 400 so với 475 s) và không thêm phụ thuộc, nhưng cần duy trì danh sách ca nặng (ca bị bỏ sót chỉ làm mất cân bằng, không mất kiểm).
6. `test_edits_and_glossary` có đáng tách (ưu tiên 7) không, khi 15 phút đã đạt? Chỉ nên làm nếu muốn chạm ~8 phút ở máy dev.
7. Chưa đo: Python 3.13 so với 3.12 ở lõi; chạy golden darwin (204 s) đồng thời với 6 shard.

## 9. Phụ lục: tái lập

- Worktree: `git worktree add <scratchpad>/prof 185f4e1`, `uv sync`, `ln -s <repo>/samples prof/samples`, `uv pip install pytest-xdist` (chỉ cho các lần xdist).
- Công cụ đo ở `/private/tmp/claude-502/-Users-Pionero-hoannguyen-Documents-pdf-translate/d7d64c96-463b-4e24-84d2-d146538f9542/scratchpad/` (scratchpad của phiên, có thể bị dọn): `runcli.py`, `phases.py`, `stage-durations.py`, `tracecli.py` (dùng `PYTHONPATH=<scratchpad> pytest -p tracecli` với `TRACE_FILE=...`), `rss-sampler.py`, `run-xdist.sh`, `run-shards.sh`, `shards-ci.txt`, `shards-dev.txt`, `shim2/sitecustomize.py`, `heavyfirst.py`, `patches/test-fixes-for-parallel.diff` (hai sửa ở 7.2 mục 3, 91 dòng). Kết quả thô ở `.../scratchpad/runs/<nhãn>/{summary.txt,pytest.log,trace.jsonl,rss.txt}`; nhãn dùng trong báo cáo: `E0`, `E0s2`, `E1`, `E1b`, `E2`, `E2b`, `E3s`, `E3s2`, `E4s`, `E4s2`, `F1s`, `F2s`, `R1s`, `W1s`, `W2s`, `W4s`, `SH1s`, `SH2s`, `SH2`. Bộ đo từng loại lệnh: `work/res-quiet-cpu/`, `work/res-quiet-coreml/`.
- Cách chạy một cấu hình đã đo: `PYTHONPATH=<scratchpad>:<scratchpad>/shim2 pytest -p tracecli ...` (xdist) hoặc `run-shards.sh <nhãn> <1|0 dùng CPU provider> <file shard>`; golden: `GOLDEN_PYTHONPATH=<scratchpad>/shim2 python tools/golden/golden.py compare` sau khi sửa `child_env()` để truyền `PYTHONPATH` (chỉ làm trong worktree đo).
- Dọn dẹp: worktree đã gỡ (`git worktree remove --force`), `samples/` ở cây chính còn nguyên, không còn tiến trình stub, pytest hay CLI của phiên đo (hai stub mồ côi do tôi bỏ lại đã được dừng), đã xóa thư mục tạm `/tmp/claude-502/coreml-cache` do một thử nghiệm sớm tạo ra. Cây chính chỉ thêm đúng file báo cáo này.
