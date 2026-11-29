// Page set of a document, stored as a list of ranges (not expanded page by page: a book with thousands of pages stays light).
// String syntax matches the core's `--pages`: "1,3,5-8", "5-" (to the end), "-3" (from page 1). Pages are 1-based.
// `null` or an empty string means the whole document. Numbers outside [1, numPages] are clamped; ranges empty after clamping are dropped.

/** Range [first, last], both inclusive. */
export type PageRange = readonly [number, number];
/** Normalized range list: ascending, non-overlapping, non-adjacent. */
export type PageSet = readonly PageRange[];

export const emptySet: PageSet = [];

export const wholeDoc = (numPages: number): PageSet => (numPages > 0 ? [[1, numPages]] : []);

/** Sort and merge overlapping or adjacent ranges. */
export function normalize(ranges: readonly PageRange[]): PageSet {
  const sorted = [...ranges].filter(([a, b]) => a <= b).sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

const PART = /^(\d+)?(-)?(\d+)?$/;

/** Parse a page string. Invalid syntax (e.g. "1,,2", "a", "1-2-3") throws RangeError; an empty or null spec is the whole document. */
export function parseSpec(spec: string | null | undefined, numPages: number): PageSet {
  const text = (spec ?? "").replace(/\s+/g, "");
  if (!text) return wholeDoc(numPages);
  const ranges: PageRange[] = [];
  for (const part of text.split(",")) {
    const m = PART.exec(part);
    if (!part || !m || (m[1] === undefined && m[3] === undefined)) throw new RangeError(`Khoảng trang "${spec}" chưa đúng.`);
    const [, head, dash, tail] = m;
    let first: number;
    let last: number;
    if (!dash) first = last = Number(head);
    else {
      first = head === undefined ? 1 : Number(head);
      last = tail === undefined ? numPages : Number(tail);
    }
    first = Math.max(first, 1);
    last = Math.min(last, numPages);
    if (first <= last) ranges.push([first, last]);
  }
  return normalize(ranges);
}

/** Normalized string ("1-4,9"); null when the set covers the whole document (same meaning as `pages` in result.json). An empty set is "". */
export function toSpec(set: PageSet, numPages: number): string | null {
  if (set.length === 1 && set[0][0] <= 1 && set[0][1] >= numPages) return null;
  return set.map(([a, b]) => (a === b ? String(a) : `${a}-${b}`)).join(",");
}

export const union = (a: PageSet, b: PageSet): PageSet => normalize([...a, ...b]);

export function minus(a: PageSet, b: PageSet): PageSet {
  const out: PageRange[] = [];
  for (const [start, end] of a) {
    let from = start;
    for (const [bs, be] of b) {
      if (be < from || bs > end) continue;
      if (bs > from) out.push([from, bs - 1]);
      from = Math.max(from, be + 1);
      if (from > end) break;
    }
    if (from <= end) out.push([from, end]);
  }
  return normalize(out);
}

export const intersect = (a: PageSet, b: PageSet): PageSet => minus(a, minus(a, b));

export const has = (set: PageSet, page: number): boolean => set.some(([a, b]) => page >= a && page <= b);

export const count = (set: PageSet): number => set.reduce((n, [a, b]) => n + (b - a + 1), 0);

export const isEmpty = (set: PageSet): boolean => set.length === 0;

export const equals = (a: PageSet, b: PageSet): boolean => a.length === b.length && a.every(([x, y], i) => x === b[i][0] && y === b[i][1]);

/** Union of the [first, last] ranges of several chapters or sections. */
export const fromRanges = (ranges: readonly PageRange[]): PageSet => normalize(ranges);
