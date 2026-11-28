// Bản đồ đoạn `paragraphs.json` của lõi: tra đoạn theo điểm bấm, theo vùng chọn, và tìm đoạn tương ứng ở bên kia.
// Logic thuần, không đụng DOM; reader.ts lo phần vẽ và sự kiện.
//
// Hai khung tọa độ, đều chuẩn hóa 0..1, gốc trên trái:
// - khung của bản đồ: CropBox CHƯA xoay (như lõi ghi, xem packages/core/src/pdf_translate/parmap.py `normalize_box`);
// - khung hiển thị: trang như PDF.js vẽ, đã áp /Rotate. Điểm bấm, vùng chọn và hình chữ nhật của highlight
//   (notes.json, khớp với `annotate.py` `_to_page`) đều ở khung này.
// `rotateBox`/`unrotateBox` đổi qua lại giữa hai khung.
import type { Side } from "../translate/assist";
import type { Box, ParagraphMapFile, ParagraphRecord } from "../translate/sidecar";

export type Rotation = 0 | 90 | 180 | 270;

/** Góc xoay hiển thị của PDF.js (độ, có thể âm hoặc ≥ 360) về một trong bốn giá trị. */
export function normalizeRotation(deg: number): Rotation {
  const r = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  return r as Rotation;
}

/** Điểm (u, v) ở khung chưa xoay → khung hiển thị khi trang xoay `rotation` độ theo chiều kim đồng hồ (quy ước /Rotate). */
export function rotatePoint(u: number, v: number, rotation: Rotation): [number, number] {
  switch (rotation) {
    case 0:
      return [u, v];
    case 90:
      return [1 - v, u];
    case 180:
      return [1 - u, 1 - v];
    case 270:
      return [v, 1 - u];
  }
}

/** Ngược của `rotatePoint`: điểm ở khung hiển thị → khung chưa xoay. */
export function unrotatePoint(x: number, y: number, rotation: Rotation): [number, number] {
  switch (rotation) {
    case 0:
      return [x, y];
    case 90:
      return [y, 1 - x];
    case 180:
      return [1 - x, 1 - y];
    case 270:
      return [1 - y, x];
  }
}

function boxFromPoints(a: [number, number], b: [number, number]): Box {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
}

/** Khung ở khung chưa xoay (bản đồ) → khung hiển thị. */
export const rotateBox = (box: Box, rotation: Rotation): Box => boxFromPoints(rotatePoint(box[0], box[1], rotation), rotatePoint(box[2], box[3], rotation));

/** Khung hiển thị → khung chưa xoay. */
export const unrotateBox = (box: Box, rotation: Rotation): Box => boxFromPoints(unrotatePoint(box[0], box[1], rotation), unrotatePoint(box[2], box[3], rotation));

export const boxArea = (b: Box): number => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);

export function intersectArea(a: Box, b: Box): number {
  return Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
}

export const containsPoint = (b: Box, x: number, y: number, pad = 0): boolean => x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad;

/**
 * Gộp các hình chữ nhật của một vùng chọn: hai hình cùng dòng (phần chồng theo chiều dọc ≥ một nửa hình thấp hơn)
 * và sát nhau theo chiều ngang (khe ≤ `gap`) thành một. Hình rỗng bị bỏ. Kết quả xếp từ trên xuống, trái sang phải.
 */
export function mergeRects(rects: Box[], gap = 0.01): Box[] {
  const sorted = rects.filter((r) => r[2] - r[0] > 1e-4 && r[3] - r[1] > 1e-4).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const out: Box[] = [];
  for (const r of sorted) {
    const last = out.find((o) => {
      const overlap = Math.min(o[3], r[3]) - Math.max(o[1], r[1]);
      const minH = Math.min(o[3] - o[1], r[3] - r[1]);
      return overlap >= minH / 2 && r[0] <= o[2] + gap && r[2] >= o[0] - gap;
    });
    if (last) {
      last[0] = Math.min(last[0], r[0]);
      last[1] = Math.min(last[1], r[1]);
      last[2] = Math.max(last[2], r[2]);
      last[3] = Math.max(last[3], r[3]);
    } else out.push([...r] as Box);
  }
  return out.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

const isBox = (v: unknown): v is Box =>
  Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === "number" && Number.isFinite(n)) && v[2] >= v[0] && v[3] >= v[1];

/**
 * Kiểm `paragraphs.json` đọc từ đĩa (file có thể cũ, hỏng hoặc bị sửa tay): giữ các đoạn đúng dạng, bỏ phần còn lại.
 * Trả null nếu cả file sai dạng.
 */
export function parseParagraphMap(raw: unknown): ParagraphMapFile | null {
  if (!raw || typeof raw !== "object") return null;
  const file = raw as Record<string, unknown>;
  if (file.version !== 1 || !Array.isArray(file.paragraphs)) return null;
  const seen = new Set<string>();
  const paragraphs: ParagraphRecord[] = [];
  for (const p of file.paragraphs as unknown[]) {
    if (!p || typeof p !== "object") continue;
    const r = p as Record<string, unknown>;
    if (typeof r.id !== "string" || !r.id || seen.has(r.id)) continue;
    if (typeof r.page !== "number" || !Number.isInteger(r.page) || r.page < 1) continue;
    if (!isBox(r.src_box)) continue;
    if (typeof r.source_key !== "string" || !r.source_key) continue;
    const dst = Array.isArray(r.dst_boxes) ? r.dst_boxes.filter(isBox) : [];
    seen.add(r.id);
    paragraphs.push({
      id: r.id,
      page: r.page,
      kind: r.kind === "toc" || r.kind === "image" ? r.kind : "body",
      layout_label: typeof r.layout_label === "string" && r.layout_label ? r.layout_label : null,
      src_box: r.src_box,
      dst_boxes: dst.length ? dst : [r.src_box],
      src_text: typeof r.src_text === "string" ? r.src_text : "",
      dst_text: typeof r.dst_text === "string" ? r.dst_text : "",
      source_key: r.source_key,
      src_raw: typeof r.src_raw === "string" ? r.src_raw : "",
      dst_raw: typeof r.dst_raw === "string" ? r.dst_raw : "",
    });
  }
  return {
    version: 1,
    source_pdf: typeof file.source_pdf === "string" ? file.source_pdf : "",
    run_started_at: typeof file.run_started_at === "string" ? file.run_started_at : "",
    book_rev: typeof file.book_rev === "number" ? file.book_rev : 0,
    paragraphs,
  };
}

/** Một phần của vùng chọn nằm trên một trang: các hình chữ nhật ở khung hiển thị và góc xoay của trang đó. */
export interface SelectionPart {
  page: number;
  rects: Box[];
  rotation: Rotation;
}

/** Đoạn và các khung của nó ở một bên, trong khung chưa xoay. */
export interface ParagraphPlace {
  record: ParagraphRecord;
  page: number;
  boxes: Box[];
}

export const otherSide = (side: Side): Side => (side === "src" ? "dst" : "src");

/** Dung sai khi bấm sát mép khung đoạn (khung của BabelDOC ôm sát chữ). */
const HIT_PAD = 0.004;

export class ParagraphMap {
  readonly file: ParagraphMapFile;
  private readonly ids = new Map<string, ParagraphRecord>();
  private readonly pages = new Map<number, ParagraphRecord[]>();

  constructor(file: ParagraphMapFile) {
    this.file = file;
    for (const p of file.paragraphs) {
      this.ids.set(p.id, p);
      const list = this.pages.get(p.page) ?? [];
      list.push(p);
      this.pages.set(p.page, list);
    }
  }

  get size(): number {
    return this.ids.size;
  }

  byId(id: string | undefined | null): ParagraphRecord | null {
    return (id && this.ids.get(id)) || null;
  }

  onPage(page: number): ParagraphRecord[] {
    return this.pages.get(page) ?? [];
  }

  /** Khung của đoạn ở một bên (khung chưa xoay). Đoạn và bản dịch của nó nằm cùng số trang ở hai PDF. */
  boxes(record: ParagraphRecord, side: Side): Box[] {
    return side === "src" ? [record.src_box] : record.dst_boxes;
  }

  /**
   * Đoạn chứa điểm (x, y) ở khung hiển thị của trang `page` bên `side`. Nhiều đoạn chồng nhau (khung trang ảnh
   * hay mục lục phủ lên khung thường) thì lấy đoạn có khung nhỏ nhất, vì nó cụ thể hơn.
   */
  hitTest(side: Side, page: number, x: number, y: number, rotation: Rotation = 0): ParagraphRecord | null {
    const [u, v] = unrotatePoint(x, y, rotation);
    let best: ParagraphRecord | null = null;
    let bestArea = Infinity;
    for (const p of this.onPage(page)) {
      for (const b of this.boxes(p, side)) {
        if (containsPoint(b, u, v, HIT_PAD) && boxArea(b) < bestArea) {
          best = p;
          bestArea = boxArea(b);
        }
      }
    }
    return best;
  }

  /**
   * Đoạn chứa phần lớn vùng chọn (diện tích chồng lấn lớn nhất, cộng trên mọi trang của vùng chọn).
   * Vùng chọn không chạm đoạn nào thì null.
   */
  fromSelection(side: Side, parts: SelectionPart[]): ParagraphRecord | null {
    const score = new Map<string, number>();
    for (const part of parts) {
      const rects = part.rects.map((r) => unrotateBox(r, part.rotation));
      for (const p of this.onPage(part.page)) {
        let area = 0;
        for (const b of this.boxes(p, side)) for (const r of rects) area += intersectArea(b, r);
        if (area > 0) score.set(p.id, (score.get(p.id) ?? 0) + area);
      }
    }
    let best: string | null = null;
    let bestScore = 0;
    for (const [id, s] of score) {
      if (s > bestScore) {
        best = id;
        bestScore = s;
      }
    }
    return this.byId(best);
  }

  /** Nơi của đoạn `id` ở bên `side` (gọi với bên kia của bên đang chọn để làm sáng chéo). */
  place(id: string, side: Side): ParagraphPlace | null {
    const record = this.byId(id);
    return record ? { record, page: record.page, boxes: this.boxes(record, side) } : null;
  }

  /** Đoạn tương ứng ở bên kia của `from`. */
  counterpart(id: string, from: Side): ParagraphPlace | null {
    return this.place(id, otherSide(from));
  }
}
