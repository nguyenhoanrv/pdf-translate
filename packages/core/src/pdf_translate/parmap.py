"""Bản đồ đoạn `paragraphs.json`: với mỗi đoạn, khung trên trang gốc, khung trên trang dịch, chữ gốc và chữ dịch.

Nguồn của đoạn chữ thường là các file IL mà BabelDOC ghi ra ở chế độ debug (không import mã BabelDOC):
  - `translate_tracking.json`: mỗi mục dịch có `input` (đúng chữ proxy nhận, nguồn của `source_key`), `output` và `pdf_unicode` (chữ gốc);
  - `il_translated.json`: các đoạn (`pdf_paragraph`) có `box` gốc, `debug_id` và `unicode` (chữ dịch);
  - `typsetting.json`: cùng đoạn sau khi xếp chữ dịch, `box` là khung thật trên trang dịch.
Mục theo dõi nối với đoạn IL bằng `output == unicode` (cùng trang trước, rồi theo thứ tự); xem
plans/reports/spike-261121-ban-do-doan-va-dung-lai.md.

Tọa độ được chuẩn hóa về 0..1 theo CropBox của trang, gốc ở góc trên trái.
"""

import collections
import hashlib
import json
import re
from datetime import datetime
from pathlib import Path

from . import __version__
from .cjk import join_cjk, strip_cjk_spaces
from .memory import atomic_write_text, source_key

FILE_NAME = "paragraphs.json"
VERSION = 1
STYLE_TAG_RE = re.compile(r"</?style[^>]*>")
PLACEHOLDER_RE = re.compile(r"\{v(\d+)\}")


class ILError(RuntimeError):
    pass


def paragraph_id(page: int, index: int, src_text: str) -> str:
    """Mã đoạn: số trang, thứ tự trong trang và hash ngắn của chữ gốc (thứ tự tránh trùng khi cùng chữ lặp lại trên một trang)."""
    return f"p{page}-{index:02d}-{hashlib.sha1(src_text.encode('utf-8')).hexdigest()[:6]}"


def normalize_box(box: dict | list, crop: dict) -> list[float]:
    """Khung PDF (gốc dưới trái, điểm) → [x0, y0, x1, y1] trong 0..1, gốc trên trái, theo CropBox `crop`."""
    if isinstance(box, dict):
        x0, y0, x1, y1 = box["x"], box["y"], box["x2"], box["y2"]
    else:
        x0, y0, x1, y1 = box
    w, h = crop["x2"] - crop["x"], crop["y2"] - crop["y"]
    if w <= 0 or h <= 0:
        raise ILError("CropBox rỗng")
    clamp = lambda v: round(min(max(v, 0.0), 1.0), 5)  # noqa: E731
    return [clamp((x0 - crop["x"]) / w), clamp((crop["y2"] - y1) / h), clamp((x1 - crop["x"]) / w), clamp((crop["y2"] - y0) / h)]


def clean_translation(output: str, placeholders: list[dict]) -> str:
    """Chữ dịch dễ đọc: thẻ `<style>` bỏ đi, `{vN}` thay bằng ký tự công thức gốc."""
    formulas = {str(p.get("id")): p.get("formula_chars", "") for p in placeholders if p.get("type") == "formula"}
    text = STYLE_TAG_RE.sub("", output)
    text = PLACEHOLDER_RE.sub(lambda m: formulas.get(m.group(1), ""), text)
    return re.sub(r"[ \t]+", " ", text).strip()


def _char_boxes(node, out: list) -> None:
    """Khung của mọi ký tự (`char_unicode` kèm `box`) trong một đoạn đã xếp chữ, duyệt đệ quy qua dòng và nhóm cùng kiểu chữ."""
    if isinstance(node, dict):
        if "char_unicode" in node and isinstance(node.get("box"), dict):
            out.append(node["box"])
        else:
            for v in node.values():
                if isinstance(v, (dict, list)):
                    _char_boxes(v, out)
    elif isinstance(node, list):
        for v in node:
            _char_boxes(v, out)


def typeset_box(paragraph: dict) -> dict:
    """Khung thật của chữ dịch: hợp của khung đoạn và khung từng ký tự đã xếp. Đoạn nhỏ (nhãn trong hình) có khung đoạn mỏng hơn chữ,
    nên chỉ dùng khung đoạn thì vùng sáng và vùng bấm chỉ là một vệt hẹp."""
    box = paragraph["box"]
    chars: list = []
    _char_boxes(paragraph.get("pdf_paragraph_composition"), chars)
    if not chars:
        return box
    return {
        "x": min([box["x"], *(c["x"] for c in chars)]),
        "y": min([box["y"], *(c["y"] for c in chars)]),
        "x2": max([box["x2"], *(c["x2"] for c in chars)]),
        "y2": max([box["y2"], *(c["y2"] for c in chars)]),
    }


def _load(work_dir: Path, name: str, started_at: float) -> dict:
    path = work_dir / name
    try:
        if path.stat().st_mtime < started_at:
            raise ILError(f"{name} cũ hơn lần chạy này")
        return json.loads(path.read_text(encoding="utf-8"))
    except OSError as e:
        raise ILError(f"không đọc được {name}: {e}") from e
    except ValueError as e:
        raise ILError(f"{name} không phải JSON: {e}") from e


def tracking_pairs(work_dir: Path, started_at: float = 0.0) -> list[tuple[str, str]]:
    """(chữ nguồn proxy nhận, bản dịch) của mọi mục dịch trong lượt BabelDOC. Dùng để bổ sung bộ nhớ dịch khi một phần
    bản dịch đến từ cache của BabelDOC (cache trúng thì proxy không thấy request nên không ghi nhớ được)."""
    tracking = _load(work_dir, "translate_tracking.json", started_at)
    try:
        return [
            (str(p["input"]), str(p["output"]))
            for kind in ("page", "cross_page", "cross_column")
            for pg in tracking.get(kind, [])
            for p in pg["paragraph"]
        ]
    except (KeyError, TypeError) as e:
        raise ILError(f"cấu trúc translate_tracking.json đã đổi ({type(e).__name__}: {e})") from e


def read_il_paragraphs(work_dir: Path, started_at: float = 0.0) -> list[dict]:
    """Các đoạn `kind: "body"` từ thư mục làm việc của một lượt BabelDOC chạy với debug. Ném ILError nếu thiếu hoặc đổi cấu trúc."""
    tracking = _load(work_dir, "translate_tracking.json", started_at)
    il = _load(work_dir, "il_translated.json", started_at)
    try:
        typeset = _load(work_dir, "typsetting.json", started_at)
    except ILError:
        typeset = {"page": []}  # thiếu khung xếp chữ: dùng khung gốc cho cả hai bên
    try:
        items = [
            (kind, pi, p)
            for kind in ("page", "cross_page", "cross_column")
            for pi, pg in enumerate(tracking.get(kind, []))
            for p in pg["paragraph"]
        ]
        by_output: dict[str, list[list]] = collections.defaultdict(list)
        for kind, pi, p in items:
            by_output[p["output"]].append([pi, p, False])  # False: chưa dùng
        dst_boxes = {
            (pi, p["debug_id"]): typeset_box(p) for pi, pg in enumerate(typeset["page"]) for p in pg["pdf_paragraph"] if p.get("debug_id")
        }
        records: list[dict] = []
        for pi, pg in enumerate(il["page"]):
            crop = pg["cropbox"]["box"]
            page_no = int(pg.get("page_number", pi)) + 1  # IL chỉ chứa các trang được dịch: thứ tự trong mảng không phải số trang
            index = 0
            for p in pg["pdf_paragraph"]:
                if not p.get("debug_id") or p.get("unicode") not in by_output:
                    continue  # đoạn không được dịch (nhãn trong hình, số)
                candidates = [c for c in by_output[p["unicode"]] if not c[2]]
                if not candidates:
                    continue
                chosen = next((c for c in candidates if c[0] == pi), candidates[0])
                chosen[2] = True
                item = chosen[1]
                index += 1
                src_text = strip_cjk_spaces(
                    " ".join(str(item.get("pdf_unicode", "")).split())
                )  # chữ Nhật: dấu cách ở chỗ xuống dòng không thuộc văn bản
                records.append(
                    {
                        "id": paragraph_id(page_no, index, src_text),
                        "page": page_no,
                        "kind": "body",
                        "layout_label": p.get(
                            "layout_label"
                        ),  # nhãn bố cục của BabelDOC: "title" (tên bài, tiêu đề mục), "text", "caption"...
                        "src_box": normalize_box(p["box"], crop),
                        "dst_boxes": [
                            normalize_box(dst_boxes[(pi, p["debug_id"])] if (pi, p["debug_id"]) in dst_boxes else p["box"], crop)
                        ],
                        "src_text": src_text,
                        "dst_text": clean_translation(p["unicode"], item.get("placeholders") or []),
                        "source_key": source_key(str(item.get("input", ""))),
                        "src_raw": str(
                            item.get("input", "")
                        ).strip(),  # chữ nguồn đúng như proxy nhận (có placeholder), để sửa tay và kiểm chốt chặn
                        "dst_raw": str(p["unicode"]).strip(),  # bản dịch có placeholder: chữ mà ô sửa của app hiện ra
                    }
                )
    except (KeyError, TypeError, IndexError) as e:
        raise ILError(f"cấu trúc IL của BabelDOC đã đổi ({type(e).__name__}: {e})") from e
    return records


def fix_rotation(rows: list[dict], kind: str, pdf: Path) -> list[dict]:
    """Đưa hàng của trang xoay (/Rotate) về khung chưa xoay như mọi đoạn khác trong bản đồ (CropBox chưa xoay).

    Khối trang ảnh do Apple Vision đọc từ ảnh render nên nằm trong khung hiển thị (đã xoay): khung được đổi về khung chưa xoay.
    Hàng mục lục lấy từ chữ của PyMuPDF (đã ở khung chưa xoay) nên chỉ cần sửa kích thước trang."""
    import pymupdf

    if not rows:
        return rows
    fixed: list[dict] = []
    with pymupdf.open(str(pdf)) as doc:
        for row in rows:
            page = doc[row["page"]] if 0 <= row["page"] < len(doc) else None
            if page is None or not page.rotation:
                fixed.append(row)
                continue
            base = page.rect * page.derotation_matrix
            out = {**row, "page_w": base.width, "page_h": base.height}
            if kind == "image":
                r = pymupdf.Rect(*row["box"]) * page.derotation_matrix
                r.normalize()
                out["box"] = [r.x0, r.y0, r.x1, r.y1]
            fixed.append(out)
    return fixed


def unrotate_box(box: list[float], degrees: float, width: float, height: float) -> list[float]:
    """Ô chuẩn hoá (0..1, gốc trên trái) trong ảnh trang đã xoay thẳng bằng Pillow `rotate(degrees)` → hộp bao của nó trong ảnh trước khi
    xoay.

    Pillow xoay ngược chiều kim đồng hồ quanh tâm ảnh, giữ nguyên kích thước; trục y hướng xuống nên điểm (x, y) tính từ tâm đi tới
    (x cos + y sin, -x sin + y cos), và phép ngược là (x' cos - y' sin, x' sin + y' cos). `width`, `height`: cỡ trang theo điểm."""
    import math

    cos, sin = math.cos(math.radians(degrees)), math.sin(math.radians(degrees))
    xs, ys = [], []
    for nx, ny in ((box[0], box[1]), (box[2], box[1]), (box[0], box[3]), (box[2], box[3])):
        x, y = nx * width - width / 2, ny * height - height / 2
        xs.append((x * cos - y * sin + width / 2) / width)
        ys.append((x * sin + y * cos + height / 2) / height)
    clamp = lambda v: round(min(max(v, 0.0), 1.0), 5)  # noqa: E731
    return [clamp(min(xs)), clamp(min(ys)), clamp(max(xs)), clamp(max(ys))]


def unrotate_src_boxes(records: list[dict], angles: dict[int, float], pdf: Path) -> list[dict]:
    """Đưa `src_box` của các trang scan được OCRmyPDF xoay thẳng về khung ảnh gốc, nơi app hiển thị PDF của người dùng.

    `angles`: {số trang từ 1: góc xoay thẳng (độ)} do `ocr_pdf` ghi. `pdf` là PDF đã OCR, để lấy cỡ trang. `dst_boxes` giữ nguyên:
    bản dịch được dựng trên ảnh đã thẳng nên khung đó mới đúng. Trang không có góc, góc 0 hay trang đặt /Rotate (ảnh render đã xoay,
    không còn cùng khung với ô chuẩn hoá theo CropBox chưa xoay) không đổi."""
    import pymupdf

    todo = {page for page, angle in angles.items() if abs(angle) > 1e-6}
    if not todo or not any(r["page"] in todo for r in records):
        return records
    sizes: dict[int, tuple[float, float]] = {}
    with pymupdf.open(str(pdf)) as doc:
        for page in todo:
            if 1 <= page <= len(doc) and not doc[page - 1].rotation:
                sizes[page] = (doc[page - 1].rect.width, doc[page - 1].rect.height)
    return [
        {**r, "src_box": unrotate_box(r["src_box"], angles[r["page"]], *sizes[r["page"]])} if r["page"] in sizes else r for r in records
    ]


def records_from_rows(kind: str, rows: list[dict], after: list[dict] | None = None) -> list[dict]:
    """Đoạn `toc` hoặc `image` từ các hàng do `tocpage` và `imagepage` cung cấp.

    Mỗi hàng: {"page": chỉ số từ 0, "box": [x0, y0, x1, y1] theo điểm PDF gốc trên trái, "page_w", "page_h", "src", "dst", "source_key",
    "src_raw", "dst_raw"} (`src_raw`, `dst_raw`: chữ proxy nhận và bản dịch thô của nó; thiếu thì lấy `src`, `dst`). Hai bên dùng cùng một
    khung, vì chữ dịch được vẽ lại đúng chỗ chữ gốc. `after`: các đoạn đã có (ví dụ đoạn BabelDOC của cùng trang); thứ tự trong trang đánh
    tiếp sau chúng để mã đoạn không trùng."""
    records: list[dict] = []
    counters: collections.Counter = collections.Counter()
    for r in after or []:
        counters[r["page"] - 1] = max(counters[r["page"] - 1], int(str(r["id"]).split("-")[1]))
    for row in sorted(rows, key=lambda r: (r["page"], r["box"][1], r["box"][0])):
        w, h = row["page_w"], row["page_h"]
        if w <= 0 or h <= 0:
            continue
        x0, y0, x1, y1 = row["box"]
        clamp = lambda v: round(min(max(v, 0.0), 1.0), 5)  # noqa: E731
        box = [clamp(x0 / w), clamp(y0 / h), clamp(x1 / w), clamp(y1 / h)]
        src = " ".join(str(row["src"]).split())
        counters[row["page"]] += 1
        records.append(
            {
                "id": paragraph_id(row["page"] + 1, counters[row["page"]], src),
                "page": row["page"] + 1,
                "kind": kind,
                "layout_label": None,
                "src_box": box,
                "dst_boxes": [box],
                "src_text": src,
                "dst_text": " ".join(re.sub(r"</?b>", "", str(row["dst"])).split()),
                "source_key": row["source_key"],
                "src_raw": str(row.get("src_raw", row["src"])).strip(),
                "dst_raw": str(row.get("dst_raw", row["dst"])).strip(),
            }
        )
    return records


def title_of(records: list[dict]) -> tuple[str, str] | None:
    """(tên bài, bản dịch) từ các đoạn `layout_label: "title"` liền nhau đầu tiên trên trang 1 (tên bài hay trải hai dòng thành hai đoạn).

    Không dùng dòng chữ to nhất trang 1: đó thường là dấu arXiv xoay dọc lề trái."""
    first = sorted((r for r in records if r.get("page") == 1 and r.get("kind") == "body"), key=lambda r: int(str(r["id"]).split("-")[1]))
    picked: list[dict] = []
    for r in first:
        if r.get("layout_label") == "title":
            picked.append(r)
        elif picked:
            break
    src = join_cjk([str(r.get("src_text", "")) for r in picked])  # tên bài Nhật trải hai dòng: nối không dấu cách
    if not src:
        return None
    return src, " ".join(" ".join(str(r.get("dst_text", "")) for r in picked).split())


def merge_records(body: list[dict], extra: list[dict], replace_pages: set[int] | None = None) -> list[dict]:
    """Gộp đoạn các loại. Đoạn `body` trên các trang trong `replace_pages` (số trang từ 1) bị bỏ: trang đó đã được vẽ lại bởi `tocpage`."""
    skip = replace_pages or set()
    return [r for r in body if r["page"] not in skip] + extra


def write_map(out_dir: Path, source_pdf: str, records: list[dict], run_started_at: float, book_rev: int | None = None) -> Path:
    """Ghi `paragraphs.json` nguyên tử, các đoạn theo trang rồi theo thứ tự trong trang.

    `book_rev` (cuốn sách dịch dần): số lần commit của cuốn, cùng giá trị với `result.json`, để biết hai file thuộc cùng một lần commit."""
    ordered = sorted(records, key=lambda r: (r["page"], int(r["id"].split("-")[1])))
    payload = {
        "version": VERSION,
        "source_pdf": source_pdf,
        "run_started_at": datetime.fromtimestamp(run_started_at).astimezone().isoformat(timespec="seconds"),
        "generator": f"pdf-translate {__version__}",
        "paragraphs": ordered,
    }
    if book_rev is not None:
        payload["book_rev"] = book_rev
    path = out_dir / FILE_NAME
    # Hình dạng: packages/contracts/schema/paragraphs.schema.json. Ghi tay, không qua `contracts_io.dump`: dịch thêm gộp các đoạn của bản đồ
    # cũ mà `read_map` không kiểm từng đoạn, nên kiểm ở đây thì một bản đồ cũ có đoạn lạ (đang được chuyển nguyên) sẽ làm hỏng lần dịch
    # thêm.
    atomic_write_text(path, json.dumps(payload, ensure_ascii=False, indent=1))
    return path


def read_map(out_dir: Path) -> dict | None:
    """Bản đồ đoạn nếu có `version` 1 và mảng `paragraphs`; các đoạn không được kiểm ở đây (như Rust): ai dùng trường nào thì kiểm trường
    đó."""
    try:
        data = json.loads((out_dir / FILE_NAME).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) and data.get("version") == VERSION and isinstance(data.get("paragraphs"), list) else None
