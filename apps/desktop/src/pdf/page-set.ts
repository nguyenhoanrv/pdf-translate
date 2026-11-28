// Tập trang của một tài liệu, lưu dạng danh sách khoảng (không bung ra từng trang: sách hàng nghìn trang vẫn nhẹ).
// Cú pháp chuỗi giống `--pages` của lõi: "1,3,5-8", "5-" (tới hết), "-3" (từ trang 1). Số trang tính từ 1.
// `null` hoặc chuỗi rỗng là cả tài liệu. Số ngoài [1, numPages] bị cắt; khoảng rỗng sau khi cắt bị bỏ.

/** Khoảng [đầu, cuối] gồm cả hai đầu. */
export type PageRange = readonly [number, number];
/** Danh sách khoảng đã chuẩn hóa: tăng dần, không chồng lấn, không liền kề. */
export type PageSet = readonly PageRange[];

export const emptySet: PageSet = [];

export const wholeDoc = (numPages: number): PageSet => (numPages > 0 ? [[1, numPages]] : []);

/** Sắp xếp và gộp các khoảng chồng lấn hoặc liền kề. */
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

/** Đọc chuỗi trang. Cú pháp sai (ví dụ "1,,2", "a", "1-2-3") thì ném RangeError; spec rỗng hoặc null là cả tài liệu. */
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

/** Chuỗi chuẩn hóa ("1-4,9"); null khi tập phủ cả tài liệu (cùng nghĩa với `pages` của result.json). Tập rỗng là "". */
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

/** Hợp các khoảng [đầu, cuối] của nhiều chương hay mục. */
export const fromRanges = (ranges: readonly PageRange[]): PageSet => normalize(ranges);
