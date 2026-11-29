"""Parse the `--pages` string with exactly the syntax of pdf2zh_next (BabelDOC): "1,3,5-8", "5-" (to the end), "-3" (from page 1).

Every function takes `total` (the document's page count) and clamps pages to [1, total] before iterating, so "1-999999999" does not
make the loop run billions of times. The set functions work on 0-based page indexes (like `parse_pages`)."""

from collections.abc import Iterable


def _ranges(spec: str, total: int) -> list[tuple[int, int]]:
    """The [first, last] ranges of `spec` (1-based, clamped to [1, total], empty ranges dropped). Bad syntax raises ValueError."""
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
    """Page indexes (0-based, ascending, unique, pages outside the document dropped). None when pages are not restricted."""
    if not spec or not spec.strip():
        return None
    chosen: set[int] = set()
    for first, last in _ranges(spec, total):
        chosen.update(range(first - 1, last))
    return sorted(chosen)


def to_spec(indexes: Iterable[int]) -> str:
    """Canonical string from page indexes (0-based): consecutive runs are merged, e.g. [0,1,2,3] → "1-4", [0,2,3] → "1,3-4"."""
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
    """The set of page indexes `spec` covers; an empty or None `spec` means the whole document."""
    chosen = parse_pages(spec, total)
    return set(range(total)) if chosen is None else set(chosen)


def canonical(indexes: set[int] | list[int], total: int) -> str | None:
    """The `pages` value of result.json: None when the whole document is covered, otherwise the canonical string."""
    pages = set(indexes)
    return None if pages >= set(range(total)) else to_spec(pages)
