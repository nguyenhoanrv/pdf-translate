// Highlight và ghi chú của một bản dịch (`<out>/notes.json`): nạp, thêm, sửa, xóa, ghi tuần tự, và bám lại highlight
// sau khi bản dịch đổi (dịch lại hoặc dựng lại sau khi sửa đoạn).
import { z } from "zod";
import { mergeRects, rotateBox, type ParagraphMap } from "../pdf/parmap";
import { bestOccurrence, cleanText, findAll, findNearest, occurrenceRects, spansIn, type PageText } from "../pdf/text-locate";
import type { Side } from "../translate/assist";
import { emptySidecar, HIGHLIGHT_COLORS, loadNotes, saveNotes, type Box, type Highlight, type HighlightColor, type NotesFile } from "../translate/sidecar";
import { SidecarList, type ListSnapshot } from "./sidecar-list";

export interface NotesIO {
  load(outDir: string): Promise<NotesFile>;
  save(outDir: string, notes: NotesFile): Promise<void>;
}

const defaultIO: NotesIO = { load: loadNotes, save: saveNotes };

export type NotesSnapshot = ListSnapshot<Highlight>;

/** Số highlight tối đa giữ trong một tài liệu; quá số này thì từ chối thêm (file và giao diện vẫn nhẹ). */
export const MAX_HIGHLIGHTS = 5000;
/** Số hình chữ nhật tối đa của một highlight (lõi `annotate.py` cũng cắt ở 500). */
export const MAX_RECTS = 500;
/** Ghi chú dài nhất giữ lại (ký tự). */
export const MAX_NOTE = 20000;
/** Chữ đã chọn dài nhất giữ trong highlight (ký tự); phần sau bị cắt, offset vẫn đúng với phần đầu. */
export const MAX_TEXT = 4000;

let seq = 0;
export const newHighlightId = (): string => `h${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);

/** Hình chữ nhật: bốn số hữu hạn (zod từ chối NaN và Infinity). */
const boxSchema: z.ZodType<Box> = z.tuple([z.number(), z.number(), z.number(), z.number()]);

/**
 * Luật cứu dữ liệu của từng trường của một highlight đọc từ đĩa (hình dạng là kiểu `Highlight` sinh từ schema; `satisfies` buộc
 * mỗi trường của kiểu đó có một luật). Trường quyết định giữ hay bỏ mục (`id`, `side`, `page`, `color`) không có giá trị
 * thay thế; các trường còn lại sai kiểu thì rơi về giá trị mặc định. `rects` nhận mọi thứ để lọc từng hộp riêng
 * (hộp sai bị bỏ, highlight vẫn giữ). Không dùng `NotesFileSchema` sinh ra: nó từ chối cả file thay vì sửa từng trường.
 */
const highlightSchema = z.object({
  id: z.string().min(1),
  side: z.enum(["src", "dst"]),
  page: z.number().refine((n) => Number.isInteger(n) && n >= 1),
  color: z.enum(HIGHLIGHT_COLORS),
  rects: z.array(z.unknown()).catch([]),
  paragraph_id: z.string().catch(""),
  text: z.string().catch(""),
  offset: z.number().catch(-1),
  note: z.string().min(1).optional().catch(undefined),
  created_at: z.string().catch(() => new Date(0).toISOString()),
  needs_review: z.literal(true).optional().catch(undefined),
} satisfies Record<keyof Highlight, z.ZodType>);

/** Kiểm dữ liệu đọc từ notes.json: bỏ mục sai dạng, chuẩn hóa hình chữ nhật về 0..1. Không bao giờ ném lỗi. */
export function sanitizeNotes(raw: unknown): Highlight[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as NotesFile).highlights) ? (raw as NotesFile).highlights : [];
  const out: Highlight[] = [];
  const seen = new Set<string>();
  for (const item of list as unknown[]) {
    const parsed = highlightSchema.safeParse(item);
    if (!parsed.success || seen.has(parsed.data.id)) continue;
    const h = parsed.data;
    const rects: Box[] = [];
    for (const r of h.rects) {
      const box = boxSchema.safeParse(r);
      if (box.success) rects.push(box.data.map(clamp01) as Box);
    }
    seen.add(h.id);
    out.push({
      id: h.id,
      paragraph_id: h.paragraph_id,
      side: h.side,
      page: h.page,
      color: h.color,
      rects: rects.slice(0, MAX_RECTS),
      text: h.text,
      offset: h.offset,
      ...(h.note ? { note: h.note } : {}),
      created_at: h.created_at,
      ...(h.needs_review ? { needs_review: true } : {}),
    });
  }
  return out;
}

/** Xếp theo trang, rồi theo vị trí từ trên xuống, rồi theo lúc tạo (danh sách của tab Ghi chú). */
export function sortHighlights(list: readonly Highlight[]): Highlight[] {
  const top = (h: Highlight) => (h.rects.length ? Math.min(...h.rects.map((r) => r[1])) : 0);
  return [...list].sort((a, b) => a.page - b.page || top(a) - top(b) || a.created_at.localeCompare(b.created_at));
}

/** Hai highlight cùng chỗ (cùng bên, trang, đoạn, chữ và vị trí): bấm Highlight hai lần không tạo bản trùng. */
export function sameSpot(a: Pick<Highlight, "side" | "page" | "paragraph_id" | "text" | "offset" | "rects">, b: typeof a): boolean {
  if (a.side !== b.side || a.page !== b.page || a.paragraph_id !== b.paragraph_id || a.text !== b.text) return false;
  if (a.offset >= 0 || b.offset >= 0) return a.offset === b.offset;
  // không biết vị trí trong đoạn: so hình chữ nhật đầu tiên
  const ra = a.rects[0];
  const rb = b.rects[0];
  return !!ra && !!rb && ra.every((v, i) => Math.abs(v - rb[i]) < 0.002);
}

export type NewHighlight = Pick<Highlight, "paragraph_id" | "side" | "page" | "color" | "rects" | "text" | "offset"> & { note?: string };

export class NotesStore extends SidecarList<Highlight> {
  constructor(outDir: string, onError: (message: string) => void, io: NotesIO = defaultIO) {
    super(
      {
        outDir,
        label: "ghi chú (notes.json)",
        load: async (dir) => (await io.load(dir)) ?? emptySidecar.notes(),
        save: (dir, highlights) => io.save(dir, { version: 2, highlights }),
        sanitize: sanitizeNotes,
        onError,
        rejectOverBudget: true,
      },
      { status: "loading", items: [], error: null },
    );
  }

  /** Thêm highlight; nếu cùng chỗ đã có thì trả bản có sẵn (gắn thêm ghi chú nếu bản mới có). Null khi không thêm được. */
  add(input: NewHighlight): Highlight | null {
    const text = cleanText(input.text).slice(0, MAX_TEXT);
    const rects = input.rects.slice(0, MAX_RECTS).map((b) => b.map(clamp01) as Box);
    if (!text && !rects.length) return null;
    const draft: Highlight = {
      id: newHighlightId(),
      paragraph_id: input.paragraph_id,
      side: input.side,
      page: input.page,
      color: input.color,
      rects,
      text,
      offset: input.offset,
      created_at: new Date().toISOString(),
      ...(input.note?.trim() ? { note: input.note.trim().slice(0, MAX_NOTE) } : {}),
    };
    let result: Highlight | null = draft;
    const ok = this.apply((list) => {
      const existing = list.find((h) => sameSpot(h, draft));
      if (existing) {
        result = existing;
        if (!draft.note || existing.note) return list;
        const merged = { ...existing, note: draft.note };
        result = merged;
        return list.map((h) => (h.id === existing.id ? merged : h));
      }
      if (list.length >= MAX_HIGHLIGHTS) {
        result = null;
        this.opts.onError(`Tài liệu đã có ${MAX_HIGHLIGHTS} highlight; xóa bớt để thêm mới.`);
        return list;
      }
      return [...list, draft];
    });
    return ok ? result : null;
  }

  /** Sửa ghi chú; chuỗi rỗng thì bỏ ghi chú (highlight vẫn còn). */
  setNote(id: string, note: string): void {
    const clean = note.trim().slice(0, MAX_NOTE);
    this.apply((list) => {
      const h = list.find((x) => x.id === id);
      if (!h || (h.note ?? "") === clean) return list;
      return list.map((x) => {
        if (x.id !== id) return x;
        const { note: _old, ...rest } = x;
        return clean ? { ...rest, note: clean } : rest;
      });
    });
  }

  /** Đổi màu một highlight; trả false nếu không áp được (highlight đã mất, file hỏng). */
  setColor(id: string, color: HighlightColor): boolean {
    if (!this.items.some((h) => h.id === id)) return false;
    return this.apply((list) => (list.some((h) => h.id === id && h.color !== color) ? list.map((h) => (h.id === id ? { ...h, color } : h)) : list));
  }

  remove(id: string): void {
    this.apply((list) => (list.some((h) => h.id === id) ? list.filter((h) => h.id !== id) : list));
  }

  /**
   * Đặt lại đúng một highlight đã bỏ (Hoàn tác), ở vị trí `index` cũ nếu còn hợp lệ. Trả false nếu cùng mã đã có lại
   * (không đè) hay không áp được.
   */
  reinstate(h: Highlight, index = Number.POSITIVE_INFINITY): boolean {
    if (this.items.some((x) => x.id === h.id)) return false;
    return this.apply((list) => {
      if (list.some((x) => x.id === h.id)) return list;
      const at = Math.max(0, Math.min(index, list.length));
      return [...list.slice(0, at), h, ...list.slice(at)];
    });
  }

  /** Thay cả danh sách (sau khi bám lại). */
  replaceAll(next: Highlight[]): void {
    this.apply(() => next);
  }
}

/** Chữ của đoạn ở một bên, đã NFC (vị trí `offset` tính trên chuỗi này). */
export const paragraphText = (p: { src_text: string; dst_text: string }, side: Side): string => (side === "src" ? p.src_text : p.dst_text).normalize("NFC");

/**
 * Vị trí của `text` trong chữ của đoạn: lần xuất hiện ứng với lần mà vùng chọn chồng lên trong text layer.
 * Chữ chỉ xuất hiện một lần thì là lần đó; không tìm thấy thì -1.
 */
export function locateOffset(paraText: string, text: string, selection: Box[], page: PageText | null, paraBoxes: Box[]): number {
  const inPara = findAll(paraText, text);
  if (!inPara.length) return -1;
  if (inPara.length === 1 || !page) return inPara[0][0];
  const shown = paraBoxes.map((b) => rotateBox(b, page.rotation));
  const k = bestOccurrence(occurrenceRects(spansIn(page.spans, shown), text), selection);
  return inPara[Math.min(k, inPara.length - 1)][0];
}

/** Phần vùng chọn trên một trang (khung hiển thị) cùng chữ của phần đó. */
export interface SelectedPart {
  page: number;
  rects: Box[];
  rotation: PageText["rotation"];
  text: string;
}

/**
 * Highlight cho một vùng chọn: mỗi trang một highlight (vùng chọn xuyên trang), gắn với đoạn chứa phần lớn phần chọn
 * trên trang đó. Không có bản đồ (lõi không dựng được) thì highlight vẫn lưu theo trang với `paragraph_id` rỗng và `offset` -1.
 * Mọi highlight mang màu `color`; `note` gắn vào highlight của trang có nhiều chữ được chọn nhất.
 */
export async function highlightsFromSelection(
  side: Side,
  parts: readonly SelectedPart[],
  map: ParagraphMap | null,
  pageText: (side: Side, page: number) => Promise<PageText | null>,
  color: HighlightColor,
  note?: string,
): Promise<NewHighlight[]> {
  const usable = parts.filter((p) => p.rects.length && cleanText(p.text));
  const main = usable.reduce((best, p, i) => (cleanText(p.text).length > cleanText(usable[best].text).length ? i : best), 0);
  const out: NewHighlight[] = [];
  for (const [i, part] of usable.entries()) {
    const text = cleanText(part.text);
    const para = map?.fromSelection(side, [part]) ?? null;
    let offset = -1;
    if (para) {
      const paraText = paragraphText(para, side);
      // chỉ cần đọc chữ trang khi chữ xuất hiện nhiều lần trong đoạn
      const page = findAll(paraText, text).length > 1 ? await pageText(side, part.page) : null;
      offset = locateOffset(paraText, text, part.rects, page, map!.boxes(para, side));
    }
    out.push({ paragraph_id: para?.id ?? "", side, page: part.page, color, rects: mergeRects(part.rects), text, offset, ...(note && i === main ? { note } : {}) });
  }
  return out;
}

/** Đoạn trên trang `page` có chữ chứa `text` ở bên `side`; nhiều đoạn thì lấy đoạn chồng nhiều nhất với `rects`. */
function findParagraphByText(map: ParagraphMap, side: Side, page: number, text: string, rects: Box[], rotation: PageText["rotation"]) {
  const hits = map.onPage(page).filter((p) => findAll(paragraphText(p, side), text).length > 0);
  if (hits.length <= 1) return hits[0] ?? null;
  return map.fromSelection(side, [{ page, rects, rotation }]) ?? hits[0];
}

/** Kết quả bám lại một highlight. */
export interface RebindResult {
  highlight: Highlight;
  changed: boolean;
}

/**
 * Bám lại một highlight vào bản đồ đoạn mới.
 *
 * - `oldMap` có và chữ của đoạn ở bên đó không đổi: giữ nguyên.
 * - Bên gốc: chữ gốc không đổi khi dựng lại; chỉ cập nhật mã đoạn nếu mã cũ không còn (tìm lại theo chữ trên cùng trang).
 * - Bên dịch: tìm lại `text` trong `dst_text` mới, lấy lần xuất hiện gần `offset` cũ nhất, tính lại hình chữ nhật từ
 *   chữ của trang (`page`). Không thấy chữ (hoặc không tính được hình) thì chuyển thành highlight cả đoạn (`dst_boxes`)
 *   và gắn `needs_review`. Đoạn biến mất hẳn: giữ hình cũ và gắn `needs_review`.
 */
export function rebindOne(h: Highlight, map: ParagraphMap, page: PageText | null, oldMap?: ParagraphMap | null): RebindResult {
  const r = rebindCore(h, map, page, oldMap);
  // so cả nội dung: bám lại nhiều lần liền (cùng bản đồ) không được coi là có thay đổi
  return r.highlight === h || JSON.stringify(r.highlight) === JSON.stringify(h) ? { highlight: h, changed: false } : r;
}

function rebindCore(h: Highlight, map: ParagraphMap, page: PageText | null, oldMap?: ParagraphMap | null): RebindResult {
  const same = { highlight: h, changed: false };
  const rotation = page?.rotation ?? 0;
  const cur = map.byId(h.paragraph_id);
  const old = oldMap?.byId(h.paragraph_id) ?? null;
  if (cur && old && paragraphText(cur, h.side) === paragraphText(old, h.side)) return same;

  if (h.side === "src") {
    if (cur) return same;
    const found = h.text ? findParagraphByText(map, "src", h.page, h.text, h.rects, rotation) : null;
    if (found) {
      const offset = findNearest(paragraphText(found, "src"), h.text, h.offset)?.[0] ?? -1;
      return { highlight: { ...h, paragraph_id: found.id, offset }, changed: true };
    }
    // highlight làm khi chưa có bản đồ: không có gì để so, giữ nguyên
    return h.paragraph_id && !h.needs_review ? { highlight: { ...h, needs_review: true }, changed: true } : same;
  }

  const para = cur ?? (h.text ? findParagraphByText(map, "dst", h.page, h.text, h.rects, rotation) : null);
  if (!para) return h.paragraph_id && !h.needs_review ? { highlight: { ...h, needs_review: true }, changed: true } : same;

  const dst = paragraphText(para, "dst");
  const whole = (): RebindResult => ({
    highlight: { ...h, paragraph_id: para.id, page: para.page, rects: para.dst_boxes.map((b) => rotateBox(b, rotation)), needs_review: true },
    changed: true,
  });
  const all = h.text ? findAll(dst, h.text) : [];
  if (!all.length) return whole();
  // không có bản đồ cũ để so: chữ còn đúng chỗ cũ trong đoạn thì giữ nguyên
  if (!old && para.id === h.paragraph_id && all.some((m) => m[0] === h.offset)) return same;
  const near = findNearest(dst, h.text, h.offset)!;
  const k = all.findIndex((m) => m[0] === near[0]);
  if (!page) return whole();
  const shown = para.dst_boxes.map((b) => rotateBox(b, rotation));
  const occ = occurrenceRects(spansIn(page.spans, shown), h.text);
  if (!occ.length) return whole();
  const rects = mergeRects(occ[Math.min(k, occ.length - 1)]).slice(0, MAX_RECTS);
  const { needs_review: _drop, ...rest } = h;
  return { highlight: { ...rest, paragraph_id: para.id, page: para.page, offset: near[0], rects }, changed: true };
}

/**
 * Bám lại mọi highlight vào bản đồ mới. `pageText(side, page)` trả chữ của trang trong PDF MỚI (null nếu không đọc được);
 * mỗi trang chỉ được hỏi một lần. Trả danh sách mới và cờ có gì đổi không (không đổi thì khỏi ghi file).
 */
export async function rebindHighlights(
  highlights: readonly Highlight[],
  map: ParagraphMap,
  pageText: (side: Side, page: number) => Promise<PageText | null>,
  oldMap?: ParagraphMap | null,
): Promise<{ highlights: Highlight[]; changed: boolean }> {
  const cache = new Map<string, Promise<PageText | null>>();
  const textOf = (side: Side, page: number) => {
    const key = `${side}:${page}`;
    if (!cache.has(key)) cache.set(key, pageText(side, page).catch(() => null));
    return cache.get(key)!;
  };
  let changed = false;
  const out: Highlight[] = [];
  for (const h of highlights) {
    // chỉ đọc chữ trang khi thật sự cần (bên dịch có đoạn đã đổi)
    const quick = rebindCore(h, map, null, oldMap);
    const needsLayout = h.side === "dst" && quick.highlight !== h && !!quick.highlight.needs_review && !!map.byId(quick.highlight.paragraph_id);
    const r = needsLayout ? rebindOne(h, map, await textOf("dst", h.page), oldMap) : rebindOne(h, map, null, oldMap);
    changed ||= r.changed;
    out.push(r.highlight);
  }
  return { highlights: out, changed };
}
