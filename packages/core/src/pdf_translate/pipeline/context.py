"""Tùy chọn của lệnh `translate` và `RunContext`, trạng thái của một lần gọi `_run` mà các bước trong `steps/` đọc và ghi."""

from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from .. import edits
from ..config import Settings
from ..contracts_io import RunResult
from ..events import Progress
from ..memory import TranslationMemory
from ..review import ProxyState
from ..runs import Run

MEMORY_FILE = "translations.json"
MEMORY_TMP = ".translations.new.json"
REVIEW_FILE = "review.jsonl"
REBUILD_KEEP = {edits.OVERRIDES_FILE, edits.USER_GLOSSARY_FILE, "notes.json", "chat.json"}  # file của app: dựng lại không đụng tới
REBUILD_SEED = ["translations.json", edits.OVERRIDES_FILE, edits.USER_GLOSSARY_FILE, edits.APPLIED_FILE]


@dataclass
class TranslateOptions:
    out_dir: Path | None = None
    glossary: Path | None = None  # CSV đã có: bỏ qua lượt 0
    core: Path | None = None  # bảng ngành; mặc định data/ai-vi.csv
    review: bool = True
    ocr: str = "auto"  # auto | force | skip
    # auto | overlay | babeldoc: trang chỉ có ảnh vẽ lại bằng Apple Vision hay RapidOCR (overlay) hay đi đường BabelDOC cũ
    image_mode: Literal["auto", "overlay", "babeldoc"] = "auto"
    source_lang: str = (
        "auto"  # auto | en | ja: `translate()` giải thành en hoặc ja trước mọi bước; dựng lại và dịch thêm lấy ngôn ngữ của bản đã có
    )
    pages: str | None = None
    dual: bool = True
    mono: bool = True
    toc: bool = True  # dựng lại trang mục lục theo cột của trang gốc (chỉ PDF có lớp chữ)
    figure_labels: bool = True  # OCR chữ trong hình dạng ảnh của trang có chữ rồi vẽ lại nhãn dịch lên hình (cần engine OCR)
    ignore_cache: bool = False
    rebuild: bool = False  # dựng lại từ bộ nhớ dịch (translations.json) và chỗ người dùng sửa; chỉ các đoạn thiếu mới gọi LLM
    replay_memory: bool = False  # nội bộ của `rebuild`: proxy trả bản dịch từ bộ nhớ đã nạp
    bypass_cache: bool = (
        False  # nội bộ: có chỗ sửa của người dùng nên cache BabelDOC (không thấy chỗ sửa) bị bỏ qua, bộ nhớ dịch thay vào chỗ của nó
    )
    append: bool = False  # dịch thêm `pages` chưa dịch vào bản dịch của cuốn sách đã có trong out_dir (xem book.py)
    # nội bộ: lần chạy con của `append` (hoặc dựng lại theo trang): rút thuật ngữ cho các trang này rồi gộp vào bảng của cuốn, không dùng
    # hết chỗ sửa thuật ngữ đang chờ
    appending: bool = False
    book_glossary: Path | None = None  # nội bộ: bảng thuật ngữ hiện có của cuốn sách; hàng của nó thắng hàng mới
    run: Run | None = None  # nội bộ: lần chạy đang làm (sổ runs.jsonl, chi phí trực tiếp, phần dở dang); `translate` tạo
    port: int = 8765
    timeout: int = 600
    extra_args: list[str] = field(default_factory=list)  # tham số thêm chuyển thẳng cho pdf2zh_next


@dataclass
class RunContext:
    """Trạng thái của một lần gọi `_run`. `llms`, `result`, `resume` và `pages` của lần chạy nằm ở `run` (sống cả một lệnh CLI) và được
    đọc qua `run`, không chép sang đây. Các trường mặc định được các bước điền dần theo thứ tự của `translate_steps`."""

    run: Run
    pdf: Path
    name: str
    out_dir: Path
    run_log: Path
    settings: Settings
    opts: TranslateOptions
    progress: Progress
    source: Path  # PDF mà lượt 0 và BabelDOC đọc: PDF gốc, bản đã OCR, hay bản có lớp chữ ẩn của engine đọc ảnh
    start: float = 0.0  # time.monotonic() lúc `_run` bắt đầu (elapsed_s)
    started_at: float = 0.0  # time.time() lúc bắt đầu dịch: file IL của lượt lấy bản đồ phải mới hơn mốc này
    total_pages: int = 0
    selected: list[int] | None = None  # trang được chọn (chỉ số từ 0); None là cả tài liệu
    timing: dict[str, float] = field(default_factory=dict)
    map_rows: dict[str, list[dict]] = field(default_factory=dict)  # hàng của trang mục lục và trang ảnh cho bản đồ đoạn
    deskew: dict[int, float] = field(default_factory=dict)  # góc xoay thẳng từng trang scan (số trang từ 1) do OCR ghi, cho bản đồ đoạn
    image_pages: list[int] = field(default_factory=list)
    lines: dict = field(default_factory=dict)
    text_pages: list[int] = field(default_factory=list)
    flags: list[str] = field(default_factory=list)  # tham số thêm cho pdf2zh_next của lượt chính và lượt lấy bản đồ
    glossary: Path | None = None
    state: ProxyState | None = None
    memory: TranslationMemory | None = None
    user_terms: dict[str, tuple[str, str]] = field(default_factory=dict)  # glossary-user.csv
    use_memory: bool = False

    @property
    def result(self) -> RunResult:
        """`result` của lần chạy (`run.result`), do `_run` tạo trước mọi bước."""
        assert isinstance(self.run.result, RunResult)
        return self.run.result
