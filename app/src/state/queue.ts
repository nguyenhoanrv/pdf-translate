// Hàng đợi dịch: máy trạng thái thuần (không gọi Tauri). Controller đọc `nextJob` để chạy job kế, gửi lệnh cho Rust và
// đưa sự kiện của Rust (đã mang `job_id`) vào đây.
//
// - Mỗi lúc chỉ một job hoạt động (starting, running, cancelling); Rust cũng giữ luật này.
// - Một file chỉ có một job đang chờ hoặc đang chạy: thêm lại file đó là không đổi gì.
// - "Dựng lại" chen lên đầu hàng đợi: chạy ngay sau job đang chạy, trước các file đang chờ (sau các lần dựng lại đã chen
//   trước nó). Nhiều lần "Dựng lại" cùng tài liệu được gộp làm một; đã có job dịch chờ hoặc chạy cho tài liệu đó thì cũng
//   gộp, vì lần dịch nào lõi cũng áp chỗ người dùng sửa.
// - Sự kiện của job không phải job đang hoạt động (job cũ, job lạ) bị bỏ qua.
// - Job xong, lỗi hay bị hủy ở lại danh sách để người dùng xem cho tới khi bỏ đi. Hàng đợi không được giữ sau khi tắt app.
import type { Stage, TranslateEvent, TranslateResult } from "../translate/client";

export type JobKind = "translate" | "rebuild";
export type JobPhase = "waiting" | "starting" | "running" | "cancelling" | "done" | "error" | "cancelled";

export interface JobError {
  message: string;
  logPath: string | null;
  /** Các dòng nhật ký cuối. */
  tail: string[];
}

export interface QueueJob {
  id: string;
  pdf: string;
  /** Thư mục kết quả của lõi (`<tên>-vi/` cạnh file gốc, hoặc thư mục của bản dịch đang dựng lại). */
  outDir: string;
  kind: JobKind;
  phase: JobPhase;
  stage: Stage | null;
  percent: number;
  message: string;
  startedAt: number | null;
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

export type QueueAction =
  | { type: "add"; id: string; pdf: string; outDir: string }
  | { type: "rebuild"; id: string; pdf: string; outDir: string }
  | { type: "remove"; id: string }
  | { type: "cancel"; id: string }
  | { type: "starting"; id: string; now?: number }
  | { type: "started"; id: string }
  | { type: "start_failed"; id: string; message: string }
  | { type: "event"; id: string; event: TranslateEvent }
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

export const waitingCount = (q: QueueState): number => q.jobs.filter((j) => j.phase === "waiting").length;

const newJob = (id: string, pdf: string, outDir: string, kind: JobKind): QueueJob => ({
  id,
  pdf,
  outDir,
  kind,
  phase: "waiting",
  stage: null,
  percent: 0,
  message: "",
  startedAt: null,
  stderr: [],
  outcome: null,
  result: null,
  error: null,
});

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

function applyEvent(j: QueueJob, e: TranslateEvent): QueueJob {
  switch (e.type) {
    case "stage":
      return { ...j, stage: e.stage, percent: 0, message: e.message };
    case "progress":
      return { ...j, stage: e.stage, percent: e.percent, message: e.message || j.message };
    case "done":
      return { ...j, outcome: { kind: "done", result: e.result } };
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
      return { jobs: trimFinished([...q.jobs.filter((j) => j.pdf !== a.pdf), newJob(a.id, a.pdf, a.outDir, "translate")]) };
    }
    case "rebuild": {
      if (q.jobs.some((j) => j.id === a.id) || pendingFor(q, a.pdf)) return q; // gộp với lần dịch hay dựng lại đã có
      const jobs = q.jobs.filter((j) => j.pdf !== a.pdf);
      const at = jobs.findIndex((j) => j.phase === "waiting" && j.kind !== "rebuild");
      const job = newJob(a.id, a.pdf, a.outDir, "rebuild");
      if (at < 0) jobs.push(job);
      else jobs.splice(at, 0, job);
      return { jobs: trimFinished(jobs) };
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
      return update(q, a.id, (j) => (isActivePhase(j.phase) ? applyEvent(j, a.event) : j));
    case "stderr":
      return update(q, a.id, (j) => (isActivePhase(j.phase) ? { ...j, stderr: [...j.stderr, a.line].slice(-STDERR_KEPT) } : j));
    case "exit":
      return update(q, a.id, (j) => (isActivePhase(j.phase) ? finish(j, a.code, a.cancelled) : j));
  }
}

let seq = 0;
/** Mã job gửi cho Rust: chữ, số và `-` (Rust kiểm lại). */
export const newJobId = (): string => `j${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
