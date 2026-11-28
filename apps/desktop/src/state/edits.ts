// Chỗ người dùng sửa bản dịch: bản sửa tay từng đoạn (`overrides.json`) và thuật ngữ (`glossary-user.csv`), cùng các
// hàm thuần để kiểm bản sửa trước khi lưu và đếm "thay đổi chưa dựng lại".
//
// App chỉ ghi hai file này (qua lệnh Rust có kiểu); lõi đọc chúng ở MỌI lần chạy (packages/core/src/pdf_translate/edits.py).
// Chốt chặn ở đây phải y hệt lõi (`review.override_problem`): bản sửa bị lõi từ chối thì đoạn đó lặng lẽ dùng bản máy
// dịch, nên app chặn ngay lúc lưu. Bộ ca đối chiếu với Python: apps/desktop/scripts/gen-override-guard-cases.py (ghi packages/contracts/fixtures/override-guard-cases.json).
import { z } from "zod";
import type { GlossaryRow } from "../pdf/glossary-csv";
import type { ParagraphMap } from "../pdf/parmap";
import {
  loadOverrides,
  loadUserGlossary,
  saveOverrides,
  saveUserGlossary,
  type OverrideItem,
  type OverridesFile,
  type ParagraphRecord,
  type RebuildBaseline,
  type UserTerm,
} from "../translate/sidecar";
import { SidecarList, type ListSnapshot } from "./sidecar-list";

// ---------- Chốt chặn (bản TS của review.py: STRICT_RE, NUMBER_RE, SEPARATOR_RE, override_problem) ----------

/** Khoảng trắng theo `str.isspace` của Python (khác `\s` của JS: có \x1c–\x1f và \x85, không có ﻿). */
const PY_SPACE = "\\t\\n\\x0b\\x0c\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const PY_STRIP_RE = new RegExp(`^[${PY_SPACE}]+|[${PY_SPACE}]+$`, "gu");
const PY_SPACES_RE = new RegExp(`[${PY_SPACE}]+`, "gu");

/** `str.strip()` của Python. */
export const pyStrip = (s: string): string => s.replace(PY_STRIP_RE, "");

// `\d` của Python (str) là mọi chữ số Unicode (Nd); `.` không khớp xuống dòng.
const STRICT_RE = /\{v?\p{Nd}+\}|\[\[[^\n]*?\]\]|%%[^\n]*?%%|<[^>]+>/gu;
const NUMBER_RE = /\p{Nd}+(?:[.,]\p{Nd}+)?/gu;
const SEPARATOR_RE = /(?<=\p{Nd})[.,](?=\p{Nd})/gu;

/** Placeholder và thẻ (`{v1}`, `<style id='2'>`, `[[…]]`, `%%…%%`) theo thứ tự xuất hiện. */
export const tokensOf = (s: string): string[] => s.match(STRICT_RE) ?? [];

/** Vị trí `[from, to)` (đơn vị UTF-16, như chỉ số chuỗi JS) của từng placeholder/thẻ theo thứ tự; cùng luật với `tokensOf`. */
export function tokenRanges(s: string): { from: number; to: number; text: string }[] {
  return [...s.matchAll(STRICT_RE)].map((m) => ({ from: m.index, to: m.index + m[0].length, text: m[0] }));
}

// NFKC trước khi đếm chữ số, như `override_problem` của lõi: chữ số toàn chiều rộng (４ trong 「４章」) và thường (4 trong "Chương 4") là một.
const digitsOf = (s: string): string[] => (s.replace(STRICT_RE, " ").normalize("NFKC").match(NUMBER_RE) ?? []).map((n) => n.replace(SEPARATOR_RE, ""));

function sameMultiset(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const x = [...a].sort();
  const y = [...b].sort();
  return x.every((v, i) => v === y[i]);
}

export const REASON_EMPTY = "bản dịch rỗng";
export const REASON_TOKENS = "placeholder hoặc thẻ khác chữ nguồn";
export const REASON_NUMBERS = "số khác chữ nguồn";

/**
 * `override_problem` của lõi: null nếu bản sửa dùng được, ngược lại là lý do (đúng chữ của lõi). Placeholder và thẻ phải
 * giữ đúng như chữ nguồn; chữ số giữ nguyên (dấu phân cách thập phân hay hàng nghìn đổi tự do); bản dịch không rỗng.
 * `source` null: chưa có chữ nguồn để so (lõi nhận mà chưa kiểm).
 */
export function overrideProblem(source: string | null, text: string): string | null {
  if (!pyStrip(text)) return REASON_EMPTY;
  if (source === null) return null;
  if (!sameMultiset(tokensOf(text), tokensOf(source))) return REASON_TOKENS;
  if (!sameMultiset(digitsOf(text), digitsOf(source))) return REASON_NUMBERS;
  return null;
}

/** Lõi kiểm bản sửa sau khi `strip()` (`edits.load_overrides`): app kiểm đúng như vậy. */
export const editProblem = (srcRaw: string, translation: string): string | null => overrideProblem(srcRaw, pyStrip(translation));

/** Placeholder/thẻ còn thiếu và thừa so với chữ nguồn (đếm cả số lần), để báo người dùng trước khi lưu. */
export function tokenDiff(source: string, text: string): { missing: string[]; extra: string[] } {
  const left = new Map<string, number>();
  for (const t of tokensOf(source)) left.set(t, (left.get(t) ?? 0) + 1);
  const extra: string[] = [];
  for (const t of tokensOf(text)) {
    const n = left.get(t) ?? 0;
    if (n > 0) left.set(t, n - 1);
    else extra.push(t);
  }
  const missing = [...left.entries()].flatMap(([t, n]) => Array<string>(n).fill(t));
  return { missing, extra };
}

/**
 * Chữ số còn thiếu và thừa so với chữ nguồn, cùng luật với `overrideProblem` (bỏ qua số nằm trong placeholder hay thẻ, dấu phân cách
 * thập phân hay hàng nghìn đổi tự do). Trả số đúng như đã viết trong chữ nguồn (thiếu) và trong bản sửa (thừa), để báo người dùng.
 */
export function numberDiff(source: string, text: string): { missing: string[]; extra: string[] } {
  const numbers = (s: string) => (s.replace(STRICT_RE, " ").normalize("NFKC").match(NUMBER_RE) ?? []).map((raw) => ({ raw, key: raw.replace(SEPARATOR_RE, "") }));
  const left = new Map<string, string[]>();
  for (const n of numbers(source)) left.set(n.key, [...(left.get(n.key) ?? []), n.raw]);
  const extra: string[] = [];
  for (const n of numbers(text)) {
    const rest = left.get(n.key);
    if (rest?.length) rest.shift();
    else extra.push(n.raw);
  }
  return { missing: [...left.values()].flat(), extra };
}

// ---------- Thuật ngữ ----------

/** `glossary.norm` của lõi: bỏ khoảng trắng hai đầu, chữ thường, gộp khoảng trắng. Khóa so thuật ngữ. */
export const normTerm = (s: string): string => pyStrip(s).toLowerCase().replace(PY_SPACES_RE, " ");

export interface MergedTerm {
  /** Thuật ngữ nguồn hiển thị (của người dùng nếu đã sửa, như bảng hiệu lực của lõi). */
  source: string;
  /** Bản dịch đang dùng (của người dùng nếu đã sửa). */
  target: string;
  /** Bản dịch của lượt 0; null khi người dùng thêm thuật ngữ mới. */
  base: string | null;
  /** Dòng có trong `glossary-user.csv`. */
  edited: boolean;
}

/** Bảng gộp = bảng của lượt 0 với dòng của người dùng đè lên cùng thuật ngữ, thuật ngữ mới thêm ở cuối (`edits.merge_glossary`). */
export function mergeGlossary(base: readonly GlossaryRow[], user: readonly UserTerm[]): MergedTerm[] {
  const rows = new Map<string, MergedTerm>();
  for (const r of base) {
    const source = pyStrip(r.source);
    const target = pyStrip(r.target);
    if (!source || !target) continue;
    rows.set(normTerm(source), { source, target, base: target, edited: false });
  }
  for (const u of user) {
    const key = normTerm(u.source);
    const old = rows.get(key);
    rows.set(key, { source: pyStrip(u.source), target: pyStrip(u.target), base: old?.base ?? null, edited: true });
  }
  return [...rows.values()];
}

/**
 * Đặt bản dịch của một thuật ngữ. Trùng bản của lượt 0 thì bỏ dòng của người dùng (quay về lượt 0); khác thì thêm hoặc
 * thay dòng đó, giữ vị trí cũ. Trả `null` khi bản dịch hay thuật ngữ rỗng (không đổi gì).
 */
export function setTerm(user: readonly UserTerm[], base: readonly GlossaryRow[], source: string, target: string): UserTerm[] | null {
  const src = pyStrip(source);
  const tgt = pyStrip(target);
  if (!src || !tgt) return null;
  const key = normTerm(src);
  const baseRow = base.find((r) => normTerm(r.source) === key && pyStrip(r.target));
  const i = user.findIndex((u) => normTerm(u.source) === key);
  if (baseRow && pyStrip(baseRow.target) === tgt) return i < 0 ? [...user] : user.filter((_, j) => j !== i);
  const entry = { source: i >= 0 ? user[i].source : baseRow ? pyStrip(baseRow.source) : src, target: tgt };
  return i >= 0 ? user.map((u, j) => (j === i ? entry : u)) : [...user, entry];
}

/** Bỏ dòng người dùng của một thuật ngữ: bảng quay về bản của lượt 0 (thuật ngữ người dùng thêm thì mất hẳn). */
export const removeTerm = (user: readonly UserTerm[], source: string): UserTerm[] => user.filter((u) => normTerm(u.source) !== normTerm(source));

/** Thuật ngữ đã đổi so với lần chạy thành công gần nhất (`edits.changed_terms`): thêm, đổi bản dịch, hoặc bị bỏ. */
export function changedTerms(current: readonly UserTerm[], applied: readonly UserTerm[] | null): string[] {
  const now = new Map(current.map((t) => [normTerm(t.source), t] as const));
  const before = new Map((applied ?? []).map((t) => [normTerm(t.source), t] as const));
  const changed = [...now].filter(([k, t]) => before.get(k)?.target !== t.target).map(([, t]) => t.source);
  const removed = [...before].filter(([k]) => !now.has(k)).map(([, t]) => t.source);
  return [...changed, ...removed];
}

// ---------- Thay đổi chưa dựng lại ----------

export interface OverrideEntry {
  /** Mã đoạn (khóa trong overrides.json). */
  id: string;
  source_key: string;
  src_text: string;
  translation: string;
}

export interface PendingChanges {
  /** Đoạn có bản sửa hợp lệ mà PDF chưa có (`dst_raw` khác bản sửa). */
  edited: string[];
  /** Đoạn đã bỏ bản sửa ("Khôi phục bản máy dịch") mà PDF vẫn còn chữ sửa: `dst_raw` khác bộ nhớ dịch. */
  restored: string[];
  /** Thuật ngữ đã đổi so với lần chạy gần nhất. */
  terms: string[];
  total: number;
}

/**
 * Số đoạn KHÁC trong bản đồ có cùng `source_key` với `paragraph`. Chỗ sửa khóa theo chữ nguồn, nên lưu bản sửa cho
 * đoạn này cũng đổi các đoạn đó (chú thích, tiêu đề hay chân trang lặp lại).
 */
export function sameSourceCount(map: ParagraphMap | null, paragraph: ParagraphRecord): number {
  if (!map || !paragraph.source_key) return 0;
  return map.file.paragraphs.filter((p) => p.source_key === paragraph.source_key && p.id !== paragraph.id).length;
}

/**
 * Đếm thay đổi chưa dựng lại, so với ảnh chụp lõi ghi ở lần chạy thành công gần nhất:
 * - bản sửa đoạn: so với `dst_raw` của mọi đoạn cùng chữ nguồn trong `paragraphs.json` mới nhất (lõi ghi đúng bản sửa vào đó sau khi áp); bản sửa bị
 *   chốt chặn chặn (sửa tay file) hay không còn đoạn nào có `source_key` đó thì không tính, dựng lại cũng không áp được;
 * - đoạn vừa khôi phục: đoạn không còn bản sửa mà `dst_raw` khác bộ nhớ dịch (lõi không ghi bản sửa vào bộ nhớ);
 * - thuật ngữ: `glossary-user.csv` so với `glossary-user.applied.json`, đúng cách lõi chọn đoạn cần dịch lại.
 */
export function pendingChanges(map: ParagraphMap | null, overrides: readonly OverrideEntry[], user: readonly UserTerm[], baseline: RebuildBaseline | null): PendingChanges {
  const byKey = new Map<string, ParagraphRecord[]>();
  for (const p of map?.file.paragraphs ?? []) if (p.source_key) byKey.set(p.source_key, [...(byKey.get(p.source_key) ?? []), p]);
  const edited: string[] = [];
  for (const o of overrides) {
    const rows = byKey.get(o.source_key);
    if (!rows || editProblem(rows[0].src_raw, o.translation)) continue;
    // còn đoạn nào của chữ nguồn này chưa mang đúng bản sửa
    if (rows.some((p) => pyStrip(o.translation) !== pyStrip(p.dst_raw))) edited.push(o.id);
  }
  const overridden = new Set(overrides.map((o) => o.source_key));
  const restored: string[] = [];
  const memory = baseline?.memory;
  if (memory) {
    for (const [key, rows] of byKey) {
      if (overridden.has(key)) continue;
      const machine = memory[key];
      // đã khôi phục: không đoạn nào còn mang bản máy dịch. Cùng chữ nguồn mà vài đoạn có bản máy dịch khác nhau (hai request trùng cùng
      // lúc) thì không phải thay đổi của người dùng: chỉ cần một đoạn khớp bộ nhớ là đủ.
      if (typeof machine === "string" && rows.every((p) => pyStrip(machine) !== pyStrip(p.dst_raw))) restored.push(rows[0].id);
    }
  }
  const terms = baseline ? changedTerms(user, baseline.applied) : [];
  return { edited, restored, terms, total: edited.length + restored.length + terms.length };
}

/** Bản sửa bị lõi từ chối ở lần chạy gần nhất mà vẫn còn trong overrides.json (mã đoạn → lý do). */
export function rejectedOverrides(rejected: readonly { id: string; reason: string }[] | undefined, overrides: readonly OverrideEntry[]): Map<string, string> {
  const ids = new Set(overrides.map((o) => o.id));
  return new Map((rejected ?? []).filter((r) => r && typeof r.id === "string" && ids.has(r.id)).map((r) => [r.id, String(r.reason)] as const));
}

// ---------- Store ----------

/**
 * Luật cứu dữ liệu của một mục overrides.json (hình dạng là kiểu `OverrideItem` sinh từ schema; `satisfies` buộc mỗi trường có một
 * luật): thiếu `source_key` hay `translation` thì bỏ mục, `src_text` sai kiểu thì là "" (chỉ để người đọc file xem).
 */
const overrideSchema = z.object({
  source_key: z.string().min(1),
  translation: z.string(),
  src_text: z.string().catch(""),
} satisfies Record<keyof OverrideItem, z.ZodType>);

/** Kiểm overrides.json: `items` là record theo mã đoạn; mục sai dạng bị bỏ. Không bao giờ ném lỗi. */
export function sanitizeOverrides(raw: unknown): OverrideEntry[] {
  const items = raw && typeof raw === "object" ? (raw as Partial<OverridesFile>).items : undefined;
  if (!items || typeof items !== "object") return [];
  return Object.entries(items).flatMap(([id, item]) => {
    const parsed = id ? overrideSchema.safeParse(item) : null;
    return parsed?.success ? [{ id, source_key: parsed.data.source_key, src_text: parsed.data.src_text, translation: parsed.data.translation }] : [];
  });
}

export const overridesFile = (items: readonly OverrideEntry[]): OverridesFile => ({
  version: 1,
  items: Object.fromEntries(items.map((o) => [o.id, { source_key: o.source_key, src_text: o.src_text, translation: o.translation }])),
});

export interface OverridesIO {
  load(outDir: string): Promise<OverridesFile>;
  save(outDir: string, file: OverridesFile): Promise<void>;
}

/** Bản sửa tay của một bản dịch (`overrides.json`), gắn với một `outDir`; ghi tuần tự, gộp lần ghi. */
export class OverridesStore extends SidecarList<OverrideEntry> {
  constructor(outDir: string, onError: (message: string) => void, io: OverridesIO = { load: loadOverrides, save: saveOverrides }) {
    super(
      { outDir, label: "bản sửa (overrides.json)", load: io.load, save: (dir, items) => io.save(dir, overridesFile(items)), sanitize: sanitizeOverrides, onError },
      { status: "loading", items: [], error: null } as ListSnapshot<OverrideEntry>,
    );
  }

  get(id: string): OverrideEntry | null {
    return this.items.find((o) => o.id === id) ?? null;
  }

  /** Lưu bản sửa của đoạn `p`. Trả lý do nếu chốt chặn không cho (không lưu gì), hoặc null khi đã nhận. */
  save(p: ParagraphRecord, translation: string): string | null {
    if (!p.source_key) return "Đoạn này chưa có khóa nối với lõi (bản dịch cũ); dịch lại để sửa được.";
    const problem = editProblem(p.src_raw, translation);
    if (problem) return problem;
    const entry: OverrideEntry = { id: p.id, source_key: p.source_key, src_text: p.src_text, translation };
    const ok = this.apply((items) => {
      const i = items.findIndex((o) => o.id === p.id);
      if (i >= 0 && items[i].translation === translation && items[i].source_key === p.source_key) return items;
      return i >= 0 ? items.map((o, j) => (j === i ? entry : o)) : [...items, entry];
    });
    return ok ? null : (this.snap.error ?? "Không lưu được bản sửa.");
  }

  /** "Khôi phục bản máy dịch": bỏ bản sửa của đoạn. */
  restore(id: string): boolean {
    return this.apply((items) => (items.some((o) => o.id === id) ? items.filter((o) => o.id !== id) : items));
  }

  /**
   * Hoàn tác việc bỏ một bản sửa: đặt lại đúng mục cũ, kể cả khi chốt chặn từ chối nó (bản bị từ chối vẫn là chữ người dùng đã gõ).
   * Đoạn đã có bản sửa khác (người dùng vừa sửa lại) thì không đè, trả false.
   */
  reinstate(entry: OverrideEntry): boolean {
    if (this.items.some((o) => o.id === entry.id)) return false;
    return this.apply((items) => (items.some((o) => o.id === entry.id) ? items : [...items, entry]));
  }
}

export interface UserGlossaryIO {
  load(outDir: string): Promise<UserTerm[]>;
  save(outDir: string, terms: UserTerm[]): Promise<void>;
}

const userTermSchema = z.object({ source: z.string(), target: z.string() });

/** Kiểm glossary-user.csv đã đọc: cắt khoảng trắng như lõi, bỏ dòng có phía nào rỗng. Không bao giờ ném lỗi. */
export const sanitizeUserTerms = (raw: unknown): UserTerm[] =>
  (Array.isArray(raw) ? raw : []).flatMap((item) => {
    const parsed = userTermSchema.safeParse(item);
    if (!parsed.success) return [];
    const source = pyStrip(parsed.data.source);
    const target = pyStrip(parsed.data.target);
    return source && target ? [{ source, target }] : [];
  });

/** Thuật ngữ người dùng sửa hoặc thêm (`glossary-user.csv`), gắn với một `outDir`. */
export class UserGlossaryStore extends SidecarList<UserTerm> {
  constructor(outDir: string, onError: (message: string) => void, io: UserGlossaryIO = { load: loadUserGlossary, save: saveUserGlossary }) {
    super({ outDir, label: "thuật ngữ đã sửa (glossary-user.csv)", load: io.load, save: io.save, sanitize: sanitizeUserTerms, onError }, { status: "loading", items: [], error: null });
  }

  /** Đặt bản dịch của thuật ngữ; trả false nếu bản dịch rỗng hay không lưu được. */
  setTarget(base: readonly GlossaryRow[], source: string, target: string): boolean {
    if (!setTerm(this.items, base, source, target)) return false;
    return this.apply((items) => {
      const next = setTerm(items, base, source, target);
      return !next || (next.length === items.length && next.every((t, i) => t.source === items[i].source && t.target === items[i].target)) ? items : next;
    });
  }

  /** Bỏ chỗ sửa của thuật ngữ: quay về bản của lượt 0. */
  remove(source: string): boolean {
    return this.apply((items) => {
      const next = removeTerm(items, source);
      return next.length === items.length ? items : next;
    });
  }
}
