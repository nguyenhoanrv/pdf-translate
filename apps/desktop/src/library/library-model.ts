// Phần thuần của màn Thư viện: trạng thái của từng bài suy từ mục thư viện (`recents.json`) và hàng đợi, năm bộ lọc, tìm không dấu,
// hàng Đọc tiếp và số của các ô tóm tắt tháng (từ sổ lần chạy `runs.jsonl`).
import { count, parseSpec } from "../pdf/page-set";
import { foldText } from "../state/library";
import { isActivePhase, type QueueJob, type QueueState } from "../state/queue";
import { monthOf, summarizeRuns, type RunSummary } from "../state/run-stats";
import { baseName, type RecentView } from "../translate/client";
import type { RunRecord } from "../translate/sidecar";

export type LibraryFilter = "all" | "reading" | "done" | "new" | "issue";

export const FILTERS: readonly { value: LibraryFilter; label: string }[] = [
  { value: "all", label: "Tất cả" },
  { value: "reading", label: "Đang đọc" },
  { value: "done", label: "Đã dịch" },
  { value: "new", label: "Chưa dịch" },
  { value: "issue", label: "Cần xử lý" },
];

/** Trạng thái hiện trên thẻ tài liệu, theo thứ tự ưu tiên khi nhiều điều cùng đúng. */
export type DocStatus = "missing_pdf" | "running" | "waiting" | "needs_retranslate" | "error" | "missing_outputs" | "new" | "partial" | "done";

/** Giọng của chấm trạng thái: ok xanh, busy màu nhấn, danger đỏ, none xám. */
export type StatusTone = "ok" | "busy" | "danger" | "none";

export interface DocView {
  recent: RecentView;
  status: DocStatus;
  /** "Đã dịch", "Đã dịch trang 1–12", "Đang dịch"… */
  label: string;
  tone: StatusTone;
  /** Tên hiện ra: `title_vi`, rồi `title`, rồi tên file. */
  title: string;
}

/** Tên của bài: tên tiếng Việt do lõi ghi, không có thì tên gốc, không có nữa thì tên file. */
export function docTitle(r: Pick<RecentView, "pdf" | "title" | "title_vi">): string {
  return r.title_vi?.trim() || r.title?.trim() || baseName(r.pdf);
}

/** Bản dịch không phủ hết cuốn: dải trang đã dịch dạng "1–12, 20–24"; phủ hết hay không đọc được thì null. */
export function partialPages(r: Pick<RecentView, "pages" | "total_pages">): string | null {
  if (!r.pages) return null;
  if (!r.total_pages) return r.pages.replace(/-/g, "–");
  try {
    if (count(parseSpec(r.pages, r.total_pages)) >= r.total_pages) return null;
  } catch {
    // chuỗi trang lạ: vẫn hiện nguyên văn
  }
  return r.pages.replace(/-/g, "–").replace(/,/g, ", ");
}

/** Job đang chờ hay đang chạy của `pdf` (đang chạy trước), hoặc job lỗi mới nhất khi không có. */
function jobOf(queue: QueueState, pdf: string): QueueJob | null {
  const mine = queue.jobs.filter((j) => j.pdf === pdf);
  return mine.find((j) => isActivePhase(j.phase)) ?? mine.find((j) => j.phase === "waiting") ?? mine.filter((j) => j.phase === "error").pop() ?? null;
}

const LABELS: Record<Exclude<DocStatus, "partial">, string> = {
  missing_pdf: "Không thấy file gốc",
  running: "Đang dịch",
  waiting: "Đang chờ dịch",
  needs_retranslate: "Cần dịch lại",
  error: "Lỗi",
  missing_outputs: "Thiếu file kết quả",
  new: "Chưa dịch",
  done: "Đã dịch",
};

const TONES: Record<DocStatus, StatusTone> = {
  missing_pdf: "danger",
  running: "busy",
  waiting: "none",
  needs_retranslate: "danger",
  error: "danger",
  missing_outputs: "danger",
  new: "none",
  partial: "ok",
  done: "ok",
};

export function docStatus(r: RecentView, queue: QueueState): DocStatus {
  if (!r.pdf_exists) return "missing_pdf";
  const job = jobOf(queue, r.pdf);
  if (job && isActivePhase(job.phase)) return "running";
  if (job?.phase === "waiting") return "waiting";
  if (r.status === "needs_retranslate") return "needs_retranslate";
  if (r.status === "error" || (r.status === "new" && job?.phase === "error")) return "error";
  if (r.status === "new") return "new";
  if (!r.outputs_exist) return "missing_outputs";
  return partialPages(r) ? "partial" : "done";
}

export function docView(r: RecentView, queue: QueueState): DocView {
  const status = docStatus(r, queue);
  const label = status === "partial" ? `Đã dịch trang ${partialPages(r)}` : LABELS[status];
  return { recent: r, status, label, tone: TONES[status], title: docTitle(r) };
}

/** Đang đọc dở: có trang đang đọc và chưa tới trang cuối (không biết số trang thì coi là chưa tới). */
export const isReading = (r: Pick<RecentView, "last_page" | "total_pages">): boolean => r.last_page !== null && (r.total_pages === null || r.last_page < r.total_pages);

const ISSUES: readonly DocStatus[] = ["error", "needs_retranslate", "missing_pdf", "missing_outputs"];

export function matchesFilter(d: DocView, filter: LibraryFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "reading":
      return isReading(d.recent);
    case "done":
      return d.status === "done" || d.status === "partial";
    case "new":
      return d.recent.status === "new";
    case "issue":
      return ISSUES.includes(d.status);
  }
}

/** Mỗi từ của ô tìm phải có trong tên bài (tiếng Việt, gốc, tên file) hoặc tác giả; không phân biệt dấu và hoa thường. */
export function matchesQuery(d: DocView, query: string, author: string | null = null): boolean {
  const words = foldText(query).split(" ").filter(Boolean);
  if (!words.length) return true;
  const hay = foldText([d.recent.title_vi, d.recent.title, baseName(d.recent.pdf), author].filter(Boolean).join(" "));
  return words.every((w) => hay.includes(w));
}

/** Thời điểm (ms) của chuỗi ISO; hỏng hay thiếu thì 0. */
const time = (iso: string | null): number => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? 0 : t;
};

/** Bài mở gần nhất trước. */
export const byOpened = (a: RecentView, b: RecentView): number => time(b.opened_at) - time(a.opened_at);

export const CONTINUE_MAX = 3;

/** Hàng Đọc tiếp: tối đa ba bài đang đọc dở còn file gốc, đọc gần nhất trước. */
export function continueReading(recents: readonly RecentView[]): RecentView[] {
  return recents
    .filter((r) => r.pdf_exists && isReading(r))
    .sort((a, b) => time(b.last_read_at) - time(a.last_read_at))
    .slice(0, CONTINUE_MAX);
}

/** "YYYY-MM" của một thời điểm theo giờ máy. */
export const monthKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export interface MonthTiles {
  month: string;
  previousMonth: string;
  current: RunSummary & { docs: number };
  previous: RunSummary;
  /** Số bài đang đọc dở. */
  reading: number;
}

const EMPTY: RunSummary = summarizeRuns([]).total;

/** Số của các ô tóm tắt: tháng này (theo `now`) và tháng trước, từ sổ lần chạy. */
export function monthTiles(runs: readonly RunRecord[], recents: readonly RecentView[], now: Date): MonthTiles {
  const month = monthKey(now);
  const previousMonth = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const { months } = summarizeRuns(runs);
  const find = (m: string) => months.find((x) => x.month === m) ?? EMPTY;
  const docs = new Set(runs.filter((r) => monthOf(r) === month && r.status === "ok" && r.kind !== "rebuild").map((r) => r.pdf)).size;
  return { month, previousMonth, current: { ...find(month), docs }, previous: find(previousMonth), reading: recents.filter(isReading).length };
}

/** Thời điểm đọc, gọn: "14:30 hôm nay", "hôm qua", hay ngày. */
export function readAt(iso: string | null, now: Date): string {
  const t = time(iso);
  if (!t) return "";
  const d = new Date(t);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return `lúc ${d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} hôm nay`;
  if (diff === 1) return "hôm qua";
  return `ngày ${d.toLocaleDateString("vi-VN", { day: "numeric", month: "numeric", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" })}`;
}

/** "0,27 USD"; dưới 0,01 thì ghi gọn hơn; null là "chưa biết giá". */
export function formatUsd(usd: number | null): string {
  if (usd === null || !Number.isFinite(usd)) return "chưa biết giá";
  const digits = usd !== 0 && Math.abs(usd) < 0.01 ? 4 : 2;
  return `${usd.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: digits })} USD`;
}

