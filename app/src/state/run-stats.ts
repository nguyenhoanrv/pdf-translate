// Gộp sổ lần chạy (`runs.jsonl` của mọi bài trong Thư viện, Rust `list_run_stats`) cho màn Thống kê: theo tháng, theo lượt, theo
// model. Mỗi lần chạy là một dòng riêng nên dựng lại hay dịch thêm không làm mất tiền của lần trước; lần lỗi và lần bị hủy cũng đã tốn
// tiền nên được cộng vào tiền đã tiêu.
import type { PassName } from "../translate/client";
import type { RunRecord } from "../translate/sidecar";

export interface RunSummary {
  /** Số lần chạy. */
  runs: number;
  /** Lần lỗi hoặc bị hủy. */
  failedRuns: number;
  /** Tiền đã tiêu (USD) của các lần chạy có giá, kể cả lần lỗi và bị hủy. */
  usd: number;
  /** Lần chạy không biết giá (không cộng được vào `usd`). */
  unpricedRuns: number;
  /** Trang đã dịch xong: lần dịch thường hay dịch thêm thành công (dựng lại không dịch trang mới). */
  pages: number;
  /** `usd` chia `pages`; null khi chưa có trang nào. */
  usdPerPage: number | null;
  reviewedItems: number;
  changedItems: number;
  /** Tỉ lệ đoạn lượt soát phải sửa: `changedItems / reviewedItems`; null khi chưa soát đoạn nào. */
  changedRate: number | null;
}

export interface MonthStats extends RunSummary {
  /** "YYYY-MM" theo giờ địa phương lúc lần chạy bắt đầu (lõi ghi `started_at` kèm múi giờ). */
  month: string;
}

export interface ModelStats extends RunSummary {
  /** null khi lõi không ghi được model. */
  model: string | null;
}

export interface PassStats {
  pass: PassName;
  usd: number;
  /** Lần chạy có lượt này mà không biết giá. */
  unpricedRuns: number;
  promptTokens: number;
  completionTokens: number;
  calls: number;
}

export interface RunStatsSummary {
  total: RunSummary;
  /** Tháng cũ trước. */
  months: MonthStats[];
  /** Theo thứ tự glossary, draft, review. */
  passes: PassStats[];
  /** Model tốn nhiều tiền nhất trước. */
  models: ModelStats[];
}

const PASSES: PassName[] = ["glossary", "draft", "review"];

const isPrice = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function summarize(runs: readonly RunRecord[]): RunSummary {
  let usd = 0;
  let unpricedRuns = 0;
  let pages = 0;
  let failedRuns = 0;
  let reviewedItems = 0;
  let changedItems = 0;
  for (const r of runs) {
    if (isPrice(r.cost_usd)) usd += r.cost_usd;
    else unpricedRuns++;
    if (r.status !== "ok") failedRuns++;
    else if (r.kind !== "rebuild") pages += r.page_count;
    reviewedItems += r.reviewed_items;
    changedItems += r.changed_items;
  }
  return {
    runs: runs.length,
    failedRuns,
    usd,
    unpricedRuns,
    pages,
    usdPerPage: pages > 0 ? usd / pages : null,
    reviewedItems,
    changedItems,
    changedRate: reviewedItems > 0 ? changedItems / reviewedItems : null,
  };
}

function groupBy<K>(runs: readonly RunRecord[], key: (r: RunRecord) => K | undefined): Map<K, RunRecord[]> {
  const groups = new Map<K, RunRecord[]>();
  for (const r of runs) {
    const k = key(r);
    if (k === undefined) continue;
    const list = groups.get(k);
    if (list) list.push(r);
    else groups.set(k, [r]);
  }
  return groups;
}

/** Tháng của lần chạy từ chính chuỗi ISO lõi ghi (giờ địa phương của máy chạy); chuỗi hỏng thì không xếp vào tháng nào. */
export const monthOf = (r: RunRecord): string | undefined => (/^\d{4}-\d{2}-/.test(r.started_at) ? r.started_at.slice(0, 7) : undefined);

export function summarizeRuns(runs: readonly RunRecord[]): RunStatsSummary {
  const months = [...groupBy(runs, monthOf)].map(([month, list]) => ({ month, ...summarize(list) })).sort((a, b) => a.month.localeCompare(b.month));
  const models = [...groupBy(runs, (r) => r.model)].map(([model, list]) => ({ model, ...summarize(list) })).sort((a, b) => b.usd - a.usd);
  const passes = PASSES.map((pass): PassStats => {
    const used = runs.map((r) => r.usage[pass]).filter((u) => u && u.calls > 0);
    return {
      pass,
      usd: used.reduce((s, u) => s + (isPrice(u.cost_usd) ? u.cost_usd : 0), 0),
      unpricedRuns: used.filter((u) => !isPrice(u.cost_usd)).length,
      promptTokens: used.reduce((s, u) => s + u.prompt_tokens, 0),
      completionTokens: used.reduce((s, u) => s + u.completion_tokens, 0),
      calls: used.reduce((s, u) => s + u.calls, 0),
    };
  });
  return { total: summarize(runs), months, passes, models };
}
