"""Nối các bước thành một lần dịch: đọc chữ trang ảnh (Apple Vision hoặc RapidOCR, hoặc OCR RapidOCR nếu là scan) → lượt 0 (glossary) → dịch bằng proxy soát (pdf2zh_next cho trang có chữ, vẽ lại cho trang ảnh) → PDF mono và song ngữ."""
import asyncio
import dataclasses
import json
import logging
import os
import secrets
import shutil
import sys
import time
import uuid
from datetime import datetime
from dataclasses import dataclass, field
from pathlib import Path

from . import __version__
from .config import Settings, redact
from .events import Progress, cancel_deferred, cancel_requested
from .glossary import core_table, extract_glossary, fingerprint, glossary_terms, merge_book_glossary, reference_region, reusable_glossary, sha256_of
from . import book as _book, edits, parmap
from .llm import LLM
from .memory import TranslationMemory, atomic_write_text, source_key
from .ocr import MIN_CHARS_PER_PAGE, chars_per_page, is_scanned, ocr_pdf
from .pages import canonical, covered, parse_pages, to_spec
from .resume import ResumeStore
from .review import Proxy, ProxyState
from .runs import Run, usage_of
from . import source_lang as _lang


@dataclass
class TranslateOptions:
    out_dir: Path | None = None
    glossary: Path | None = None  # CSV đã có: bỏ qua lượt 0
    core: Path | None = None  # bảng ngành; mặc định data/ai-vi.csv
    review: bool = True
    ocr: str = "auto"  # auto | force | skip
    image_mode: str = "auto"  # auto | overlay | babeldoc: trang chỉ có ảnh vẽ lại bằng Apple Vision hay RapidOCR (overlay) hay đi đường BabelDOC cũ
    source_lang: str = "auto"  # auto | en | ja: `translate()` giải thành en hoặc ja trước mọi bước; dựng lại và dịch thêm lấy ngôn ngữ của bản đã có
    pages: str | None = None
    dual: bool = True
    mono: bool = True
    toc: bool = True  # dựng lại trang mục lục theo cột của trang gốc (chỉ PDF có lớp chữ)
    figure_labels: bool = True  # OCR chữ trong hình dạng ảnh của trang có chữ rồi vẽ lại nhãn dịch lên hình (cần engine OCR)
    ignore_cache: bool = False
    rebuild: bool = False  # dựng lại từ bộ nhớ dịch (translations.json) và chỗ người dùng sửa; chỉ các đoạn thiếu mới gọi LLM
    replay_memory: bool = False  # nội bộ của `rebuild`: proxy trả bản dịch từ bộ nhớ đã nạp
    bypass_cache: bool = False  # nội bộ: có chỗ sửa của người dùng nên cache BabelDOC (không thấy chỗ sửa) bị bỏ qua, bộ nhớ dịch thay vào chỗ của nó
    append: bool = False  # dịch thêm `pages` chưa dịch vào bản dịch của cuốn sách đã có trong out_dir (xem book.py)
    appending: bool = False  # nội bộ: lần chạy con của `append` (hoặc dựng lại theo trang): rút thuật ngữ cho các trang này rồi gộp vào bảng của cuốn, không dùng hết chỗ sửa thuật ngữ đang chờ
    book_glossary: Path | None = None  # nội bộ: bảng thuật ngữ hiện có của cuốn sách; hàng của nó thắng hàng mới
    run: Run | None = None  # nội bộ: lần chạy đang làm (sổ runs.jsonl, chi phí trực tiếp, phần dở dang); `translate` tạo
    port: int = 8765
    timeout: int = 600
    extra_args: list[str] = field(default_factory=list)  # tham số thêm chuyển thẳng cho pdf2zh_next


NOISY_LOGGERS = ("httpx", "httpcore", "openai", "http11", "asyncio", "pdfminer", "peewee")


class _QuietProgress(Progress):
    """Progress cho lượt phụ (lấy bản đồ đoạn): không phát sự kiện tiến độ và không in log, để thanh tiến độ của lượt chính không chạy lại."""

    def __init__(self):
        super().__init__(jsonl=False)

    def log(self, message: object = "") -> None:
        pass


def babeldoc_cache_dir() -> Path:
    """Thư mục `working/` mà BabelDOC dùng khi bật debug (cố định theo tên file vào)."""
    return Path.home() / ".cache" / "babeldoc" / "working"


class _RedactingFormatter(logging.Formatter):
    """Formatter che key khỏi mọi dòng log (kể cả traceback), vì lỗi của nhà cung cấp có thể chứa một phần key."""

    def format(self, record: logging.LogRecord) -> str:
        return redact(super().format(record))


class _LineHandler(logging.Handler):
    """Chuyển bản ghi log của pdf2zh_next thành một dòng văn bản gửi cho `emit_line`."""

    def __init__(self, emit_line):
        super().__init__(logging.INFO)
        self.emit_line = emit_line
        self.setFormatter(_RedactingFormatter("%(message)s"))  # bản ghi từ tiến trình con đã mang sẵn "LEVEL:tên:" trong message

    def emit(self, record: logging.LogRecord) -> None:
        try:
            self.emit_line(self.format(record))
        except Exception:
            self.handleError(record)


def build_pdf2zh_settings(args: list[str]):
    """Dựng `SettingsModel` của pdf2zh_next từ đúng danh sách tham số mà executable `pdf2zh_next` nhận.

    Dùng `ConfigManager().initialize_config()` (đường mà CLI của pdf2zh_next tự đi) thay vì dựng SettingsModel
    bằng tay: giá trị mặc định, kiểm tra hợp lệ và tên cờ đều giống hệt khi chạy executable, nên chỉ phụ thuộc
    vào giao diện dòng lệnh đã công bố chứ không phụ thuộc cấu trúc nội bộ của các nhóm cài đặt.
    """
    from pdf2zh_next.config import ConfigManager

    saved = sys.argv
    sys.argv = ["pdf2zh_next", *args]
    try:
        return ConfigManager().initialize_config()
    finally:
        sys.argv = saved


async def run_pdf2zh(settings, source: Path, progress: Progress, log, base: float = 0.0, span: float = 100.0) -> dict:
    """Chạy `do_translate_async_stream`, chuyển `progress_update` thành sự kiện tiến độ. Trả về sự kiện `finish`.

    `base` và `span` đặt đoạn [base, base + span] của thanh tiến độ giai đoạn translate cho lượt này (tài liệu trộn trang ảnh và trang chữ)."""
    from pdf2zh_next.high_level import do_translate_async_stream

    label = None
    high = 0.0
    last: tuple | None = None
    async for event in do_translate_async_stream(settings, source):
        kind = event.get("type")
        if kind == "progress_update":
            # overall_progress của BabelDOC có lúc lùi khi sang bước mới (94.9 rồi 90.2): chỉ báo giá trị không giảm
            high = max(high, float(event.get("overall_progress") or 0.0))
            percent = base + span * high / 100.0
            stage_name = str(event.get("stage") or "")
            current, total = event.get("stage_current"), event.get("stage_total")
            if (stage_name, percent, current, total) != last:
                last = (stage_name, percent, current, total)
                progress.progress("translate", percent, current, total, stage_name)
            if stage_name != label:  # chế độ thường: một dòng mỗi khi sang bước mới, thay cho thanh rich của pdf2zh_next
                label = stage_name
                log(f"   [{percent:3.0f}%] {stage_name}")
        elif kind == "finish":
            return event
        elif kind == "error":
            raise RuntimeError(f"pdf2zh_next báo lỗi: {event.get('error', 'không rõ')}")
    if cancel_requested.is_set():  # luồng sự kiện của pdf2zh_next nuốt KeyboardInterrupt và kết thúc êm
        raise KeyboardInterrupt
    raise RuntimeError("pdf2zh_next kết thúc mà không trả kết quả")


def previous_ok(result_path: Path) -> bool:
    """result.json hiện có là của một lần dịch thành công (`book.result_ok`) và file kết quả còn đó."""
    try:
        old = json.loads(result_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    outputs = old.get("outputs") if isinstance(old, dict) else None
    return _book.result_ok(old) and isinstance(outputs, list) and any(isinstance(p, str) and Path(p).is_file() for p in outputs)


def prune_review_log(out_dir: Path, run_ids: list[str]) -> None:
    """Chỉ giữ các dòng của `review.jsonl` thuộc `run_ids` (dòng hỏng cũng bỏ). Gọi sau khi lần dịch thường đã ghi result.json tốt:
    trước đó bản dịch cũ vẫn là bản hiện hành nên nhật ký soát của nó phải còn nguyên."""
    path = out_dir / REVIEW_FILE
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return
    keep = set(run_ids)
    kept = []
    for line in text.splitlines():
        try:
            rec = json.loads(line)
        except ValueError:
            continue
        if isinstance(rec, dict) and rec.get("run_id") in keep:
            kept.append(line + "\n")
    atomic_write_text(path, "".join(kept))


def translate(pdf: Path, settings: Settings, opts: TranslateOptions, progress: Progress | None = None) -> dict:
    """Dịch một PDF (hoặc dựng lại nếu `opts.rebuild`, dịch thêm nếu `opts.append`). Luôn ghi `result.json` (kể cả khi lỗi hoặc bị hủy, với
    `status` tương ứng) rồi mới ném lỗi. Mỗi lần gọi ghi đúng một dòng vào `runs.jsonl` (xem runs.py), trước sự kiện `done`."""
    progress = progress or Progress()
    kind = "append" if opts.append else "rebuild" if opts.rebuild else "translate"
    home = opts.out_dir.resolve() if opts.out_dir else None if opts.append else (pdf.resolve().parent / f"{pdf.stem}-vi").resolve()
    opts = dataclasses.replace(opts, source_lang=_resolve_source_lang(pdf.resolve(), home, opts, progress))
    run = Run(kind=kind, home=home, model=settings.model, review_model=settings.review_model if opts.review else None, fresh=opts.ignore_cache)
    opts = dataclasses.replace(opts, run=run)
    progress.set_cost_source(run.cost)
    status = "error"
    try:
        if opts.append:
            result = _book.run_append(pdf, settings, opts, progress)
        elif opts.rebuild:
            result = _rebuild(pdf, settings, opts, progress)
        else:
            assert home is not None
            _book.check_not_overwriting(home, _book.page_count(pdf), opts.pages)  # dịch thường không được ghi đè cuốn sách đã dịch nhiều phần
            result = _run(pdf, settings, opts, progress)
        status = "ok"
    except KeyboardInterrupt:
        status = "cancelled"
        raise
    finally:
        try:
            run.write(status)
            if status == "ok" and run.resume is not None:
                run.resume.discard()  # lần chạy xong: phần dở dang không còn cần
        except OSError as e:  # sổ không ghi được không làm hỏng bản dịch đã xong
            progress.log(f"   cảnh báo: không ghi được sổ lần chạy hoặc dọn phần dở dang: {e}")
    progress.done(result)
    return result


def _resolve_source_lang(pdf: Path, home: Path | None, opts: TranslateOptions, progress: Progress) -> str:
    """Ngôn ngữ nguồn của lần chạy: `en` hoặc `ja`. Dựng lại và dịch thêm dùng ngôn ngữ của bản dịch đã có (không dò lại: trang mới toàn chữ
    Latin của một cuốn sách Nhật không được đổi nó thành `en`); chỉ báo lỗi khi cờ truyền rõ khác bản cũ."""
    if opts.rebuild or opts.append:
        old = _book.read_result(home) if home is not None else None
        old_lang = ((old or {}).get("source_lang") or _lang.DEFAULT) if old else None
        if opts.source_lang == "auto" or old_lang is None:
            return old_lang or (_lang.DEFAULT if opts.source_lang == "auto" else opts.source_lang)
        if opts.source_lang != old_lang:
            raise RuntimeError(f"bản dịch trong {home} có nguồn {_lang.NAMES[old_lang]}, không dịch thêm hay dựng lại bằng --source-lang {opts.source_lang} được")
        return old_lang
    lang, how = _lang.resolve(opts.source_lang, pdf, opts.pages, opts.ocr, progress.log)
    progress.log(f"== Ngôn ngữ nguồn: {_lang.NAMES[lang]} ({how})")
    return lang


def _run(pdf: Path, settings: Settings, opts: TranslateOptions, progress: Progress) -> dict:
    """Một lần chạy đầy đủ vào `opts.out_dir`; không phát sự kiện `done` (người gọi phát)."""
    from .bundled_assets import link_babeldoc_assets

    link_babeldoc_assets()  # lõi đóng gói trong app: font và model BabelDOC có sẵn, không tải
    log = progress.log
    start = time.monotonic()
    pdf = pdf.resolve()
    name = pdf.stem
    out_dir = (opts.out_dir or pdf.parent / f"{name}-vi").resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    run_log = out_dir / "run.log"
    if opts.run is None:
        opts = dataclasses.replace(opts, run=Run(kind="translate", home=out_dir, model=settings.model, review_model=settings.review_model if opts.review else None))
    run = opts.run
    run.started = True
    result: dict = {
        "version": __version__, "status": "error", "input": str(pdf), "out_dir": str(out_dir), "pages": opts.pages,
        "model": settings.model, "review_model": settings.review_model if opts.review else None,
        "qps": settings.qps, "workers": settings.workers,
        "source_lang": opts.source_lang,
        "run_id": run.run_id, "run_ids": [run.run_id],  # dịch thêm và dựng lại nối run_ids của bản cũ lúc commit (book._commit, _rebuild)
    }
    run.result = result

    def write_result() -> None:
        result["elapsed_s"] = round(time.monotonic() - start)
        result["finished_at"] = datetime.now().astimezone().isoformat(timespec="seconds")
        target = out_dir / "result.json"
        if result["status"] != "ok" and previous_ok(target):
            target = out_dir / "last-run.json"  # lần dịch lại hỏng hoặc bị hủy không được che mất bản dịch tốt đã có
        target.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    file_handler = logging.FileHandler(run_log, mode="a", encoding="utf-8")
    file_handler.setFormatter(_RedactingFormatter("%(asctime)s %(message)s"))
    root = logging.getLogger()
    saved_level = root.level
    root.setLevel(logging.INFO)
    root.addHandler(file_handler)
    for noisy in NOISY_LOGGERS:
        logging.getLogger(noisy).setLevel(logging.WARNING)
    (out_dir / MEMORY_TMP).unlink(missing_ok=True)
    try:
        _translate(pdf, name, out_dir, run_log, settings, opts, progress, result, start)
        result["status"] = "ok"
    except KeyboardInterrupt:
        result["status"] = "cancelled"
        raise
    except BaseException as e:
        result["error"] = redact(str(e))
        raise
    finally:
        (out_dir / MEMORY_TMP).unlink(missing_ok=True)  # bản chép làm việc của bộ nhớ; phần dở dang để chạy lại nằm ở run.resume
        if "usage" not in result and run.llms:  # lần chạy lỗi hay bị hủy vẫn ghi số tiền đã tốn
            result["usage"], result["cost_usd"] = usage_of(run.llms)
        if run.resume is not None:
            try:
                run.resume.save(force=True)
            except OSError as e:
                log(f"   cảnh báo: không ghi được phần dở dang {run.resume.path}: {e}")
        root.removeHandler(file_handler)
        root.setLevel(saved_level)
        file_handler.close()
        write_result()
        if run.kind == "translate" and result["status"] == "ok":
            # dịch thường xong là bản dịch mới: bỏ nhật ký soát của bản cũ. Lần hỏng hay bị hủy không đụng tới, vì bản cũ vẫn là bản hiện hành
            try:
                prune_review_log(out_dir, result["run_ids"])
            except OSError as e:  # app đã lọc theo run_ids, dọn không được chỉ để file lớn hơn
                log(f"   cảnh báo: không dọn được nhật ký soát cũ {out_dir / REVIEW_FILE}: {e}")
    return result


MEMORY_FILE = "translations.json"
MEMORY_TMP = ".translations.new.json"
REVIEW_FILE = "review.jsonl"
REBUILD_KEEP = {edits.OVERRIDES_FILE, edits.USER_GLOSSARY_FILE, "notes.json", "chat.json"}  # file của app: dựng lại không đụng tới
REBUILD_SEED = ["translations.json", edits.OVERRIDES_FILE, edits.USER_GLOSSARY_FILE, edits.APPLIED_FILE]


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
    glossary = out_dir / f"{name}.glossary.csv"
    if not glossary.is_file() and isinstance(old.get("glossary"), str) and Path(old["glossary"]).is_file():
        glossary = Path(old["glossary"])  # bản dịch làm với --glossary riêng: dùng đúng bảng đã dùng
    if not glossary.is_file():
        raise RuntimeError(f"thiếu bảng thuật ngữ {glossary}: hãy dịch lại từ đầu thay vì dựng lại")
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
    if not affected:
        assert opts.run is not None
        return _rebuild_nothing(pdf, out_dir, old, progress, memory, opts.run)
    if affected != translated:
        return _book.rebuild_pages(pdf, settings, opts, progress, out_dir, old, sorted(affected), glossary, time.monotonic())
    work = out_dir.parent / f".{out_dir.name}.rebuild-{uuid.uuid4().hex[:8]}"
    work.mkdir(parents=True)
    try:
        for fname in REBUILD_SEED:
            if (out_dir / fname).is_file():
                shutil.copyfile(out_dir / fname, work / fname)
        shutil.copyfile(glossary, work / glossary.name)
        if glossary.with_suffix(".report.json").is_file():
            shutil.copyfile(glossary.with_suffix(".report.json"), work / glossary.with_suffix(".report.json").name)
        rebuild_opts = dataclasses.replace(opts, out_dir=work, glossary=work / glossary.name, ignore_cache=True, rebuild=False, replay_memory=True, pages=opts.pages or old.get("pages"))
        progress.log(f"== Dựng lại từ bộ nhớ dịch ({len(memory)} mục) trong thư mục tạm {work}")
        try:
            result = _run(pdf, settings, rebuild_opts, progress)
            errors = result["proxy_stats"]["errors"]
            if errors:  # BabelDOC nuốt lỗi của từng request và để nguyên chữ Anh: dựng lại không được thay bản tốt bằng bản thiếu đoạn
                result["status"] = "error"
                result["error"] = f"{errors} request tới nhà cung cấp bị lỗi trong lúc dựng lại; giữ nguyên bản dịch cũ"
                (work / "result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
                raise RuntimeError(result["error"])
        except BaseException:
            failed = work / "result.json"
            if failed.is_file():
                shutil.copyfile(failed, out_dir / "last-run.json")  # lần dựng lại hỏng hoặc bị hủy không được che mất bản dịch đang có
            raise
        with cancel_deferred():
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
            atomic_write_text(old_path, json.dumps(result, ensure_ascii=False, indent=2))
    finally:
        shutil.rmtree(work, ignore_errors=True)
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


def _glossary_step(pdf: Path, source: Path, name: str, out_dir: Path, settings: Settings, opts: TranslateOptions, progress: Progress, result: dict, timing: dict, llm: LLM, total_pages: int, resume: ResumeStore | None = None) -> Path:
    """Lượt 0: dùng bảng thuật ngữ có sẵn, dùng lại bản cũ, hoặc rút và soát từ `source` (PDF có lớp chữ). Trả về đường dẫn CSV."""
    log = progress.log
    glossary = opts.glossary
    if glossary is None:
        glossary = out_dir / f"{name}.glossary.csv"
        glossary_start = time.monotonic()
        core_csv = opts.core or core_table(opts.source_lang)
        expected = fingerprint(pdf, opts.pages, core_csv, settings.glossary_model, opts.review, source_lang=opts.source_lang)
        result["glossary_report"] = str(glossary.with_suffix(".report.json"))
        if not opts.ignore_cache and not opts.appending and reusable_glossary(glossary, expected):
            log(f"== Lượt 0: dùng lại bảng thuật ngữ {glossary} (cùng PDF, trang, bảng ngành, model và phiên bản)")
            result["glossary_reused"] = True
        else:
            progress.stage("glossary", "Rút và soát bảng thuật ngữ")
            log(f"== Lượt 0: rút và soát bảng thuật ngữ (model: {settings.glossary_model}) -> {glossary}")
            page_indexes = parse_pages(opts.pages, total_pages)
            report = extract_glossary(source, glossary, llm, core_csv=core_csv, workers=settings.workers, review=opts.review, log=log, progress=progress.callback("glossary"), pages=page_indexes, pages_spec=opts.pages, identity=pdf, resume=resume, source_lang=opts.source_lang)
            result["glossary_usage"] = report["usage"]
            if opts.appending:  # bảng của cuốn: hàng đã có giữ nguyên bản dịch, hàng mới được thêm
                merge_book_glossary(opts.book_glossary, glossary, glossary)
        timing["glossary_s"] = round(time.monotonic() - glossary_start, 1)
    result["glossary"] = str(glossary)
    return glossary


def _babeldoc_run(source: Path, out_dir: Path, settings: Settings, opts: TranslateOptions, glossary: Path, state: ProxyState, progress: Progress, flags: list[str], pages: str | None, dual: bool, mono: bool, base: float = 0.0, span: float = 100.0) -> None:
    """Dịch `source` bằng pdf2zh_next qua proxy soát; kết quả nằm trong `out_dir` theo tên `<source>.vi.mono.pdf` và `.dual.pdf`."""
    log = progress.log
    with Proxy(state, port=opts.port) as proxy:
        if proxy.port != opts.port:
            log(f"   cổng {opts.port} bận, proxy dùng cổng {proxy.port} (cache dịch của BabelDOC sẽ không trúng)")
        progress.stage("translate", "Dịch và dựng lại PDF")
        log(f"== Dịch bằng pdf2zh_next qua proxy {proxy.base_url} (soát: {'bật' if opts.review else 'tắt'}, model: {settings.model})")
        args = [
            "--openaicompatible", "--term-openaicompatible", "--lang-in", opts.source_lang, "--lang-out", "vi",
            "--output", str(out_dir), "--qps", str(int(settings.qps)),
            "--openai-compatible-base-url", proxy.base_url, "--openai-compatible-api-key", state.token or "proxy", "--openai-compatible-model", settings.model,
            "--openai-compatible-timeout", str(opts.timeout),
            "--term-openai-compatible-base-url", proxy.base_url, "--term-openai-compatible-api-key", state.token or "proxy", "--term-openai-compatible-model", settings.model,
            "--no-auto-extract-glossary", "--glossaries", str(glossary),
            "--custom-system-prompt", _lang.system_prompt(opts.source_lang),
            *flags,
        ]
        if opts.source_lang == "ja":
            args += ["--min-text-length", "1"]  # mặc định 5 ký tự bỏ qua tiêu đề ngắn của tiếng Nhật (概要, はじめに); spike: bản dịch tiêu đề 2 chữ vẫn ổn
        if pages:
            args += ["--pages", pages]
        if not dual:
            args.append("--no-dual")
        if not mono:
            args.append("--no-mono")
        if opts.ignore_cache or opts.bypass_cache:
            args.append("--ignore-cache")
        args += [*opts.extra_args, str(source)]
        pdf2zh_settings = build_pdf2zh_settings(args)
        handler = _LineHandler(log)  # log của pdf2zh_next ra cùng nơi với log của pipeline (stdout hoặc stderr)
        logging.getLogger().addHandler(handler)
        try:
            asyncio.run(run_pdf2zh(pdf2zh_settings, source, progress, log, base, span))
        finally:
            logging.getLogger().removeHandler(handler)


def _map_pass(source: Path, name: str, out_dir: Path, settings: Settings, opts: TranslateOptions, glossary: Path, state: ProxyState, flags: list[str], pages: str | None, started_at: float, result: dict, log) -> list[dict]:
    """Lượt phụ lấy bản đồ đoạn: chạy lại BabelDOC với debug để có IL. Mọi câu trả lời đến từ bộ nhớ dịch của proxy (không tốn LLM).

    Debug làm PDF kết quả bị vẽ thêm khung và chữ gỡ lỗi, nên lượt này chạy trên bản chép của PDF với tên riêng và thư mục
    kết quả tạm: không đụng tới kết quả chính, và thư mục làm việc của BabelDOC (đặt theo tên file) không lẫn lần chạy khác."""
    work = out_dir / ".map-work"
    stem = f"{name}.map-{uuid.uuid4().hex[:8]}"
    babel_dir = babeldoc_cache_dir() / stem
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    copy = work / f"{stem}.pdf"
    shutil.copyfile(source, copy)
    llm_before = state.stats["llm_items"]
    state.replay = True
    try:
        _babeldoc_run(copy, work, settings, dataclasses.replace(opts, extra_args=[*opts.extra_args, "--debug"]), glossary, state, _QuietProgress(), flags, pages, dual=False, mono=True)
        records = parmap.read_il_paragraphs(babel_dir, started_at)
        for src, out in parmap.tracking_pairs(babel_dir, started_at):  # bản dịch lấy từ cache của BabelDOC chưa qua proxy: bổ sung cho bộ nhớ đầy đủ
            if state.memory.get(source_key(src)) is None:
                state.remember(src, out)
        state.memory.save()
    finally:
        state.replay = False
        shutil.rmtree(work, ignore_errors=True)
        shutil.rmtree(babel_dir, ignore_errors=True)
    result["paragraph_map_llm_items"] = state.stats["llm_items"] - llm_before
    return records


def _toc_step(pdf: Path, outputs: list[Path], page_indexes: list[int] | None, state: ProxyState, glossary: Path, progress: Progress, timing: dict, result: dict, map_rows: dict, ocr: Path | None = None,
              workers: int = 1) -> None:
    """Dựng lại trang mục lục theo cột của trang gốc trong `outputs` (PDF mono hoặc song ngữ của BabelDOC); lỗi không làm mất bản dịch đã có."""
    log = progress.log
    toc_start = time.monotonic()
    if outputs:
        try:  # không phát sự kiện stage riêng: hợp đồng giai đoạn của app là ocr, glossary, translate
            from .tocpage import retouch_contents

            result["toc"] = retouch_contents(pdf, outputs, page_indexes, state, glossary, _lang.system_prompt(state.source_lang), log, ocr, workers)
            map_rows["toc"] = result["toc"].pop("rows", [])  # hàng cho bản đồ đoạn, không ghi vào result.json
            if result["toc"]["pages"]:
                log(f"== Mục lục: đã dựng lại trang {', '.join(map(str, result['toc']['pages']))}")
        except Exception as e:  # noqa: BLE001 - lỗi ở bước này không được làm mất bản dịch BabelDOC đã có
            result["toc"] = {"error": str(e)}
            log(f"   bỏ qua bước dựng lại mục lục: {e}")
    timing["toc_s"] = round(time.monotonic() - toc_start, 1)


def _figure_step(pdf: Path, outputs: list[Path], page_indexes: list[int] | None, state: ProxyState, glossary: Path, settings: Settings, opts: TranslateOptions,
                 progress: Progress, timing: dict, result: dict, map_rows: dict, total_pages: int, out_dir: Path) -> None:
    """Dịch chữ trong hình dạng ảnh của trang có chữ rồi vẽ lại lên `outputs` (PDF mono hoặc song ngữ); lỗi không làm mất bản dịch đã có."""
    log = progress.log
    start = time.monotonic()
    try:  # không phát sự kiện stage riêng: hợp đồng giai đoạn của app là ocr, glossary, translate
        from .imagepage import ocr_available
        from .imagepage.figures import find_figures, translate_figures
        from .imagepage.translate import PageTranslator

        if not outputs or not ocr_available():
            return
        figures = find_figures(pdf, page_indexes)
        if not figures:
            result["figures"] = {"found": 0, "drawn": []}
            return
        log(f"== Chữ trong hình: {len(figures)} hình dạng ảnh, đọc bằng OCR rồi dịch")
        for llm in (state.llm, state.review_llm):  # gọi LLM trực tiếp, không qua pdf2zh_next vốn tự giới hạn --qps
            llm.min_interval = 1.0 / settings.qps if settings.qps > 0 else 0.0
        translator = PageTranslator(state, glossary, cache_path=out_dir / "imagepage-cache.json", ignore_cache=opts.ignore_cache or opts.bypass_cache, log=log, source_lang=state.source_lang)
        report = translate_figures(pdf, outputs, figures, translator, total_pages, _lang.vision_languages(state.source_lang), log)
        map_rows["figure"] = report.pop("blocks", []) if len(report["skipped_outputs"]) < len(outputs) else []
        result["figures"] = report
        if report["drawn"]:
            log(f"   đã vẽ lại nhãn dịch trong {len(report['drawn'])} hình (trang {', '.join(sorted({str(d['page']) for d in report['drawn']}, key=int))})")
    except KeyboardInterrupt:
        raise
    except Exception as e:  # noqa: BLE001 - lỗi ở bước này không được làm mất bản dịch BabelDOC đã có
        result["figures"] = {"error": str(e)}
        log(f"   bỏ qua bước chữ trong hình: {e}")
    finally:
        timing["figures_s"] = round(time.monotonic() - start, 1)


def _overlay_step(pdf: Path, name: str, out_dir: Path, settings: Settings, opts: TranslateOptions, progress: Progress, result: dict, timing: dict, glossary: Path, state: ProxyState,
                  image_pages: list[int], lines: dict, text_pages: list[int], total_pages: int, map_rows: dict) -> None:
    """Dịch và vẽ lại các trang ảnh; trang có chữ (nếu có) đi BabelDOC trước rồi các trang ảnh được vẽ lên kết quả đó."""
    from .imagepage import pages_spec, translate_and_render
    from .imagepage.render import OverlayWriter
    from .imagepage.translate import PageTranslator

    log = progress.log
    mono_path, dual_path = out_dir / f"{name}.vi.mono.pdf", out_dir / f"{name}.vi.dual.pdf"
    share = len(text_pages) / (len(text_pages) + len(image_pages))  # phần thanh tiến độ dành cho trang có chữ
    base_pdf: Path | None = None
    if text_pages:
        log(f"== {len(text_pages)} trang có chữ đi đường BabelDOC (trang {pages_spec(text_pages)}), {len(image_pages)} trang ảnh vẽ lại sau")
        # BabelDOC làm nền (cả mono, bỏ bản song ngữ của nó: bản song ngữ dựng lại từ PDF gốc và kết quả cuối)
        _babeldoc_run(pdf, out_dir, settings, opts, glossary, state, progress, [], pages_spec(text_pages), dual=False, mono=True, base=0.0, span=100.0 * share)
        base_pdf = out_dir / f"{name}.babeldoc-base.pdf"
        shutil.move(str(mono_path), str(base_pdf))
        try:
            if opts.toc:
                _toc_step(pdf, [base_pdf], text_pages, state, glossary, progress, timing, result, map_rows, workers=settings.workers)
            if opts.figure_labels:
                _figure_step(pdf, [base_pdf], text_pages, state, glossary, settings, opts, progress, timing, result, map_rows, total_pages, out_dir)
        except BaseException:  # hủy giữa chừng: giữ kết quả BabelDOC đã tốn tiền, đặt về tên mono
            base_pdf.replace(mono_path)
            raise
    if not text_pages:  # có trang chữ thì giai đoạn translate đã được báo ở bước BabelDOC
        progress.stage("translate", "Dịch và vẽ lại trang ảnh")
    log(f"== Dịch {len(image_pages)} trang ảnh rồi vẽ lại (soát: {'bật' if opts.review else 'tắt'}, model: {settings.model})")
    # đường này gọi LLM trực tiếp (không qua pdf2zh_next vốn tự giới hạn --qps): giới hạn tốc độ ở đây, và giữ vài trang cùng lúc để bộ nhớ không phình
    for llm in (state.llm, state.review_llm):
        llm.min_interval = 1.0 / settings.qps if settings.qps > 0 else 0.0
    parallel = max(1, min(int(settings.qps), 4))
    translator = PageTranslator(state, glossary, cache_path=out_dir / "imagepage-cache.json", ignore_cache=opts.ignore_cache or opts.bypass_cache, parallel=parallel, log=log, source_lang=opts.source_lang)
    writer = OverlayWriter(pdf, base_pdf)
    ok = False
    try:
        report = translate_and_render(pdf, image_pages, lines, translator, writer, total_pages, parallel=parallel, out_dir=out_dir,
                                      progress=lambda done, total: progress.progress("translate", 100.0 * share + (100.0 - 100.0 * share) * done / total, done, total))
        writer.save(mono_path if opts.mono else None, dual_path if opts.dual else None)
        ok = True
    finally:
        writer.close()
        if base_pdf is not None:
            if ok:
                base_pdf.unlink(missing_ok=True)
            else:  # lỗi hoặc hủy giữa chừng: giữ kết quả BabelDOC đã tốn tiền, đặt về tên mono
                base_pdf.replace(mono_path)
    timing["render_s"] = report["render_s"]
    map_rows["image"] = report.pop("blocks", [])
    result["layout_warnings"] = report["warnings"]
    if report["untranslated"]:
        result["image_untranslated"] = report["untranslated"]
    result["image_unchanged"] = report["unchanged"]
    for w in report["warnings"]:
        log(f"   cảnh báo bố cục: trang {w['page']}, {w['type']}: {w['text']!r}")
    if report["unchanged"]:
        log(f"   {len(report['unchanged'])} khối còn nguyên văn nguồn (tên riêng hoặc ký hiệu), xem image_unchanged trong result.json")


def _paragraph_map_step(pdf: Path, name: str, out_dir: Path, settings: Settings, opts: TranslateOptions, glossary: Path, state: ProxyState, source: Path, flags: list[str], image_pages: list[int],
                        text_pages: list[int] | None, started_at: float, progress: Progress, result: dict, timing: dict, map_rows: dict, deskew: dict[int, float]) -> list[dict]:
    """Ghi `paragraphs.json` và trả về các đoạn của nó. Lỗi ở bước này chỉ là cảnh báo (trả về danh sách rỗng): bản dịch đã xong không được hỏng vì bản đồ."""
    log = progress.log
    map_start = time.monotonic()
    pages = opts.pages
    if image_pages and text_pages:
        from .imagepage import pages_spec

        pages = pages_spec(text_pages)
    try:
        records: list[dict] = []
        if not image_pages or text_pages:  # toàn trang ảnh thì không có IL của BabelDOC
            log("== Bản đồ đoạn: chạy lượt phụ lấy IL của BabelDOC (không gọi LLM)")
            progress.progress("translate", 100.0, message="Dựng bản đồ đoạn")
            records = _map_pass(source, name, out_dir, settings, opts, glossary, state, flags, pages, started_at, result, log)
        toc = parmap.records_from_rows("toc", parmap.fix_rotation(map_rows.get("toc", []), "toc", pdf))
        records = parmap.merge_records(records, toc, {r["page"] for r in toc})  # trang mục lục đã được vẽ lại: hàng thay cho đoạn của BabelDOC
        records += parmap.records_from_rows("image", parmap.fix_rotation(map_rows.get("image", []), "image", pdf))
        records += parmap.records_from_rows("image", map_rows.get("figure", []), after=records)  # nhãn trong hình của trang có chữ: trang không xoay (find_figures bỏ trang xoay)
        records = parmap.unrotate_src_boxes(records, deskew, source)  # trang scan được xoay thẳng: ô bên trái phải nằm trên PDF gốc nghiêng mà app hiển thị
        for row in [*map_rows.get("toc", []), *map_rows.get("image", []), *map_rows.get("figure", [])]:  # bản dịch lấy từ cache của trang ảnh chưa qua proxy: bổ sung cho bộ nhớ đầy đủ
            if state.memory.get(source_key(row["src_raw"])) is None and row["source_key"] == source_key(row["src_raw"]):
                state.remember(row["src_raw"], row["dst_raw"])
        state.memory.save()
        path = parmap.write_map(out_dir, pdf.name, records, started_at)
        result["paragraph_map"] = str(path)
        result["paragraph_count"] = len(records)
        log(f"   {len(records)} đoạn -> {path}")
    except Exception as e:  # noqa: BLE001 - lỗi bản đồ không làm hỏng bản dịch
        (out_dir / parmap.FILE_NAME).unlink(missing_ok=True)  # bản đồ của lần chạy trước không còn khớp với PDF vừa tạo
        result["paragraph_map_error"] = str(e)
        log(f"   cảnh báo: không dựng được bản đồ đoạn: {e}")
        records = []
    timing["map_s"] = round(time.monotonic() - map_start, 1)
    return records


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


def _resume_fingerprint(pdf: Path, out_dir: Path, settings: Settings, opts: TranslateOptions, total_pages: int) -> dict:
    """Mọi thứ làm đổi bản dịch của một đoạn hay một khối thuật ngữ: chỉ phần dở dang cùng dấu vân tay mới được dùng lại."""
    selected = parse_pages(opts.pages, total_pages)
    return {
        "pdf_sha256": sha256_of(pdf), "pages": None if selected is None else to_spec(selected),
        "core_sha256": sha256_of(opts.core or core_table(opts.source_lang)), "glossary_sha256": sha256_of(opts.glossary),
        "book_glossary_sha256": sha256_of(opts.book_glossary), "user_glossary_sha256": sha256_of(out_dir / edits.USER_GLOSSARY_FILE),
        "model": settings.model, "review_model": settings.review_model if opts.review else None, "glossary_model": settings.glossary_model,
        "review": opts.review, "version": __version__,
        **({"source_lang": opts.source_lang} if opts.source_lang != _lang.DEFAULT else {}),  # không có khóa = tiếng Anh: phần dở dang cũ vẫn dùng được
    }


def _translate(pdf: Path, name: str, out_dir: Path, run_log: Path, settings: Settings, opts: TranslateOptions, progress: Progress, result: dict, start: float) -> None:
    log = progress.log
    run_started = time.time()  # file IL của lượt lấy bản đồ phải mới hơn mốc này
    llm = LLM(settings.glossary_model, qps=settings.qps, api_base=settings.api_base)  # lượt 0 tự giới hạn tốc độ
    # pdf2zh_next đã giới hạn --qps ở phía nó, proxy không giới hạn thêm (mỗi request cần 2 lần gọi: nháp và soát)
    draft_llm = LLM(settings.model, qps=0, api_base=settings.api_base)
    review_llm = LLM(settings.review_model, qps=0, api_base=settings.api_base)
    run = opts.run
    assert run is not None  # _run luôn gán
    run.llms = {"glossary": llm, "draft": draft_llm, "review": review_llm}
    progress.set_cost_source(run.cost)  # mọi sự kiện từ đây mang tiền đã tốn của ba LLM này
    pdf2zh_flags: list[str] = []
    counts = chars_per_page(pdf)
    total_pages = len(counts)
    result["total_pages"] = total_pages
    result["image_mode"] = opts.image_mode
    timing: dict[str, float] = {}
    result["timing"] = timing
    map_rows: dict[str, list[dict]] = {}  # hàng của trang mục lục và trang ảnh cho bản đồ đoạn
    deskew: dict[int, float] = {}  # góc xoay thẳng từng trang scan (số trang từ 1) do OCR ghi, cho bản đồ đoạn

    # trang chỉ có ảnh đi đường vẽ lại; chỉ tài liệu có trang ít chữ mới phải xét (tài liệu toàn trang có chữ đi thẳng đường cũ)
    image_pages: list[int] = []
    selected = parse_pages(opts.pages, total_pages)
    run_pages = list(range(total_pages)) if selected is None else selected
    run.pages, run.page_count, run.chars = to_spec(run_pages), len(run_pages), sum(counts[i] for i in run_pages)
    resume = ResumeStore(run.home or out_dir, _resume_fingerprint(pdf, out_dir, settings, opts, total_pages))
    reused = resume.open(fresh=run.fresh)
    run.resume = resume
    if reused:
        log(f"== Dùng lại {reused} đoạn đã dịch của lần chạy trước bị lỗi hoặc hủy ({resume.path.name})")
    if opts.image_mode != "babeldoc" and opts.ocr != "force" and any(c < MIN_CHARS_PER_PAGE for c in counts):
        from .imagepage import detect_pages

        image_pages = detect_pages(pdf, list(range(total_pages)) if selected is None else selected, counts, opts.image_mode)
    elif opts.image_mode == "overlay":
        raise RuntimeError("--image-mode overlay: PDF này không có trang chỉ có ảnh (hoặc đang dùng --ocr force)")
    if opts.image_mode == "overlay" and not image_pages:
        raise RuntimeError("--image-mode overlay: các trang được chọn đều có lớp chữ, không có trang chỉ có ảnh để vẽ lại")

    source = pdf
    lines: dict = {}
    text_pages: list[int] = []
    force_ocr = False
    if image_pages:
        from .imagepage import backend_name, read_lines
        from .imagepage.vision import write_text_layer_pdf

        text_pages = [p for p in (range(total_pages) if selected is None else selected) if p not in set(image_pages)]
        result["image_pages"] = [p + 1 for p in image_pages]
        vision_start = time.monotonic()
        progress.stage("ocr", f"Đọc chữ trong ảnh bằng {backend_name()}")
        log(f"== {len(image_pages)} trang chỉ có ảnh: đọc chữ bằng {backend_name()}")
        lines, dense = read_lines(pdf, image_pages, progress.callback("ocr"), _lang.vision_languages(opts.source_lang))
        timing["vision_s"] = round(time.monotonic() - vision_start, 1)
        if opts.image_mode == "auto" and len(dense) * 2 >= len(image_pages):
            # scan sách hoặc bài báo (chữ nhỏ dày đặc, công thức): đường BabelDOC bố cục tốt hơn đường vẽ lại, xem plans/reports/eval-261120-trang-anh-ve-lai-chu.md
            log(f"== {len(dense)}/{len(image_pages)} trang ảnh là trang tài liệu dày chữ: dùng đường OCR + BabelDOC (ép vẽ lại bằng --image-mode overlay)")
            image_pages, lines = [], {}
            force_ocr = True  # trang ảnh không có lớp chữ: BabelDOC cần OCR dù tài liệu chưa đủ 80% trang ảnh để được coi là scan
            result.pop("image_pages", None)
        if image_pages and opts.glossary is None:  # lượt 0 đọc chữ từ PDF: dựng bản có lớp chữ ẩn của engine đọc ảnh trên các trang ảnh
            source = out_dir / f"{name}.vision.pdf"
            write_text_layer_pdf(pdf, lines, source, opts.source_lang)
            result["vision_layer"] = str(source)
    if not image_pages and (opts.ocr == "force" or force_ocr or (opts.ocr == "auto" and is_scanned(pdf))):
        source = out_dir / f"{name}.ocr.pdf"
        ocr_start = time.monotonic()
        progress.stage("ocr", "OCR PDF scan (RapidOCR)")
        log(f"== PDF scan: OCR RapidOCR ({_lang.ocr_code(opts.source_lang)}) -> {source}")
        moved = ocr_pdf(pdf, source, lang=_lang.ocr_code(opts.source_lang), deskew=deskew)
        log(f"   lớp chữ đã đưa lên trên ảnh ở {moved} trang")
        # Bật thẳng: cờ tự bật (--auto-enable-ocr-workaround) không nhận ra PDF đã qua OCR của ta ở BabelDOC 0.7, chữ Việt bị vẽ chồng lên chữ gốc còn nguyên.
        # Ta đã quyết định đây là scan ở trên, nên không cần BabelDOC đoán lại.
        pdf2zh_flags += ["--ocr-workaround", "--enhance-compatibility"]
        result["ocr"] = str(source)
        timing["ocr_s"] = round(time.monotonic() - ocr_start, 1)

    glossary = _glossary_step(pdf, source, name, out_dir, settings, opts, progress, result, timing, llm, total_pages, resume)

    # chỗ người dùng sửa (overrides.json, glossary-user.csv) được áp ở mọi lần chạy
    memory_final = out_dir / MEMORY_FILE
    memory = TranslationMemory(memory_final, source_lang=opts.source_lang)
    has_overrides = bool(edits.load_overrides(out_dir)[0])
    # Cache của BabelDOC khóa theo prompt nên không thấy chỗ sửa: có chỗ sửa thì bỏ qua nó và dùng bộ nhớ dịch (cùng model) thay vào chỗ của nó.
    # Đổi model thì bộ nhớ không dùng được (như cache), các đoạn được dịch lại bằng model mới và chỗ sửa vẫn được áp.
    bypass = has_overrides and not opts.ignore_cache and not opts.replay_memory
    if bypass:
        opts = dataclasses.replace(opts, bypass_cache=True)
    use_memory = opts.replay_memory or bypass
    if opts.replay_memory:
        memory.load()
    elif bypass:
        memory.load(expect_model=settings.model)
    if not opts.replay_memory or opts.appending:
        memory.model = settings.model  # dịch thêm: model của file là model của lần dịch thêm mới nhất (`segments` ghi model từng phần)
    memory.path = out_dir / MEMORY_TMP  # ghi dần vào file tạm; chỉ đổi tên thành translations.json khi lần chạy thành công (hủy hay hỏng thì bộ nhớ cũ còn nguyên)
    user_terms = edits.load_user_glossary(out_dir)
    changed = [] if opts.appending else edits.changed_terms(user_terms, edits.load_applied(out_dir))  # dịch thêm không dựng lại trang cũ nên không dùng hết chỗ sửa đang chờ
    if changed and use_memory:
        dropped = memory.drop_matching(changed)
        result["glossary_terms_changed"] = changed
        log(f"== Thuật ngữ đã sửa ({len(changed)}): bỏ {dropped} đoạn khỏi bộ nhớ dịch, các đoạn đó sẽ được dịch lại")
    if user_terms:
        effective = out_dir / f"{name}.glossary.effective.csv"
        edits.merge_glossary(glossary, user_terms, effective)
        result["glossary_effective"] = str(effective)
        glossary = effective
    overrides, rejected = edits.load_overrides(out_dir, memory.sources() if use_memory else None)
    if rejected:
        result["override_rejected"] = rejected
        for r in rejected:
            log(f"   bỏ qua bản sửa của đoạn {r['id']}: {r['reason']}")

    translate_start = time.monotonic()
    ja = opts.source_lang == "ja"
    state = ProxyState(draft_llm, review_llm, review=opts.review, log_path=out_dir / "review.jsonl", memory=memory, overrides=overrides, replay=use_memory, token=secrets.token_hex(16),
                       resume=resume, run_id=run.run_id, source_lang=opts.source_lang, glossary_terms=glossary_terms(glossary) if ja else None,
                       reference_region=reference_region(source) if ja else None)
    try:
        if image_pages:
            _overlay_step(pdf, name, out_dir, settings, opts, progress, result, timing, glossary, state, image_pages, lines, text_pages, total_pages, map_rows)
        else:
            _babeldoc_run(source, out_dir, settings, opts, glossary, state, progress, pdf2zh_flags, opts.pages, opts.dual, opts.mono)
    finally:
        result["proxy_stats"] = dict(state.stats)
        if state.rejected:  # chốt chặn của proxy từ chối bản sửa: ghi kèm lý do, đoạn đó dùng bản dịch của máy
            known = {r["id"] for r in result.get("override_rejected", [])}
            ids = edits.ids_by_key(out_dir)
            result["override_rejected"] = result.get("override_rejected", []) + [{"id": ids.get(k, k), "reason": v} for k, v in state.rejected.items() if ids.get(k, k) not in known]
        timing["translate_s"] = round(time.monotonic() - translate_start, 1)
        state.close()
    if opts.toc and not image_pages:
        # scan: dựng trang từ PDF đã OCR, nơi có ảnh đã xoay thẳng (--deskew) khớp với lớp chữ và với bản dịch của BabelDOC
        _toc_step(source, sorted(out_dir.glob(f"{source.stem}.vi.*.pdf")), selected, state, glossary, progress, timing, result, map_rows, ocr=source if source != pdf else None, workers=settings.workers)  # trước khi bỏ đuôi .ocr khỏi tên kết quả
    if opts.figure_labels and not image_pages and source == pdf:  # PDF scan: trang là ảnh có lớp chữ OCR, không có hình riêng để đọc
        _figure_step(pdf, sorted(out_dir.glob(f"{name}.vi.*.pdf")), selected, state, glossary, settings, opts, progress, timing, result, map_rows, total_pages, out_dir)
    if source != pdf and result.get("ocr"):  # pdf2zh_next đặt tên theo file đã OCR: bỏ đuôi .ocr khỏi tên kết quả
        for p in out_dir.glob(f"{source.stem}.vi.*.pdf"):
            p.replace(out_dir / p.name.replace(f"{source.stem}.", f"{name}.", 1))
    result["outputs"] = sorted(str(p) for p in out_dir.glob(f"{name}.vi.*.pdf"))
    if not result["outputs"]:  # kiểm tra có file ra, vì glob cả thư mục nên không chỉ dựa vào sự kiện finish
        detail = f" ({state.stats['errors']} request tới nhà cung cấp bị lỗi)" if state.stats["errors"] else ""
        raise RuntimeError(f"{'không' if image_pages else 'pdf2zh_next không'} tạo được PDF{detail}; xem {run_log}")
    result["proxy_stats"] = dict(state.stats)
    records = _paragraph_map_step(pdf, name, out_dir, settings, opts, glossary, state, source, pdf2zh_flags, image_pages, text_pages if image_pages else None, run_started, progress, result, timing, map_rows, deskew)
    result.update(document_title(pdf, records))
    # Sau bản đồ đoạn (lượt đó có thể gọi LLM cho đoạn thiếu): tiền của mọi lời gọi của lần chạy. Lượt bị bỏ qua không có lời gọi nên không tính.
    result["usage"], result["cost_usd"] = usage_of(run.llms)
    if result["cost_usd"] is None:
        result["cost_note"] = "có lượt không biết giá (nhà cung cấp không trả tiền và LiteLLM không có bảng giá của model)"
    progress.set_cost_source(lambda cost=result["cost_usd"]: cost)  # chốt: các sự kiện sau (ghép trang của dịch thêm) mang đúng tổng của result
    if not opts.appending:
        edits.save_applied(out_dir, user_terms)
    memory.save(force=True)
    os.replace(memory.path, memory_final)  # lần chạy thành công: bộ nhớ mới thay bộ nhớ cũ
    result["elapsed_s"] = round(time.monotonic() - start)
    result["segments"] = [_book.segment_of(result, canonical(covered(opts.pages, total_pages), total_pages))]
    total_in = sum(u["prompt_tokens"] for u in result["usage"].values())
    total_out = sum(u["completion_tokens"] for u in result["usage"].values())
    cost_text = "" if result["cost_usd"] is None else f" | ≈ {result['cost_usd']:.4f} USD"
    log(f"== Xong sau {result['elapsed_s']} s | proxy: {state.stats} | tokens vào={total_in} ra={total_out}{cost_text}")
    for p in result["outputs"]:
        log(f"   {p}")
