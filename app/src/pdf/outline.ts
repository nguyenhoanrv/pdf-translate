import type { PDFDocumentProxy } from "pdfjs-dist";

export interface OutlineNode {
  title: string;
  /** Số trang (từ 1) mà mục trỏ tới; null khi mục là liên kết ngoài hoặc đích không giải được. */
  page: number | null;
  children: OutlineNode[];
}

interface RawOutlineItem {
  title: string;
  dest: string | unknown[] | null;
  items?: RawOutlineItem[];
}

/** Đích của mục lục có thể là tên (named destination) hoặc mảng [ref, /XYZ, ...]; ref là đối tượng hoặc số trang. */
async function pageOf(doc: PDFDocumentProxy, dest: RawOutlineItem["dest"]): Promise<number | null> {
  try {
    const resolved = typeof dest === "string" ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(resolved) || resolved.length === 0) return null;
    const target = resolved[0];
    if (typeof target === "number") return target + 1;
    if (target && typeof target === "object") return (await doc.getPageIndex(target as Parameters<PDFDocumentProxy["getPageIndex"]>[0])) + 1;
  } catch {
    // đích hỏng thì mục vẫn hiện nhưng không bấm nhảy được
  }
  return null;
}

async function convert(doc: PDFDocumentProxy, items: RawOutlineItem[]): Promise<OutlineNode[]> {
  return Promise.all(
    items.map(async (item) => ({
      title: item.title.trim() || "(không có tiêu đề)",
      page: await pageOf(doc, item.dest),
      children: await convert(doc, item.items ?? []),
    })),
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
