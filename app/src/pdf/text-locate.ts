// Tìm một đoạn chữ trên trang và tính hình chữ nhật của nó, từ text content của PDF.js (không cần trang đã vẽ).
// Dùng khi tạo highlight (tính `offset`) và khi bám lại highlight sau khi bản dịch đổi. Logic thuần, có test.
//
// Chữ của text layer và chữ của bản đồ đoạn không khớp từng ký tự: text layer ngắt dòng, đôi khi ngắt giữa từ (lỗi đã
// biết của bản dịch BabelDOC), có chữ ghép (ﬁ) và dấu tiếng Việt có thể ở dạng tổ hợp. Vì vậy mọi phép so khớp
// đi qua `looseKey`: chuẩn hóa NFC, tách chữ ghép (NFKC từng ký tự) và bỏ hết khoảng trắng, giữ bảng vị trí về chuỗi gốc.
import { containsPoint, type Rotation } from "./parmap";
import type { Box } from "../translate/sidecar";

/** Một mục chữ của trang: chữ (đã NFC) và khung ở khung hiển thị, chuẩn hóa 0..1. */
export interface Span {
  text: string;
  box: Box;
}

export interface LooseKey {
  key: string;
  /** `map[i]` là vị trí trong chuỗi gốc (sau NFC) của ký tự thứ i của `key`. */
  map: number[];
}

/** Khóa so khớp của một chuỗi đã NFC; vị trí trả về tính trên `s` (đã NFC). */
export function looseKey(s: string): LooseKey {
  let key = "";
  const map: number[] = [];
  let i = 0;
  for (const ch of s) {
    if (!/\s/u.test(ch)) {
      for (const k of ch.normalize("NFKC")) {
        if (/\s/u.test(k)) continue;
        key += k;
        for (let j = 0; j < k.length; j++) map.push(i);
      }
    }
    i += ch.length;
  }
  return { key, map };
}

/** Gộp khoảng trắng và chuẩn hóa NFC: dạng lưu `text` của highlight. */
export const cleanText = (s: string): string => s.normalize("NFC").replace(/\s+/gu, " ").trim();

/** Mọi lần xuất hiện của `needle` trong `hay` (bỏ qua khoảng trắng), dạng [đầu, cuối) trên `hay` đã NFC. */
export function findAll(hay: string, needle: string): [number, number][] {
  const nfc = hay.normalize("NFC");
  const h = looseKey(nfc);
  const n = looseKey(needle.normalize("NFC")).key;
  if (!n) return [];
  const out: [number, number][] = [];
  let from = 0;
  for (;;) {
    const at = h.key.indexOf(n, from);
    if (at < 0) return out;
    const end = h.map[at + n.length - 1];
    // cuối là ký tự cuối khớp; cộng độ dài của nó (cặp UTF-16 thay thế có độ dài 2)
    const last = nfc.codePointAt(end) ?? 0;
    out.push([h.map[at], end + (last > 0xffff ? 2 : 1)]);
    from = at + 1;
  }
}

/** Lần xuất hiện gần `near` nhất (theo vị trí đầu); hòa thì lấy lần trước. Không có thì null. */
export function findNearest(hay: string, needle: string, near: number): [number, number] | null {
  let best: [number, number] | null = null;
  for (const m of findAll(hay, needle)) if (!best || Math.abs(m[0] - near) < Math.abs(best[0] - near)) best = m;
  return best;
}

/** Kích thước và phép đổi điểm của PDF.js `PageViewport` mà ta cần (để test được bằng bản giả). */
export interface ViewportLike {
  width: number;
  height: number;
  convertToViewportPoint(x: number, y: number): number[];
}

/** Mục chữ của PDF.js `getTextContent()` (bỏ `TextMarkedContent`, là mục không có `str`). */
export interface TextItemLike {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

/**
 * Đổi text content của PDF.js thành các span ở khung hiển thị, chuẩn hóa theo kích thước viewport (scale bất kỳ).
 * Khung của mỗi mục: theo hướng chữ (a, b) dài `width`, theo hướng lên (c, d) từ -0,2 đến 0,8 chiều cao
 * (gần đúng phần dưới chân chữ và phần trên); viewport lo việc xoay trang.
 */
export function spansFromTextContent(items: readonly unknown[], viewport: ViewportLike): Span[] {
  const spans: Span[] = [];
  for (const raw of items) {
    const it = raw as Partial<TextItemLike>;
    if (typeof it.str !== "string" || !it.str || !Array.isArray(it.transform) || it.transform.length < 6) continue;
    const [a, b, c, d, e, f] = it.transform;
    const width = Number(it.width) || 0;
    const size = Math.hypot(c, d) || Math.hypot(a, b) || Number(it.height) || 0;
    const height = Number(it.height) || size;
    if (width <= 0 || height <= 0) continue;
    const dl = Math.hypot(a, b) || 1;
    const ul = Math.hypot(c, d) || 1;
    const dir = [a / dl, b / dl];
    const up = [c / ul, d / ul];
    const xs: number[] = [];
    const ys: number[] = [];
    for (const t of [0, width]) {
      for (const s of [-0.2 * height, 0.8 * height]) {
        const [px, py] = viewport.convertToViewportPoint(e + dir[0] * t + up[0] * s, f + dir[1] * t + up[1] * s);
        xs.push(px / viewport.width);
        ys.push(py / viewport.height);
      }
    }
    spans.push({ text: it.str.normalize("NFC"), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
  }
  return spans;
}

/** Các span có tâm nằm trong một trong các khung (khung hiển thị), giữ thứ tự đọc của trang. */
export function spansIn(spans: Span[], boxes: Box[], pad = 0.004): Span[] {
  return spans.filter((s) => {
    const cx = (s.box[0] + s.box[2]) / 2;
    const cy = (s.box[1] + s.box[3]) / 2;
    return boxes.some((b) => containsPoint(b, cx, cy, pad));
  });
}

/**
 * Hình chữ nhật của các lần xuất hiện của `text` trong chuỗi ghép các span (bỏ qua khoảng trắng). Phần của mỗi span
 * được chia theo tỉ lệ số ký tự trên bề rộng span (chữ trong một span gần đều nhau). Theo hướng ngang của trang
 * hiển thị; với span dựng đứng (trang xoay) thì chia theo chiều dọc.
 */
export function occurrenceRects(spans: Span[], text: string): Box[][] {
  const joined = spans.map((s) => s.text).join("");
  const starts: number[] = [];
  let acc = 0;
  for (const s of spans) {
    starts.push(acc);
    acc += s.text.length;
  }
  return findAll(joined, text).map(([from, to]) => {
    const rects: Box[] = [];
    spans.forEach((s, i) => {
      const a = Math.max(from, starts[i]);
      const b = Math.min(to, starts[i] + s.text.length);
      if (b <= a) return;
      const n = s.text.length;
      const [x0, y0, x1, y1] = s.box;
      const t0 = (a - starts[i]) / n;
      const t1 = (b - starts[i]) / n;
      const vertical = y1 - y0 > (x1 - x0) * 1.5 && n > 1;
      rects.push(vertical ? [x0, y0 + (y1 - y0) * t0, x1, y0 + (y1 - y0) * t1] : [x0 + (x1 - x0) * t0, y0, x0 + (x1 - x0) * t1, y1]);
    });
    return rects;
  });
}

/** Chỉ số của lần xuất hiện (trong `candidates`) chồng nhiều nhất với các hình chữ nhật của vùng chọn; không chồng thì 0. */
export function bestOccurrence(candidates: Box[][], selection: Box[]): number {
  let best = 0;
  let bestScore = 0;
  candidates.forEach((rects, i) => {
    let score = 0;
    for (const r of rects) {
      for (const s of selection) {
        score += Math.max(0, Math.min(r[2], s[2]) - Math.max(r[0], s[0])) * Math.max(0, Math.min(r[3], s[3]) - Math.max(r[1], s[1]));
      }
    }
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  });
  return best;
}

/** Bố cục chữ của một trang ở một bên: các span và góc xoay hiển thị. */
export interface PageText {
  spans: Span[];
  rotation: Rotation;
}
