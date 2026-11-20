"""Phân tích chuỗi `--pages` theo đúng cú pháp của pdf2zh_next (BabelDOC): "1,3,5-8", "5-" (tới hết), "-3" (từ trang 1)."""


def parse_pages(spec: str | None, total: int) -> list[int] | None:
    """Chỉ số trang (từ 0, tăng dần, không trùng, bỏ trang ngoài tài liệu). None khi không giới hạn trang."""
    if not spec or not spec.strip():
        return None
    chosen: set[int] = set()
    for part in spec.split(","):
        part = part.strip()
        if "-" in part:
            start, end = part.split("-", 1)
            first = int(start) if start.strip() else 1
            last = int(end) if end.strip() else total
        else:
            first = last = int(part)
        chosen.update(p - 1 for p in range(first, last + 1) if 1 <= p <= total)
    return sorted(chosen)
