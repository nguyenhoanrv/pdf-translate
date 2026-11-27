// Hàng đợi dịch: máy trạng thái thuần (không gọi Tauri). Controller đọc `nextJob` để chạy job kế, gửi lệnh cho Rust và
// đưa sự kiện của Rust (đã mang `job_id`) vào đây.
//
// - Mỗi lúc chỉ một job hoạt động (starting, running, cancelling); Rust cũng giữ luật này.
// - Dịch thường: một file chỉ có một job đang chờ hoặc đang chạy, thêm lại file đó là không đổi gì (controller báo người dùng).
// - "Dựng lại" chen lên đầu hàng đợi: chạy ngay sau job đang chạy, trước các file đang chờ (sau các lần dựng lại đã chen
//   trước nó). Nhiều lần "Dựng lại" cùng tài liệu được gộp làm một; đã có job dịch chờ hoặc chạy cho tài liệu đó thì cũng
//   gộp, vì mọi lần dịch đều áp chỗ người dùng sửa.
// - "Dịch thêm" (append) mang dải trang chụp lúc xếp hàng. Gặp job dịch thêm đang CHỜ của cùng tài liệu thì hợp hai tập trang vào
//   job đó; gặp job đang chạy, hay dịch thường hoặc dựng lại đang chờ, thì xếp job mới sau chúng. "Dựng lại" không bao giờ gộp
//   vào job dịch thêm (dịch thêm không dựng lại trang cũ): nó xếp sau job dịch thêm cuối cùng của tài liệu đó.
// - Mỗi job chụp lựa chọn lúc xếp hàng (`options`: model, lượt soát, bỏ cache; `pages`) và ước tính lúc đó (`estimate`): đổi Cài đặt
//   sau khi xếp không đổi job đã xếp. "Thử lại" (`retry`) xếp lại job cùng loại và cùng lựa chọn, nhưng không bỏ cache (lõi lấy lại
//   phần đã dịch của lần hỏng). "Hoàn tác" sau khi bỏ một job đang chờ (`restore`) đặt nó lại đúng chỗ cũ.
// - Sự kiện của job không phải job đang hoạt động (job cũ, job lạ) bị bỏ qua.
// - Job xong, lỗi hay bị hủy ở lại danh sách để người dùng xem cho tới khi bỏ đi. Hàng đợi không được giữ sau khi tắt app.
import { parseSpec, toSpec, union } from "../pdf/page-set";
import type { Stage, TranslateEvent, TranslateResult } from "../translate/client";
import type { SourceChoice } from "../translate/source-lang";
import type { Estimate, EstimateStep } from "../translate/estimate";

export type JobKind = "translate" | "rebuild" | "append";
export type JobPhase = "waiting" | "starting" | "running" | "cancelling" | "done" | "error" | "cancelled";

export interface JobError {
  message: string;
  logPath: string | null;
  /** Các dòng nhật ký cuối. */
  tail: string[];
}

/** Lựa chọn của người dùng chụp lúc xếp hàng. */
export interface JobOptions {
  /** Model cho cả dịch lẫn soát (`--model`); null thì lõi lấy `PDF_TRANSLATE_MODEL` trong file env. */
  model: string | null;
  noReview: boolean;
  /** "Dịch lại từ đầu" (`--ignore-cache`); Rust bỏ cờ này với dựng lại và dịch thêm. */
  ignoreCache: boolean;
  /** Ngôn ngữ nguồn người dùng chọn lúc xếp hàng; thiếu là `auto` (lõi tự nhận). Giữ qua thử lại. */
  sourceLang?: SourceChoice;
}

export interface QueueJob {
  id: string;
  pdf: string;
  /** Thư mục kết quả của lõi (`<tên>-vi/` cạnh file gốc, hoặc thư mục của bản dịch đang dựng lại). */
  outDir: string;
  kind: JobKind;
  /** Dải trang chụp lúc xếp hàng; null là cả tài liệu (dựng lại luôn null: lõi dùng lại trang của lần trước). */
  pages: string | null;
  options: JobOptions;
  /** Ước tính lúc xếp hàng; null khi không có (ví dụ chưa đếm xong chữ). */
  estimate: Estimate | null;
  /** Số trang của tài liệu lúc xếp hàng (để hợp các dải trang của job dịch thêm); null khi không biết. */
  numPages: number | null;
  phase: JobPhase;
  stage: Stage | null;
  percent: number;
  message: string;
  startedAt: number | null;
  /** Lúc bắt đầu từng bước (ms), theo sự kiện `stage` của lõi. */
  stageStartedAt: Partial<Record<Stage, number>>;
  /** Tiền lần chạy đã tốn (USD), theo `cost_usd` của sự kiện, không giảm; lúc xong là `result.cost_usd`. null khi không biết giá. */
  costUsd: number | null;
  stderr: string[];
  /** Sự kiện kết thúc do lõi báo (done/error), chốt khi tiến trình đã thoát hẳn. */
  outcome: { kind: "done"; result: TranslateResult } | { kind: "error"; message: string; logPath: string | null } | null;
  result: TranslateResult | null;
  error: JobError | null;
}

export interface QueueState {
  jobs: QueueJob[];
}

export const emptyQueue: QueueState = { jobs: [] };

/** Phần chung của các yêu cầu xếp hàng. */
interface Enqueue {
  id: string;
  pdf: string;
  outDir: string;
  options: JobOptions;
  estimate?: Estimate | null;
}

export type QueueAction =
  | ({ type: "add"; pages?: string | null } & Enqueue)
  | ({ type: "rebuild" } & Enqueue)
  | ({ type: "append"; pages: string; numPages: number } & Enqueue)
  /** Hoàn tác "Bỏ khỏi hàng đợi": đặt lại job đang chờ đã bỏ vào đúng vị trí cũ. */
  | { type: "restore"; job: QueueJob; index: number }
  /** Xếp lại job đã lỗi hay bị hủy: cùng loại, cùng tài liệu và lựa chọn, không bỏ cache. */
  | { type: "retry"; id: string; job: QueueJob }
  | { type: "remove"; id: string }
  | { type: "cancel"; id: string }
  | { type: "starting"; id: string; now?: number }
  | { type: "started"; id: string }
  | { type: "start_failed"; id: string; message: string }
  | { type: "event"; id: string; event: TranslateEvent; now?: number }
  | { type: "stderr"; id: string; line: string }
  | { type: "exit"; id: string; code: number | null; cancelled: boolean };

const STDERR_KEPT = 200;
export const TAIL_LINES = 20;
/** Số job đã kết thúc giữ lại để xem; quá thì bỏ cái cũ nhất. */
export const MAX_FINISHED = 50;

export const isActivePhase = (p: JobPhase): boolean => p === "starting" || p === "running" || p === "cancelling";
export const isFinishedPhase = (p: JobPhase): boolean => p === "done" || p === "error" || p === "cancelled";
const isPending = (j: QueueJob) => j.phase === "waiting" || isActivePhase(j.phase);

/** Job đang hoạt động (tối đa một). */
export const activeJob = (q: QueueState): QueueJob | null => q.jobs.find((j) => isActivePhase(j.phase)) ?? null;

/** Job cần chạy tiếp: job chờ đầu tiên, chỉ khi không có job nào đang hoạt động. */
export const nextJob = (q: QueueState): QueueJob | null => (activeJob(q) ? null : (q.jobs.find((j) => j.phase === "waiting") ?? null));

/** Job đang chờ hoặc đang chạy cho file `pdf`. */
export const pendingFor = (q: QueueState, pdf: string): QueueJob | null => q.jobs.find((j) => j.pdf === pdf && isPending(j)) ?? null;

/** Job đang chờ hoặc đang chạy của `pdf` mà "Dựng lại" gộp vào được (dịch thường hay dựng lại; job dịch thêm không). */
export const pendingNonAppendFor = (q: QueueState, pdf: string): QueueJob | null => q.jobs.find((j) => j.pdf === pdf && isPending(j) && j.kind !== "append") ?? null;

/** Job đang chờ hoặc đang chạy của `pdf` có dải trang riêng (dịch thêm, hay dịch thường mang `pages`). */
export const pendingPagesFor = (q: QueueState, pdf: string): QueueJob[] => q.jobs.filter((j) => j.pdf === pdf && isPending(j) && j.pages !== null);

/** Job dịch thêm đang chờ của `pdf` (chưa chạy: còn hợp thêm trang vào được). */
export const waitingAppendFor = (q: QueueState, pdf: string): QueueJob | null => q.jobs.find((j) => j.pdf === pdf && j.kind === "append" && j.phase === "waiting") ?? null;

/** Việc sẽ xảy ra với một yêu cầu dịch thêm cho `pdf`: hợp vào job dịch thêm đang chờ, hay xếp job mới. */
export const appendPlan = (q: QueueState, pdf: string): "merge" | "queue" => (waitingAppendFor(q, pdf) ? "merge" : "queue");

export const waitingCount = (q: QueueState): number => q.jobs.filter((j) => j.phase === "waiting").length;

/** Mã job của một thao tác hàng đợi. */
export const actionJobId = (a: QueueAction): string => (a.type === "restore" ? a.job.id : a.id);

const newJob = (a: Enqueue, kind: JobKind, pages: string | null = null, numPages: number | null = null): QueueJob => ({
  id: a.id,
  pdf: a.pdf,
  outDir: a.outDir,
  kind,
  pages,
  numPages,
  options: a.options,
  estimate: a.estimate ?? null,
  phase: "waiting",
  stage: null,
  percent: 0,
  message: "",
  startedAt: null,
  stageStartedAt: {},
  costUsd: 0,
  stderr: [],
  outcome: null,
  result: null,
  error: null,
});

const add = (x: number | null, y: number | null): number | null => (x === null || y === null ? null : x + y);

/** Ước tính của hai lần dịch thêm gộp làm một (hai tập trang rời nhau); null khi một trong hai chưa có. */
export function mergeEstimates(a: Estimate | null, b: Estimate | null): Estimate | null {
  if (!a || !b) return null;
  const steps = a.steps && b.steps ? (Object.fromEntries(Object.keys(a.steps).map((k) => [k, add(a.steps![k as EstimateStep], b.steps![k as EstimateStep])])) as Estimate["steps"]) : null;
  return {
    pages: a.pages + b.pages,
    chars: a.chars + b.chars,
    usd: add(a.usd, b.usd),
    seconds: a.seconds + b.seconds,
    steps,
    rough: a.rough || b.rough,
    imagePages: a.imagePages + b.imagePages,
    runs: Math.max(a.runs, b.runs),
  };
}

/** Tiền đã tốn sau một sự kiện: không giảm; lõi báo null khi có lời gọi không biết giá. */
function costAfter(prev: number | null, reported: number | null | undefined): number | null {
  if (reported === null) return null;
  if (typeof reported !== "number" || !Number.isFinite(reported)) return prev;
  return Math.max(prev ?? 0, reported);
}

function update(q: QueueState, id: string, fn: (j: QueueJob) => QueueJob | null): QueueState {
  const i = q.jobs.findIndex((j) => j.id === id);
  if (i < 0) return q;
  const next = fn(q.jobs[i]);
  if (next === q.jobs[i]) return q;
  const jobs = [...q.jobs];
  if (next) jobs[i] = next;
  else jobs.splice(i, 1);
  return { jobs };
}

/** Bỏ bớt job đã kết thúc cũ nhất khi quá `MAX_FINISHED`. */
function trimFinished(jobs: QueueJob[]): QueueJob[] {
  let extra = jobs.filter((j) => isFinishedPhase(j.phase)).length - MAX_FINISHED;
  if (extra <= 0) return jobs;
  return jobs.filter((j) => !(isFinishedPhase(j.phase) && extra-- > 0));
}

/** Kết quả cuối của job khi tiến trình đã thoát. */
function finish(j: QueueJob, code: number | null, cancelled: boolean): QueueJob {
  const tail = j.stderr.slice(-TAIL_LINES);
  const base = { ...j, stderr: tail };
  if (j.outcome?.kind === "done" && code === 0) return { ...base, phase: "done", percent: 100, result: j.outcome.result };
  if (cancelled) return { ...base, phase: "cancelled" };
  if (j.outcome?.kind === "error") return { ...base, phase: "error", error: { message: j.outcome.message, logPath: j.outcome.logPath, tail } };
  const how = code === null ? "bị tín hiệu hệ thống dừng" : `mã ${code}`;
  return { ...base, phase: "error", error: { message: `Lõi dịch đã thoát bất ngờ (${how}).`, logPath: null, tail } };
}

function applyEvent(j: QueueJob, e: TranslateEvent, now: number): QueueJob {
  switch (e.type) {
    case "stage":
      return {
        ...j,
        stage: e.stage,
        percent: 0,
        message: e.message,
        stageStartedAt: j.stageStartedAt[e.stage] === undefined ? { ...j.stageStartedAt, [e.stage]: now } : j.stageStartedAt,
        costUsd: costAfter(j.costUsd, e.cost_usd),
      };
    case "progress":
      return {
        ...j,
        stage: e.stage,
        percent: e.percent,
        message: e.message || j.message,
        stageStartedAt: j.stageStartedAt[e.stage] === undefined ? { ...j.stageStartedAt, [e.stage]: now } : j.stageStartedAt,
        costUsd: costAfter(j.costUsd, e.cost_usd),
      };
    case "done":
      return { ...j, outcome: { kind: "done", result: e.result }, costUsd: typeof e.result.cost_usd === "number" ? e.result.cost_usd : null };
    case "error":
      return e.cancelled ? j : { ...j, outcome: { kind: "error", message: e.message, logPath: e.log_path } };
    default:
      return j;
  }
}

export function queueReducer(q: QueueState, a: QueueAction): QueueState {
  switch (a.type) {
    case "add": {
      if (q.jobs.some((j) => j.id === a.id) || pendingFor(q, a.pdf)) return q;
      // lần dịch cũ đã kết thúc của cùng file được thay bằng lần mới
      return { jobs: trimFinished([...q.jobs.filter((j) => j.pdf !== a.pdf), newJob(a, "translate", a.pages ?? null)]) };
    }
    case "rebuild": {
      // gộp với lần dịch thường hay dựng lại đã có; job dịch thêm thì không gộp được (nó không dựng lại trang cũ)
      if (q.jobs.some((j) => j.id === a.id || (j.pdf === a.pdf && isPending(j) && j.kind !== "append"))) return q;
      const jobs = q.jobs.filter((j) => j.pdf !== a.pdf || isPending(j));
      let at = jobs.findIndex((j) => j.phase === "waiting" && j.kind !== "rebuild");
      if (at < 0) at = jobs.length;
      const lastAppend = jobs.reduce((k, j, i) => (j.pdf === a.pdf && j.kind === "append" && isPending(j) ? i : k), -1);
      jobs.splice(Math.max(at, lastAppend + 1), 0, newJob(a, "rebuild"));
      return { jobs: trimFinished(jobs) };
    }
    case "append": {
      if (q.jobs.some((j) => j.id === a.id)) return q;
      const waiting = waitingAppendFor(q, a.pdf);
      if (waiting) {
        const total = Math.max(a.numPages, waiting.numPages ?? 0);
        const merged = toSpec(union(parseSpec(waiting.pages, total), parseSpec(a.pages, total)), total) ?? `1-${total}`;
        return update(q, waiting.id, (j) => ({ ...j, pages: merged, numPages: total, estimate: mergeEstimates(j.estimate, a.estimate ?? null) }));
      }
      const jobs = q.jobs.filter((j) => j.pdf !== a.pdf || isPending(j));
      return { jobs: trimFinished([...jobs, newJob(a, "append", a.pages, a.numPages)]) };
    }
    case "restore": {
      const job = a.job;
      // job đang chờ bị bỏ (tài liệu chưa có job khác chờ hay chạy: người dùng có thể vừa xếp lại), hoặc thẻ lỗi hay đã dừng bị bỏ
      if (q.jobs.some((j) => j.id === job.id)) return q;
      if (job.phase === "waiting" ? pendingFor(q, job.pdf) : !(job.phase === "error" || job.phase === "cancelled")) return q;
      const jobs = [...q.jobs];
      jobs.splice(Math.min(Math.max(a.index, 0), jobs.length), 0, job);
      return { jobs };
    }
    case "retry": {
      const j = a.job;
      if (!isFinishedPhase(j.phase) || j.phase === "done") return q;
      const again: Enqueue = { id: a.id, pdf: j.pdf, outDir: j.outDir, options: { ...j.options, ignoreCache: false }, estimate: j.estimate };
      if (j.kind === "translate") return queueReducer(q, { type: "add", ...again, pages: j.pages });
      if (j.kind === "rebuild") return queueReducer(q, { type: "rebuild", ...again });
      if (j.pages === null || j.numPages === null) return q;
      return queueReducer(q, { type: "append", ...again, pages: j.pages, numPages: j.numPages });
    }
    case "remove":
      return update(q, a.id, (j) => (isActivePhase(j.phase) ? j : null));
    case "cancel":
      return update(q, a.id, (j) => (j.phase === "waiting" ? null : j.phase === "starting" || j.phase === "running" ? { ...j, phase: "cancelling" } : j));
    case "starting": {
      if (activeJob(q)) return q;
      return update(q, a.id, (j) => (j.phase === "waiting" ? { ...j, phase: "starting", startedAt: a.now ?? Date.now() } : j));
    }
    case "started":
      return update(q, a.id, (j) => (j.phase === "starting" ? { ...j, phase: "running" } : j));
    case "start_failed":
      return update(q, a.id, (j) => {
        if (!isActivePhase(j.phase)) return j;
        // Dừng trước khi lõi kịp chạy: Rust trả "Đã hủy"; đó là việc người dùng chủ ý, không phải lỗi.
        if (j.phase === "cancelling" || a.message.includes("Đã hủy")) return { ...j, phase: "cancelled" };
        return { ...j, phase: "error", error: { message: a.message, logPath: null, tail: [] } };
      });
    case "event":
      return update(q, a.id, (j) => (isActivePhase(j.phase) ? applyEvent(j, a.event, a.now ?? Date.now()) : j));
    case "stderr":
      return update(q, a.id, (j) => (isActivePhase(j.phase) ? { ...j, stderr: [...j.stderr, a.line].slice(-STDERR_KEPT) } : j));
    case "exit":
      return update(q, a.id, (j) => (isActivePhase(j.phase) ? finish(j, a.code, a.cancelled) : j));
  }
}

let seq = 0;
/** Mã job gửi cho Rust: chữ, số và `-` (Rust kiểm lại). */
export const newJobId = (): string => `j${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
