import type { PDFDocumentProxy } from "pdfjs-dist";

export interface OutlineNode {
  title: string;
  /** Số trang (từ 1) mà mục trỏ tới; null khi mục là liên kết ngoài hoặc đích không giải được. */
  page: number | null;
  /** Đích nằm giữa trang (cách đỉnh trang hơn `MID_PAGE_FRACTION`): mục này bắt đầu giữa trang `page`, nên trang đó cũng chứa phần cuối của mục trước. */
  midPage?: boolean;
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
