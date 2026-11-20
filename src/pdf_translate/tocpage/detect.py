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
LEADER_RE = re.compile(r"^[.…·\s]{3,}$")  # ô chỉ gồm chấm dẫn
DOTRUN_RE = re.compile(r"[.…·](?:[.…·\s]*[.…·])?")  # một dãy chấm, có thể cách nhau bằng khoảng trắng
DOT_WORD_RE = re.compile(r"^[.…·]+$")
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
    leader: bool = False  # ô chỉ gồm chấm dẫn giữa tên mục và số trang
    vector: bool = False  # chấm dẫn là hình vẽ (chấm tròn, nét đứt) chứ không phải chữ
    pitch: float = 0.0  # bước giữa hai chấm khi đo được từ hình vẽ; 0 là suy ra từ chữ
    radius: float = 0.0  # bán kính chấm khi đo được từ hình vẽ

    @property
    def rect(self) -> tuple[float, float, float, float]:
        return (self.x0, self.y0, self.x1, self.y1)


@dataclass
class Entry:
    """Một mục: số mục (nếu có), một hay nhiều dòng tên mục, số trang."""
    number: Cell | None
    lines: list[Cell]
    page: Cell
    leader: Cell | None = None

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


def dot_count(text: str) -> int:
    return text.count(".") + text.count("·") + 3 * text.count("…")


def _pieces(span: dict, words) -> list[tuple[str, float, float, bool]]:
    """Một đoạn chữ thành các mảnh (chữ, x0, x1, là chấm dẫn). Chấm dẫn dính trong đoạn (sau tên mục, trước số trang) được tách ra bằng vị trí từng từ."""
    text = span["text"]
    x0, y0, x1, y1 = span["bbox"]
    if LEADER_RE.match(text) and dot_count(text) >= 3:
        return [(text, x0, x1, True)]
    runs = [m for m in DOTRUN_RE.finditer(text) if dot_count(m.group()) >= 3]
    if not runs:
        return [(text, x0, x1, False)]
    m = max(runs, key=lambda r: dot_count(r.group()))
    inside = sorted((w for w in words() if x0 - 0.5 <= (w[0] + w[2]) / 2 <= x1 + 0.5 and y0 - 1 <= (w[1] + w[3]) / 2 <= y1 + 1), key=lambda w: w[0])
    dotted = [i for i, w in enumerate(inside) if DOT_WORD_RE.match(w[4])]
    if not dotted:
        return [(text, x0, x1, False)]
    first, last = dotted[0], dotted[-1]
    out = []
    before, after = text[: m.start()].strip(), text[m.end():].strip()
    if before:
        out.append((before, x0, max((w[2] for w in inside[:first]), default=x0), False))
    out.append((m.group().strip(), inside[first][0], inside[last][2], True))
    if after:
        out.append((after, min((w[0] for w in inside[last + 1:]), default=x1), x1, False))
    return out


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
    cache: list = []

    def words():  # từ và vị trí của cả trang, chỉ đọc khi có đoạn chữ cần tách chấm dẫn
        if not cache:
            cache.append(page.get_text("words"))
        return cache[0]

    cells: list[Cell] = []
    for s in spans:
        _, y0, _, y1 = s["bbox"]
        serif, bold, italic, color = _style(s)
        for text, x0, x1, leader in _pieces(s, words):
            last = cells[-1] if cells else None
            if last and last.leader == leader and abs(last.base - s["origin"][1]) < ROW_TOLERANCE * s["size"] and -0.3 * s["size"] <= x0 - last.x1 < MERGE_GAP * s["size"]:
                joiner = " " if x0 - last.x1 > 0.12 * s["size"] and not last.text.endswith(" ") and not text.startswith(" ") else ""
                last.text += joiner + text
                last.x1, last.y0, last.y1 = max(last.x1, x1), min(last.y0, y0), max(last.y1, y1)
                continue
            cells.append(Cell(text, x0, x1, y0, y1, s["origin"][1], s["size"], serif, bold, italic, color, leader))
    return cells


def _item_center(item) -> float | None:
    kind = item[0]
    if kind == "c":
        xs = [pt.x for pt in item[1:5]]
    elif kind in ("re", "qu"):
        r = item[1].rect if kind == "qu" else item[1]
        xs = [r.x0, r.x1]
    else:
        return None
    return (min(xs) + max(xs)) / 2


def _dot_centers(d: dict) -> tuple[list[float], float]:
    """Tâm theo x của từng chấm trong một hình vẽ và bán kính chấm. Một đường vẽ có thể chứa cả hàng chấm."""
    r = d["rect"]
    if r.width <= 1.5 * r.height + 1e-3 and r.width <= 4:
        return [(r.x0 + r.x1) / 2], min(r.width, r.height) / 2
    xs = sorted(c for c in (_item_center(it) for it in d.get("items", [])) if c is not None)
    clusters: list[list[float]] = []
    for x in xs:  # các nét cong của cùng một chấm tròn nằm sát nhau: gộp lại
        if clusters and x - clusters[-1][-1] <= max(r.height, 0.3):
            clusters[-1].append(x)
        else:
            clusters.append([x])
    return [sum(c) / len(c) for c in clusters], r.height / 2


def vector_leader(drawings: list[dict], entry: "Entry") -> Cell | None:
    """Chấm dẫn vẽ bằng hình (nhiều chấm tròn nhỏ, hoặc một nét đứt) nằm giữa tên mục và số trang của `entry`."""
    t, p = entry.lines[-1], entry.page
    top, bottom = t.base - 0.5 * t.size, t.base + 0.3 * t.size
    found = [d for d in drawings if d["rect"].y0 >= top - 0.5 and d["rect"].y1 <= bottom + 0.5 and d["rect"].x0 >= t.x1 - 0.5 and d["rect"].x1 <= p.x0 + 0.5 and d["rect"].height <= 0.5 * t.size + 0.5]
    dashed = [d for d in found if d.get("dashes") not in (None, "", "[] 0") and d["rect"].width >= 2 * t.size]
    if dashed:
        d = dashed[0]
        nums = [float(x) for x in re.findall(r"[\d.]+", d["dashes"].split("]")[0])]
        pitch = sum(nums) if nums and sum(nums) > 0 else 0.0
        radius = float(d.get("width") or 1.0) / 2
        used = [d]
    else:
        used = [d for d in found if d.get("fill") is not None or d.get("color") is not None]
        centers, radii = [], []
        for d in used:
            cs, rad = _dot_centers(d)
            centers += cs
            radii += [rad] * len(cs)
        centers.sort()
        steps = sorted(b - a for a, b in zip(centers, centers[1:]) if b - a > 0.2)
        if len(centers) < 4 or not steps:
            return None
        pitch, radius = steps[len(steps) // 2], statistics.median(radii)
    if pitch <= 0 or radius <= 0 or not used:
        return None
    x0, x1 = min(d["rect"].x0 for d in used), max(d["rect"].x1 for d in used)
    if x1 - x0 < 2 * t.size:
        return None
    color = used[0].get("fill") or used[0].get("color") or (0.0, 0.0, 0.0)
    return Cell("", x0, x1, min(d["rect"].y0 for d in used), max(d["rect"].y1 for d in used), t.base, t.size, t.serif, t.bold, t.italic, tuple(color), True, True, pitch, radius)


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


def _parse_row(row: list[Cell]) -> tuple[str, Cell | None, Cell | None, Cell | None, Cell | None]:
    """(loại, số mục, ô tên, số trang, chấm dẫn). Loại: entry | title | folio | bad."""
    leader = next((c for c in row if c.leader), None)
    cells = [c for c in row if not c.leader]
    if leader and len(cells) < 2:
        return "bad", None, None, None, None
    page = None
    if len(cells) >= 2 and PAGE_RE.match(cells[-1].text.strip()):
        page = cells.pop()
    number = None
    if len(cells) >= 2 and NUMBER_RE.match(cells[0].text.strip()):
        number = cells.pop(0)
    if not cells and page is not None and number is None:
        return "folio", None, None, None, None
    if len(cells) != 1 or not LETTERS_RE.search(cells[0].text):
        return ("folio", None, None, None, None) if len(row) == 1 and PAGE_RE.match(row[0].text.strip()) else ("bad", None, None, None, None)
    return ("entry" if page else "title"), number, cells[0], page, leader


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
        kind, number, title, page_cell, leader = _parse_row(row)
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
                entries.append(Entry(pending[0][0], [t for _, t in pending] + [title], page_cell, leader))
                pending.clear()
            else:
                pending.append((None, title))
            continue
        flush()
        if kind == "entry":
            entries.append(Entry(number, [title], page_cell, leader))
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
    if any(e.leader is None for e in entries):
        drawings = page.get_drawings()
        for e in entries:
            if e.leader is None:
                e.leader = vector_leader(drawings, e)
    left = min(c.x0 for c in cells)
    aligned = len(entries) >= 4 and max(e.page.x1 for e in entries) - min(e.page.x1 for e in entries) <= ALIGNED_SPREAD
    gap = statistics.median(e.page.x0 - e.lines[-1].x1 for e in entries)
    return TocPage(index, page.rect.width, page.rect.height, entries, headings, aligned, max(gap, 2.0), page.rect.width - left)
