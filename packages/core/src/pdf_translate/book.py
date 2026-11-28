"""Cuốn sách dịch dần: `translate --append` dịch thêm một số trang rồi ghép vào bản dịch của cả cuốn.

Một cuốn sách là một thư mục kết quả (`out_dir`) có bản dịch của một phần các trang; mỗi lần dịch thêm thêm một phần. Lần dịch thêm
chạy pipeline hiện có trên các trang mới trong một thư mục tạm cạnh `out_dir`, ghép trang mới vào PDF của cả cuốn (`splice.py`),
gộp bản đồ đoạn, bộ nhớ dịch và bảng thuật ngữ, rồi đổi chỗ nguyên tử, giống cách `--rebuild` làm. Hỏng hay bị hủy giữa chừng thì
mọi file của cuốn sách còn nguyên.

`result.json` của cuốn sách có thêm (xem README):
  pages          chuỗi chuẩn hóa của mọi trang đã dịch ("1-4", không bao giờ "1-2,3-4"); null là cả cuốn
  segments       [{pages, model, finished_at, translate_s, setup_s, glossary_usd, translate_usd}] mỗi phần một mục
  source_sha256  sha256 của PDF gốc, để lần dịch thêm sau kiểm đúng cuốn sách
  book_rev       tăng một mỗi lần commit; cũng nằm trong paragraphs.json để biết hai file thuộc cùng một lần commit
"""

from __future__ import annotations

import dataclasses
import json
import os
import shutil
import time
import uuid
from datetime import datetime
from pathlib import Path
from typing import TYPE_CHECKING, TypeGuard

from . import edits, parmap, splice
from .contracts_io import RunResult, dump_result, result_data
from .events import cancel_deferred
from .glossary import merge_book_reports, norm, sha256_of
from .memory import TranslationMemory, atomic_write_text
from .pages import canonical, covered, parse_pages, to_spec

if TYPE_CHECKING:
    from .config import Settings
    from .events import Progress
    from .pipeline import TranslateOptions

MEMORY_FILE = "translations.json"
MEMORY_TMP = ".translations.new.json"
CACHE_FILE = "imagepage-cache.json"
REVIEW_FILE = "review.jsonl"
KEEP = {edits.OVERRIDES_FILE, edits.USER_GLOSSARY_FILE, "notes.json", "chat.json"}  # file của app: dịch thêm và dựng lại không đụng tới
SEED = [MEMORY_FILE, edits.OVERRIDES_FILE, edits.USER_GLOSSARY_FILE, edits.APPLIED_FILE]
NOT_COMMITTED = KEEP | {
    edits.APPLIED_FILE,
    "run.log",
    "result.json",
    "last-run.json",
    MEMORY_TMP,
}  # còn lại trong thư mục tạm thì đổi chỗ vào out_dir
NOT_COMMITTED_REBUILD = NOT_COMMITTED - {edits.APPLIED_FILE}  # chỉ dựng lại mới ghi nhận chỗ sửa thuật ngữ là đã áp
FIRST_RUN_KEYS = (
    "model",
    "review_model",
    "glossary_report",
    "glossary_usage",
    "usage",
    "cost_usd",
    "elapsed_s",
    "finished_at",
    "proxy_stats",
    "timing",
)
RETRANSLATE_HINT = 'hãy dịch lại phần đã có bằng "Dịch lại" (hoặc dịch lại từ đầu) để có bộ nhớ dịch và bản đồ đoạn rồi dịch thêm'


class BookError(RuntimeError):
    """Lần dịch thêm bị từ chối trước khi chạy; thông báo dành cho người dùng."""


def result_ok(result: dict | None) -> TypeGuard[dict]:
    """result.json của một lần chạy thành công theo định dạng hiện tại: có `status` "ok" và `finished_at`. Bản cũ chưa có
    `status` không được coi là tốt (app cũng xếp thư mục đó vào loại phải dịch lại)."""
    return isinstance(result, dict) and result.get("status") == "ok" and isinstance(result.get("finished_at"), str)


def read_result(out_dir: Path) -> dict | None:
    try:
        data = json.loads((out_dir / "result.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def page_count(pdf: Path) -> int:
    import pikepdf

    with pikepdf.open(str(pdf)) as doc:
        return len(doc.pages)


def segment_of(result: dict, pages: str | None) -> dict:
    """Một phần của cuốn sách từ `result` của lần chạy tạo ra nó. USD là None khi nhà cung cấp không báo giá.

    `setup_s` là phần thời gian còn lại ngoài các bước đo được (khởi động, kiểm tra, ghép), không tỷ lệ với số chữ."""
    timing = result.get("timing") or {}
    usage = result.get("usage") or {}

    def usd(*names: str) -> float | None:
        costs = [usage[n]["cost_usd"] for n in names if n in usage and usage[n].get("calls")]
        return None if any(c is None for c in costs) else round(sum(costs), 6)

    measured = sum(float(v) for k, v in timing.items() if k.endswith("_s") and isinstance(v, (int, float)))
    elapsed = float(result.get("elapsed_s") or 0)
    return {
        "pages": pages,
        "model": result.get("model"),
        "finished_at": result.get("finished_at") or datetime.now().astimezone().isoformat(timespec="seconds"),
        "translate_s": round(measured, 1),
        "setup_s": round(max(0.0, elapsed - measured), 1),
        "glossary_usd": usd("glossary"),
        "translate_usd": usd("draft", "review"),
    }


def first_run_of(old: dict) -> dict:
    """`first_run` của bản dịch mới từ result.json cũ: của bản cũ nếu có, không thì các khóa `FIRST_RUN_KEYS` mà bản cũ (lần dịch đầu)
    có."""
    return old.get("first_run") or {k: old[k] for k in FIRST_RUN_KEYS if k in old}


def segments_of(result: dict, total: int) -> list[dict]:
    """Các phần của một `result.json`; bản dịch chưa có `segments` được coi là một phần duy nhất."""
    segments = result.get("segments")
    if isinstance(segments, list) and segments:
        return segments
    return [segment_of(result, result.get("pages") or to_spec(range(total)))]


def stale_workdirs(out_dir: Path) -> None:
    """Thư mục tạm của lần dịch thêm hay dựng lại bị tắt cứng (SIGKILL) trước đó."""
    for p in out_dir.parent.glob(f".{out_dir.name}.*-*"):
        if p.is_dir() and (".append-" in p.name or ".rebuild-" in p.name):
            shutil.rmtree(p, ignore_errors=True)


def check_not_overwriting(out_dir: Path, pdf_total: int, pages_spec: str | None) -> None:
    """Lần dịch thường vào thư mục đã có hơn một phần phải phủ mọi trang đã dịch: không thì nó biến các phần còn lại về tiếng Anh."""
    old = read_result(out_dir)
    if not result_ok(old):
        return
    segments = old.get("segments")
    if not isinstance(segments, list) or len(segments) < 2:
        return
    missing = covered(old.get("pages"), old.get("total_pages") or pdf_total) - covered(pages_spec, pdf_total)
    if missing:
        raise BookError(
            f"{out_dir} đã có bản dịch của {len(segments)} phần (trang "
            f"{canonical(covered(old.get('pages'), pdf_total), pdf_total) or 'cả cuốn'}); lần dịch này không phủ trang {to_spec(missing)} "
            f"nên sẽ làm chúng trở lại tiếng Anh. Dùng --append để dịch thêm trang mới, hoặc đặt --pages phủ mọi trang đã dịch"
        )


@dataclasses.dataclass
class BookJob:
    """Một lần dịch thêm hay dựng lại theo trang, chạy bao quanh `pipeline._run` trong một thư mục tạm cạnh `out_dir`. `old` là result.json
    hiện có (đọc từ đĩa, vẫn là dict), `pages` các trang chạy lần này (chỉ số từ 0), `glossary` bảng thuật ngữ của cuốn sách, `start` là
    `time.monotonic()` lúc lệnh bắt đầu (`elapsed_s`)."""

    pdf: Path
    settings: Settings
    opts: TranslateOptions
    progress: Progress
    out_dir: Path
    old: dict
    pages: list[int]
    glossary: Path
    start: float


@dataclasses.dataclass
class Book:
    """Cuốn sách đã qua kiểm đầu vào: trạng thái hiện có và các trang cần dịch."""

    out_dir: Path
    name: str
    total: int
    old: dict
    sha: str
    new_pages: list[int]
    book_rev: int


def open_book(pdf: Path, out_dir: Path, pages_spec: str | None) -> Book:
    """Kiểm đầu vào của `--append`; ném BookError khi không dịch thêm được."""
    if not pages_spec or not pages_spec.strip():
        raise BookError("--append cần --pages: hãy chọn trang cần dịch thêm")
    old = read_result(out_dir)
    if not result_ok(old):
        raise BookError(f"chưa có bản dịch tốt trong {out_dir} để dịch thêm: hãy dịch phần đầu trước")
    name = pdf.stem
    outputs = [(out_dir / f"{name}.vi.mono.pdf"), (out_dir / f"{name}.vi.dual.pdf")]
    if not any(p.is_file() for p in outputs):
        raise BookError(f"thiếu PDF bản dịch trong {out_dir}: hãy dịch lại từ đầu")
    memory = TranslationMemory(out_dir / MEMORY_FILE, source_lang=old.get("source_lang") or "en")
    if not memory.load() or not len(memory) or parmap.read_map(out_dir) is None:
        raise BookError(
            f"bản dịch trong {out_dir} làm trước khi có bộ nhớ dịch và bản đồ đoạn nên không dịch thêm được: {RETRANSLATE_HINT}"
        )
    if not (out_dir / f"{name}.glossary.csv").is_file():
        raise BookError(f"thiếu bảng thuật ngữ của cuốn sách trong {out_dir}: {RETRANSLATE_HINT}")
    if old.get("input") and Path(old["input"]).resolve() != pdf.resolve():
        raise BookError(f"{pdf.name} không phải cuốn sách của bản dịch này (bản dịch làm từ {old['input']})")
    total = page_count(pdf)
    if old.get("total_pages") not in (None, total):
        raise BookError(f"{pdf.name} có {total} trang, bản dịch làm từ file {old['total_pages']} trang: không phải cùng một cuốn")
    sha = sha256_of(pdf) or ""
    known = old.get("source_sha256")
    if not known:
        try:
            known = (
                json.loads((out_dir / f"{name}.glossary.report.json").read_text(encoding="utf-8")).get("fingerprint", {}).get("pdf_sha256")
            )
        except (OSError, ValueError, AttributeError):
            known = None
    if known and known != sha:
        raise BookError(f"{pdf.name} đã đổi nội dung so với lúc dịch (khác sha256): không dịch thêm vào bản dịch cũ được")
    try:
        chosen = parse_pages(pages_spec, total)
    except ValueError as e:
        raise BookError(f"--pages sai: {e}") from e
    if not chosen:
        raise BookError(f'--pages "{pages_spec}" không có trang nào trong tài liệu ({total} trang)')
    fresh = sorted(set(chosen) - covered(old.get("pages"), total))
    if not fresh:
        raise BookError(f"các trang {to_spec(chosen)} đã được dịch rồi, không có trang mới để dịch thêm")
    map_rev = (parmap.read_map(out_dir) or {}).get("book_rev", 0)
    if map_rev != old.get("book_rev", 0):
        raise BookError(
            f"paragraphs.json (lần commit {map_rev}) và result.json (lần commit {old.get('book_rev', 0)}) không cùng một lần dịch, có thể "
            f"do app bị tắt cứng lúc đang ghi: hãy dựng lại bản dịch trước"
        )
    return Book(out_dir, name, total, old, sha, fresh, int(old.get("book_rev", 0)) + 1)


def _merge_cache(old: Path, work: Path) -> None:
    """Cache vẽ lại trang ảnh: mục cũ giữ, mục mới của lần chạy thắng. Lần chạy con không đọc cache (nó bỏ qua cache) nên file của nó chỉ có
    mục mới."""
    try:
        base = json.loads(old.read_text(encoding="utf-8"))
        extra = json.loads(work.read_text(encoding="utf-8")) if work.is_file() else {"version": base.get("version"), "entries": {}}
    except (OSError, ValueError):
        return
    if base.get("version") != extra.get("version"):
        return
    atomic_write_text(
        work,
        json.dumps({"version": base["version"], "entries": {**base.get("entries", {}), **extra.get("entries", {})}}, ensure_ascii=False),
    )


def fail_on_request_errors(result: RunResult, work: Path, action: str) -> None:
    """BabelDOC nuốt lỗi của từng request và để nguyên chữ Anh: lần chạy con (`action`: "dịch thêm", "dựng lại") có request lỗi thì trang
    của nó không được coi là đã dịch, và không được thay bản tốt bằng bản thiếu đoạn. Ghi result.json lỗi vào `work` (người gọi chép
    thành last-run.json) rồi ném lỗi."""
    assert result.proxy_stats is not None  # `_run` xong là đã có (bước dịch ghi trong `finally`)
    errors = result.proxy_stats["errors"]
    if errors:
        result.status = "error"
        result.error = f"{errors} request tới nhà cung cấp bị lỗi trong lúc {action}; giữ nguyên bản dịch cũ"
        (work / "result.json").write_text(dump_result(result, indent=2), encoding="utf-8")
        raise RuntimeError(result.error)


def run_append(pdf: Path, settings: Settings, opts: TranslateOptions, progress: Progress) -> RunResult:
    """Dịch thêm `opts.pages` vào cuốn sách ở `opts.out_dir`. Người gọi (`pipeline.translate`) phát sự kiện `done`."""
    from . import pipeline as P

    start = time.monotonic()
    pdf = pdf.resolve()
    if opts.out_dir is None:
        raise BookError("--append cần --out: thư mục của bản dịch đã có")
    if opts.rebuild or opts.ignore_cache:
        raise BookError("--append không đi cùng --rebuild hay --ignore-cache")
    out_dir = opts.out_dir.resolve()
    stale_workdirs(out_dir)
    old_dual = (out_dir / f"{pdf.stem}.vi.dual.pdf").is_file()
    old_mono = (out_dir / f"{pdf.stem}.vi.mono.pdf").is_file()
    book = open_book(pdf, out_dir, opts.pages)
    name, total, old = book.name, book.total, book.old
    job = BookJob(pdf, settings, opts, progress, out_dir, old, book.new_pages, out_dir / f"{name}.glossary.csv", start)
    new_spec = to_spec(book.new_pages)
    work = out_dir.parent / f".{out_dir.name}.append-{uuid.uuid4().hex[:8]}"
    work.mkdir(parents=True)
    log = progress.log
    try:
        for fname in SEED:
            if (out_dir / fname).is_file():
                shutil.copyfile(out_dir / fname, work / fname)
        run_opts = dataclasses.replace(
            opts,
            out_dir=work,
            pages=new_spec,
            glossary=None,
            book_glossary=job.glossary,
            append=False,
            appending=True,
            rebuild=False,
            replay_memory=True,
            ignore_cache=True,
            mono=old_mono,
            dual=old_dual,
        )
        log(
            f"== Dịch thêm trang {new_spec} vào cuốn sách ({total} trang; đã dịch: "
            f"{canonical(covered(old.get('pages'), total), total) or 'cả cuốn'}) trong thư mục tạm {work}"
        )
        try:
            result = P._run(pdf, settings, run_opts, progress)
            fail_on_request_errors(result, work, "dịch thêm")
            if result.paragraph_map_error:
                raise RuntimeError(f"không dựng được bản đồ đoạn của các trang mới ({result.paragraph_map_error}); giữ nguyên bản dịch cũ")
            progress.progress("translate", 100.0, message="Ghép trang mới vào cuốn sách")
            _merge_into_work(pdf, book, work)
        except BaseException:
            failed = work / "result.json"
            if failed.is_file():
                shutil.copyfile(failed, out_dir / "last-run.json")  # lần dịch thêm hỏng hay bị hủy không che mất bản dịch đang có
            raise
        result = _commit(job, book, work, result)
    finally:
        shutil.rmtree(work, ignore_errors=True)
    return result


def _merge_into_work(pdf: Path, book: Book, work: Path, mode: str = "append") -> None:
    """Mọi việc gộp và ghép trong thư mục tạm: chưa đụng `out_dir`. Mất bao lâu cũng được, hỏng thì bỏ cả thư mục tạm."""
    out_dir, name, total = book.out_dir, book.name, book.total
    new_idx = book.new_pages
    # PDF: ghép các trang mới vào bản sao của cuốn sách
    for kind in ("mono", "dual"):
        target = work / f"{name}.vi.{kind}.pdf"
        base = out_dir / f"{name}.vi.{kind}.pdf"
        if target.is_file() and base.is_file():
            merged = target.with_name(target.name + ".merged")
            splice.splice_pages(base, target, new_idx, total, merged)
            os.replace(merged, target)
        elif base.is_file():
            raise RuntimeError(f"lần dịch thêm không tạo {target.name}")
    # bản đồ đoạn
    old_map, new_map = parmap.read_map(out_dir), parmap.read_map(work)
    if old_map is None or new_map is None:
        raise RuntimeError("thiếu bản đồ đoạn để gộp")
    pages_1 = {i + 1 for i in new_idx}
    records = parmap.merge_records(old_map["paragraphs"], new_map["paragraphs"], pages_1)
    started = datetime.fromisoformat(new_map["run_started_at"]).timestamp() if new_map.get("run_started_at") else time.time()
    parmap.write_map(work, pdf.name, records, started, book_rev=book.book_rev)
    # bộ nhớ dịch: bản trong thư mục tạm đã có mục cũ (nạp lúc bắt đầu) cộng mục mới; mọi đoạn của bản đồ phải có mục
    memory = TranslationMemory(work / MEMORY_FILE, source_lang=book.old.get("source_lang") or "en")
    if not memory.load() or any(r["source_key"] not in memory.sources() for r in records):
        raise RuntimeError("bộ nhớ dịch sau khi gộp thiếu mục của bản đồ đoạn")
    # bảng thuật ngữ và báo cáo của nó
    glossary_name = f"{name}.glossary.csv"
    report_new, report_old = work / f"{name}.glossary.report.json", out_dir / f"{name}.glossary.report.json"
    if mode == "append" and report_new.is_file():
        merged_report = merge_book_reports(_load_json(report_old), _load_json(report_new), to_spec(new_idx))
        report_new.write_text(json.dumps(merged_report, ensure_ascii=False, indent=2), encoding="utf-8")
    if not (work / glossary_name).is_file():
        shutil.copyfile(out_dir / glossary_name, work / glossary_name)
    # nhật ký soát và cache trang ảnh
    old_review = out_dir / REVIEW_FILE
    if old_review.is_file():
        fresh = (work / REVIEW_FILE).read_text(encoding="utf-8") if (work / REVIEW_FILE).is_file() else ""
        atomic_write_text(work / REVIEW_FILE, old_review.read_text(encoding="utf-8") + fresh)
    if (out_dir / CACHE_FILE).is_file():
        _merge_cache(out_dir / CACHE_FILE, work / CACHE_FILE)


def _load_json(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _commit(job: BookJob, book: Book, work: Path, result: RunResult, mode: str = "append") -> RunResult:
    """Đổi chỗ thư mục tạm vào `out_dir`: trong vùng chặn SIGTERM chỉ còn `os.replace`, `result.json` đổi sau cùng.

    `mode` "append": các trang mới thêm một phần vào `segments`. "rebuild": các trang dựng lại đã nằm trong cuốn sách; `segments` không đổi
    (chi phí của lần đầu không bị thay bằng chi phí phát lại gần 0) và chỗ sửa thuật ngữ được ghi nhận là đã áp."""
    from . import pipeline as P

    out_dir, total, old = book.out_dir, book.total, book.old
    final = RunResult.from_data(json.loads(dump_result(result).replace(str(work), str(out_dir))))
    assert final.run_id is not None  # `_run` ghi lúc tạo result
    if mode == "append":
        final.segments = [*segments_of(old, total), segment_of(result_data(final), to_spec(book.new_pages))]
        final.appended = to_spec(book.new_pages)
    else:
        final.segments = segments_of(old, total)
        final.rebuild = True
        final.rebuilt_pages = to_spec(book.new_pages)
    final.pages = canonical(covered(old.get("pages"), total) | set(book.new_pages), total)
    final.out_dir = str(out_dir)
    final.total_pages = total
    final.source_sha256 = book.sha
    final.source_lang = old.get("source_lang") or "en"  # như source_sha256: của cuốn sách, không đổi theo lần dịch thêm
    final.book_rev = book.book_rev
    final.first_run = first_run_of(old)
    final.run_ids = [*(old.get("run_ids") or []), final.run_id]  # nhật ký soát của mọi lần chạy còn góp vào bản dịch này
    merged_map = parmap.read_map(work)  # bản đồ đã gộp: trang 1 có thể không nằm trong lần chạy này
    title = P.document_title(Path(final.input), merged_map["paragraphs"] if merged_map else [])
    final.title, final.title_vi = title["title"], title["title_vi"]
    final.elapsed_s = round(time.monotonic() - job.start)
    final.finished_at = datetime.now().astimezone().isoformat(timespec="seconds")
    with cancel_deferred():
        skip = NOT_COMMITTED if mode == "append" else NOT_COMMITTED_REBUILD
        for src in sorted(work.iterdir()):
            if src.is_file() and src.name not in skip:
                os.replace(src, out_dir / src.name)
        with open(out_dir / "run.log", "a", encoding="utf-8") as f:
            f.write((work / "run.log").read_text(encoding="utf-8") if (work / "run.log").is_file() else "")
        atomic_write_text(out_dir / "result.json", dump_result(final, indent=2))
    return final


def rebuild_pages(job: BookJob) -> RunResult:
    """Dựng lại chỉ các trang `job.pages` (chỉ số từ 0) của cuốn sách đã dịch: chạy chúng trong thư mục tạm với bộ nhớ dịch phát lại và chỗ
    người dùng sửa, ghép vào PDF của cuốn (thay đúng các trang đó), gộp bản đồ đoạn theo trang rồi đổi chỗ. Các trang khác giữ nguyên file.
    Người gọi phát sự kiện `done`."""
    from . import pipeline as P

    pdf, out_dir, old, pages, glossary, progress = job.pdf, job.out_dir, job.old, job.pages, job.glossary, job.progress
    name = pdf.stem
    total = old.get("total_pages") or page_count(pdf)
    old_mono, old_dual = (out_dir / f"{name}.vi.mono.pdf").is_file(), (out_dir / f"{name}.vi.dual.pdf").is_file()
    work = out_dir.parent / f".{out_dir.name}.rebuild-{uuid.uuid4().hex[:8]}"
    work.mkdir(parents=True)
    spec = to_spec(pages)
    try:
        for fname in P.REBUILD_SEED:
            if (out_dir / fname).is_file():
                shutil.copyfile(out_dir / fname, work / fname)
        shutil.copyfile(glossary, work / glossary.name)
        if glossary.with_suffix(".report.json").is_file():
            shutil.copyfile(glossary.with_suffix(".report.json"), work / glossary.with_suffix(".report.json").name)
        run_opts = dataclasses.replace(
            job.opts,
            out_dir=work,
            glossary=work / glossary.name,
            pages=spec,
            ignore_cache=True,
            rebuild=False,
            append=False,
            replay_memory=True,
            mono=old_mono,
            dual=old_dual,
        )
        progress.log(
            f"== Dựng lại trang {spec} ({len(pages)}/{len(covered(old.get('pages'), total))} "
            f"trang đã dịch) từ bộ nhớ dịch trong thư mục tạm {work}"
        )
        book = Book(out_dir, name, total, old, old.get("source_sha256") or sha256_of(pdf) or "", pages, int(old.get("book_rev", 0)) + 1)
        try:
            result = P._run(pdf, job.settings, run_opts, progress)
            fail_on_request_errors(result, work, "dựng lại")
            if result.paragraph_map_error:
                raise RuntimeError(
                    f"không dựng được bản đồ đoạn của các trang dựng lại ({result.paragraph_map_error}); giữ nguyên bản dịch cũ"
                )
            progress.progress("translate", 100.0, message="Ghép các trang dựng lại vào cuốn sách")
            _merge_into_work(pdf, book, work, "rebuild")
        except BaseException:
            failed = work / "result.json"
            if failed.is_file():
                shutil.copyfile(failed, out_dir / "last-run.json")
            raise
        result = _commit(job, book, work, result, "rebuild")
    finally:
        shutil.rmtree(work, ignore_errors=True)
    return result


__all__ = [
    "BookError",
    "Book",
    "BookJob",
    "open_book",
    "run_append",
    "rebuild_pages",
    "segment_of",
    "segments_of",
    "check_not_overwriting",
    "stale_workdirs",
    "norm",
]
