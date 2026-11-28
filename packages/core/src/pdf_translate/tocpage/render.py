"""Vẽ lại trang mục lục bằng chữ Việt đúng vị trí cột của trang gốc, rồi thay vào PDF kết quả.

Trang gốc được chép sang một tài liệu tạm; tên mục (và số trang nếu phải dời) bị xóa chữ rồi vẽ lại bằng font Noto,
số mục và các phần còn lại giữ nguyên. Chấm dẫn (chữ hoặc hình vẽ) được xóa rồi vẽ lại thành chấm tròn cùng bước. Tên mục tiếng Việt dài hơn
thì số trang dời theo (mục lục kiểu số trang liền sau tên) hoặc tên thu nhỏ/xuống dòng cho vừa (số trang canh lề phải). PDF mono thay hẳn
trang; PDF song ngữ dựng lại trang với nửa trái là trang gốc, nửa phải là trang đã vẽ lại.
"""

import logging
import math
import os
from dataclasses import dataclass, field, replace
from pathlib import Path

import pymupdf
import regex

from .. import resource_path
from . import scan
from .detect import Cell, Entry, Heading, TocPage, dot_count

log = logging.getLogger(__name__)

FONT_FILES = {
    (True, False): "NotoSerif-Regular.ttf",
    (True, True): "NotoSerif-Bold.ttf",
    (False, False): "NotoSans-Regular.ttf",
    (False, True): "NotoSans-Bold.ttf",
}
SHRINK_STEPS = (1.0, 0.96, 0.92, 0.88, 0.84, 0.80, 0.76, 0.72, 0.68)  # tên mục thu nhỏ tối đa tới 68% cỡ gốc
MIN_GAP = 0.8  # khoảng cách tối thiểu tên mục tới số trang, theo cỡ chữ
SLANT = 0.2  # độ nghiêng giả của chữ nghiêng (Noto không kèm bản nghiêng)
ROTATE_SIGN = -1  # dấu của góc xoay chữ trong pymupdf.Matrix so với hướng dòng của trang (kiểm bằng test)


class Fonts:
    """Font Noto cho một trang: đo chữ và đăng ký vào trang khi vẽ."""

    def __init__(self):
        self._fonts: dict[tuple[bool, bool], pymupdf.Font] = {}

    def get(self, cell: Cell) -> pymupdf.Font:
        key = (cell.serif, cell.bold)
        if key not in self._fonts:
            self._fonts[key] = pymupdf.Font(fontfile=str(resource_path("data", "fonts", FONT_FILES[key])))
        return self._fonts[key]

    def supports(self, cell: Cell, text: str) -> bool:
        """Font Noto vẽ được mọi ký tự của `text` (Noto không có ∇ ∂ ∞ ≤ ≥ ∈ ∑ ∫ √ →)."""
        font = self.get(cell)
        return all(c.isspace() or font.has_glyph(ord(c)) for c in text)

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
    moves: list[tuple[Cell, float, float]] = field(default_factory=list)  # trang scan: số trang dán lại nét mực ở (x, đường cơ sở) mới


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


def plan_entry(entry: Entry, text: str, toc: TocPage, fonts: Fonts, raster: bool = False) -> Plan | None:
    first, page = entry.lines[0], entry.page
    if not fonts.supports(first, text):
        return None
    limit = entry.limit or toc.right_limit
    font, page_font = fonts.get(first), fonts.get(page)
    page_w = page_font.text_length(page.text.strip(), fontsize=page.size)  # pyright: ignore[reportArgumentType] - pymupdf annotates fontsize as int; it takes any number
    for factor in SHRINK_STEPS:
        size = first.size * factor

        def width(t: str, size=size) -> float:
            return font.text_length(t, fontsize=size)  # pyright: ignore[reportArgumentType] - pymupdf annotates fontsize as int; it takes any number

        gap = max(toc.gap, MIN_GAP * size)
        if entry.aligned:
            caps = [page.x0 - MIN_GAP * size - c.x0 for c in entry.lines]
        else:
            caps = [limit - c.x0 for c in entry.lines]
        lines = wrap(text, caps, width)
        if lines is None:
            continue
        last = len(lines) - 1
        end = entry.lines[last].x0 + width(lines[last])
        page_x = page.x0 if entry.aligned else end + gap
        if (
            page_x + page_w > max(limit, page.x1 + 0.15 * size) + 0.5
        ):  # Noto vẽ chữ số rộng hơn font gốc một chút: số trang canh lề phải được lấn ra tới 0,15 em
            continue
        runs = [Run(t, entry.lines[i].x0, entry.lines[i].base, size, first) for i, t in enumerate(lines)]
        erase = list(entry.lines)
        if raster:  # hộp OCR hay ngắn hơn mực: mở rộng dòng cuối của tên mục tới sát số trang
            erase[-1] = replace(erase[-1], x1=max(erase[-1].x1, page.x0 - 0.5 * first.size))
        page_base = entry.lines[last].base
        moves = []
        if abs(page_x - page.x0) > 0.3 or abs(page_base - page.base) > 0.3:
            erase.append(page)
            if raster:  # scan: dán lại nét mực của số trang, không gõ lại theo OCR (OCR hay đọc sai số)
                moves.append((page, page_x, page_base))
            else:
                runs.append(Run(page.text.strip(), page_x, page_base, page.size, page))
        leaders = []
        if entry.leader:
            if not entry.leader.vector:
                erase.append(entry.leader)
            leaders.append(plan_leader(entry.leader, end + 0.5 * size, page_x - 0.5 * size, page_base))
        return Plan(erase, runs, leaders, [entry.leader.rect] if entry.leader and entry.leader.vector else [], moves)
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
    if not fonts.supports(cell, text):
        return None
    font = fonts.get(cell)
    limit = heading.limit or toc.right_limit
    right_anchored = cell.x1 > limit - 6  # chữ canh lề phải (chữ cuối trang lẻ): giữ mép phải, mọc về bên trái
    left_bound = min(cell.x0, toc.width - limit) - 0.5
    for factor in SHRINK_STEPS:
        size = cell.size * factor
        width = font.text_length(text, fontsize=size)  # pyright: ignore[reportArgumentType] - pymupdf annotates fontsize as int; it takes any number
        if right_anchored and cell.x1 - width >= left_bound:
            return Plan([cell], [Run(text, cell.x1 - width, cell.base, size, cell)], [])
        if not right_anchored and cell.x0 + width <= limit:
            return Plan([cell], [Run(text, cell.x0, cell.base, size, cell)], [])
    return None


def redraw(page, toc: TocPage, raster: bool = False) -> list[str]:
    """Vẽ lại một trang (đã chép từ trang gốc). Trả về các khóa không vừa chỗ, để nguyên tiếng Anh.
    `raster`: trang scan, chữ gốc là điểm ảnh nên được tô nền thay vì xóa bằng redaction."""
    fonts = Fonts()
    plans: list[Plan] = []
    skipped: list[str] = []
    if raster:
        scan.measure(page, toc, fonts)  # cỡ chữ, chữ nghiêng, màu mực đo từ ảnh (lớp OCR không biết)
    for key, _ in toc.keyed():
        text = toc.texts.get(key)
        if not text:
            skipped.append(key)
            continue
        if key[0] == "h":
            plan = plan_heading(toc.headings[int(key[1:])], text, toc, fonts)
        else:
            plan = plan_entry(toc.entries[int(key[1:])], text, toc, fonts, raster)
        if plan is None:
            skipped.append(key)
        else:
            plans.append(plan)
    if raster:
        scan.paint(page, toc.frame, [cell for plan in plans for cell in plan.erase], [m for plan in plans for m in plan.moves])
    else:
        for plan in plans:
            for cell in plan.erase:
                x0, y0, x1, y1 = cell.rect
                page.add_redact_annot(pymupdf.Rect(x0 - 0.3, y0 + 0.5, x1 + 0.3, y1 - 0.5), fill=False)
        page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)  # pyright: ignore[reportAttributeAccessIssue] - pymupdf re-exports its C constants at runtime
    clears = [r for plan in plans for r in plan.clear]
    for x0, y0, x1, y1 in clears:  # chấm dẫn vẽ bằng hình: chỉ xóa hình nằm trọn trong khung này, không đụng nền hay đường kẻ lớn hơn
        page.add_redact_annot(pymupdf.Rect(x0 - 0.8, y0 - 0.8, x1 + 0.8, y1 + 0.8), fill=False)
    if clears and not raster:
        page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_REMOVE_IF_COVERED)  # pyright: ignore[reportAttributeAccessIssue] - pymupdf re-exports its C constants at runtime
    registered: set[str] = set()
    for plan in plans:
        for run in plan.runs:
            name = fonts.name(run.cell)
            if name not in registered:
                fonts.register(page, run.cell)
                registered.add(name)
            point = pymupdf.Point(*toc.frame.to_page(run.x, run.base))
            mat = pymupdf.Matrix(1, 0, SLANT, 1, 0, 0) if run.cell.italic else pymupdf.Matrix(1, 0, 0, 1, 0, 0)
            if toc.frame.angle:  # trang scan nghiêng: chữ nghiêng theo trang
                mat = mat * pymupdf.Matrix(ROTATE_SIGN * math.degrees(toc.frame.angle))
            morph = (point, mat) if (run.cell.italic or toc.frame.angle) else None
            page.insert_text(point, run.text, fontname=name, fontsize=run.size, color=run.cell.color, morph=morph)
        for leader in plan.leaders:
            shape = page.new_shape()
            for cx in leader.centers:
                shape.draw_circle(pymupdf.Point(*toc.frame.to_page(cx, leader.base - leader.radius)), leader.radius)
            shape.finish(color=None, fill=leader.color, width=0)
            shape.commit()
    return skipped


def build_pages(src: pymupdf.Document, tocs: list[TocPage], raster: bool = False) -> pymupdf.Document:
    """Tài liệu tạm: các trang mục lục đã vẽ lại, theo thứ tự của `tocs`. `raster`: `src` là PDF scan (chữ gốc nằm trong ảnh)."""
    work = pymupdf.open()
    for toc in tocs:
        work.insert_pdf(src, from_page=toc.index, to_page=toc.index)
    for j, toc in enumerate(tocs):
        if raster:  # `src` là PDF đã OCR: bỏ lớp chữ OCR ẩn (tiếng Anh), giữ ảnh và hình
            work[j].add_redact_annot(work[j].rect, fill=False)  # pyright: ignore[reportArgumentType] - pymupdf takes fill=False for no fill
            work[j].apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)  # pyright: ignore[reportAttributeAccessIssue] - pymupdf re-exports its C constants at runtime
        toc.links = [{k: v for k, v in link.items() if k not in ("xref", "id")} for link in src[toc.index].get_links()]
        for key in redraw(work[j], toc, raster):
            log.warning(
                "trang %d: mục %s không vẽ lại được (không vừa chỗ hoặc có ký tự font Noto không có), giữ bản BabelDOC", toc.index + 1, key
            )
    try:
        work.subset_fonts()
    except Exception as e:  # noqa: BLE001 - không có fonttools hoặc font lạ: chấp nhận file lớn hơn
        log.warning("không thu gọn được font của trang mục lục: %s", e)
    return work


def restore_links(page, links: list[dict], dx: float = 0.0) -> None:
    """Xóa liên kết còn sót (xóa chữ làm mất một phần) rồi gắn lại đúng các liên kết của trang gốc, dịch sang phải `dx`."""
    if dx == 0.0:
        for old in page.get_links():
            page.delete_link(old)
    for link in links:
        moved = dict(link)
        moved["from"] = pymupdf.Rect(link["from"]) + (dx, 0, dx, 0)
        try:
            page.insert_link(moved)
        except Exception as e:  # noqa: BLE001 - một liên kết lạ không được làm hỏng cả trang
            log.warning("không gắn lại được một liên kết: %s", e)


def _words(text: str) -> set[str]:
    """Từ của chữ (để so hai trang giống nhau cỡ nào): chữ Nhật không có dấu cách nên mỗi ký tự CJK là một mục; chữ khác tách theo dấu cách
    như trước."""
    from ..cjk import CLASS

    return set(regex.findall(rf"[{CLASS}]|[^\s{CLASS}]+", text))


def _same_text(a: str, b: str) -> float:
    x, y = _words(a), _words(b)
    return len(x & y) / max(1, len(x | y))


def _first_is_source(first: str, second: str, reference: str, native_text: bool) -> bool:
    """Nửa (hoặc trang) đầu là bản gốc. PDF scan không có chữ: nửa không có chữ là bản gốc (số trang và chữ OCR trùng với bản dịch làm
    phép so giống nhau đoán sai). PDF có chữ: nửa nào giống chữ của trang gốc hơn."""
    if not native_text and bool(first.strip()) != bool(second.strip()):
        return not first.strip()
    return _same_text(first, reference) >= _same_text(second, reference)


def _save(doc: pymupdf.Document, path: Path) -> None:
    tmp = path.with_name(path.name + ".tmp")
    doc.save(str(tmp), garbage=1, deflate=True)
    doc.close()
    os.replace(tmp, path)


def apply_to_mono(path: Path, work: pymupdf.Document, tocs: list[TocPage]) -> None:
    doc = pymupdf.open(str(path))
    for j, toc in enumerate(tocs):
        doc.delete_page(toc.index)
        doc.insert_pdf(
            work, from_page=j, to_page=j, start_at=toc.index, links=False
        )  # links=True bỏ liên kết trỏ tới trang ngoài phần chép
        restore_links(doc[toc.index], toc.links)
    _save(doc, path)


def apply_to_dual(
    path: Path, src: pymupdf.Document, work: pymupdf.Document, tocs: list[TocPage], text_ref: pymupdf.Document | None = None
) -> None:
    """Thay các trang mục lục của PDF song ngữ. Hai kiểu của BabelDOC: một trang rộng gấp đôi (hai nửa), hoặc hai trang xen kẽ.
    Thứ tự (gốc trước hay dịch trước) được nhận ra từ chính file: nửa hoặc trang nào giống trang gốc hơn là bản gốc."""
    doc = pymupdf.open(str(path))
    alternate = len(doc) == 2 * len(src)
    for j, toc in enumerate(tocs):
        w, h = toc.width, toc.height
        native_text = bool(src[toc.index].get_text().strip())  # pyright: ignore[reportAttributeAccessIssue] - pymupdf get_text() with no option returns str
        source_text = (text_ref or src)[toc.index].get_text()  # PDF scan không có chữ: so với lớp chữ OCR
        if alternate:
            first_is_source = _first_is_source(doc[2 * toc.index].get_text(), doc[2 * toc.index + 1].get_text(), source_text, native_text)  # pyright: ignore[reportArgumentType] - pymupdf get_text() with no option returns str
            idx = 2 * toc.index + (1 if first_is_source else 0)
            doc.delete_page(idx)
            doc.insert_pdf(work, from_page=j, to_page=j, start_at=idx, links=False)
            restore_links(doc[idx], toc.links)
            continue
        old = doc[toc.index]
        left_text, right_text = old.get_text(clip=pymupdf.Rect(0, 0, w, h)), old.get_text(clip=pymupdf.Rect(w, 0, 2 * w, h))
        source_left = _first_is_source(left_text, right_text, source_text, native_text)  # pyright: ignore[reportArgumentType] - pymupdf get_text() with no option returns str
        doc.delete_page(toc.index)
        page = doc.new_page(toc.index, width=2 * w, height=h)
        left, right = pymupdf.Rect(0, 0, w, h), pymupdf.Rect(w, 0, 2 * w, h)
        for rect, from_source in ((left, source_left), (right, not source_left)):
            if from_source:
                page.show_pdf_page(rect, src, toc.index)
            else:
                page.show_pdf_page(rect, work, j)
            restore_links(page, toc.links, dx=rect.x0)
    _save(doc, path)
