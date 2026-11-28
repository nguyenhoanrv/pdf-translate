"""Phân tích chuỗi `--pages` theo đúng cú pháp của pdf2zh_next (BabelDOC): "1,3,5-8", "5-" (tới hết), "-3" (từ trang 1).

Mọi hàm nhận `total` (số trang của tài liệu) và giới hạn trang trong [1, total] trước khi duyệt, nên "1-999999999" không
làm vòng lặp chạy hàng tỷ lần. Các hàm tập hợp làm việc trên chỉ số trang từ 0 (như `parse_pages`)."""

from collections.abc import Iterable


def _ranges(spec: str, total: int) -> list[tuple[int, int]]:
    """Các khoảng [first, last] (số trang từ 1, đã cắt vào [1, total], bỏ khoảng rỗng) của `spec`. Cú pháp sai thì ValueError."""
    out: list[tuple[int, int]] = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            raise ValueError(f'khoảng trang rỗng trong "{spec}"')
        if "-" in part:
            start, end = part.split("-", 1)
            first = int(start) if start.strip() else 1
            last = int(end) if end.strip() else total
        else:
            first = last = int(part)
        first, last = max(first, 1), min(last, total)
        if first <= last:
            out.append((first, last))
    return out


def parse_pages(spec: str | None, total: int) -> list[int] | None:
    """Chỉ số trang (từ 0, tăng dần, không trùng, bỏ trang ngoài tài liệu). None khi không giới hạn trang."""
    if not spec or not spec.strip():
        return None
    chosen: set[int] = set()
    for first, last in _ranges(spec, total):
        chosen.update(range(first - 1, last))
    return sorted(chosen)


def to_spec(indexes: Iterable[int]) -> str:
    """Chuỗi chuẩn hóa từ chỉ số trang (từ 0): các khoảng liền nhau gộp lại, ví dụ [0,1,2,3] → "1-4", [0,2,3] → "1,3-4"."""
    pages = sorted(set(indexes))
    parts: list[str] = []
    i = 0
    while i < len(pages):
        j = i
        while j + 1 < len(pages) and pages[j + 1] == pages[j] + 1:
            j += 1
        parts.append(str(pages[i] + 1) if i == j else f"{pages[i] + 1}-{pages[j] + 1}")
        i = j + 1
    return ",".join(parts)


def covered(spec: str | None, total: int) -> set[int]:
    """Tập chỉ số trang mà `spec` phủ; `spec` rỗng hoặc None là cả tài liệu."""
    chosen = parse_pages(spec, total)
    return set(range(total)) if chosen is None else set(chosen)


def canonical(indexes: set[int] | list[int], total: int) -> str | None:
    """Giá trị `pages` của result.json: None khi phủ cả tài liệu, không thì chuỗi chuẩn hóa."""
    pages = set(indexes)
    return None if pages >= set(range(total)) else to_spec(pages)
