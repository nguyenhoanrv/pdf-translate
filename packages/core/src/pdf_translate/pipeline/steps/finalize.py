"""Bước cuối của lần dịch: tên file kết quả, tên bài, tiền, `segments`, lưu bộ nhớ dịch."""

import os
import time
from pathlib import Path
from typing import cast

from ... import book as _book, edits, parmap
from ...contracts_io import result_data
from ...pages import canonical, covered
from ...runs import usage_of
from ..context import MEMORY_FILE, RunContext


def document_title(pdf: Path, records: list[dict]) -> dict:
    """`title` và `title_vi` của result.json, không gọi LLM: các đoạn tên bài trên trang 1 của bản đồ đoạn (bản dịch là bản dịch của chính
    các đoạn đó), không có thì tên trong metadata của PDF nếu khác tên file (`title_vi` null), không có nữa thì cả hai null."""
    found = parmap.title_of(records)
    if found:
        return {"title": found[0], "title_vi": found[1] or None}
    try:
        import pymupdf

        with pymupdf.open(str(pdf)) as doc:
            meta = " ".join(str((doc.metadata or {}).get("title") or "").split())
    except Exception:  # noqa: BLE001 - PDF đọc được để dịch mà metadata hỏng thì chỉ là không có tên
        meta = ""
    if meta and meta.casefold() not in {pdf.stem.casefold(), pdf.name.casefold()}:
        return {"title": meta, "title_vi": None}
    return {"title": None, "title_vi": None}


def collect_outputs(ctx: RunContext) -> None:
    """Đặt tên file kết quả theo PDF gốc và ghi `outputs`; không có file nào là lỗi."""
    assert ctx.state is not None
    source, name, out_dir, result, state = ctx.source, ctx.name, ctx.out_dir, ctx.result, ctx.state
    if source != ctx.pdf and result.ocr:  # pdf2zh_next đặt tên theo file đã OCR: bỏ đuôi .ocr khỏi tên kết quả
        for p in out_dir.glob(f"{source.stem}.vi.*.pdf"):
            p.replace(out_dir / p.name.replace(f"{source.stem}.", f"{name}.", 1))
    result.outputs = sorted(str(p) for p in out_dir.glob(f"{name}.vi.*.pdf"))
    if not result.outputs:  # kiểm tra có file ra, vì glob cả thư mục nên không chỉ dựa vào sự kiện finish
        detail = f" ({state.stats['errors']} request tới nhà cung cấp bị lỗi)" if state.stats["errors"] else ""
        raise RuntimeError(f"{'không' if ctx.image_pages else 'pdf2zh_next không'} tạo được PDF{detail}; xem {ctx.run_log}")
    result.proxy_stats = dict(state.stats)


def run(ctx: RunContext, records: list[dict]) -> None:
    """Tên bài, tiền của mọi lời gọi, `segments`; lưu bộ nhớ dịch mới thay bộ nhớ cũ và ghi dòng tổng kết."""
    assert ctx.state is not None and ctx.memory is not None
    log, opts, result, memory = ctx.progress.log, ctx.opts, ctx.result, ctx.memory
    title = document_title(ctx.pdf, records)
    result.title, result.title_vi = title["title"], title["title_vi"]
    # Sau bản đồ đoạn (lượt đó có thể gọi LLM cho đoạn thiếu): tiền của mọi lời gọi của lần chạy. Lượt bị bỏ qua không có lời gọi nên không
    # tính.
    usage, cost = usage_of(ctx.run.llms)
    result.usage, result.cost_usd = usage, cost
    if result.cost_usd is None:
        result.cost_note = "có lượt không biết giá (nhà cung cấp không trả tiền và LiteLLM không có bảng giá của model)"
    ctx.progress.set_cost_source(
        lambda cost=result.cost_usd: cost
    )  # chốt: các sự kiện sau (ghép trang của dịch thêm) mang đúng tổng của result
    if not opts.appending:
        edits.save_applied(ctx.out_dir, ctx.user_terms)
    memory.save(force=True)
    # lần chạy thành công: bộ nhớ mới thay bộ nhớ cũ (the run's memory always has a file)
    os.replace(cast(Path, memory.path), ctx.out_dir / MEMORY_FILE)
    result.elapsed_s = round(time.monotonic() - ctx.start)
    result.segments = [_book.segment_of(result_data(result), canonical(covered(opts.pages, ctx.total_pages), ctx.total_pages))]
    total_in = sum(u["prompt_tokens"] for u in usage.values())
    total_out = sum(u["completion_tokens"] for u in usage.values())
    cost_text = "" if cost is None else f" | ≈ {cost:.4f} USD"
    log(f"== Xong sau {result.elapsed_s} s | proxy: {ctx.state.stats} | tokens vào={total_in} ra={total_out}{cost_text}")
    for p in result.outputs or []:
        log(f"   {p}")
