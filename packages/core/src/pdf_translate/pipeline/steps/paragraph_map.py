"""Bản đồ đoạn (`paragraphs.json`): lượt phụ lấy IL của BabelDOC cộng hàng của trang mục lục, trang ảnh và nhãn trong hình."""

import dataclasses
import shutil
import time
import uuid

from ... import parmap
from ...events import Progress
from ...memory import source_key
from ..context import RunContext
from .translate import BabeldocPass, babeldoc_cache_dir, babeldoc_run


class _QuietProgress(Progress):
    """Progress cho lượt phụ (lấy bản đồ đoạn): không phát sự kiện tiến độ và không in log, để thanh tiến độ của lượt chính không chạy
    lại."""

    def __init__(self):
        super().__init__(jsonl=False)

    def log(self, message: object = "") -> None:
        pass


def map_pass(ctx: RunContext, pages: str | None) -> list[dict]:
    """Lượt phụ lấy bản đồ đoạn: chạy lại BabelDOC với debug để có IL. Mọi câu trả lời đến từ bộ nhớ dịch của proxy (không tốn LLM).

    Debug làm PDF kết quả bị vẽ thêm khung và chữ gỡ lỗi, nên lượt này chạy trên bản chép của PDF với tên riêng và thư mục
    kết quả tạm: không đụng tới kết quả chính, và thư mục làm việc của BabelDOC (đặt theo tên file) không lẫn lần chạy khác."""
    assert ctx.glossary is not None and ctx.state is not None
    state, opts = ctx.state, ctx.opts
    work = ctx.out_dir / ".map-work"
    stem = f"{ctx.name}.map-{uuid.uuid4().hex[:8]}"
    babel_dir = babeldoc_cache_dir() / stem
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    copy = work / f"{stem}.pdf"
    shutil.copyfile(ctx.source, copy)
    llm_before = state.stats["llm_items"]
    state.replay = True
    try:
        babeldoc_run(
            BabeldocPass(copy, work, ctx.flags, pages, dual=False, mono=True),
            ctx.settings,
            dataclasses.replace(opts, extra_args=[*opts.extra_args, "--debug"]),
            ctx.glossary,
            state,
            _QuietProgress(),
        )
        records = parmap.read_il_paragraphs(babel_dir, ctx.started_at)
        for src, out in parmap.tracking_pairs(
            babel_dir, ctx.started_at
        ):  # bản dịch lấy từ cache của BabelDOC chưa qua proxy: bổ sung cho bộ nhớ đầy đủ
            if state.memory.get(source_key(src)) is None:
                state.remember(src, out)
        state.memory.save()
    finally:
        state.replay = False
        shutil.rmtree(work, ignore_errors=True)
        shutil.rmtree(babel_dir, ignore_errors=True)
    ctx.result.paragraph_map_llm_items = state.stats["llm_items"] - llm_before
    return records


def _merge_rows(ctx: RunContext, records: list[dict]) -> list[dict]:
    """Thêm hàng của trang mục lục, trang ảnh và nhãn trong hình vào các đoạn của BabelDOC, rồi bổ sung bản dịch của chúng cho bộ nhớ."""
    assert ctx.state is not None
    state, map_rows, pdf = ctx.state, ctx.map_rows, ctx.pdf
    toc = parmap.records_from_rows("toc", parmap.fix_rotation(map_rows.get("toc", []), "toc", pdf))
    records = parmap.merge_records(records, toc, {r["page"] for r in toc})  # trang mục lục đã được vẽ lại: hàng thay cho đoạn của BabelDOC
    records += parmap.records_from_rows("image", parmap.fix_rotation(map_rows.get("image", []), "image", pdf))
    records += parmap.records_from_rows(
        "image", map_rows.get("figure", []), after=records
    )  # nhãn trong hình của trang có chữ: trang không xoay (find_figures bỏ trang xoay)
    records = parmap.unrotate_src_boxes(
        records, ctx.deskew, ctx.source
    )  # trang scan được xoay thẳng: ô bên trái phải nằm trên PDF gốc nghiêng mà app hiển thị
    for row in [
        *map_rows.get("toc", []),
        *map_rows.get("image", []),
        *map_rows.get("figure", []),
    ]:  # bản dịch lấy từ cache của trang ảnh chưa qua proxy: bổ sung cho bộ nhớ đầy đủ
        if state.memory.get(source_key(row["src_raw"])) is None and row["source_key"] == source_key(row["src_raw"]):
            state.remember(row["src_raw"], row["dst_raw"])
    state.memory.save()
    return records


def run(ctx: RunContext) -> list[dict]:
    """Ghi `paragraphs.json` và trả về các đoạn của nó. Lỗi ở bước này chỉ là cảnh báo (trả về danh sách rỗng): bản dịch đã xong không được
    hỏng vì bản đồ."""
    log, out_dir, result = ctx.progress.log, ctx.out_dir, ctx.result
    image_pages = ctx.image_pages
    text_pages = ctx.text_pages if image_pages else None  # trang ảnh dày chữ đã chuyển sang đường OCR: trang có chữ không còn tách riêng
    map_start = time.monotonic()
    pages = ctx.opts.pages
    if image_pages and text_pages:
        from ...imagepage import pages_spec

        pages = pages_spec(text_pages)
    try:
        records: list[dict] = []
        if not image_pages or text_pages:  # toàn trang ảnh thì không có IL của BabelDOC
            log("== Bản đồ đoạn: chạy lượt phụ lấy IL của BabelDOC (không gọi LLM)")
            ctx.progress.progress("translate", 100.0, message="Dựng bản đồ đoạn")
            records = map_pass(ctx, pages)
        records = _merge_rows(ctx, records)
        path = parmap.write_map(out_dir, ctx.pdf.name, records, ctx.started_at)
        result.paragraph_map = str(path)
        result.paragraph_count = len(records)
        log(f"   {len(records)} đoạn -> {path}")
    except Exception as e:  # noqa: BLE001 - lỗi bản đồ không làm hỏng bản dịch
        (out_dir / parmap.FILE_NAME).unlink(missing_ok=True)  # bản đồ của lần chạy trước không còn khớp với PDF vừa tạo
        result.paragraph_map_error = str(e)
        log(f"   cảnh báo: không dựng được bản đồ đoạn: {e}")
        records = []
    ctx.timing["map_s"] = round(time.monotonic() - map_start, 1)
    return records
