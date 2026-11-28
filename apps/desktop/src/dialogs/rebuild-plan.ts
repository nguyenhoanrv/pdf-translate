// Danh sách chỗ sửa của hộp "Xem lại trước khi dựng lại", số đoạn sẽ dịch lại và ước tính, và việc hủy các chỗ sửa bị bỏ chọn. Hàm thuần
// (trừ `cancelChanges`, ghi qua store); luật chọn đoạn y như lõi (`edits.pending_keys`).
import type { GlossaryRow } from "../pdf/glossary-csv";
import type { ParagraphMap } from "../pdf/parmap";
import { normTerm, pyStrip, tokenRanges, type OverrideEntry, type OverridesStore, type PendingChanges, type UserGlossaryStore } from "../state/edits";
import { estimateWords, type Estimate, type EstimateInput } from "../translate/estimate";
import type { ParagraphRecord, RebuildBaseline, UserTerm } from "../translate/sidecar";
import { tokenLabel } from "./token-editor";

/** Chữ thô của lõi (còn placeholder và thẻ) thành chữ đọc được: bỏ thẻ kiểu chữ, công thức hiện như chip của ô sửa (`ƒ1`). */
export function readable(raw: string): string {
  let out = "";
  let at = 0;
  for (const t of tokenRanges(raw)) {
    out += raw.slice(at, t.from) + (t.text.startsWith("<") ? "" : tokenLabel(t.text));
    at = t.to;
  }
  return (out + raw.slice(at)).replace(/[ \t]{2,}/g, " ").trim();
}

/** "Trang 3 · đoạn 2": thứ tự của đoạn trong các đoạn cùng trang của bản đồ. */
export function paragraphLabel(map: ParagraphMap | null, p: Pick<ParagraphRecord, "id" | "page">): string {
  const index = map?.file.paragraphs.filter((x) => x.page === p.page).findIndex((x) => x.id === p.id) ?? -1;
  return index >= 0 ? `Trang ${p.page} · đoạn ${index + 1}` : `Trang ${p.page}`;
}

/** Một đoạn đã sửa: "cũ → mới" theo chữ đang có trong PDF và chữ sẽ có sau khi dựng lại. */
export interface ParagraphItem {
  kind: "paragraph";
  key: string;
  paragraph: ParagraphRecord;
  /** Mã của mục trong overrides.json (đoạn sửa); với đoạn về bản máy dịch là mã đoạn. */
  overrideId: string;
  /** Chữ đang có trong PDF. */
  before: string;
  /** Chữ sau khi dựng lại; null khi không biết bản máy dịch (bộ nhớ dịch hỏng). */
  after: string | null;
  /** Đoạn đã bỏ chỗ sửa ("Về bản máy dịch"). */
  restore: boolean;
}

/** Một thuật ngữ đã đổi so với lần chạy gần nhất. */
export interface TermItem {
  kind: "term";
  key: string;
  source: string;
  change: "added" | "changed" | "reverted" | "removed";
  /** Bản lần chạy trước dùng; null khi thuật ngữ mới thêm. */
  before: string | null;
  /** Bản sẽ dùng; null khi thuật ngữ đã thêm bị xóa. */
  after: string | null;
}

export type RebuildItem = ParagraphItem | TermItem;

const byNorm = (rows: readonly UserTerm[]) => new Map(rows.map((t) => [normTerm(t.source), t] as const));

/** Các mục của hộp xem trước, từ `pendingChanges`: đoạn theo trang và thứ tự trong bản đồ, rồi thuật ngữ. */
export function rebuildItems(
  map: ParagraphMap | null,
  pending: PendingChanges,
  overrides: readonly OverrideEntry[],
  user: readonly UserTerm[],
  baseline: RebuildBaseline | null,
  base: readonly GlossaryRow[] | null,
): RebuildItem[] {
  if (!map) return [];
  const order = new Map(map.file.paragraphs.map((p, i) => [p.id, i] as const));
  const firstOf = (key: string) => map.file.paragraphs.find((p) => p.source_key === key) ?? null;
  const paragraphs: ParagraphItem[] = [];
  for (const id of pending.edited) {
    const o = overrides.find((x) => x.id === id);
    const p = o ? (map.byId(o.id) ?? firstOf(o.source_key)) : null;
    if (o && p) paragraphs.push({ kind: "paragraph", key: `o:${o.id}`, paragraph: p, overrideId: o.id, before: p.dst_raw, after: o.translation, restore: false });
  }
  for (const id of pending.restored) {
    const p = map.byId(id);
    const machine = p ? baseline?.memory?.[p.source_key] : undefined;
    if (p) paragraphs.push({ kind: "paragraph", key: `r:${p.id}`, paragraph: p, overrideId: p.id, before: p.dst_raw, after: typeof machine === "string" ? machine : null, restore: true });
  }
  paragraphs.sort((a, b) => a.paragraph.page - b.paragraph.page || (order.get(a.paragraph.id) ?? 0) - (order.get(b.paragraph.id) ?? 0));
  const now = byNorm(user);
  const applied = byNorm(baseline?.applied ?? []);
  const lot0 = new Map((base ?? []).map((r) => [normTerm(r.source), pyStrip(r.target)] as const));
  const terms: TermItem[] = pending.terms.map((source) => {
    const k = normTerm(source);
    const cur = now.get(k);
    const old = applied.get(k);
    const machine = lot0.get(k) || null;
    const item = { kind: "term" as const, key: `t:${k}`, source: cur?.source ?? old?.source ?? source };
    if (cur) return { ...item, change: old || machine ? ("changed" as const) : ("added" as const), before: old?.target ?? machine, after: cur.target };
    return { ...item, change: machine ? ("reverted" as const) : ("removed" as const), before: old?.target ?? null, after: machine };
  });
  return [...paragraphs, ...terms];
}

/** Số đoạn sẽ dịch lại với các mục được chọn, theo bản đồ đoạn, và ước tính tiền và thời gian của phần gọi LLM. */
export interface RebuildSummary {
  /** Đoạn (trong bản đồ) sẽ đổi: mọi đoạn cùng chữ nguồn với đoạn sửa, và đoạn có chữ nguồn chứa thuật ngữ đã đổi. */
  paragraphs: number;
  /** Đoạn áp chỗ sửa tay hay về bản máy dịch (không gọi LLM). */
  applied: number;
  /** Đoạn chứa thuật ngữ đã đổi, không có chỗ sửa tay: lõi gọi lại LLM. */
  llm: number;
  /** Ước tính cho số chữ của các đoạn gọi lại LLM; null khi không đoạn nào gọi LLM. */
  estimate: Estimate | null;
}

/**
 * Tóm tắt các mục được chọn. Đoạn chứa thuật ngữ: chữ nguồn (`src_raw`, không phân biệt hoa thường) chứa thuật ngữ, như lõi. Đoạn có chỗ
 * sửa tay hợp lệ thì lõi dùng chỗ sửa, không gọi LLM. Số chữ đếm mỗi chữ nguồn một lần (bộ nhớ dịch trả lại các đoạn trùng).
 */
export function summarize(
  map: ParagraphMap | null,
  selected: readonly RebuildItem[],
  overrides: readonly OverrideEntry[],
  input: Pick<EstimateInput, "history" | "model" | "review">,
): RebuildSummary {
  const rows = map?.file.paragraphs ?? [];
  const appliedKeys = new Set(selected.flatMap((i) => (i.kind === "paragraph" ? [i.paragraph.source_key] : [])));
  const terms = selected.flatMap((i) => (i.kind === "term" ? [i.source.toLowerCase()] : [])).filter((t) => t.trim());
  const overridden = new Set(overrides.map((o) => o.source_key));
  const termKeys = new Set(rows.filter((p) => terms.some((t) => p.src_raw.toLowerCase().includes(t))).map((p) => p.source_key));
  const llmKeys = new Set([...termKeys].filter((k) => !overridden.has(k) && !appliedKeys.has(k)));
  const llmRows = rows.filter((p) => llmKeys.has(p.source_key));
  const chars = [...llmKeys].reduce((n, k) => n + (rows.find((p) => p.source_key === k)?.src_text.length ?? 0), 0);
  return {
    paragraphs: rows.filter((p) => appliedKeys.has(p.source_key) || termKeys.has(p.source_key)).length,
    applied: rows.filter((p) => appliedKeys.has(p.source_key)).length,
    llm: llmRows.length,
    estimate: llmRows.length ? estimateWords(new Set(llmRows.map((p) => p.page)).size, { chars, imagePages: 0 }, input) : null,
  };
}

export interface CancelStores {
  overrides: Pick<OverridesStore, "get" | "save" | "restore" | "reinstate">;
  glossary: Pick<UserGlossaryStore, "items" | "setTarget" | "remove">;
}

/**
 * Hủy chỗ sửa của các mục bị bỏ chọn, đưa từng mục về đúng chữ đang có trong PDF: đoạn sửa thì bỏ bản sửa (PDF đang mang bản sửa cũ hơn
 * thì đặt lại bản đó), đoạn về bản máy dịch thì đặt lại chữ sửa trong PDF, thuật ngữ thì về bản lần chạy trước dùng. Trả hàm Hoàn tác
 * (true khi đặt lại được hết); null khi không mục nào hủy được.
 */
export function cancelChanges(items: readonly RebuildItem[], stores: CancelStores, baseline: RebuildBaseline | null, base: readonly GlossaryRow[] | null): (() => boolean) | null {
  const rows = base ?? [];
  const undos: (() => boolean)[] = [];
  const applied = byNorm(baseline?.applied ?? []);
  for (const item of items) {
    if (item.kind === "paragraph") {
      const p = item.paragraph;
      if (item.restore) {
        if (stores.overrides.save(p, p.dst_raw) === null) undos.push(() => stores.overrides.restore(p.id));
        continue;
      }
      const entry = stores.overrides.get(item.overrideId);
      if (!entry || !stores.overrides.restore(item.overrideId)) continue;
      const machine = baseline?.memory?.[p.source_key];
      // PDF đang mang một bản sửa đã áp từ trước (khác bản máy dịch): giữ bản đó
      const older = typeof machine === "string" && pyStrip(machine) !== pyStrip(p.dst_raw) && stores.overrides.save(p, p.dst_raw) === null;
      undos.push(() => (!older || stores.overrides.restore(p.id)) && stores.overrides.reinstate(entry));
      continue;
    }
    const k = normTerm(item.source);
    const cur = stores.glossary.items.find((t) => normTerm(t.source) === k) ?? null;
    const old = applied.get(k) ?? null;
    const ok = old ? stores.glossary.setTarget(rows, old.source, old.target) : stores.glossary.remove(item.source);
    if (ok) undos.push(() => (cur ? stores.glossary.setTarget(rows, cur.source, cur.target) : stores.glossary.remove(item.source)));
  }
  if (!undos.length) return null;
  return () => undos.reduceRight((all, undo) => undo() && all, true);
}
