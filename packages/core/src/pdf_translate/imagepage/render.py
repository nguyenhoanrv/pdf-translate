"""Vẽ lại trang ảnh: xóa chữ gốc rồi vẽ chữ dịch đúng kiểu, vừa vật chứa, và xuất PDF mono và song ngữ.

Ảnh gốc của trang giữ nguyên byte (thường là JPEG); chỗ chữ bị xóa được phủ bằng các mảng ảnh nhỏ không nén (PNG) đúng
tại khung từng dòng, nên file không phình và không phải nén lại cả trang. Chữ dịch là chữ thật (font Noto nhúng), chọn và
tìm kiếm được. Mỗi khối được xếp theo thứ tự: giữ cỡ chữ và nới khung trong vật chứa, rồi giảm cỡ chữ từng bước tới 70%.
Sau khi vẽ có bước kiểm: chữ ra ngoài vật chứa, đè khối khác hoặc nhỏ hơn 70% đều thành cảnh báo trong kết quả.
"""

import re
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np

from .. import resource_path
from .layout import FONT_FILES, Block, PageLayout
from .vision import PageScan

MIN_SCALE = 0.70  # cỡ chữ dịch không nhỏ hơn 70% cỡ gốc
SCALE_STEP = 0.03
ASCENT, DESCENT = 0.80, 0.25  # phần chữ nhô lên trên và xuống dưới đường cơ sở, theo em, để ước khung chữ
WIDTH_STEPS = 10  # số mức bề rộng thử khi nới khung
STRONG_DIST = 50  # điểm ảnh lệch màu nền vật chứa từ mức này (và nằm ngoài vùng phẳng) là vật cản thật: chữ, biểu tượng, viền đậm
WEAK_DIST = 12  # lệch nhẹ hơn chỉ là vật cản khi tạo thành đường dài (gạch phân cách)
LINE_RUN = 40  # chiều dài tối thiểu (px) của đường kẻ mảnh tính là vật cản
BAD_SHARE = 0.0015  # khung chữ được phép chạm tối đa ngần này điểm vật cản (nhiễu)
FONT_NAMES = {("sans", False): "NotoSans", ("sans", True): "NotoSansBold", ("serif", False): "NotoSerif", ("serif", True): "NotoSerifBold"}
TAGS = re.compile(r"<[^>]+>")


class Fonts:
    """Bốn font Noto: đo bề rộng chữ và nhúng vào trang."""

    def __init__(self):
        import pymupdf

        self.files = {k: str(resource_path("data", "fonts", f)) for k, f in FONT_FILES.items()}
        self.measure = {k: pymupdf.Font(fontfile=p) for k, p in self.files.items()}

    def width(self, text: str, key: tuple[str, bool], size: float) -> float:
        return self.measure[key].text_length(text, fontsize=size)  # pyright: ignore[reportArgumentType] - pymupdf annotates fontsize as int; it takes any number

    def install(self, page, keys) -> None:
        for k in keys:
            page.insert_font(fontname=FONT_NAMES[k], fontfile=self.files[k])


@dataclass
class DrawnBlock:
    block: int
    rect: tuple[float, float, float, float]  # khung chữ đã vẽ (px)
    size_px: float
    scale: float  # cỡ chữ đã vẽ / cỡ chữ gốc
    lines: int
    text: str


@dataclass
class Placement:
    drawn: DrawnBlock
    lines: list[list[tuple[str, bool]]]
    starts: list[float]  # x bắt đầu của từng dòng (px)
    first_baseline: float
    pitch: float
    size: float
    warning: str | None


@dataclass
class PageRender:
    page: int  # chỉ số trang từ 0
    drawn: list[DrawnBlock] = field(default_factory=list)
    kept: list[tuple[int, int, int, int]] = field(default_factory=list)  # khung mực các khối giữ nguyên ảnh gốc
    warnings: list[dict] = field(default_factory=list)
    erased: int = 0


def normalize(text: str) -> str:
    return re.sub(r"\s+", " ", TAGS.sub("", text)).strip().casefold()


def parse_words(text: str, base_bold: bool) -> list[tuple[str, bool]]:
    """Tách bản dịch thành (từ, đậm); phần nằm giữa <b>…</b> là đậm, các thẻ khác bị bỏ."""
    out: list[tuple[str, bool]] = []
    bold = base_bold
    for part in re.split(r"(</?b>)", text.replace("\n", " ")):
        if part == "<b>":
            bold = True
        elif part == "</b>":
            bold = base_bold
        else:
            out += [(w, bold) for w in TAGS.sub("", part).split()]
    return out


def wrap(
    words: list[tuple[str, bool]], max_w: float, size: float, family: str, fonts: Fonts
) -> tuple[list[list[tuple[str, bool]]], list[float], bool]:
    """Ngắt từ greedy theo bề rộng `max_w`. Trả về (các dòng, bề rộng từng dòng, có từ đơn nào rộng hơn max_w)."""
    space = fonts.width(" ", (family, False), size)
    lines: list[list[tuple[str, bool]]] = [[]]
    widths = [0.0]
    too_wide = False
    for word, bold in words:
        w = fonts.width(word, (family, bold), size)
        if w > max_w:
            too_wide = True
        add = w if not lines[-1] else space + w
        if lines[-1] and widths[-1] + add > max_w:
            lines.append([])
            widths.append(0.0)
            add = w
        lines[-1].append((word, bold))
        widths[-1] += add
    return lines, widths, too_wide


# --------------------------------------------------------------------------------------------------------------------
# Xóa chữ


def erase(scan: PageScan, layout: PageLayout, edited: set[int]) -> tuple[np.ndarray, list[tuple[int, int, int, int]]]:
    """Ảnh đã xóa chữ của các khối `edited` và danh sách khung (px) từng mảng đã sửa (một mảng cho mỗi dòng).

    Vật chứa phẳng: tô khung dòng (nới vài pixel cho hết viền mờ của chữ) bằng màu nền. Vật chứa không phẳng: inpaint OpenCV
    trên điểm ảnh giống chữ. Khung mực của các khối giữ nguyên ảnh gốc không bị tô."""
    img = scan.image
    height, width = img.shape[:2]
    cleaned = img.copy()
    keep = np.zeros((height, width), bool)
    for b in layout.blocks:
        if b.id not in edited:
            for x0, y0, x1, y1 in b.ink_boxes:
                keep[max(0, y0) : y1, max(0, x0) : x1] = True
    containers = {c.id: c for c in layout.containers}
    inpaint = np.zeros((height, width), np.uint8)
    patches: list[tuple[int, int, int, int]] = []
    for b in layout.blocks:
        if b.id not in edited:
            continue
        flat = containers.get(b.container) is not None and containers[b.container].flat
        bg = np.array(b.style.bg[::-1], np.uint8)
        pad = max(3, int(round(0.1 * b.style.size_px)))
        for x0, y0, x1, y1 in b.ink_boxes:
            px0, py0, px1, py1 = max(0, x0 - pad), max(0, y0 - pad), min(width, x1 + pad), min(height, y1 + pad)
            region = ~keep[py0:py1, px0:px1]
            if flat:
                cleaned[py0:py1, px0:px1][region] = bg
            else:
                crop = img[py0:py1, px0:px1].astype(np.float32)
                text_like = np.linalg.norm(crop - bg.astype(np.float32), axis=2) > 25
                m = cv2.dilate((text_like & region).astype(np.uint8) * 255, np.ones((5, 5), np.uint8))
                inpaint[py0:py1, px0:px1] |= m  # pyright: ignore[reportOperatorIssue] - cv2 returns MatLike, an ndarray at runtime
            patches.append((px0, py0, px1, py1))
    if inpaint.any():
        cleaned = cv2.inpaint(cleaned, inpaint, 3, cv2.INPAINT_TELEA)
    return cleaned, patches


# --------------------------------------------------------------------------------------------------------------------
# Xếp chữ


def _inflate(r: tuple[float, float, float, float], d: float) -> tuple[float, float, float, float]:
    return (r[0] - d, r[1] - d, r[2] + d, r[3] + d)


def _intersects(a, b) -> bool:
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


class _Placer:
    """Chọn cỡ chữ, bề rộng và số dòng cho từng khối sao cho khung chữ nằm trong vật chứa và không đè gì."""

    def __init__(self, scan: PageScan, layout: PageLayout, fonts: Fonts):
        self.scan, self.layout, self.fonts = scan, layout, fonts
        self.height, self.width = scan.image.shape[:2]
        self.containers = {c.id: c for c in layout.containers}
        self.occupied: list[tuple[float, float, float, float]] = []
        self.fixed: list[tuple[int, tuple[float, float, float, float]]] = []  # (id khối, khung mực) để kiểm trên nền không phẳng
        self._obstacles: dict[int, np.ndarray] = {}
        self._blur = cv2.GaussianBlur(scan.image, (0, 0), 1.0)
        self._wide_blur = cv2.GaussianBlur(scan.image, (0, 0), 12.0)
        # vùng nội dung của trang: chữ trên nền trang không được nới vào lề, lề phải và lề dưới bằng lề trái của chữ gốc (không hẹp hơn chữ
        # gốc đang chiếm)
        left = min((b.bbox_px[0] for b in layout.blocks), default=0)
        right = max((b.bbox_px[2] for b in layout.blocks), default=self.width)
        bottom = max((b.bbox_px[3] for b in layout.blocks), default=self.height)
        self.content = (left, 0, max(self.width - left, right), max(self.height - left, bottom))

    def _obstacle_map(self, container) -> np.ndarray:
        """Vật cản thật trong vật chứa phẳng: điểm ngoài vùng phẳng lệch màu mạnh, cộng đường kẻ dài lệch nhẹ (gạch phân cách)."""
        cached = self._obstacles.get(container.id)
        if cached is not None:
            return cached
        color = np.array(container.color[::-1], np.uint8)
        diff = cv2.absdiff(self._blur, np.broadcast_to(color, self._blur.shape)).max(axis=2)
        outside = ~container.mask
        strong = outside & (diff > STRONG_DIST)
        # đường kẻ mảnh: lệch so với vùng lân cận (nền dốc màu dần như gradient hay lớp mờ trên ảnh không tạo ra đường)
        local = cv2.absdiff(self._blur, self._wide_blur).max(axis=2)
        weak = ((outside & (diff > WEAK_DIST) & (local > WEAK_DIST // 2)).astype(np.uint8)) * 255
        lines = cv2.morphologyEx(weak, cv2.MORPH_OPEN, np.ones((1, LINE_RUN), np.uint8)) | cv2.morphologyEx(  # pyright: ignore[reportOperatorIssue] - cv2 returns MatLike, an ndarray at runtime
            weak, cv2.MORPH_OPEN, np.ones((LINE_RUN, 1), np.uint8)
        )
        result = strong | (lines > 0)
        self._obstacles[container.id] = result
        return result

    def _clear(self, b: Block, rect, own: np.ndarray | None, margin: float, gap: float) -> bool:
        """Khung `rect` (px) nằm trong vật chứa, không chạm vật cản thật (trừ chữ gốc của chính khối), không chạm khung đã vẽ."""
        x0, y0, x1, y1 = rect
        container = self.containers.get(b.container)
        if x0 < 0 or y0 < 0 or x1 > self.width or y1 > self.height:
            return False
        if (container is None or container.is_page) and (x1 > self.content[2] or y1 > self.content[3]):
            return False
        for o in self.occupied:
            if _intersects(_inflate(rect, 1), o):
                return False
        if container is not None and container.flat and not container.is_page:
            cx0, cy0, cx1, cy1 = container.bbox_px
            if x0 < cx0 + margin or y0 < cy0 + margin or x1 > cx1 - margin or y1 > cy1 - margin:
                return False
        if container is not None and container.flat:
            for other in self.containers.values():
                if other is container or not other.flat or other.is_page:
                    continue
                ox0, oy0, ox1, oy1 = other.bbox_px
                if (
                    ox0 <= container.bbox_px[0]
                    and oy0 <= container.bbox_px[1]
                    and ox1 >= container.bbox_px[2]
                    and oy1 >= container.bbox_px[3]
                ):
                    continue  # vật chứa bao ngoài
                inter = (min(ox1, container.bbox_px[2]) - max(ox0, container.bbox_px[0])) * (
                    min(oy1, container.bbox_px[3]) - max(oy0, container.bbox_px[1])
                )
                if inter > 0.25 * (container.bbox_px[2] - container.bbox_px[0]) * (container.bbox_px[3] - container.bbox_px[1]):
                    # hai vùng phẳng chồng lên nhau nhiều (ô bảng cùng màu loang qua nhau): cùng một vùng nhìn thấy, không phải vật cản
                    continue
                if _intersects(rect, other.bbox_px):
                    return False
            ix0, iy0 = max(0, int(np.floor(x0 - gap))), max(0, int(np.floor(y0 - gap)))
            ix1, iy1 = min(self.width, int(np.ceil(x1 + gap))), min(self.height, int(np.ceil(y1 + gap)))
            sub = self._obstacle_map(container)[iy0:iy1, ix0:ix1]
            if own is not None:
                sub = sub & ~own[iy0:iy1, ix0:ix1]
            return sub.sum() <= BAD_SHARE * max(1, sub.size)  # pyright: ignore[reportReturnType] - numpy comparison gives numpy.bool_, used as a truth value
        # vật chứa không phẳng: không có bản đồ vật cản, chỉ kiểm khung mực của các khối khác
        return not any(_intersects(_inflate(rect, 1), box) for bid, box in self.fixed if bid != b.id)

    def _own_mask(self, b: Block, pad: int) -> np.ndarray:
        own = np.zeros((self.height, self.width), bool)
        for x0, y0, x1, y1 in b.ink_boxes:
            own[max(0, y0 - pad) : y1 + pad, max(0, x0 - pad) : x1 + pad] = True
        return own

    def _fit_for(self, b: Block, words: list[tuple[str, bool]]) -> "_Fit":
        """Số đo của khối `b` dùng chung cho mọi lần thử xếp chữ: vùng được nới tới, các bề rộng cần thử, mặt nạ chữ gốc."""
        size0 = b.style.size_px
        x0, y0, x1, y1 = b.bbox_px
        w0 = max(1.0, x1 - x0)
        cx = (x0 + x1) / 2
        n0 = len(b.lines)
        container = self.containers.get(b.container)
        middle = (
            n0 == 1
            and container is not None
            and container.flat
            and not container.is_page
            and abs((y0 + y1) / 2 - (container.bbox_px[1] + container.bbox_px[3]) / 2)
            <= 0.08 * (container.bbox_px[3] - container.bbox_px[1])
        )
        own = self._own_mask(b, max(3, int(0.12 * size0))) if container is not None and container.flat else None
        margin = max(2.0, 0.1 * size0)
        gap = max(3.0, 0.12 * size0)  # khoảng cách tối thiểu tới vật cản
        area = container.bbox_px if container is not None and container.flat and not container.is_page else self.content
        if b.align == "center":
            max_w = 2 * min(cx - area[0], area[2] - cx) - 2 * margin
        elif b.align == "right":
            max_w = x1 - area[0] - margin
        else:
            max_w = area[2] - x0 - margin
        max_w = max(w0, max_w)
        widths_to_try = sorted(set(float(w) for w in np.linspace(w0, max_w, WIDTH_STEPS)))
        return _Fit(words, size0, n0, cx, middle, own, margin, gap, max_w, widths_to_try)

    def _attempt(self, b: Block, fit: "_Fit", scale: float, max_lines: int | None):
        """Cách xếp đầu tiên (theo bề rộng tăng dần) ở cỡ `scale` mà khung chữ không chạm vật cản, hoặc None."""
        x0, x1 = b.bbox_px[0], b.bbox_px[2]
        size = fit.size0 * scale
        pitch = b.pitch_px * scale if fit.n0 > 1 else 1.25 * size
        for W in fit.widths:
            lines, line_w, too_wide = wrap(fit.words, W, size, b.style.font, self.fonts)
            if too_wide or (max_lines is not None and len(lines) > max_lines):
                continue
            n = len(lines)
            first = b.baseline_px - (n - 1) * pitch / 2 if fit.middle else b.baseline_px
            w = max(line_w)
            if b.align == "center":
                rx0, rx1 = fit.cx - w / 2, fit.cx + w / 2
            elif b.align == "right":
                rx0, rx1 = x1 - w, x1
            else:
                rx0, rx1 = x0, x0 + w
            rect = (rx0, first - ASCENT * size, rx1, first + (n - 1) * pitch + DESCENT * size)
            if self._clear(b, rect, fit.own, fit.margin, fit.gap):
                return size, lines, line_w, first, pitch, rect
        return None

    def _first_fit(self, b: Block, fit: "_Fit"):
        scales = [1.0 - SCALE_STEP * k for k in range(int((1 - MIN_SCALE) / SCALE_STEP) + 1)]
        for max_lines in (fit.n0, None):  # trước hết giữ số dòng gốc (giảm cỡ chữ nếu cần), rồi mới cho thêm dòng
            for scale in scales:
                found = self._attempt(b, fit, scale, max_lines)
                if found:
                    return found
        return None

    def _overflow(self, b: Block, fit: "_Fit"):
        """Cách xếp khi không vừa dù ở 70%: cỡ 70%, bề rộng tối đa, ngắt dòng."""
        x0, x1 = b.bbox_px[0], b.bbox_px[2]
        scale = MIN_SCALE
        size = fit.size0 * scale
        pitch = b.pitch_px * scale if fit.n0 > 1 else 1.25 * size
        lines, line_w, _ = wrap(fit.words, fit.max_w, size, b.style.font, self.fonts)
        n = len(lines)
        first = b.baseline_px - (n - 1) * pitch / 2 if fit.middle else b.baseline_px
        w = max(line_w)
        rx0 = fit.cx - w / 2 if b.align == "center" else (x1 - w if b.align == "right" else x0)
        return size, lines, line_w, first, pitch, (rx0, first - ASCENT * size, rx0 + w, first + (n - 1) * pitch + DESCENT * size)

    def place(self, b: Block, text: str) -> Placement | None:
        """Chọn cách xếp chữ cho khối `b`; None khi bản dịch không có từ nào."""
        words = parse_words(text, b.style.bold)
        if not words:
            return None
        fit = self._fit_for(b, words)
        found = self._first_fit(b, fit)
        warning = None
        if not found:  # không vừa dù ở 70%: vẽ ở 70% với bề rộng tối đa và ngắt dòng, ghi cảnh báo
            found = self._overflow(b, fit)
            warning = "overflow"
        size, lines, line_w, first, pitch, rect = found
        x0, x1 = b.bbox_px[0], b.bbox_px[2]
        starts: list[float]
        if b.align == "center":
            starts = [fit.cx - lw / 2 for lw in line_w]
        elif b.align == "right":
            starts = [x1 - lw for lw in line_w]
        else:
            starts = [x0] * len(lines)
        drawn = DrawnBlock(b.id, rect, size, size / fit.size0, len(lines), " ".join(w for line in lines for w, _ in line))
        self.occupied.append(rect)
        return Placement(drawn, lines, starts, first, pitch, size, warning)


@dataclass
class _Fit:
    """Số đo của một khối dùng chung cho mọi lần thử xếp chữ (xem `_Placer.place`)."""

    words: list[tuple[str, bool]]
    size0: float
    n0: int
    cx: float
    middle: bool
    own: np.ndarray | None
    margin: float
    gap: float
    max_w: float
    widths: list[float]


def verify(scan: PageScan, layout: PageLayout, render: PageRender) -> None:
    """Kiểm sau khi vẽ: khung chữ không ra ngoài vật chứa hay trang, không đè khung khác, cỡ chữ ≥ 70% cỡ gốc."""
    height, width = scan.image.shape[:2]
    containers = {c.id: c for c in layout.containers}
    blocks = {b.id: b for b in layout.blocks}
    for i, d in enumerate(render.drawn):
        b = blocks[d.block]
        x0, y0, x1, y1 = d.rect
        issues = []
        if d.scale < MIN_SCALE - 1e-6:
            issues.append("small_text")
        if x0 < -1 or y0 < -1 or x1 > width + 1 or y1 > height + 1:
            issues.append("outside_page")
        container = containers.get(b.container)
        if container is not None and container.flat:
            cx0, cy0, cx1, cy1 = container.bbox_px
            if x0 < cx0 - 1 or y0 < cy0 - 1 or x1 > cx1 + 1 or y1 > cy1 + 1:
                issues.append("outside_container")
        for other in render.drawn[i + 1 :]:
            if _intersects(d.rect, other.rect):
                issues.append(f"overlap_block_{other.block}")
        for kept in render.kept:
            if _intersects(d.rect, kept):
                issues.append("overlap_kept_text")
                break
        for issue in issues:
            render.warnings.append({"page": scan.index + 1, "block": d.block, "type": issue, "text": d.text[:60]})


def render_page(scan: PageScan, layout: PageLayout, outputs: dict[int, str], page, fonts: Fonts) -> PageRender:
    """Xóa chữ gốc của các khối có bản dịch khác nguồn rồi vẽ chữ dịch lên `page` (trang PyMuPDF của PDF đầu ra)."""
    render = PageRender(scan.index)
    edited = {b.id for b in layout.blocks if b.translate and outputs.get(b.id) and normalize(outputs[b.id]) != normalize(b.text)}
    render.kept = [ib for b in layout.blocks if b.id not in edited for ib in b.ink_boxes]
    cleaned, patches = erase(scan, layout, edited)
    render.erased = len(patches)
    for x0, y0, x1, y1 in patches:
        ok, png = cv2.imencode(".png", cleaned[y0:y1, x0:x1], [cv2.IMWRITE_PNG_COMPRESSION, 9])
        if ok:
            page.insert_image(_pt_rect(scan, (x0, y0, x1, y1)), stream=png.tobytes(), keep_proportion=False, overlay=True)

    placer = _Placer(scan, layout, fonts)
    placer.fixed = [(b.id, (x0 - 2, y0 - 2, x1 + 2, y1 + 2)) for b in layout.blocks for x0, y0, x1, y1 in b.ink_boxes]
    used: set[tuple[str, bool]] = set()
    plans = []
    for b in layout.blocks:
        if b.id not in edited:
            continue
        result = placer.place(b, outputs[b.id])
        if result is None:
            continue
        render.drawn.append(result.drawn)
        if result.warning:
            render.warnings.append({"page": scan.index + 1, "block": b.id, "type": result.warning, "text": result.drawn.text[:60]})
        plans.append((b, result))
        used |= {(b.style.font, bold) for line in result.lines for _, bold in line}
    fonts.install(page, used)
    sx, sy = scan.pt_per_px
    ox, oy = scan.origin
    for b, plan in plans:
        lines, starts, first, pitch, size = plan.lines, plan.starts, plan.first_baseline, plan.pitch, plan.size
        color = tuple(c / 255 for c in b.style.fg)
        family = b.style.font
        space = fonts.width(" ", (family, False), size)
        for i, line in enumerate(lines):
            x = starts[i]
            baseline = first + i * pitch
            runs: list[list] = []  # (bold, chữ) liền nhau cùng độ đậm
            for word, bold in line:
                if runs and runs[-1][0] == bold:
                    runs[-1][1].append(word)
                else:
                    runs.append([bold, [word]])
            for ri, (bold, ws) in enumerate(runs):
                text = " ".join(ws)
                page.insert_text(
                    (ox + x * sx, oy + baseline * sy), text, fontsize=size * sy, fontname=FONT_NAMES[(family, bold)], color=color
                )
                x += fonts.width(text, (family, bold), size) + (space if ri < len(runs) - 1 else 0.0)
    verify(scan, layout, render)
    return render


def _pt_rect(scan: PageScan, box):
    import pymupdf

    x0, y0, x1, y1 = scan.to_pt(box)
    return pymupdf.Rect(x0, y0, x1, y1)


# --------------------------------------------------------------------------------------------------------------------
# Xuất PDF


class OverlayWriter:
    """Ghi dần từng trang ảnh vào một bản sao của PDF rồi xuất mono và song ngữ.

    `base` là PDF để vẽ lên (mặc định chính `src`); với tài liệu trộn, `base` là kết quả BabelDOC của các trang có chữ, còn
    `src` là PDF gốc dùng cho cột trái của bản song ngữ."""

    def __init__(self, src: Path, base: Path | None = None):
        import pymupdf

        self.fonts = Fonts()
        self.original = pymupdf.open(str(src))
        self.doc = pymupdf.open(str(base or src))
        if len(self.doc) != len(self.original):
            raise RuntimeError(f"PDF nền có {len(self.doc)} trang, PDF gốc có {len(self.original)} trang")

    def render(self, scan: PageScan, layout: PageLayout, outputs: dict[int, str]) -> PageRender:
        return render_page(scan, layout, outputs, self.doc[scan.index], self.fonts)

    def save(self, mono: Path | None, dual: Path | None) -> None:
        import pymupdf

        try:
            self.doc.subset_fonts()
        except Exception:  # noqa: BLE001 - không subset được thì file chỉ nặng hơn
            pass
        if mono:
            self.doc.save(str(mono), garbage=3, deflate=True)
        if dual:
            both = pymupdf.open()
            for i in range(len(self.doc)):
                w, h = self.original[i].rect.width, self.original[i].rect.height
                page = both.new_page(width=2 * w, height=h)
                page.show_pdf_page(pymupdf.Rect(0, 0, w, h), self.original, i)
                page.show_pdf_page(pymupdf.Rect(w, 0, 2 * w, h), self.doc, i)
            both.save(str(dual), garbage=3, deflate=True)
            both.close()

    def close(self) -> None:
        self.doc.close()
        self.original.close()


def write_pdfs(
    src: Path, renders_input: dict[int, tuple[PageScan, PageLayout, dict[int, str]]], mono: Path | None, dual: Path | None
) -> dict[int, PageRender]:
    """PDF mono (cùng số trang, cùng khổ với `src`, trang ảnh đã xóa chữ và vẽ chữ dịch) và PDF song ngữ (gốc trái, dịch phải).

    Trang không nằm trong `renders_input` giữ nguyên như bản gốc. Trả về báo cáo vẽ theo trang."""
    writer = OverlayWriter(src)
    try:
        reports = {index: writer.render(scan, layout, outputs) for index, (scan, layout, outputs) in sorted(renders_input.items())}
        writer.save(mono, dual)
    finally:
        writer.close()
    return reports
