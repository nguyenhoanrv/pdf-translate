// Chương và mục của một cuốn sách, tính từ mục lục PDF của BẢN GỐC (bản dịch có thể mất mục lục sau các lần ghép), mỗi mục kèm dải trang.
import type { OutlineNode } from "./outline";
import { count, fromRanges, intersect, type PageSet } from "./page-set";

export interface Chapter {
  /** Đường đi trong cây: "0", "0.2"; "front" cho phần đầu sách. Ổn định khi mục lục không đổi. */
  id: string;
  title: string;
  /** Trang đầu và trang cuối (từ 1, gồm cả hai đầu). */
  start: number;
  end: number;
  children: Chapter[];
}

export const FRONT_MATTER_TITLE = "Phần đầu sách";

interface Flat {
  node: OutlineNode;
  level: number;
  path: number[];
  start: number;
  end: number;
}

/** Cây mục lục đã bỏ mục không có trang hay có trang ngoài [1, numPages]; con của mục bị bỏ được đưa lên cấp của nó. */
function valid(nodes: OutlineNode[], numPages: number): OutlineNode[] {
  return nodes.flatMap((n) => {
    const children = valid(n.children, numPages);
    return n.page !== null && n.page >= 1 && n.page <= numPages ? [{ ...n, children }] : children;
  });
}

/**
 * Dải trang của từng mục: từ trang của mục tới trước trang của mục kế tiếp cùng cấp hay cao hơn. Quy tắc ở ranh giới:
 *   - mục kế bắt đầu cùng trang với mục này: mục này chỉ có đúng trang đó (trang thuộc cả hai mục);
 *   - mục kế bắt đầu giữa trang (đích nằm dưới đỉnh trang): trang đó cũng chứa phần cuối của mục này nên thuộc cả hai mục;
 *   - mục cuối cùng phủ tới hết sách; các trang trước mục đầu tiên là chương giả "Phần đầu sách".
 */
export function buildChapters(outline: OutlineNode[], numPages: number): Chapter[] {
  const tree = valid(outline, numPages);
  if (!tree.length || numPages < 1) return [];
  const flat: Flat[] = [];
  const walk = (nodes: OutlineNode[], level: number, path: number[]) =>
    nodes.forEach((node, i) => {
      flat.push({ node, level, path: [...path, i], start: node.page as number, end: numPages });
      walk(node.children, level + 1, [...path, i]);
    });
  walk(tree, 0, []);
  flat.forEach((cur, i) => {
    const next = flat.slice(i + 1).find((f) => f.level <= cur.level);
    if (!next) return;
    const nextPage = next.node.page as number;
    cur.end = nextPage <= cur.start ? cur.start : next.node.midPage ? nextPage : nextPage - 1;
  });
  const byPath = new Map<string, Chapter>(flat.map((f) => [f.path.join("."), { id: f.path.join("."), title: f.node.title, start: f.start, end: f.end, children: [] }]));
  const roots: Chapter[] = [];
  for (const f of flat) {
    const ch = byPath.get(f.path.join("."))!;
    if (f.path.length === 1) roots.push(ch);
    else byPath.get(f.path.slice(0, -1).join("."))!.children.push(ch);
  }
  const first = flat[0];
  if (first.start > 1) roots.unshift({ id: "front", title: FRONT_MATTER_TITLE, start: 1, end: first.node.midPage ? first.start : first.start - 1, children: [] });
  return roots;
}

export const chapterSet = (c: Pick<Chapter, "start" | "end">): PageSet => fromRanges([[c.start, c.end]]);

export type ChapterStatus = "done" | "partial" | "none";

/** Đã dịch hết, một phần hay chưa dịch, theo tập trang đã dịch. */
export function chapterStatus(c: Pick<Chapter, "start" | "end">, translated: PageSet): ChapterStatus {
  const covered = count(intersect(chapterSet(c), translated));
  return covered === 0 ? "none" : covered === c.end - c.start + 1 ? "done" : "partial";
}

/** Mục cấp 1 chứa trang `page` (mục bắt đầu muộn nhất trong các mục chứa nó, để trang chung của hai mục thuộc mục sau). */
export function chapterOf(chapters: Chapter[], page: number): Chapter | null {
  let best: Chapter | null = null;
  for (const c of chapters) if (page >= c.start && page <= c.end && (!best || c.start >= best.start)) best = c;
  return best;
}
