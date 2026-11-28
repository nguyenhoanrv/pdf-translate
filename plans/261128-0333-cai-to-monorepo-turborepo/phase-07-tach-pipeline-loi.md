---
phase: 7
title: "Tách pipeline lõi"
status: pending
priority: P1
effort: "3d"
dependencies: [6]
---

# Phase 7: Tách pipeline lõi

## Goal

Đọc lõi theo từng bước có tên. `packages/core/src` không còn lỗi `PLR0913` (quá 6 tham số) hay `PLR0915` (quá 50 câu lệnh). `result.json` được dựng qua model `RunResult` sinh từ schema thay cho `dict`. Hành vi và giao diện mà test và module khác đang dùng giữ nguyên.

## Hiện trạng (đã kiểm bằng ruff, 24 lỗi)

<!-- Red Team: đủ danh sách lỗi ruff, RunContext giữ Run, giữ tên cũ và tham số cũ, đủ nơi dùng result, cách ghi null và vắng khóa -->

- `PLR0913`:
  - `pipeline.py`: `_glossary_step` 12 tham số, `_babeldoc_run` 13, `_map_pass` 12, `_toc_step` 11, `_figure_step` 13, `_overlay_step` 15, `_paragraph_map_step` 17, `_translate` 9.
  - `glossary.py:369` (7) và `glossary.py:392` `extract_glossary` (14).
  - `review.py:337` `ProxyState.__init__` (14).
  - `book.py:325` `rebuild_pages` (9).
  - `imagepage/__init__.py:75` (9), `imagepage/figures.py:137` (7), `imagepage/translate.py:156` (7), `tocpage/__init__.py:59` (9).
- `PLR0915`: `pipeline.py:708` `_translate` (142 câu lệnh), `pipeline.py:308` `_rebuild` (84), `pipeline.py:228` `_run` (60), `glossary.py:392` (104), `annotate.py:65` (60), `cli.py:223` `build_parser` (65), `imagepage/layout.py:731` (72), `imagepage/render.py:245` (69).
- Có 71 chỗ `result[` trong `pipeline.py`.

## Giao diện phải giữ (đã kiểm nơi gọi)

- **Tên của `pdf_translate.pipeline`** mà module khác và test đang dùng. `pipeline/__init__.py` re-export đủ các tên sau, để mọi import cũ vẫn chạy:
  - `translate`, `TranslateOptions` (`cli.py:112`)
  - `_run`, `document_title`, `REBUILD_SEED` (`book.py:213,311,337,347`)
  - `_figure_step` (`figure-labels-check.py:178,187`, gọi với 13 tham số theo vị trí)
  - `previous_ok`, `prune_review_log` (`review-log-title-check.py:32`)
  - `Progress` (`source-lang-check.py:130`)
  - `_resolve_source_lang`, `_resume_fingerprint` (`source-lang-check.py:135-169`)
  - `babeldoc_cache_dir`
  
  Tên nào cần đổi chữ ký thì giữ một hàm bọc với chữ ký cũ. Hàm bọc được miễn ruff bằng `noqa` kèm lý do "giữ giao diện cho test".
- **`ProxyState(...)`**: 38 chỗ gọi, trong đó 36 trong test. **`extract_glossary(...)`**: 5 chỗ. **`retouch_contents(...)`**: 4 chỗ. Giữ nguyên tham số từ khóa đang có, và thêm một hàm dựng khác nhận dataclass (`ProxyState.from_config(ProxyConfig)`, `GlossaryJob`). Code mới trong lõi dùng hàm dựng mới; test không phải sửa.
- **Import trễ** `translate_figures` ở trong hàm (`pipeline.py:553`) giữ nguyên trong `steps/figures.py`, vì `figure-labels-check.py:183` monkeypatch nó.

## Thiết kế

```
packages/core/src/pdf_translate/pipeline/
  __init__.py        # re-export các tên trên
  context.py         # RunContext
  orchestrator.py    # _run (mở log, ghi result, dọn) và translate_steps(ctx): danh sách gọi tuần tự
  rebuild.py         # _rebuild, _rebuild_nothing
  run_log.py         # _RedactingFormatter, _LineHandler, NOISY_LOGGERS (không đặt tên logging.py để khỏi che module chuẩn)
  steps/
    detect.py        # trang ảnh, scan, chọn source
    glossary.py      # _glossary_step
    memory.py        # nạp bộ nhớ dịch, overrides, thuật ngữ người dùng
    translate.py     # _babeldoc_run, _overlay_step
    toc.py, figures.py, paragraph_map.py (+ _map_pass)
    finalize.py      # tiền, segments, đổi tên kết quả, lưu bộ nhớ
```

- **`RunContext`** sống trong **một lần gọi `_run`**. Nó giữ `run: Run` (đối tượng `runs.Run` sống cả một lệnh CLI, `runs.py:44-60`) và đọc `llms`, `result`, `resume` và `pages` **qua `ctx.run`**, không giữ bản sao. Các trường riêng của nó: `pdf`, `name`, `out_dir`, `run_log`, `settings`, `opts`, `progress`, `timing`, `state`, `glossary`, `source`, `flags`, `map_rows`, `deskew`, `image_pages`, `lines`, `text_pages`.
- **`book.run_append`, `book.rebuild_pages` và `book._commit`** chạy **bao quanh** `_run`, nên không nhận `RunContext`. Chúng nhận một dataclass riêng (`BookJob`: `pdf`, `settings`, `opts`, `progress`, `out_dir`, `old`, `pages`, `glossary`, `start`).
- Mỗi bước có dạng `def run(ctx: RunContext) -> None`. Bước nào chỉ cần vài giá trị thì nhận chúng qua tham số có tên. Không có class `Step` trừu tượng, không registry, không plugin.
- **`RunResult`** là model sinh ở phase 6 (`extra='allow'`).
  - Chỗ `result.pop(k)` đổi thành **xóa trường** (`del` hoặc bỏ khỏi `model_fields_set`), không gán `None`.
  - Ghi file và phát sự kiện `done` đều qua một hàm duy nhất `contracts.dump(result)`, giữ đúng chỗ null và chỗ vắng khóa, thứ tự khóa, int và float như hiện nay.
  - Kết quả **đọc lại từ đĩa** (`old` trong `_rebuild`, `_rebuild_nothing`, `book.py`) **vẫn là `dict`**, vì có `{**old, …}` và `k in old` (`pipeline.py:414-429`, `book.py:37,308`).
- **Nơi dùng `result` phải sửa cùng lúc:**
  - `events.py:111,126`: `json.dumps(event)` với `result` trong sự kiện `done`.
  - `book.py:214-219,321,348-353`: đọc `result["proxy_stats"]["errors"]`, gán `status`, `json.dumps(result)`.
  - `pipeline.py:399,423`: `first_run`.
  - `assist.py:63,72` đọc `result.json` từ đĩa; giữ nguyên.
- Comment giải thích lý do đi theo đoạn mã sang chỗ mới, không mất câu nào. Dịch sang tiếng Anh để phase 9.

## Files to Create / Modify

- Create: `pipeline/` như trên. Delete: `pipeline.py`.
- Modify: `glossary.py`, `review.py`, `book.py`, `events.py`, `annotate.py`, `cli.py` (tách `build_parser` theo lệnh con), `imagepage/{__init__,figures,layout,render,translate}.py`, `tocpage/__init__.py`.
- Không sửa test, trừ khi một test import đường dẫn file (`pipeline.py`) thay vì module.

## Tasks & Steps

1. Tạo `RunContext`, rồi chuyển `_translate` từng đoạn thành bước. Sau mỗi lần tách một bước:
   - chạy `uv run pytest -q -k "rebuild or append or parmap or progress or runs or redact or source_lang or figure"` và golden;
   - commit khi xanh.
2. Chuyển `result: dict` sang `RunResult` cùng các nơi dùng ở trên. Gặp chỗ ghi khóa không có trong schema thì sửa schema cho đúng với đầu ra hiện tại, không bỏ khóa. Thêm test cho `first_run` sau một lần dựng lại không có gì đổi.
3. Tách `_rebuild`, `book.py` (dùng `BookJob`), rồi `extract_glossary`, `ProxyState`, `retouch_contents` và `translate_and_render`.
4. Tách các hàm còn lại trong danh sách ruff: `annotate.py`, `build_parser`, `imagepage/layout.py:731`, `imagepage/render.py:245`, `imagepage/translate.py:156`, `imagepage/figures.py:137`, `glossary.py:369`. Hai hàm `imagepage` chỉ được bảo vệ bởi test `macos`, nên chạy `uv run pytest -q -m macos` và golden fixture `slides` sau mỗi hàm.
5. Chạy `uvx ruff@<phiên bản ghim> check --isolated --select PLR0913,PLR0915 --config 'lint.pylint.max-args=6' packages/core/src` và sửa tới khi 0 lỗi, trừ các hàm bọc giữ giao diện đã có `noqa`.

## Verification

- `uv run pytest -q` (máy dev, có `samples/` và macOS) xanh. Golden khớp, gồm các ca dựng lại và dịch thêm. Test redact (`--fail401`) qua.
- Ruff với `PLR0913` và `PLR0915` báo 0 lỗi trong `packages/core/src`.
- `git grep -nE 'result\["[a-z_]+"\]\s*=' packages/core/src` không còn chỗ ghi vào `result` dạng dict. Chỗ đọc `result.json` từ đĩa (`assist.py`, `old[...]`) được phép.
- Chạy thật một lần ngắn bằng model rẻ (BERT trang 1-2, `--no-review`, dưới 0,05 USD) và so `result.json` với một lần chạy trên `pre-restructure`: cùng khóa, cùng số đoạn. **Hỏi anh trước khi chạy** vì có tốn tiền.
