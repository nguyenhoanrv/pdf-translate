"""Vẽ lại trang mục lục bằng chữ Việt đúng vị trí cột của trang gốc, rồi thay vào PDF kết quả.

Trang gốc được chép sang một tài liệu tạm; tên mục (và số trang nếu phải dời) bị xóa chữ rồi vẽ lại bằng font Noto,
số mục và các phần còn lại giữ nguyên. Chấm dẫn (chữ hoặc hình vẽ) được xóa rồi vẽ lại thành chấm tròn cùng bước. Tên mục tiếng Việt dài hơn thì số trang dời theo (mục lục kiểu số trang liền
sau tên) hoặc tên thu nhỏ/xuống dòng cho vừa (số trang canh lề phải). PDF mono thay hẳn trang; PDF song ngữ dựng lại
trang với nửa trái là trang gốc, nửa phải là trang đã vẽ lại.
"""
import logging
import math
import os
from dataclasses import dataclass, field
from pathlib import Path

import pymupdf

from .. import resource_path
from .detect import Cell, Entry, Heading, TocPage, dot_count

log = logging.getLogger(__name__)

FONT_FILES = {
    (True, False): "NotoSerif-Regular.ttf", (True, True): "NotoSerif-Bold.ttf",
    (False, False): "NotoSans-Regular.ttf", (False, True): "NotoSans-Bold.ttf",
}
SHRINK_STEPS = (1.0, 0.96, 0.92, 0.88, 0.84, 0.80, 0.76, 0.72, 0.68)  # tên mục thu nhỏ tối đa tới 68% cỡ gốc
MIN_GAP = 0.8  # khoảng cách tối thiểu tên mục tới số trang, theo cỡ chữ
SLANT = 0.2  # độ nghiêng giả của chữ nghiêng (Noto không kèm bản nghiêng)


class Fonts:
    """Font Noto cho một trang: đo chữ và đăng ký vào trang khi vẽ."""

    def __init__(self):
        self._fonts: dict[tuple[bool, bool], pymupdf.Font] = {}

    def get(self, cell: Cell) -> pymupdf.Font:
        key = (cell.serif, cell.bold)
        if key not in self._fonts:
            self._fonts[key] = pymupdf.Font(fontfile=str(resource_path("data", "fonts", FONT_FILES[key])))
        return self._fonts[key]

    @staticmethod
    def name(cell: Cell) -> str:
        return "nt" + ("S" if cell.serif else "N") + ("B" if cell.bold else "R")

    def register(self, page, cell: Cell) -> str:
        name = self.name(cell)
        page.insert_font(fontname=name, fontfile=str(resource_path("data", "fonts", FONT_FILES[(cell.serif, cell.bold)])))
        return name


@dataclass
class Run:
    text: str
    x: float
    base: float
    size: float
    cell: Cell  # lấy kiểu chữ (font, nghiêng, màu)


@dataclass
class Leader:
    """Hàng chấm dẫn vẽ lại: tâm từng chấm, đường cơ sở, bán kính, màu."""
    centers: list[float]
    base: float
    radius: float
    color: tuple[float, float, float]


@dataclass
class Plan:
    erase: list[Cell]
    runs: list[Run]
    leaders: list[Leader]
    clear: list[tuple[float, float, float, float]] = field(default_factory=list)  # hình chấm dẫn cũ cần xóa


def wrap(text: str, caps: list[float], width) -> list[str] | None:
    """Chia từ vào các dòng với giới hạn bề rộng `caps` từng dòng; None nếu không vừa."""
    lines: list[str] = []
    cur = ""
    for w in text.split():
        trial = f"{cur} {w}".strip()
        if cur and width(trial) > caps[len(lines)]:
            lines.append(cur)
            if len(lines) >= len(caps):
                return None
            cur = w
        else:
            cur = trial
        if width(cur) > caps[len(lines)]:
            return None
    lines.append(cur)
    return lines


def plan_entry(entry: Entry, text: str, toc: TocPage, fonts: Fonts) -> Plan | None:
    first, page = entry.lines[0], entry.page
    font, page_font = fonts.get(first), fonts.get(page)
    page_w = page_font.text_length(page.text.strip(), fontsize=page.size)
    for factor in SHRINK_STEPS:
        size = first.size * factor

        def width(t: str, size=size) -> float:
            return font.text_length(t, fontsize=size)

        gap = max(toc.gap, MIN_GAP * size)
        if toc.aligned:
            caps = [page.x0 - MIN_GAP * size - c.x0 for c in entry.lines]
        else:
            caps = [toc.right_limit - c.x0 for c in entry.lines]
        lines = wrap(text, caps, width)
        if lines is None:
            continue
        last = len(lines) - 1
        end = entry.lines[last].x0 + width(lines[last])
        page_x = page.x0 if toc.aligned else end + gap
        if page_x + page_w > toc.right_limit + 0.5:
            continue
        runs = [Run(t, entry.lines[i].x0, entry.lines[i].base, size, first) for i, t in enumerate(lines)]
        erase = list(entry.lines)
        page_base = entry.lines[last].base
        if abs(page_x - page.x0) > 0.3 or abs(page_base - page.base) > 0.3:
            erase.append(page)
            runs.append(Run(page.text.strip(), page_x, page_base, page.size, page))
        leaders = []
        if entry.leader:
            if not entry.leader.vector:
                erase.append(entry.leader)
            leaders.append(plan_leader(entry.leader, end + 0.5 * size, page_x - 0.5 * size, page_base))
        return Plan(erase, runs, leaders, [entry.leader.rect] if entry.leader and entry.leader.vector else [])
    return None


def plan_leader(old: Cell, start: float, stop: float, base: float) -> Leader:
    """Chấm dẫn giữa `start` và `stop`, cùng bước và cùng lưới với hàng chấm gốc để các hàng thẳng cột."""
    if old.vector:
        pitch, radius = old.pitch, old.radius
        origin = old.x0 + radius
    else:
        n = max(1, dot_count(old.text))
        dot = 0.25 * old.size
        pitch = max((old.x1 - old.x0 - dot) / (n - 1), 1.2 * dot) if n > 1 else 2 * dot
        origin = old.x0 + dot / 2
        radius = 0.07 * old.size
    k = max(0, math.ceil((start - origin) / pitch))
    centers = []
    while origin + k * pitch <= stop:
        centers.append(origin + k * pitch)
        k += 1
    return Leader(centers, base, radius, old.color)


def plan_heading(heading: Heading, text: str, toc: TocPage, fonts: Fonts) -> Plan | None:
    cell = heading.line
    font = fonts.get(cell)
    for factor in SHRINK_STEPS:
        size = cell.size * factor
        if cell.x0 + font.text_length(text, fontsize=size) <= toc.right_limit:
            return Plan([cell], [Run(text, cell.x0, cell.base, size, cell)], [])
    return None


def redraw(page, toc: TocPage) -> list[str]:
    """Vẽ lại một trang (đã chép từ trang gốc). Trả về các khóa không vừa chỗ, để nguyên tiếng Anh."""
    fonts = Fonts()
    plans: list[Plan] = []
    skipped: list[str] = []
    for key, _ in toc.keyed():
        text = toc.texts.get(key)
        if not text:
            skipped.append(key)
            continue
        item = (toc.headings if key[0] == "h" else toc.entries)[int(key[1:])]
        plan = plan_heading(item, text, toc, fonts) if key[0] == "h" else plan_entry(item, text, toc, fonts)
        if plan is None:
            skipped.append(key)
        else:
            plans.append(plan)
    for plan in plans:
        for cell in plan.erase:
            x0, y0, x1, y1 = cell.rect
            page.add_redact_annot(pymupdf.Rect(x0 - 0.3, y0 + 0.5, x1 + 0.3, y1 - 0.5), fill=False)
    page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)
    clears = [r for plan in plans for r in plan.clear]
    for x0, y0, x1, y1 in clears:  # chấm dẫn vẽ bằng hình: chỉ xóa hình nằm trọn trong khung này, không đụng nền hay đường kẻ lớn hơn
        page.add_redact_annot(pymupdf.Rect(x0 - 0.8, y0 - 0.8, x1 + 0.8, y1 + 0.8), fill=False)
    if clears:
        page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_REMOVE_IF_COVERED)
    registered: set[str] = set()
    for plan in plans:
        for run in plan.runs:
            name = fonts.name(run.cell)
            if name not in registered:
                fonts.register(page, run.cell)
                registered.add(name)
            point = pymupdf.Point(run.x, run.base)
            morph = (point, pymupdf.Matrix(1, 0, SLANT, 1, 0, 0)) if run.cell.italic else None
            page.insert_text(point, run.text, fontname=name, fontsize=run.size, color=run.cell.color, morph=morph)
        for leader in plan.leaders:
            shape = page.new_shape()
            for cx in leader.centers:
                shape.draw_circle(pymupdf.Point(cx, leader.base - leader.radius), leader.radius)
            shape.finish(color=None, fill=leader.color, width=0)
            shape.commit()
    return skipped


def build_pages(src: pymupdf.Document, tocs: list[TocPage]) -> pymupdf.Document:
    """Tài liệu tạm: các trang mục lục đã vẽ lại, theo thứ tự của `tocs`."""
    work = pymupdf.open()
    for toc in tocs:
        work.insert_pdf(src, from_page=toc.index, to_page=toc.index)
    for j, toc in enumerate(tocs):
        for key in redraw(work[j], toc):
            log.warning("trang %d: mục %s không vừa chỗ, giữ nguyên bản BabelDOC", toc.index + 1, key)
    try:
        work.subset_fonts()
    except Exception as e:  # noqa: BLE001 - không có fonttools hoặc font lạ: chấp nhận file lớn hơn
        log.warning("không thu gọn được font của trang mục lục: %s", e)
    return work


def _save(doc: pymupdf.Document, path: Path) -> None:
    tmp = path.with_name(path.name + ".tmp")
    doc.save(str(tmp), garbage=1, deflate=True)
    doc.close()
    os.replace(tmp, path)


def apply_to_mono(path: Path, work: pymupdf.Document, tocs: list[TocPage]) -> None:
    doc = pymupdf.open(str(path))
    for j, toc in enumerate(tocs):
        doc.delete_page(toc.index)
        doc.insert_pdf(work, from_page=j, to_page=j, start_at=toc.index)
    _save(doc, path)


def apply_to_dual(path: Path, src: pymupdf.Document, work: pymupdf.Document, tocs: list[TocPage]) -> None:
    doc = pymupdf.open(str(path))
    for j, toc in enumerate(tocs):
        w, h = toc.width, toc.height
        doc.delete_page(toc.index)
        page = doc.new_page(toc.index, width=2 * w, height=h)
        page.show_pdf_page(pymupdf.Rect(0, 0, w, h), src, toc.index)
        page.show_pdf_page(pymupdf.Rect(w, 0, 2 * w, h), work, j)
    _save(doc, path)
