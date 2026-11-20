"""Nhận diện trang mục lục (và danh sách hình, bảng) từ vị trí chữ trên trang gốc.

BabelDOC gộp mọi dòng trong một khối "plain text" thành một đoạn, nên mục lục bị dàn lại thành văn xuôi. Ở đây ta đọc
chính vị trí chữ: mỗi trang được chia thành các "ô" (đoạn chữ liền nhau, ngăn cách bằng khoảng trống lớn), nhóm ô thành
dòng, rồi ghép dòng thành mục dạng [số mục] tên mục [số trang]. Một trang là mục lục khi gần như mọi dòng có dạng đó và
số trang tăng dần từ trên xuống.
"""
import re
import statistics
from dataclasses import dataclass, field

MERGE_GAP = 0.9  # hai đoạn chữ cùng dòng cách nhau dưới mức này (theo cỡ chữ) là cùng một ô; khoảng cách tên mục tới số trang thường từ 1,5 em
ROW_TOLERANCE = 0.5  # hai ô cùng dòng khi đường cơ sở lệch dưới mức này (theo cỡ chữ)
CONTINUATION_PITCH = 1.8  # dòng tiếp của một tên mục xuống dòng cách dòng trước dưới mức này (theo cỡ chữ)
MIN_ENTRIES = 6
MAX_HEADING_SHARE = 0.25  # dòng tiêu đề (không có số trang) tối đa bấy nhiêu so với số mục
MONOTONIC_SHARE = 0.9
MARGIN_BAND = 0.1  # dòng nằm trong dải này (theo chiều cao trang) ở đầu hoặc cuối trang là chữ đầu cuối trang
ALIGNED_SPREAD = 3.0  # số trang canh lề phải khi mép phải của chúng lệch dưới mức này (pt)

NUMBER_RE = re.compile(r"^(?:[A-Z]|\d{1,3})(?:\.\d{1,3})*\.?$")
PAGE_RE = re.compile(r"^(?:\d{1,4}|[ivxlcdm]{1,8}|[IVXLCDM]{1,8})$")
LETTERS_RE = re.compile(r"[^\W\d_]{2,}")
LEADER_RE = re.compile(r"^[.…·\s]{3,}$")  # chấm dẫn: chưa hỗ trợ, trang bị bỏ qua
ROMAN = {"i": 1, "v": 5, "x": 10, "l": 50, "c": 100, "d": 500, "m": 1000}


@dataclass
class Cell:
    text: str
    x0: float
    x1: float
    y0: float
    y1: float
    base: float  # đường cơ sở của chữ
    size: float
    serif: bool
    bold: bool
    italic: bool
    color: tuple[float, float, float]

    @property
    def rect(self) -> tuple[float, float, float, float]:
        return (self.x0, self.y0, self.x1, self.y1)


@dataclass
class Entry:
    """Một mục: số mục (nếu có), một hay nhiều dòng tên mục, số trang."""
    number: Cell | None
    lines: list[Cell]
    page: Cell

    @property
    def title(self) -> str:
        return " ".join(c.text.strip() for c in self.lines)


@dataclass
class Heading:
    """Dòng chỉ có tên (ví dụ "Contents"), không số trang."""
    line: Cell

    @property
    def title(self) -> str:
        return self.line.text.strip()


@dataclass
class TocPage:
    index: int
    width: float
    height: float
    entries: list[Entry]
    headings: list[Heading]
    aligned: bool  # số trang canh lề phải thẳng cột; sai thì số trang đi liền sau tên mục (bám khoảng cách `gap`)
    gap: float  # khoảng cách tên mục tới số trang ở trang gốc (trung vị)
    right_limit: float  # mép phải tối đa của chữ (đối xứng với mép trái của vùng chữ)
    texts: dict[str, str] = field(default_factory=dict)  # bản dịch theo khóa của `keyed`

    def keyed(self) -> list[tuple[str, str]]:
        """Danh sách (khóa, văn bản nguồn) của mọi thứ cần dịch, theo thứ tự đọc."""
        items = [(f"h{i}", h.title) for i, h in enumerate(self.headings)] + [(f"e{i}", e.title) for i, e in enumerate(self.entries)]
        return [(k, t) for k, t in items if LETTERS_RE.search(t)]


def _style(span: dict) -> tuple[bool, bool, bool, tuple[float, float, float]]:
    flags = span.get("flags", 0)
    name = str(span.get("font", "")).lower()
    c = span.get("color", 0)
    color = (((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255)
    bold = bool(flags & 16) or "bold" in name
    italic = bool(flags & 2) or "ital" in name or "oblique" in name
    serif = bool(flags & 4) or not any(k in name for k in ("sans", "arial", "helvet", "calibri", "verdana"))
    return serif, bold, italic, color


def read_cells(page) -> list[Cell]:
    spans = []
    for block in page.get_text("dict").get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block["lines"]:
            if line.get("dir", (1, 0))[1] != 0:  # chữ dọc
                continue
            for s in line["spans"]:
                if s["text"].strip() and s["size"] > 1:
                    spans.append(s)
    spans.sort(key=lambda s: (round(s["origin"][1] / 2), s["bbox"][0]))
    cells: list[Cell] = []
    for s in spans:
        x0, y0, x1, y1 = s["bbox"]
        serif, bold, italic, color = _style(s)
        last = cells[-1] if cells else None
        if last and abs(last.base - s["origin"][1]) < ROW_TOLERANCE * s["size"] and -0.3 * s["size"] <= x0 - last.x1 < MERGE_GAP * s["size"]:
            joiner = " " if x0 - last.x1 > 0.12 * s["size"] and not last.text.endswith(" ") and not s["text"].startswith(" ") else ""
            last.text += joiner + s["text"]
            last.x1, last.y0, last.y1 = max(last.x1, x1), min(last.y0, y0), max(last.y1, y1)
            continue
        cells.append(Cell(s["text"], x0, x1, y0, y1, s["origin"][1], s["size"], serif, bold, italic, color))
    return cells


def rows_of(cells: list[Cell]) -> list[list[Cell]]:
    rows: list[list[Cell]] = []
    for c in sorted(cells, key=lambda c: (c.base, c.x0)):
        if rows and abs(rows[-1][0].base - c.base) < ROW_TOLERANCE * max(c.size, rows[-1][0].size):
            rows[-1].append(c)
        else:
            rows.append([c])
    return [sorted(r, key=lambda c: c.x0) for r in rows]


def page_value(text: str) -> int | None:
    """Giá trị để so thứ tự số trang: số La Mã (trang đầu sách) đứng trước mọi số Ả Rập."""
    if text.isdigit():
        return int(text)
    s = text.lower()
    if not all(ch in ROMAN for ch in s):
        return None
    total = 0
    for i, ch in enumerate(s):
        v = ROMAN[ch]
        total += -v if i + 1 < len(s) and ROMAN[s[i + 1]] > v else v
    return total - 10000


def _parse_row(row: list[Cell]) -> tuple[str, Cell | None, Cell | None, Cell | None]:
    """(loại, số mục, ô tên, số trang). Loại: entry | title | folio | bad."""
    cells = list(row)
    if any(LEADER_RE.match(c.text) for c in cells):
        return "bad", None, None, None
    page = None
    if len(cells) >= 2 and PAGE_RE.match(cells[-1].text.strip()):
        page = cells.pop()
    number = None
    if len(cells) >= 2 and NUMBER_RE.match(cells[0].text.strip()):
        number = cells.pop(0)
    if not cells and page is not None and number is None:
        return "folio", None, None, None
    if len(cells) != 1 or not LETTERS_RE.search(cells[0].text):
        return ("folio", None, None, None) if len(row) == 1 and PAGE_RE.match(row[0].text.strip()) else ("bad", None, None, None)
    return ("entry" if page else "title"), number, cells[0], page


def parse_page(page, index: int) -> TocPage | None:
    """TocPage nếu trang là mục lục, ngược lại None."""
    cells = read_cells(page)
    if len(cells) < MIN_ENTRIES * 2:
        return None
    entries: list[Entry] = []
    headings: list[Heading] = []
    pending: list[tuple[Cell | None, Cell]] = []  # dòng chỉ có tên đang chờ dòng tiếp hoặc số trang
    bad = 0

    def flush():
        for _, line in pending:
            headings.append(Heading(line))
        pending.clear()

    def near(prev: Cell, nxt: Cell) -> bool:
        return 0 < nxt.base - prev.base <= CONTINUATION_PITCH * max(prev.size, nxt.size) and nxt.x0 >= prev.x0 - 1

    running: list[Heading] = []  # chữ đầu trang và cuối trang: dịch phần chữ, số trang đi kèm giữ nguyên
    for row in rows_of(cells):
        kind, number, title, page_cell = _parse_row(row)
        top = row[0].base < MARGIN_BAND * page.rect.height
        bottom = row[0].base > (1 - MARGIN_BAND) * page.rect.height and kind != "entry"  # mục cuối trang có thể nằm sát dải dưới
        if top or bottom:
            flush()
            running += [Heading(c) for c in row if LETTERS_RE.search(c.text) and not PAGE_RE.match(c.text.strip())]
            continue
        if kind == "folio":
            continue
        if kind == "bad":
            flush()
            bad += 1
            continue
        if pending and number is None and near(pending[-1][1], title):
            if kind == "entry":
                entries.append(Entry(pending[0][0], [t for _, t in pending] + [title], page_cell))
                pending.clear()
            else:
                pending.append((None, title))
            continue
        flush()
        if kind == "entry":
            entries.append(Entry(number, [title], page_cell))
        else:
            pending.append((number, title))
    flush()

    if bad > 1 or len(entries) < MIN_ENTRIES or len(headings) > max(3, MAX_HEADING_SHARE * len(entries)):
        return None
    values = [page_value(e.page.text.strip()) for e in entries]
    if any(v is None for v in values):
        return None
    steps = list(zip(values, values[1:]))
    if sum(b >= a for a, b in steps) < MONOTONIC_SHARE * len(steps) or len(set(values)) < 3:
        return None

    headings += running
    left = min(c.x0 for c in cells)
    aligned = len(entries) >= 4 and max(e.page.x1 for e in entries) - min(e.page.x1 for e in entries) <= ALIGNED_SPREAD
    gap = statistics.median(e.page.x0 - e.lines[-1].x1 for e in entries)
    return TocPage(index, page.rect.width, page.rect.height, entries, headings, aligned, max(gap, 2.0), page.rect.width - left)
