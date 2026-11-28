// Phần thuần của một việc trong hàng đợi: ba bước suy từ chuỗi sự kiện `stage` thật của lõi, thời gian còn lại theo từng bước (ước tính
// thời gian từng bước của `estimate.ts` chụp lúc xếp hàng), số trang đã dịch, và lời giải thích lỗi bằng câu dễ hiểu.
import { count, parseSpec } from "../pdf/page-set";
import type { QueueJob } from "../state/queue";
import type { Stage } from "../translate/client";

export const STEPS: readonly { stage: Stage; label: string }[] = [
  { stage: "ocr", label: "Đọc chữ (OCR)" },
  { stage: "glossary", label: "Rút thuật ngữ" },
  { stage: "translate", label: "Dịch và dựng PDF" },
];

/** done: đã qua; active: đang chạy; skip: bước sau đã chạy mà bước này không (PDF có lớp chữ, dùng lại bảng thuật ngữ); todo: chưa tới. */
export type StepState = "done" | "active" | "skip" | "todo";

export interface StepView {
  stage: Stage;
  label: string;
  state: StepState;
  /** Phần trăm của bước (0–100). */
  percent: number;
}

const order = (s: Stage) => STEPS.findIndex((x) => x.stage === s);

export function stepViews(job: Pick<QueueJob, "stage" | "percent" | "stageStartedAt" | "phase">): StepView[] {
  const current = job.stage ? order(job.stage) : -1;
  const finished = job.phase === "done";
  return STEPS.map(({ stage, label }, i) => {
    const seen = job.stageStartedAt[stage] !== undefined;
    let state: StepState;
    if (i === current && !finished) state = "active";
    else if (seen && (i < current || finished)) state = "done";
    else if (!seen && (i < current || finished)) state = "skip";
    else state = "todo";
    const percent = state === "done" ? 100 : state === "active" ? job.percent : 0;
    return { stage, label, state, percent };
  });
}

/** Bước dịch đã tới 100%: lõi đang dựng bản đồ đoạn và ghi kết quả. */
export const isFinishing = (job: Pick<QueueJob, "phase" | "stage" | "percent">): boolean => job.phase === "running" && job.stage === "translate" && job.percent >= 100;

/** Giây còn lại của job đang chạy; null khi thiếu số liệu (không có ước tính từng bước, hay một bước cần tới chưa từng đo được). */
export function remainingSeconds(job: Pick<QueueJob, "stage" | "percent" | "stageStartedAt" | "phase" | "estimate">): number | null {
  const steps = job.estimate?.steps;
  if (!steps || isFinishing(job)) return null;
  let left = 0;
  for (const step of stepViews(job)) {
    if (step.state === "done" || step.state === "skip") continue;
    const seconds = steps[step.stage];
    // OCR chỉ chạy khi có trang ảnh: ước tính không có trang ảnh thì bước này không tính
    if (step.stage === "ocr" && step.state === "todo" && !job.estimate!.imagePages) continue;
    if (seconds === null) return null;
    left += step.state === "active" ? seconds * (1 - Math.min(Math.max(step.percent, 0), 100) / 100) : seconds;
  }
  if (steps.map === null) return null;
  return left + steps.map;
}

/** Phần đã xong của cả job (0–100) theo thời gian ước tính; không có số liệu thì là phần trăm của bước đang chạy. */
export function overallPercent(job: QueueJob, now: number): number | null {
  if (job.phase === "waiting" || job.phase === "starting" || !job.stage) return null;
  if (isFinishing(job)) return 100;
  const left = remainingSeconds(job);
  const ran = elapsedSeconds(job, now);
  if (left === null || ran === null || ran + left <= 0) return job.percent;
  return Math.min(100, (100 * ran) / (ran + left));
}

/** Giây đã chạy kể từ khi lõi bắt đầu. */
export const elapsedSeconds = (job: Pick<QueueJob, "startedAt">, now: number): number | null => (job.startedAt === null ? null : Math.max(0, (now - job.startedAt) / 1000));

/** "1 giờ 05 phút", "12 phút", "45 giây". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} giây`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} phút`;
  return `${Math.floor(m / 60)} giờ ${String(m % 60).padStart(2, "0")} phút`;
}

/** Số trang của job: ước tính lúc xếp hàng, hay dải trang chụp lúc xếp hàng; null khi không biết. */
export function jobPages(job: Pick<QueueJob, "estimate" | "pages" | "numPages">): number | null {
  if (job.estimate) return job.estimate.pages;
  if (job.pages && job.numPages) {
    try {
      return count(parseSpec(job.pages, job.numPages));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Số trang đã dịch lúc job dừng, suy từ phần trăm của sự kiện `progress` cuối của bước dịch (BabelDOC báo tiến độ trên cả các trang);
 * null khi không biết số trang.
 */
export function pagesDone(job: QueueJob): { done: number; total: number } | null {
  const total = jobPages(job);
  if (total === null) return null;
  const done = job.stage === "translate" ? Math.floor((Math.min(job.percent, 100) / 100) * total) : 0;
  return { done, total };
}

export type ErrorFix = "settings" | "retry" | "core";

export interface ErrorExplanation {
  /** Nguyên nhân bằng câu dễ hiểu. */
  title: string;
  /** Cách xử lý. */
  hint: string;
  fix: ErrorFix;
}

/**
 * Bảng chuyển thông báo của lõi (và của Rust khi không chạy được lõi) sang câu cho người đọc. Lõi báo nguyên văn lỗi của LiteLLM
 * (tên lớp lỗi, mã HTTP) hay câu tiếng Việt của chính nó; dòng đầu khớp được thì thắng.
 */
const ERROR_TABLE: readonly { test: RegExp; explain: ErrorExplanation }[] = [
  { test: /thiếu key|missing.*api[_ ]?key|api[_ ]?key.*(not set|missing)|chưa chọn file cấu hình/i, explain: { title: "Thiếu key của nhà cung cấp", hint: "Thêm key vào file cấu hình rồi bấm Thử lại.", fix: "settings" } },
  { test: /\b401\b|AuthenticationError|invalid.*api.?key|unauthori[sz]ed/i, explain: { title: "Key bị từ chối", hint: "Key sai hoặc đã bị thu hồi. Kiểm tra key trong file cấu hình rồi bấm Thử lại.", fix: "settings" } },
  { test: /\b402\b|BudgetExceeded|insufficient.*(credit|quota|fund)|payment required/i, explain: { title: "Tài khoản hết hạn mức", hint: "Nạp thêm tiền hoặc đổi key ở nhà cung cấp rồi bấm Thử lại. Phần đã dịch được giữ lại.", fix: "settings" } },
  { test: /\b429\b|RateLimit|rate.?limit|too many requests/i, explain: { title: "Nhà cung cấp đang giới hạn số lần gọi", hint: "Đợi vài phút rồi bấm Thử lại. Phần đã dịch được giữ lại.", fix: "retry" } },
  { test: /APIConnectionError|ConnectionError|connection (refused|reset|error)|timed? ?out|Timeout|network|getaddrinfo|name resolution|ENOTFOUND|ECONNREFUSED/i, explain: { title: "Mất kết nối tới nhà cung cấp", hint: "Kiểm tra mạng rồi bấm Thử lại. Phần đã dịch được giữ lại.", fix: "retry" } },
  { test: /không tìm thấy lõi|lõi dịch đã thoát bất ngờ|không chạy được lõi|No such file or directory|failed to spawn/i, explain: { title: "Lõi dịch không chạy được", hint: "Kiểm tra lõi pdf-translate trong Cài đặt rồi bấm Thử lại.", fix: "core" } },
];

const CANCELLED: ErrorExplanation = { title: "Đã dừng", hint: "Bấm Thử lại để dịch tiếp; phần đã dịch được giữ lại nên không phải trả tiền lại.", fix: "retry" };
const UNKNOWN: ErrorExplanation = { title: "Lỗi khi dịch", hint: "Xem nhật ký để biết chi tiết, rồi bấm Thử lại.", fix: "retry" };

export function explainError(job: Pick<QueueJob, "phase" | "error">): ErrorExplanation {
  if (job.phase === "cancelled") return CANCELLED;
  const message = job.error?.message ?? "";
  return ERROR_TABLE.find((row) => row.test.test(message))?.explain ?? UNKNOWN;
}
