"""Bộ nhớ dịch và chỗ người dùng sửa (overrides.json, glossary-user.csv) cho lần chạy."""

import dataclasses

from ... import edits
from ...memory import TranslationMemory
from ..context import MEMORY_FILE, MEMORY_TMP, RunContext


def run(ctx: RunContext) -> dict[str, str]:
    """Nạp bộ nhớ dịch (`ctx.memory`), áp thuật ngữ của người dùng lên `ctx.glossary`; trả về các bản sửa đoạn được nhận."""
    assert ctx.glossary is not None
    log, out_dir, result, settings = ctx.progress.log, ctx.out_dir, ctx.result, ctx.settings
    # chỗ người dùng sửa (overrides.json, glossary-user.csv) được áp ở mọi lần chạy
    memory_final = out_dir / MEMORY_FILE
    memory = TranslationMemory(memory_final, source_lang=ctx.opts.source_lang)
    has_overrides = bool(edits.load_overrides(out_dir)[0])
    # Cache của BabelDOC khóa theo prompt nên không thấy chỗ sửa: có chỗ sửa thì bỏ qua nó và dùng bộ nhớ dịch (cùng model) thay vào chỗ của nó.
    # Đổi model thì bộ nhớ không dùng được (như cache), các đoạn được dịch lại bằng model mới và chỗ sửa vẫn được áp.
    bypass = has_overrides and not ctx.opts.ignore_cache and not ctx.opts.replay_memory
    if bypass:
        ctx.opts = dataclasses.replace(ctx.opts, bypass_cache=True)
    opts = ctx.opts
    use_memory = opts.replay_memory or bypass
    if opts.replay_memory:
        memory.load()
    elif bypass:
        memory.load(expect_model=settings.model)
    if not opts.replay_memory or opts.appending:
        memory.model = settings.model  # dịch thêm: model của file là model của lần dịch thêm mới nhất (`segments` ghi model từng phần)
    memory.path = (
        out_dir / MEMORY_TMP
    )  # ghi dần vào file tạm; chỉ đổi tên thành translations.json khi lần chạy thành công (hủy hay hỏng thì bộ nhớ cũ còn nguyên)
    user_terms = edits.load_user_glossary(out_dir)
    changed = (
        [] if opts.appending else edits.changed_terms(user_terms, edits.load_applied(out_dir))
    )  # dịch thêm không dựng lại trang cũ nên không dùng hết chỗ sửa đang chờ
    if changed and use_memory:
        dropped = memory.drop_matching(changed)
        result.glossary_terms_changed = changed
        log(f"== Thuật ngữ đã sửa ({len(changed)}): bỏ {dropped} đoạn khỏi bộ nhớ dịch, các đoạn đó sẽ được dịch lại")
    if user_terms:
        effective = out_dir / f"{ctx.name}.glossary.effective.csv"
        edits.merge_glossary(ctx.glossary, user_terms, effective)
        result.glossary_effective = str(effective)
        ctx.glossary = effective
    overrides, rejected = edits.load_overrides(out_dir, memory.sources() if use_memory else None)
    if rejected:
        result.override_rejected = rejected
        for r in rejected:
            log(f"   bỏ qua bản sửa của đoạn {r['id']}: {r['reason']}")
    ctx.memory, ctx.user_terms, ctx.use_memory = memory, user_terms, use_memory
    return overrides
