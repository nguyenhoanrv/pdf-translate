import type { PDFDocumentProxy } from "pdfjs-dist";
import type { ParagraphRecord } from "../translate/sidecar";
import { has, type PageSet } from "./page-set";
import type { ParagraphMap } from "./parmap";

export interface OutlineNode {
  title: string;
  /** Số trang (từ 1) mà mục trỏ tới; null khi mục là liên kết ngoài hoặc đích không giải được. */
  page: number | null;
  /** Đích nằm giữa trang (cách đỉnh trang hơn `MID_PAGE_FRACTION`): mục này bắt đầu giữa trang `page`, nên trang đó cũng chứa phần cuối của mục trước. */
  midPage?: boolean;
  /** Mục tự tạo từ một tiêu đề của bản đồ đoạn: bấm thì nhảy tới đúng đoạn đó. */
  paragraphId?: string;
  children: OutlineNode[];
}

/** Đích cách đỉnh trang quá ngần này (tỉ lệ chiều cao trang) thì coi là bắt đầu giữa trang. */
export const MID_PAGE_FRACTION = 0.15;

interface RawOutlineItem {
  title: string;
  dest: string | unknown[] | null;
  items?: RawOutlineItem[];
}

/** Đích của mục lục có thể là tên (named destination) hoặc mảng [ref, /XYZ, left, top, zoom]; ref là đối tượng hoặc số trang. */
async function pageOf(doc: PDFDocumentProxy, dest: RawOutlineItem["dest"]): Promise<{ page: number; midPage: boolean } | null> {
  try {
    const resolved = typeof dest === "string" ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(resolved) || resolved.length === 0) return null;
    const target = resolved[0];
    let page: number | null = null;
    if (typeof target === "number") page = target + 1;
    else if (target && typeof target === "object") page = (await doc.getPageIndex(target as Parameters<PDFDocumentProxy["getPageIndex"]>[0])) + 1;
    if (page === null) return null;
    return { page, midPage: await startsMidPage(doc, page, resolved) };
  } catch {
    // đích hỏng thì mục vẫn hiện nhưng không bấm nhảy được
  }
  return null;
}

/** Đích kiểu /XYZ hay /FitH có tọa độ top: nằm dưới đỉnh trang quá `MID_PAGE_FRACTION` chiều cao thì mục bắt đầu giữa trang. */
async function startsMidPage(doc: PDFDocumentProxy, page: number, dest: unknown[]): Promise<boolean> {
  const kind = (dest[1] as { name?: string } | null)?.name;
  const top = kind === "XYZ" ? dest[3] : kind === "FitH" || kind === "FitBH" ? dest[2] : null;
  if (typeof top !== "number") return false;
  try {
    const [, y0, , y1] = (await doc.getPage(page)).view;
    return y1 > y0 && (y1 - top) / (y1 - y0) > MID_PAGE_FRACTION;
  } catch {
    return false;
  }
}

async function convert(doc: PDFDocumentProxy, items: RawOutlineItem[]): Promise<OutlineNode[]> {
  return Promise.all(
    items.map(async (item) => {
      const at = await pageOf(doc, item.dest);
      return {
        title: item.title.trim() || "(không có tiêu đề)",
        page: at?.page ?? null,
        ...(at?.midPage ? { midPage: true } : {}),
        children: await convert(doc, item.items ?? []),
      };
    }),
  );
}

export async function loadOutline(doc: PDFDocumentProxy): Promise<OutlineNode[]> {
  const raw = (await doc.getOutline()) as RawOutlineItem[] | null;
  return raw?.length ? convert(doc, raw) : [];
}

/** Lấy mục lục của bản dịch; không có thì dùng của bản gốc. */
export async function loadOutlineWithFallback(primary: PDFDocumentProxy | null, fallback: PDFDocumentProxy | null): Promise<OutlineNode[]> {
  if (primary) {
    const own = await loadOutline(primary);
    if (own.length) return own;
  }
  return fallback ? loadOutline(fallback) : [];
}

export function flatten(nodes: OutlineNode[]): OutlineNode[] {
  return nodes.flatMap((n) => [n, ...flatten(n.children)]);
}

/** Mục đang đọc: mục cuối cùng theo thứ tự tài liệu có trang không vượt quá trang hiện tại. */
export function activeNode(nodes: OutlineNode[], page: number): OutlineNode | null {
  let active: OutlineNode | null = null;
  for (const n of flatten(nodes)) if (n.page !== null && n.page <= page) active = n;
  return active;
}

// ---------- Mục lục tự tạo (PDF không có outline) ----------

/** Số mục đánh số ở đầu tiêu đề: "3", "3.1", "A.2" (chữ cái chỉ khi có số con, để "A Simple Model" không bị coi là mục A). */
const SECTION_NUMBER = /^(?:(\d{1,3})((?:\.\d{1,3})*)|[A-Z]((?:\.\d{1,3})+))\.?\s+\S/u;

/** Cấp của tiêu đề theo số mục ("3" là 1, "3.1" là 2); không đánh số thì null. */
export function sectionDepth(text: string): number | null {
  const m = SECTION_NUMBER.exec(text.trim());
  if (!m) return null;
  const subs = m[1] !== undefined ? m[2] : m[3];
  return 1 + (subs.match(/\./g)?.length ?? 0);
}

const cleanTitle = (s: string) => s.replace(/\s+/gu, " ").trim();

/**
 * Mục lục từ các đoạn `layout_label: "title"` của bản đồ đoạn, chỉ trên các trang `pages` nhận (trang đã dịch). Tên mục là bản dịch
 * (rỗng thì chữ gốc). Cấp lấy theo số mục của chữ gốc ("3.1" là con của "3"); tiêu đề không đánh số ở cấp 1. Hai đoạn tiêu đề liền nhau
 * trên cùng trang mà đoạn sau không đánh số và nằm sát ngay dưới (tiêu đề dài bị BabelDOC tách theo dòng) được gộp làm một mục.
 */
export function outlineFromTitles(paragraphs: readonly ParagraphRecord[], pages: (page: number) => boolean): OutlineNode[] {
  const entries: { record: ParagraphRecord; index: number; src: string; dst: string; depth: number }[] = [];
  paragraphs.forEach((record, index) => {
    if (record.layout_label !== "title" || record.kind !== "body" || !pages(record.page)) return;
    const src = cleanTitle(record.src_text);
    const dst = cleanTitle(record.dst_text) || src;
    if (!dst) return;
    const depth = sectionDepth(src);
    const prev = entries[entries.length - 1];
    if (prev && depth === null && prev.index === index - 1 && prev.record.page === record.page) {
      const box = prev.record.src_box;
      const gap = record.src_box[1] - box[3];
      if (gap >= -0.002 && gap < Math.max(box[3] - box[1], 0.005)) {
        prev.src = `${prev.src} ${src}`;
        prev.dst = `${prev.dst} ${dst}`;
        prev.index = index;
        return;
      }
    }
    entries.push({ record, index, src, dst, depth: depth ?? 1 });
  });
  const roots: OutlineNode[] = [];
  const stack: { depth: number; node: OutlineNode }[] = [];
  for (const e of entries) {
    const node: OutlineNode = { title: e.dst, page: e.record.page, paragraphId: e.record.id, children: [] };
    while (stack.length && stack[stack.length - 1].depth >= e.depth) stack.pop();
    (stack.length ? stack[stack.length - 1].node.children : roots).push(node);
    stack.push({ depth: e.depth, node });
  }
  return roots;
}

/** Phần của một mục chữ PDF.js (`TextItem`) mà việc dò tiêu đề cần. */
export interface TextItemLike {
  str: string;
  /** Ma trận [a, b, c, d, e, f] của chữ trên trang. */
  transform: number[];
}

/** Chữ lớn hơn chữ thân bài ít nhất ngần này lần (và ít nhất 1pt) thì coi là tiêu đề. */
export const HEADING_SIZE_RATIO = 1.2;
const HEADING_MAX_CHARS = 120;

interface Line {
  page: number;
  size: number;
  y: number;
  text: string;
}

/** Gộp các mục chữ cùng cỡ, cùng đường chân chữ thành dòng; bỏ chữ xoay (chữ dọc ở lề, nhãn trục của hình). */
function linesOf(page: number, items: readonly TextItemLike[]): Line[] {
  const lines: Line[] = [];
  for (const item of items) {
    const [a, b, c, d, , y] = item.transform;
    if (!item.str || Math.abs(b) > 1e-3 || Math.abs(c) > 1e-3 || a <= 0) continue;
    const size = Math.round(Math.abs(d) * 2) / 2;
    if (!size) continue;
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.size - size) < 0.6 && Math.abs(last.y - y) < size * 0.3) last.text += item.str;
    else lines.push({ page, size, y, text: item.str });
  }
  for (const l of lines) l.text = cleanTitle(l.text);
  return lines.filter((l) => l.text);
}

/**
 * Mục lục cấp 1 dò theo cỡ chữ trên lớp chữ PDF.js, cho các trang chưa có bản đồ đoạn: cỡ chữ thân bài là cỡ có nhiều ký tự nhất; dòng
 * có chữ lớn hơn `HEADING_SIZE_RATIO` lần là tiêu đề. Các dòng tiêu đề cùng cỡ nằm sát nhau được gộp (tiêu đề dài hai dòng).
 */
export function headingsFromText(pages: readonly { page: number; items: readonly TextItemLike[] }[]): OutlineNode[] {
  const lines = pages.flatMap((p) => linesOf(p.page, p.items));
  const weight = new Map<number, number>();
  for (const l of lines) weight.set(l.size, (weight.get(l.size) ?? 0) + l.text.length);
  let body = 0;
  let best = -1;
  for (const [size, chars] of weight) if (chars > best || (chars === best && size < body)) [body, best] = [size, chars];
  if (!body) return [];
  const out: OutlineNode[] = [];
  let prev: Line | null = null;
  for (const l of lines) {
    const heading = l.size >= body * HEADING_SIZE_RATIO && l.size - body >= 1 && /\p{L}/u.test(l.text) && l.text.length <= HEADING_MAX_CHARS;
    if (!heading) {
      prev = null;
      continue;
    }
    const last = out[out.length - 1];
    if (prev && last && prev.page === l.page && Math.abs(prev.size - l.size) < 0.6 && Math.abs(prev.y - l.y) < l.size * 1.6 && last.title.length + l.text.length <= HEADING_MAX_CHARS) {
      last.title = `${last.title} ${l.text}`;
    } else out.push({ title: l.text, page: l.page, children: [] });
    prev = l;
  }
  return out;
}

/** Số trang tối đa đọc chữ để dò tiêu đề (sách rất dày chỉ dò phần đầu). */
export const MAX_SCAN_PAGES = 1500;

export interface ReaderOutline {
  nodes: OutlineNode[];
  /** Mục lục do app tự tạo (PDF không có outline): giao diện ghi rõ "tự tạo". */
  generated: boolean;
}

export interface GeneratedOutlineInput {
  /** Bản đồ đoạn của bản dịch đang mở; null khi chưa có bản dịch hay không có bản đồ. */
  map: ParagraphMap | null;
  /** Các trang đã dịch; null là cả tài liệu (khi có bản đồ). */
  translated: PageSet | null;
}

/**
 * Mục lục cho thanh bên: outline của bản dịch, không có thì của bản gốc (`fallback`). Cả hai đều không có thì tự tạo: trang đã dịch lấy
 * tiêu đề từ bản đồ đoạn (đủ mục con), trang chưa dịch dò theo cỡ chữ trên `fallback` (chỉ cấp 1). Danh sách chương của chế độ dịch dần
 * không dùng hàm này (`chapters.ts` chỉ đọc outline thật), để mã chương không đổi theo ngưỡng dò.
 */
export async function loadReaderOutline(primary: PDFDocumentProxy | null, fallback: PDFDocumentProxy | null, auto: GeneratedOutlineInput | null): Promise<ReaderOutline> {
  const own = await loadOutlineWithFallback(primary, fallback);
  if (own.length || !auto) return { nodes: own, generated: false };
  const doc = fallback ?? primary;
  if (!doc) return { nodes: [], generated: false };
  const { map, translated } = auto;
  const isTranslated = (page: number) => !!map && (translated === null || has(translated, page));
  const titled = map ? outlineFromTitles(map.file.paragraphs, isTranslated) : [];
  const scan: { page: number; items: TextItemLike[] }[] = [];
  for (let page = 1; page <= Math.min(doc.numPages, MAX_SCAN_PAGES); page++) {
    if (isTranslated(page)) continue;
    try {
      const content = await (await doc.getPage(page)).getTextContent();
      scan.push({ page, items: content.items.flatMap((i) => ("str" in i ? [{ str: i.str, transform: i.transform as number[] }] : [])) });
    } catch (error) {
      console.warn(`Không đọc được chữ trang ${page} để dò mục lục:`, error);
    }
  }
  const nodes = [...titled, ...headingsFromText(scan)].sort((a, b) => (a.page ?? 0) - (b.page ?? 0));
  return { nodes, generated: nodes.length > 0 };
}
