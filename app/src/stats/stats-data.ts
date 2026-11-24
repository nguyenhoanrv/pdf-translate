// Số liệu của màn Thống kê dựng từ sổ lần chạy: lọc theo khoảng tháng, dãy tháng liền nhau (tháng không chạy là 0), câu gợi ý và
// thời gian mỗi trang theo model. Phần cộng tiền, trang, tỉ lệ soát nằm ở `state/run-stats.ts`.
import type { RecentView } from "../translate/client";
import type { RunRecord, RunStats } from "../translate/sidecar";
import { monthOf, summarizeRuns, type MonthStats, type RunStatsSummary } from "../state/run-stats";

/** Khoảng thời gian: số tháng gần nhất (tính cả tháng hiện tại) hay toàn bộ. */
export type StatsRange = 3 | 6 | "all";

const money2 = new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money3 = new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const number = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

/** Tiền tổng: "1,84 USD". */
export const usd = (v: number): string => `${money2.format(v)} USD`;
/** Tiền tổng không kèm đơn vị, cho nhãn trên cột: "1,84". */
export const usdNumber = (v: number): string => money2.format(v);
/** Tiền mỗi trang: "0,017 USD". */
export const usdPerPage = (v: number): string => `${money3.format(v)} USD`;
export const percent = (x: number): string => `${number.format(x * 100)}%`;
export const formatNumber = (v: number): string => number.format(v);

/** "YYYY-MM" theo giờ địa phương của máy. */
export const monthKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split("-").map(Number);
  return monthKey(new Date(y, m - 1 + delta, 1));
}

/** "T11"; kèm năm ("T11/2025") khi khác năm hiện tại. */
export function shortMonth(key: string, currentYear: number): string {
  const [y, m] = key.split("-").map(Number);
  return y === currentYear ? `T${m}` : `T${m}/${y}`;
}

/** Khoảng tháng ngắn gọn: "T6–T11/2026", hay "T11/2025–T2/2026" khi qua năm. */
export function spanLabel(first: string, last: string): string {
  const [y1, m1] = first.split("-").map(Number);
  const [y2, m2] = last.split("-").map(Number);
  return y1 === y2 ? `T${m1}–T${m2}/${y2}` : `T${m1}/${y1}–T${m2}/${y2}`;
}

/** "Tháng 11/2026". */
export function longMonth(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `Tháng ${m}/${y}`;
}

export interface MonthRow extends MonthStats {
  /** Số bài có trang dịch xong trong tháng. */
  docs: number;
}

export interface RangeView {
  /** Tháng liền nhau từ cũ tới mới, tháng không có lần chạy nào là 0. */
  months: MonthRow[];
  summary: RunStatsSummary;
  /** Số bài có trang dịch xong trong khoảng. */
  docs: number;
  /** Số tháng có dữ liệu ít hơn khoảng đã chọn: số tháng từ lần chạy đầu tiên tới nay; null khi đủ. */
  shortOf: number | null;
  current: string;
}

/** Lần chạy góp trang mới (dịch thường hay dịch thêm thành công). */
const addsPages = (r: RunRecord): boolean => r.status === "ok" && r.kind !== "rebuild" && r.page_count > 0;

const docsOf = (runs: readonly RunRecord[]): number => new Set(runs.filter(addsPages).map((r) => r.pdf)).size;

function emptyMonth(month: string): MonthRow {
  return { month, docs: 0, runs: 0, failedRuns: 0, usd: 0, unpricedRuns: 0, pages: 0, usdPerPage: null, reviewedItems: 0, changedItems: 0, changedRate: null };
}

/** Lọc sổ theo khoảng tháng và gộp lại. Lần chạy có ngày hỏng không thuộc tháng nào nên chỉ được tính ở "Tất cả". */
export function rangeView(all: readonly RunRecord[], range: StatsRange, now: Date): RangeView {
  const current = monthKey(now);
  const dated = all.map((r) => [r, monthOf(r)] as const);
  const known = dated.flatMap(([, m]) => (m ? [m] : [])).sort();
  const first = known[0] ?? current;
  const last = known.length && known[known.length - 1] > current ? known[known.length - 1] : current;
  let start = first;
  let shortOf: number | null = null;
  if (range !== "all") {
    const wanted = shiftMonth(current, -(range - 1));
    if (first > wanted) {
      let n = 1;
      for (let k = first; k < current; k = shiftMonth(k, 1)) n++;
      shortOf = n;
    } else start = wanted;
  }
  const runs = range === "all" ? [...all] : dated.filter(([, m]) => m !== undefined && m >= start).map(([r]) => r);
  const summary = summarizeRuns(runs);
  const byMonth = new Map(summary.months.map((m) => [m.month, m]));
  const months: MonthRow[] = [];
  if (all.length) {
    for (let k = start; k <= last; k = shiftMonth(k, 1)) {
      const stats = byMonth.get(k);
      months.push(stats ? { ...stats, docs: docsOf(runs.filter((r) => monthOf(r) === k)) } : emptyMonth(k));
    }
  }
  return { months, summary, docs: docsOf(runs), shortOf, current };
}

/** Câu gợi ý: tháng này so với trung bình các tháng trước trong khoảng. */
export function monthHint(view: RangeView): string {
  const now = view.months.find((m) => m.month === view.current);
  const before = view.months.filter((m) => m.month < view.current);
  if (!before.length) return now && now.usd > 0 ? `Mới có số liệu của tháng này (${usd(now.usd)}), chưa có tháng trước để so.` : "Chưa có tháng trước để so.";
  const avg = before.reduce((s, m) => s + m.usd, 0) / before.length;
  const spent = now?.usd ?? 0;
  const span = `trung bình ${usd(avg)} mỗi tháng của ${before.length} tháng trước`;
  if (spent === 0) return `Tháng này chưa tốn gì; ${span}.`;
  if (avg === 0) return `Tháng này ${usd(spent)}, các tháng trước trong khoảng không tốn gì.`;
  const diff = (spent - avg) / avg;
  if (Math.abs(diff) < 0.05) return `Tháng này ${usd(spent)}, gần bằng ${span}.`;
  return `Tháng này ${usd(spent)}, ${diff > 0 ? "cao" : "thấp"} hơn ${percent(Math.abs(diff))} so với ${span}.`;
}

/** Thời gian thật của lần chạy (giây); null khi mốc hỏng. */
function wallSeconds(r: RunRecord): number | null {
  const s = (Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000;
  return Number.isFinite(s) && s > 0 ? s : null;
}

export interface ModelRow {
  model: string | null;
  docs: number;
  pages: number;
  usdPerPage: number | null;
  secondsPerPage: number | null;
  changedRate: number | null;
}

/** Mỗi model một hàng, theo thứ tự của `summarizeRuns` (tốn tiền nhất trước). */
export function modelRows(all: readonly RunRecord[]): ModelRow[] {
  return summarizeRuns(all).models.map((m) => {
    const own = all.filter((r) => r.model === m.model && addsPages(r));
    const timed = own.flatMap((r) => {
      const s = wallSeconds(r);
      return s === null ? [] : [[s, r.page_count] as const];
    });
    const timedPages = timed.reduce((s, [, p]) => s + p, 0);
    return {
      model: m.model,
      docs: docsOf(own),
      pages: m.pages,
      usdPerPage: m.usdPerPage,
      secondsPerPage: timedPages > 0 ? timed.reduce((s, [t]) => s + t, 0) / timedPages : null,
      changedRate: m.changedRate,
    };
  });
}

/**
 * Số bài trong Thư viện không đủ số liệu: đã dịch mà thư mục bản dịch không có lần chạy nào trong sổ (dịch trước khi có sổ, hay
 * sổ bị xóa), cộng các bài Rust không đọc được sổ.
 */
export function docsWithoutRuns(stats: RunStats, recents: readonly RecentView[]): number {
  const logged = new Set(stats.runs.map((r) => r.out_dir));
  const dirs = new Set(recents.filter((r) => r.status !== "new" && r.outputs_exist).map((r) => r.out_dir));
  let missing = 0;
  for (const dir of dirs) if (!logged.has(dir)) missing++;
  return missing + stats.skipped;
}
