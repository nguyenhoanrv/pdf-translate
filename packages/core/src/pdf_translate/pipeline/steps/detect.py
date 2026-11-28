"""Bước đầu của lần dịch: đếm trang, mở phần dở dang, tìm trang chỉ có ảnh và đọc chữ của chúng, OCR PDF scan, chọn PDF nguồn
(`ctx.source`)."""

import time
from pathlib import Path

from ... import __version__, edits, source_lang as _lang
from ...config import Settings
from ...glossary import core_table, sha256_of
from ...ocr import MIN_CHARS_PER_PAGE, chars_per_page, is_scanned, ocr_pdf
from ...pages import parse_pages, to_spec
from ...resume import ResumeStore
from ..context import RunContext, TranslateOptions


def _resume_fingerprint(pdf: Path, out_dir: Path, settings: Settings, opts: TranslateOptions, total_pages: int) -> dict:
    """Mọi thứ làm đổi bản dịch của một đoạn hay một khối thuật ngữ: chỉ phần dở dang cùng dấu vân tay mới được dùng lại."""
    selected = parse_pages(opts.pages, total_pages)
    return {
        "pdf_sha256": sha256_of(pdf),
        "pages": None if selected is None else to_spec(selected),
        "core_sha256": sha256_of(opts.core or core_table(opts.source_lang)),
        "glossary_sha256": sha256_of(opts.glossary),
        "book_glossary_sha256": sha256_of(opts.book_glossary),
        "user_glossary_sha256": sha256_of(out_dir / edits.USER_GLOSSARY_FILE),
        "model": settings.model,
        "review_model": settings.review_model if opts.review else None,
        "glossary_model": settings.glossary_model,
        "review": opts.review,
        "version": __version__,
        **(
            {"source_lang": opts.source_lang} if opts.source_lang != _lang.DEFAULT else {}
        ),  # không có khóa = tiếng Anh: phần dở dang cũ vẫn dùng được
    }


def count_pages(ctx: RunContext) -> list[int]:
    """Số trang, trang được chọn và cỡ của lần chạy (vào `ctx.run`); mở phần dở dang của lần trước. Trả về số ký tự từng trang."""
    run, result = ctx.run, ctx.result
    counts = chars_per_page(ctx.pdf)
    total_pages = len(counts)
    ctx.total_pages = total_pages
    result.total_pages = total_pages
    result.image_mode = ctx.opts.image_mode
    result.timing = ctx.timing
    ctx.selected = selected = parse_pages(ctx.opts.pages, total_pages)
    run_pages = list(range(total_pages)) if selected is None else selected
    run.pages, run.page_count, run.chars = to_spec(run_pages), len(run_pages), sum(counts[i] for i in run_pages)
    resume = ResumeStore(run.home or ctx.out_dir, _resume_fingerprint(ctx.pdf, ctx.out_dir, ctx.settings, ctx.opts, total_pages))
    reused = resume.open(fresh=run.fresh)
    run.resume = resume
    if reused:
        ctx.progress.log(f"== Dùng lại {reused} đoạn đã dịch của lần chạy trước bị lỗi hoặc hủy ({resume.path.name})")
    return counts


def find_image_pages(ctx: RunContext, counts: list[int]) -> None:
    """Trang chỉ có ảnh (`ctx.image_pages`) đi đường vẽ lại; chỉ tài liệu có trang ít chữ mới phải xét (tài liệu toàn trang có chữ đi thẳng
    đường cũ)."""
    opts, selected = ctx.opts, ctx.selected
    if opts.image_mode != "babeldoc" and opts.ocr != "force" and any(c < MIN_CHARS_PER_PAGE for c in counts):
        from ...imagepage import detect_pages

        ctx.image_pages = detect_pages(ctx.pdf, list(range(ctx.total_pages)) if selected is None else selected, counts, opts.image_mode)
    elif opts.image_mode == "overlay":
        raise RuntimeError("--image-mode overlay: PDF này không có trang chỉ có ảnh (hoặc đang dùng --ocr force)")
    if opts.image_mode == "overlay" and not ctx.image_pages:
        raise RuntimeError("--image-mode overlay: các trang được chọn đều có lớp chữ, không có trang chỉ có ảnh để vẽ lại")


def read_image_pages(ctx: RunContext) -> bool:
    """Đọc chữ của các trang ảnh bằng engine đọc ảnh. Trả về True khi chúng là trang tài liệu dày chữ và phải đi đường OCR + BabelDOC."""
    if not ctx.image_pages:
        return False
    from ...imagepage import backend_name, read_lines
    from ...imagepage.vision import write_text_layer_pdf

    log, opts, result, image_pages = ctx.progress.log, ctx.opts, ctx.result, ctx.image_pages
    force_ocr = False
    ctx.text_pages = [p for p in (range(ctx.total_pages) if ctx.selected is None else ctx.selected) if p not in set(image_pages)]
    result.image_pages = [p + 1 for p in image_pages]
    vision_start = time.monotonic()
    ctx.progress.stage("ocr", f"Đọc chữ trong ảnh bằng {backend_name()}")
    log(f"== {len(image_pages)} trang chỉ có ảnh: đọc chữ bằng {backend_name()}")
    ctx.lines, dense = read_lines(ctx.pdf, image_pages, ctx.progress.callback("ocr"), _lang.vision_languages(opts.source_lang))
    ctx.timing["vision_s"] = round(time.monotonic() - vision_start, 1)
    if opts.image_mode == "auto" and len(dense) * 2 >= len(image_pages):
        # scan sách hoặc bài báo (chữ nhỏ dày đặc, công thức): đường BabelDOC bố cục tốt hơn đường vẽ lại, xem
        # plans/reports/eval-261120-trang-anh-ve-lai-chu.md
        log(
            f"== {len(dense)}/{len(image_pages)} trang ảnh là trang tài liệu dày "
            f"chữ: dùng đường OCR + BabelDOC (ép vẽ lại bằng --image-mode overlay)"
        )
        ctx.image_pages, ctx.lines = [], {}
        force_ocr = True  # trang ảnh không có lớp chữ: BabelDOC cần OCR dù tài liệu chưa đủ 80% trang ảnh để được coi là scan
        result.discard("image_pages")
    if ctx.image_pages and opts.glossary is None:  # lượt 0 đọc chữ từ PDF: dựng bản có lớp chữ ẩn của engine đọc ảnh trên các trang ảnh
        ctx.source = ctx.out_dir / f"{ctx.name}.vision.pdf"
        write_text_layer_pdf(ctx.pdf, ctx.lines, ctx.source, opts.source_lang)
        result.vision_layer = str(ctx.source)
    return force_ocr


def ocr_scan(ctx: RunContext, force_ocr: bool) -> None:
    """PDF scan (hoặc trang ảnh dày chữ): OCR RapidOCR thành `<tên>.ocr.pdf`, PDF nguồn của các bước sau."""
    opts = ctx.opts
    if ctx.image_pages or not (opts.ocr == "force" or force_ocr or (opts.ocr == "auto" and is_scanned(ctx.pdf))):
        return
    log = ctx.progress.log
    source = ctx.out_dir / f"{ctx.name}.ocr.pdf"
    ctx.source = source
    ocr_start = time.monotonic()
    ctx.progress.stage("ocr", "OCR PDF scan (RapidOCR)")
    log(f"== PDF scan: OCR RapidOCR ({_lang.ocr_code(opts.source_lang)}) -> {source}")
    moved = ocr_pdf(ctx.pdf, source, lang=_lang.ocr_code(opts.source_lang), deskew=ctx.deskew)
    log(f"   lớp chữ đã đưa lên trên ảnh ở {moved} trang")
    # Bật thẳng: cờ tự bật (--auto-enable-ocr-workaround) không nhận ra PDF đã qua OCR của ta ở BabelDOC 0.7, chữ Việt bị vẽ chồng lên chữ
    # gốc còn nguyên. Ta đã quyết định đây là scan ở trên, nên không cần BabelDOC đoán lại.
    ctx.flags += ["--ocr-workaround", "--enhance-compatibility"]
    ctx.result.ocr = str(source)
    ctx.timing["ocr_s"] = round(time.monotonic() - ocr_start, 1)
