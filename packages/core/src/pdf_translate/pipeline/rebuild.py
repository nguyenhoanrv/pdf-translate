"""Dựng lại một bản dịch đã có (`translate --rebuild`) từ bộ nhớ dịch cộng chỗ người dùng sửa."""
import dataclasses
import json
import os
import shutil
import time
import uuid
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from .. import book as _book, edits, parmap
from ..config import Settings
from ..events import Progress, cancel_deferred
from ..memory import TranslationMemory, atomic_write_text
from ..pages import covered
from ..runs import Run
from .context import REBUILD_KEEP, REBUILD_SEED, REVIEW_FILE, TranslateOptions
from .orchestrator import _run, previous_ok


@dataclass
class _Rebuild:
    """Bản dịch đang được dựng lại: PDF gốc, thư mục kết quả, result.json cũ (đọc từ đĩa, vẫn là dict), bộ nhớ dịch và bảng thuật ngữ."""
    pdf: Path
    out_dir: Path
    old_path: Path
    old: dict
    memory: TranslationMemory
    glossary: Path


def _rebuild_glossary(out_dir: Path, name: str, old: dict) -> Path:
    glossary = out_dir / f"{name}.glossary.csv"
    if not glossary.is_file() and isinstance(old.get("glossary"), str) and Path(old["glossary"]).is_file():
        glossary = Path(old["glossary"])  # bản dịch làm với --glossary riêng: dùng đúng bảng đã dùng
    if not glossary.is_file():
        raise RuntimeError(f"thiếu bảng thuật ngữ {glossary}: hãy dịch lại từ đầu thay vì dựng lại")
    return glossary


def _affected_pages(pdf: Path, out_dir: Path, old: dict, memory: TranslationMemory) -> tuple[set[int], set[int]]:
    """(trang phải dựng lại, trang đã dịch), chỉ số từ 0."""
    # Chỉ dựng lại các trang có đoạn khác bản đáng có (sửa tay, khôi phục, thuật ngữ đã sửa); các trang khác giữ nguyên file.
    total = old.get("total_pages") or _book.page_count(pdf)
    translated = covered(old.get("pages"), total)
    parmap_file = parmap.read_map(out_dir)
    if parmap_file is not None and parmap_file.get("book_rev", 0) == old.get("book_rev", 0):
        affected = {p - 1 for p in edits.affected_pages(out_dir, parmap_file["paragraphs"], memory)} & translated
        # BabelDOC chia đoạn theo cả các trang kế bên (đoạn vắt trang): chạy một trang riêng có thể ra chữ nguồn khác, làm chỗ sửa khóa theo
        # chữ nguồn mất khớp. Nên mỗi trang được dựng cùng hai trang liền kề đã dịch (lấy từ bộ nhớ, không gọi LLM).
        affected = {q for p in affected for q in (p - 1, p, p + 1)} & translated
        changed = edits.changed_terms(edits.load_user_glossary(out_dir), edits.load_applied(out_dir))
        if not affected and changed and memory.count_matching(changed):
            affected = set(translated)  # thuật ngữ đã đổi mà bản đồ không chỉ ra trang nào: không dám bỏ qua, dựng lại hết
    else:
        affected = set(translated)  # không có bản đồ đoạn dùng được, hay bản đồ và PDF lệch lần commit: dựng lại mọi trang đã dịch
    return affected, translated


def _rebuild(pdf: Path, settings: Settings, opts: TranslateOptions, progress: Progress) -> dict:
    """Dựng lại một bản dịch đã có từ bộ nhớ dịch cộng chỗ người dùng sửa; chỉ đoạn thiếu mới gọi LLM.

    Chạy trong một thư mục tạm cạnh thư mục kết quả rồi mới đổi chỗ với bản cũ khi thành công: dựng lại hỏng hoặc bị hủy thì
    bản cũ (mono, dual, bản đồ đoạn, result.json) còn nguyên."""
    pdf = pdf.resolve()
    name = pdf.stem
    out_dir = (opts.out_dir or pdf.parent / f"{name}-vi").resolve()
    old_path = out_dir / "result.json"
    if not previous_ok(old_path):
        raise RuntimeError(f"chưa có bản dịch tốt trong {out_dir} để dựng lại: hãy dịch trước")
    _book.stale_workdirs(out_dir)
    old = json.loads(old_path.read_text(encoding="utf-8"))
    memory = TranslationMemory(out_dir / "translations.json", source_lang=opts.source_lang)
    if not memory.load() or not len(memory):
        raise RuntimeError("chưa có bộ nhớ dịch (translations.json) của bản dịch này: hãy dịch lại từ đầu thay vì dựng lại")
    glossary = _rebuild_glossary(out_dir, name, old)
    affected, translated = _affected_pages(pdf, out_dir, old, memory)
    if not affected:
        assert opts.run is not None
        return _rebuild_nothing(pdf, out_dir, old, progress, memory, opts.run)
    if affected != translated:
        return _book.rebuild_pages(pdf, settings, opts, progress, out_dir, old, sorted(affected), glossary, time.monotonic())
    return _rebuild_all(_Rebuild(pdf, out_dir, old_path, old, memory, glossary), settings, opts, progress)


def _rebuild_all(job: _Rebuild, settings: Settings, opts: TranslateOptions, progress: Progress) -> dict:
    """Dựng lại mọi trang đã dịch trong một thư mục tạm rồi đổi chỗ vào `out_dir`."""
    out_dir, glossary = job.out_dir, job.glossary
    work = out_dir.parent / f".{out_dir.name}.rebuild-{uuid.uuid4().hex[:8]}"
    work.mkdir(parents=True)
    try:
        for fname in REBUILD_SEED:
            if (out_dir / fname).is_file():
                shutil.copyfile(out_dir / fname, work / fname)
        shutil.copyfile(glossary, work / glossary.name)
        if glossary.with_suffix(".report.json").is_file():
            shutil.copyfile(glossary.with_suffix(".report.json"), work / glossary.with_suffix(".report.json").name)
        rebuild_opts = dataclasses.replace(opts, out_dir=work, glossary=work / glossary.name, ignore_cache=True, rebuild=False, replay_memory=True, pages=opts.pages or job.old.get("pages"))
        progress.log(f"== Dựng lại từ bộ nhớ dịch ({len(job.memory)} mục) trong thư mục tạm {work}")
        result = _replay(job, settings, rebuild_opts, progress, work)
        with cancel_deferred():
            result = _commit(job, work, result)
    finally:
        shutil.rmtree(work, ignore_errors=True)
    return result


def _replay(job: _Rebuild, settings: Settings, opts: TranslateOptions, progress: Progress, work: Path) -> dict:
    """Lần chạy phát lại trong `work`; lỗi hoặc hủy thì result.json của nó thành last-run.json của `out_dir`."""
    try:
        result = _run(job.pdf, settings, opts, progress)
        errors = result["proxy_stats"]["errors"]
        if errors:  # BabelDOC nuốt lỗi của từng request và để nguyên chữ Anh: dựng lại không được thay bản tốt bằng bản thiếu đoạn
            result["status"] = "error"
            result["error"] = f"{errors} request tới nhà cung cấp bị lỗi trong lúc dựng lại; giữ nguyên bản dịch cũ"
            (work / "result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
            raise RuntimeError(result["error"])
    except BaseException:
        failed = work / "result.json"
        if failed.is_file():
            shutil.copyfile(failed, job.out_dir / "last-run.json")  # lần dựng lại hỏng hoặc bị hủy không được che mất bản dịch đang có
        raise
    return result


def _commit(job: _Rebuild, work: Path, result: dict) -> dict:
    """Đổi chỗ file của `work` vào `out_dir` và ghi result.json cuối; người gọi chặn SIGTERM quanh bước này (`cancel_deferred`)."""
    out_dir, old = job.out_dir, job.old
    if result.get("paragraph_map_error"):
        (out_dir / parmap.FILE_NAME).unlink(missing_ok=True)  # bản đồ cũ không còn khớp với PDF mới
    for src in sorted(work.iterdir()):
        if not src.is_file() or src.name in REBUILD_KEEP:
            continue
        if src.name in ("run.log", REVIEW_FILE):  # nhật ký nối vào nhật ký cũ: dòng của các lần chạy trước còn thuộc bản dịch này (run_ids)
            with open(out_dir / src.name, "a", encoding="utf-8") as f:
                f.write(src.read_text(encoding="utf-8"))
            continue
        if src.name == "result.json":
            continue
        os.replace(src, out_dir / src.name)
    # bản đồ mới là của lần commit kế tiếp: cùng số với result.json để app và lõi biết hai file thuộc cùng một lần dựng lại
    rev = int(old.get("book_rev", 0)) + 1
    if (out_dir / parmap.FILE_NAME).is_file():  # bản đồ vừa được đổi chỗ vào out_dir
        stamped = json.loads((out_dir / parmap.FILE_NAME).read_text(encoding="utf-8"))
        stamped["book_rev"] = rev
        atomic_write_text(out_dir / parmap.FILE_NAME, json.dumps(stamped, ensure_ascii=False, indent=1))
    result = json.loads(json.dumps(result, ensure_ascii=False).replace(str(work), str(out_dir)))
    result["book_rev"] = rev
    result["rebuild"] = True
    result["run_ids"] = [*(old.get("run_ids") or []), result["run_id"]]
    result["segments"] = _book.segments_of(old, result["total_pages"])  # chi phí của lần đầu không bị thay bằng chi phí phát lại gần 0
    if "source_sha256" in old:
        result["source_sha256"] = old["source_sha256"]
    result["out_dir"] = str(out_dir)
    result["first_run"] = old.get("first_run") or {k: old[k] for k in ("model", "review_model", "glossary_report", "glossary_usage", "usage", "cost_usd", "elapsed_s", "finished_at", "proxy_stats", "timing") if k in old}
    atomic_write_text(job.old_path, json.dumps(result, ensure_ascii=False, indent=2))
    return result


def _rebuild_nothing(pdf: Path, out_dir: Path, old: dict, progress: Progress, memory: TranslationMemory, run: Run) -> dict:
    """Không trang nào bị ảnh hưởng: không chạy BabelDOC, không gọi LLM. Chỉ ghi nhận chỗ sửa thuật ngữ đã áp (không trang nào chứa chúng)
    và ghi lại result.json."""
    start = time.monotonic()
    run.started = True
    progress.log("== Không có thay đổi nào cần dựng lại: các trang giữ nguyên")
    edits.save_applied(out_dir, edits.load_user_glossary(out_dir))
    zero = {"prompt_tokens": 0, "completion_tokens": 0, "calls": 0, "cost_usd": 0.0}
    result = {
        **old, "rebuild": True, "status": "ok", "rebuilt_pages": "", "elapsed_s": round(time.monotonic() - start),
        "finished_at": datetime.now().astimezone().isoformat(timespec="seconds"), "cost_usd": 0.0,
        "proxy_stats": {"requests": 0, "reviewed": 0, "changed": 0, "rejected": 0, "passthrough": 0, "errors": 0, "override": 0, "memory": 0, "resume": 0, "llm_items": 0,
                        "reviewed_items": 0, "changed_items": 0},
        "run_id": run.run_id, "run_ids": [*(old.get("run_ids") or []), run.run_id],
        "usage": {"glossary": dict(zero), "draft": dict(zero), "review": dict(zero)}, "paragraph_map_llm_items": 0,
        "segments": _book.segments_of(old, old.get("total_pages") or _book.page_count(pdf)),
    }
    result["first_run"] = old.get("first_run") or {k: old[k] for k in ("model", "review_model", "glossary_report", "glossary_usage", "usage", "cost_usd", "elapsed_s", "finished_at", "proxy_stats", "timing") if k in old}
    result.pop("glossary_terms_changed", None)  # của lần chạy trước, không phải của lần không làm gì này
    _, rejected = edits.load_overrides(out_dir, memory.sources())  # bản sửa bị chốt chặn từ chối vẫn được báo dù không trang nào chạy lại
    if rejected:
        result["override_rejected"] = rejected
    else:
        result.pop("override_rejected", None)
    atomic_write_text(out_dir / "result.json", json.dumps(result, ensure_ascii=False, indent=2))
    return result
