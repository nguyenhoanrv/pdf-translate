"""Nhận diện trang mục lục (và danh sách hình, bảng) từ vị trí chữ trên trang gốc.

BabelDOC gộp mọi dòng trong một khối "plain text" thành một đoạn, nên mục lục bị dàn lại thành văn xuôi. Ở đây ta đọc
chính vị trí chữ: mỗi trang được chia thành các "ô" (đoạn chữ liền nhau, ngăn cách bằng khoảng trống lớn), nhóm ô thành
dòng, rồi ghép dòng thành mục dạng [số mục] tên mục [số trang]. Một trang là mục lục khi gần như mọi dòng có dạng đó và
số trang tăng dần từ trên xuống.
"""

import math
import re
import statistics
import unicodedata
from dataclasses import dataclass, field
from typing import cast

import regex

from ..cjk import HAN, KANA, has_cjk, is_cjk

MERGE_GAP = (
    0.9  # hai đoạn chữ cùng dòng cách nhau dưới mức này (theo cỡ chữ) là cùng một ô; khoảng cách tên mục tới số trang thường từ 1,5 em
)
ROW_TOLERANCE = 0.5  # hai ô cùng dòng khi đường cơ sở lệch dưới mức này (theo cỡ chữ)
HANGING_INDENT = 4.0  # mục lục tiếng Nhật: dòng tiếp của một mục có thể lệch trái tới bấy nhiêu em so với dòng đầu
CONTINUATION_PITCH = 1.8  # dòng tiếp của một tên mục xuống dòng cách dòng trước dưới mức này (theo cỡ chữ)
MIN_ENTRIES = 6
COLUMN_START = 0.5  # cột phải bắt đầu ở nửa phải của trang, bằng một số mục hoặc tên mục (không phải số trang)
MAX_HEADING_SHARE = 0.25  # dòng tiêu đề (không có số trang) tối đa bấy nhiêu so với số mục
MONOTONIC_SHARE = 0.9
OCR_MONOTONIC_SHARE = 0.75  # lớp chữ OCR đọc sai vài số trang
MARGIN_BAND = 0.1  # dòng nằm trong dải này (theo chiều cao trang) ở đầu hoặc cuối trang là chữ đầu cuối trang
ALIGNED_SPREAD = 3.0  # số trang canh lề phải khi mép phải của chúng lệch dưới mức này (pt)

NUMBER_RE = re.compile(
    r"^(?:第\d{1,3}[章節編部]|(?:[A-Z]|\d{1,3})(?:[.\-–,:]\d{1,3})*[.,]?)$"
)  # 1, 1.1, A.1, 第3章; OCR hay đọc "3.1" thành "3-1" hoặc "3,1"; so sau NFKC (số toàn chiều rộng: ４.５)
PAGE_RE = re.compile(r"^(?:\d{1,4}|[ivxlcdm]{1,8}|[IVXLCDM]{1,8}|[A-Z]{1,2}[-–.]?\d{1,4})$")  # 23, xv, A-1
APPENDIX_PAGE_RE = re.compile(r"^([A-Z]{1,2})[-–.]?(\d{1,4})$")
TITLE_RE = re.compile(
    r"\b(?:contents|table of contents|list of (?:figures|tables|algorithms|illustrations|exercises))\b|目\s*次|図\s*目次|表\s*目次", re.I
)
SHORT_ENTRIES = 3  # trang có tiêu đề "Contents" hay "List of Figures" chỉ cần bấy nhiêu mục
NEIGHBOR_ENTRIES = 2  # trang sát một trang mục lục đã nhận ra (trang cuối ngắn) chỉ cần bấy nhiêu mục
SERIF_HINTS = (
    "times",
    "garamond",
    "palatino",
    "pagella",
    "georgia",
    "minion",
    "charter",
    "bookman",
    "century",
    "cambria",
    "roman",
    "cmr",
    "cmbx",
    "cmti",
    "cmsl",
    "lmroman",
    "glyphless",
)  # glyphless: font lớp chữ OCR, sách thường là chữ có chân
LOOSE_NUMBER_RE = re.compile(
    r"^(?=.*\d)[0-9A-Za-z.\-,:]{1,5}$"
)  # số mục bị OCR đọc sai ("4.1" thành "4a"): chấp nhận khi dòng có đủ số mục, tên và số trang
LETTERS_RE = re.compile(r"[^\W\d_]{2,}")
ALNUM_RE = regex.compile(rf"[0-9A-Za-z\u00c0-\u1ef9{HAN}{KANA}]")
LEADER_RE = re.compile(r"^[.…‥·・\s]{3,}$")  # ô chỉ gồm chấm dẫn (… ‥ ・ là chấm dẫn của PDF Nhật)
DOTRUN_RE = re.compile(r"[.…‥·・](?:[.…‥·・\s]*[.…‥·・])?")  # một dãy chấm, có thể cách nhau bằng khoảng trắng
DOT_WORD_RE = re.compile(r"^[.…‥·・]+$")
ROMAN = {"i": 1, "v": 5, "x": 10, "l": 50, "c": 100, "d": 500, "m": 1000}


@dataclass(frozen=True)
class Frame:
    """Khung tọa độ đã chỉnh nghiêng của một trang scan: `angle` là hướng dòng chữ (rad, trục y hướng xuống), quay quanh (cx, cy).
    Phân tích và xếp chữ làm trong khung thẳng; chỉ khi xóa chữ và vẽ mới đổi về tọa độ trang."""

    angle: float = 0.0
    cx: float = 0.0
    cy: float = 0.0

    def to_straight(self, x: float, y: float) -> tuple[float, float]:
        c, s, dx, dy = math.cos(self.angle), math.sin(self.angle), x - self.cx, y - self.cy
        return self.cx + dx * c + dy * s, self.cy - dx * s + dy * c

    def to_page(self, x: float, y: float) -> tuple[float, float]:
        c, s, dx, dy = math.cos(self.angle), math.sin(self.angle), x - self.cx, y - self.cy
        return self.cx + dx * c - dy * s, self.cy + dx * s + dy * c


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
    style_len: int = 0  # độ dài đoạn chữ đang quyết định kiểu chữ của ô (đoạn dài nhất thắng)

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
    limit: float = 0.0  # mép phải tối đa của cột chứa mục này; 0 là mép phải của trang
    aligned: bool = False  # số trang canh lề phải thẳng cột với các mục khác cùng cột

    @property
    def title(self) -> str:
        """Các dòng ghép lại. Dòng kết thúc bằng gạch nối trong từ ghép thì nối liền, không thêm khoảng trắng."""
        out = self.lines[0].text.strip()
        for c in self.lines[1:]:
            t = c.text.strip()
            joiner = (
                "" if out.endswith("-") and out[-2:-1].isalpha() and t[:1].islower() or is_cjk(out[-1:]) or is_cjk(t[:1]) else " "
            )  # chỗ nối có chữ Nhật: không dấu cách
            out += joiner + t
        return out


@dataclass
class Heading:
    """Dòng chỉ có tên (ví dụ "Contents"), không số trang."""

    line: Cell
    limit: float = 0.0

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
    aligned: bool  # mọi cột có số trang canh lề phải thẳng cột; sai thì số trang đi liền sau tên mục (bám khoảng cách `gap`)
    gap: float  # khoảng cách tên mục tới số trang ở trang gốc (trung vị)
    right_limit: float  # mép phải tối đa của chữ (đối xứng với mép trái của vùng chữ)
    texts: dict[str, str] = field(default_factory=dict)  # bản dịch theo khóa của `keyed`
    links: list[dict] = field(default_factory=list)  # liên kết của trang gốc (get_links), để gắn lại sau khi dựng lại
    frame: Frame = field(default_factory=Frame)  # trang scan nghiêng: tọa độ của mọi ô đã được chỉnh thẳng theo khung này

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
    serif = bool(flags & 4) or ("sans" not in name and any(k in name for k in SERIF_HINTS))
    return serif, bold, italic, color


def dot_count(text: str) -> int:
    return text.count(".") + text.count("·") + text.count("・") + 2 * text.count("‥") + 3 * text.count("…")


def _pieces(span: dict, words) -> list[tuple[str, float, float, bool]]:
    """Một đoạn chữ thành các mảnh (chữ, x0, x1, là chấm dẫn). Chấm dẫn dính trong đoạn (sau tên mục, trước số trang) được tách ra bằng vị
    trí từng từ."""
    text = span["text"]
    x0, y0, x1, y1 = span["bbox"]
    if LEADER_RE.match(text) and dot_count(text) >= 3:
        return [(text, x0, x1, True)]
    runs = [m for m in DOTRUN_RE.finditer(text) if dot_count(m.group()) >= 3]
    if not runs:
        return [(text, x0, x1, False)]
    m = max(runs, key=lambda r: dot_count(r.group()))
    inside = sorted(
        (w for w in words() if x0 - 0.5 <= (w[0] + w[2]) / 2 <= x1 + 0.5 and y0 - 1 <= (w[1] + w[3]) / 2 <= y1 + 1), key=lambda w: w[0]
    )
    dotted = [i for i, w in enumerate(inside) if DOT_WORD_RE.match(w[4])]
    if not dotted:
        return [(text, x0, x1, False)]
    first, last = dotted[0], dotted[-1]
    out = []
    before, after = text[: m.start()].strip(), text[m.end() :].strip()
    if before:
        out.append((before, x0, max((w[2] for w in inside[:first]), default=x0), False))
    out.append((m.group().strip(), inside[first][0], inside[last][2], True))
    if after:
        out.append((after, min((w[0] for w in inside[last + 1 :]), default=x1), x1, False))
    return out


MAX_TILT = 0.2  # rad (khoảng 11 độ): lệch hơn mức này so với hướng chung của trang là chữ dọc hay chữ chéo, bỏ qua
MIN_SKEW = 0.003  # rad (khoảng 0,17 độ): nhỏ hơn thì coi là thẳng


def page_frame(page) -> Frame:
    """Khung thẳng của trang: hướng dòng chữ trung vị (scan hay bị nghiêng chừng 0,2 đến 2 độ)."""
    angles = [
        math.atan2(line["dir"][1], line["dir"][0])
        for b in page.get_text("dict").get("blocks", [])
        if b.get("type") == 0
        for line in b["lines"]
        if len("".join(sp["text"] for sp in line["spans"]).strip()) >= 4 and line["dir"][0] > 0.9
    ]
    angle = statistics.median(angles) if angles else 0.0
    if abs(angle) < MIN_SKEW:
        return Frame(0.0, page.rect.width / 2, page.rect.height / 2)
    return Frame(angle, page.rect.width / 2, page.rect.height / 2)


def read_cells(page, deskew: bool = False) -> list[Cell]:
    """Các ô chữ của trang. `deskew`: trang scan, chỉnh thẳng theo hướng dòng chữ chung (khung `page_frame`); tọa độ ô là tọa độ thẳng."""
    frame = page_frame(page) if deskew else Frame(0.0, page.rect.width / 2, page.rect.height / 2)
    tilted = frame.angle != 0.0
    spans = []
    for block in page.get_text("dict").get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block["lines"]:
            dx, dy = line.get("dir", (1, 0))
            if tilted:
                if abs(math.atan2(dy, dx) - frame.angle) > MAX_TILT:  # chữ dọc hoặc chéo
                    continue
            elif dy != 0:  # chữ dọc
                continue
            for s in line["spans"]:
                if s["text"].strip() and s["size"] > 1:
                    if deskew and not ALNUM_RE.search(s["text"]) and not (LEADER_RE.match(s["text"]) and dot_count(s["text"]) >= 3):
                        continue  # lớp chữ OCR hay chen ký tự rác ("—_", "=.") giữa tên mục và số trang
                    spans.append(s)

    def geometry(s: dict) -> tuple[float, float, float, float, float]:
        """(x0, y0, x1, y1, đường cơ sở) trong khung thẳng."""
        if not tilted:
            return (*s["bbox"], s["origin"][1])
        ox, oy = frame.to_straight(*s["origin"])
        width = (s["bbox"][2] - s["bbox"][0]) / math.cos(frame.angle)
        return ox, oy - s.get("ascender", 0.9) * s["size"], ox + width, oy - s.get("descender", -0.25) * s["size"], oy

    geo = {id(s): geometry(s) for s in spans}
    spans.sort(key=lambda s: (round(geo[id(s)][4] / 2), geo[id(s)][0]))
    cache: list = []

    def words():  # từ và vị trí của cả trang, chỉ đọc khi có đoạn chữ cần tách chấm dẫn
        if not cache:
            cache.append(page.get_text("words"))
        return cache[0]

    cells: list[Cell] = []
    for s in spans:
        x0s, y0s, x1s, y1s, base = geo[id(s)]
        serif, bold, italic, color = _style(s)
        for text, x0, x1, leader in (
            _pieces(s, words) if not tilted else [(s["text"], x0s, x1s, bool(LEADER_RE.match(s["text"]) and dot_count(s["text"]) >= 3))]
        ):
            last = cells[-1] if cells else None
            if (
                last
                and last.leader == leader
                and abs(last.base - base) < ROW_TOLERANCE * s["size"]
                and -0.3 * s["size"] <= x0 - last.x1 < MERGE_GAP * s["size"]
            ):
                joiner = (
                    " "
                    if x0 - last.x1 > 0.12 * s["size"]
                    and not last.text.endswith(" ")
                    and not text.startswith(" ")
                    and not (is_cjk(last.text[-1:]) or is_cjk(text[:1]))
                    else ""
                )
                last.text += joiner + text
                last.x1, last.y0, last.y1 = max(last.x1, x1), min(last.y0, y0s), max(last.y1, y1s)
                if len(text.strip()) > last.style_len:  # chữ nghiêng/đậm xen một vài ký tự không đổi kiểu của cả tên mục
                    last.serif, last.bold, last.italic, last.color, last.style_len = serif, bold, italic, color, len(text.strip())
                continue
            cells.append(Cell(text, x0, x1, y0s, y1s, base, s["size"], serif, bold, italic, color, leader, style_len=len(text.strip())))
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
    found = [
        d
        for d in drawings
        if d["rect"].y0 >= top - 0.5
        and d["rect"].y1 <= bottom + 0.5
        and d["rect"].x0 >= t.x1 - 0.5
        and d["rect"].x1 <= p.x0 + 0.5
        and d["rect"].height <= 0.5 * t.size + 0.5
    ]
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
    return Cell(
        "",
        x0,
        x1,
        min(d["rect"].y0 for d in used),
        max(d["rect"].y1 for d in used),
        t.base,
        t.size,
        t.serif,
        t.bold,
        t.italic,
        cast(tuple[float, float, float], tuple(color)),  # RGB: three channels
        True,
        True,
        pitch,
        radius,
    )


def rows_of(cells: list[Cell]) -> list[list[Cell]]:
    rows: list[list[Cell]] = []
    for c in sorted(cells, key=lambda c: (c.base, c.x0)):
        if rows and abs(rows[-1][0].base - c.base) < ROW_TOLERANCE * max(c.size, rows[-1][0].size):
            rows[-1].append(c)
        else:
            rows.append([c])
    return [sorted(r, key=lambda c: c.x0) for r in rows]


def clean_page(text: str) -> str:
    """Số trang không có dấu câu thừa ở cuối ("7." do OCR)."""
    return unicodedata.normalize("NFKC", text.strip()).rstrip(".,;:")


def page_value(text: str) -> int | None:
    """Giá trị để so thứ tự số trang: số La Mã (trang đầu sách) đứng trước mọi số Ả Rập."""
    if text.isdigit():
        return int(text)
    m = APPENDIX_PAGE_RE.match(text)
    if m:  # trang phụ lục (A-1, B-4) đứng sau mọi số Ả Rập, theo chữ cái rồi số
        return 100000 * (ord(m.group(1)[0]) - 64) + int(m.group(2))
    s = text.lower()
    if not all(ch in ROMAN for ch in s):
        return None
    total = 0
    for i, ch in enumerate(s):
        v = ROMAN[ch]
        total += -v if i + 1 < len(s) and ROMAN[s[i + 1]] > v else v
    return total - 10000


def _parse_row(row: list[Cell], tolerant: bool = False) -> tuple[str, Cell | None, Cell | None, Cell | None, Cell | None]:
    """(loại, số mục, ô tên, số trang, chấm dẫn). Loại: entry | title | folio | bad.
    `tolerant` (lớp chữ OCR): số mục là ô ngắn bất kỳ đứng trước tên khi dòng có đủ ba phần, vì OCR hay đọc "1.2" thành "Ie"."""
    leader = next((c for c in row if c.leader), None)
    cells = [c for c in row if not c.leader]
    if leader and len(cells) < 2:
        return "bad", None, None, None, None
    page = None
    if len(cells) >= 2 and (
        PAGE_RE.match(clean_page(cells[-1].text)) or (tolerant and len(cells) >= 3 and len(cells[-1].text.strip()) <= 4)
    ):
        page = cells.pop()
    number = None
    if len(cells) >= 2 and (
        NUMBER_RE.match(unicodedata.normalize("NFKC", cells[0].text.strip()))
        or (
            page is not None
            and len(cells) == 2
            and (LOOSE_NUMBER_RE.match(cells[0].text.strip()) or (tolerant and len(cells[0].text.strip()) <= 4))
        )
    ):
        number = cells.pop(0)
    if not cells and page is not None and number is None:
        return "folio", None, None, None, None
    if len(cells) != 1 or not LETTERS_RE.search(cells[0].text):
        return (
            ("folio", None, None, None, None) if len(row) == 1 and PAGE_RE.match(row[0].text.strip()) else ("bad", None, None, None, None)
        )
    return ("entry" if page else "title"), number, cells[0], page, leader


def _columns(cells: list[Cell], width: float) -> list[tuple[list[Cell], float]]:
    """Các cột của trang: [(ô trong cột, mép phải tối đa)]. Hai cột khi nhiều dòng có từ hai ô trở lên nằm ở nửa phải
    (số mục và tên, hoặc tên và số trang); mục lục một cột chỉ có số trang ở nửa phải."""
    left_margin = min(c.x0 for c in cells)
    mid = COLUMN_START * width
    by_row: dict[int, list[Cell]] = {}
    for c in cells:
        if c.x0 >= mid and not c.leader:
            by_row.setdefault(round(c.base), []).append(c)
    starts = [min(c.x0 for c in row) for row in by_row.values() if len(row) >= 2]
    if len(starts) >= 4:
        boundary = min(starts) - 1
        left = [c for c in cells if c.x0 < boundary]
        right = [c for c in cells if c.x0 >= boundary]
        if left and right:
            return [(left, boundary - 6), (right, _right_limit(right, width, left_margin))]
    return [(cells, _right_limit(cells, width, left_margin))]


def _right_limit(cells: list[Cell], width: float, left_margin: float) -> float:
    """Mép phải tối đa của chữ: đối xứng với lề trái. Mục lục tiếng Nhật (Word) có số trang nằm ngoài lề đối xứng, nên với chữ CJK không hẹp
    hơn chữ thật; tiếng Anh giữ mép đối xứng (chữ đầu trang canh phải không được đè số trang)."""
    limit = width - left_margin
    return max(limit, max(c.x1 for c in cells)) if any(has_cjk(c.text) for c in cells) else limit


def _scan(cells: list[Cell], page, limit: float, tolerant: bool = False):
    """Duyệt các dòng của một cột: (mục, tiêu đề, chữ đầu cuối trang, số dòng không hiểu được)."""
    entries: list[Entry] = []
    headings: list[Heading] = []
    running: list[Heading] = []  # chữ đầu trang và cuối trang: dịch phần chữ, số trang đi kèm giữ nguyên
    pending: list[tuple[Cell | None, Cell]] = []  # dòng chỉ có tên đang chờ dòng tiếp hoặc số trang
    bad = 0

    def flush():
        for _, line in pending:
            headings.append(Heading(line, limit))
        pending.clear()

    def near(prev: Cell, nxt: Cell) -> bool:
        if not 0 < nxt.base - prev.base <= CONTINUATION_PITCH * max(prev.size, nxt.size) or TITLE_RE.fullmatch(prev.text.strip()):
            return False  # tiêu đề trang ("Contents", "目次") đứng riêng, không phải dòng đầu của một mục
        if nxt.x0 >= prev.x0 - 1:
            return True
        # mục lục tiếng Nhật: dòng tiếp quay về lề trái của cấp trên, nên có thể lệch trái tới vài em so với dòng đầu (thụt lề theo cấp)
        return (has_cjk(prev.text) or has_cjk(nxt.text)) and prev.x0 - nxt.x0 <= HANGING_INDENT * prev.size

    for row in rows_of(cells):
        kind, number, title, page_cell, leader = _parse_row(row, tolerant)
        top = row[0].base < MARGIN_BAND * page.rect.height
        bottom = row[0].base > (1 - MARGIN_BAND) * page.rect.height and kind != "entry"  # mục cuối trang có thể nằm sát dải dưới
        if top or bottom:
            flush()
            running += [Heading(c, limit) for c in row if LETTERS_RE.search(c.text) and not PAGE_RE.match(c.text.strip())]
            continue
        if kind == "folio":
            continue
        if kind == "bad":
            flush()
            bad += 1
            continue
        # what is left is an "entry" or a "title" row: it has its title cell, and an "entry" its page cell (`_parse_row`)
        title = cast(Cell, title)
        if pending and number is None and near(pending[-1][1], title):
            if kind == "entry":
                entries.append(Entry(pending[0][0], [t for _, t in pending] + [title], cast(Cell, page_cell), leader, limit))
                pending.clear()
            else:
                pending.append((None, title))
            continue
        flush()
        if kind == "entry":
            entries.append(Entry(number, [title], cast(Cell, page_cell), leader, limit))
        else:
            pending.append((number, title))
    flush()
    return entries, headings, running, bad


def parse_page(page, index: int, min_entries: int | None = None, deskew: bool = False) -> TocPage | None:
    """TocPage nếu trang là mục lục, ngược lại None. `min_entries` hạ ngưỡng số mục (trang sát một trang mục lục đã nhận ra).
    `deskew`: trang scan (lớp chữ OCR), chỉnh thẳng theo hướng dòng chữ chung."""
    cells = read_cells(page, deskew)
    if len(cells) < 4:
        return None
    entries: list[Entry] = []
    headings: list[Heading] = []
    running: list[Heading] = []
    bad = 0
    columns = _columns(cells, page.rect.width)
    for col_cells, limit in columns:
        e, h, r, b = _scan(col_cells, page, limit, deskew)
        col_aligned = len(e) >= 4 and max(x.page.x1 for x in e) - min(x.page.x1 for x in e) <= ALIGNED_SPREAD
        for x in e:
            x.aligned = col_aligned
        entries += e
        headings += h
        running += r
        bad += b

    need = min_entries or (SHORT_ENTRIES if any(TITLE_RE.search(h.title) for h in headings + running) else MIN_ENTRIES)
    if (
        bad > max(1, len(entries) // (4 if deskew else 10))
        or len(entries) < need
        or len(headings) > max(3, MAX_HEADING_SHARE * len(entries))
    ):
        return None
    values = [page_value(clean_page(e.page.text)) for e in entries]
    if deskew:  # OCR đọc sai vài số trang: bỏ những số không đọc được thay vì loại cả trang
        values = [v for v in values if v is not None]
    if any(v is None for v in values) or len(values) < need:
        return None
    steps = list(zip(values, values[1:]))
    if sum(b >= a for a, b in steps) < (OCR_MONOTONIC_SHARE if deskew else MONOTONIC_SHARE) * len(steps) or len(set(values)) < min(
        3, len(entries)
    ):
        return None

    headings += running
    frame = page_frame(page) if deskew else Frame()
    if frame.angle == 0.0 and any(e.leader is None for e in entries):
        drawings = page.get_drawings()
        for e in entries:
            if e.leader is None:
                e.leader = vector_leader(drawings, e)
    gap = statistics.median(e.page.x0 - e.lines[-1].x1 for e in entries)
    return TocPage(
        index,
        page.rect.width,
        page.rect.height,
        entries,
        headings,
        all(e.aligned for e in entries),
        max(gap, 2.0),
        columns[-1][1],
        frame=frame,
    )
