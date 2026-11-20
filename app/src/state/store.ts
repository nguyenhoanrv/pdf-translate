import { createContext, useContext, type Dispatch } from "react";
import type { CoreInfo, RecentView, Stage, TranslateEvent, TranslateResult } from "../translate/client";
import { pickOutputs } from "../translate/client";

export interface JobState {
  /** idle: không có job; starting: đang tìm lõi và spawn; running: lõi đang chạy; cancelling: đã gửi lệnh dừng. */
  phase: "idle" | "starting" | "running" | "cancelling";
  stage: Stage | null;
  percent: number;
  message: string;
  startedAt: number | null;
  stderr: string[];
  /** Kết quả cuối do lõi báo, chốt khi tiến trình đã thoát hẳn. */
  outcome: { kind: "done"; result: TranslateResult } | { kind: "error"; message: string; logPath: string | null } | null;
}

export interface Translation {
  mono: string | null;
  dual: string | null;
  result: TranslateResult;
  /** Ngày dịch (ISO 8601). */
  date: string;
}

export interface AppError {
  message: string;
  logPath: string | null;
  tail: string[];
}

export interface Settings {
  envFile: string | null;
  corePath: string | null;
  pages: string;
  noReview: boolean;
  ignoreCache: boolean;
}

export interface AppState {
  doc: { path: string } | null;
  translation: Translation | null;
  recents: RecentView[];
  job: JobState;
  error: AppError | null;
  notice: string | null;
  settings: Settings;
  settingsLoaded: boolean;
  core: { status: "checking" | "ok" | "missing"; info?: CoreInfo; error?: string };
  /** split: gốc và bản dịch cạnh nhau; dual: một khung mở bản song ngữ của lõi. */
  view: "split" | "dual";
  /** Trang cần mở tiếp khi đổi giữa hai khung và một khung dual; dùng một lần rồi bỏ. */
  resumePage: number | null;
  sidebar: { open: boolean; tab: SidebarTab };
  /** Tăng mỗi lần có yêu cầu đưa con trỏ vào ô tìm kiếm (Cmd+F). */
  searchFocus: number;
}

export type SidebarTab = "outline" | "search" | "glossary";

export const idleJob: JobState = { phase: "idle", stage: null, percent: 0, message: "", startedAt: null, stderr: [], outcome: null };

export const initialState: AppState = {
  doc: null,
  translation: null,
  recents: [],
  job: idleJob,
  error: null,
  notice: null,
  settings: { envFile: null, corePath: null, pages: "", noReview: false, ignoreCache: false },
  settingsLoaded: false,
  core: { status: "checking" },
  view: "split",
  resumePage: null,
  sidebar: { open: false, tab: "outline" },
  searchFocus: 0,
};

export type Action =
  | { type: "open_doc"; path: string }
  | { type: "settings_loaded"; settings: Partial<Settings> }
  | { type: "settings_changed"; settings: Partial<Settings> }
  | { type: "core_checked"; info?: CoreInfo; error?: string }
  | { type: "recents_loaded"; recents: RecentView[] }
  | { type: "translation_found"; path: string; mono: string | null; dual: string | null; result: TranslateResult; date: string }
  | { type: "job_starting" }
  | { type: "job_started" }
  | { type: "job_start_failed"; message: string }
  | { type: "event"; event: TranslateEvent }
  | { type: "stderr"; line: string }
  | { type: "cancel_requested" }
  | { type: "exit"; code: number | null; cancelled: boolean }
  | { type: "set_view"; view: AppState["view"]; page?: number | null }
  | { type: "set_sidebar"; open?: boolean; tab?: SidebarTab }
  | { type: "focus_search" }
  | { type: "resume_page_used" }
  | { type: "dismiss_error" }
  | { type: "set_error"; message: string };

const STDERR_KEPT = 200;
export const TAIL_LINES = 20;

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "open_doc":
      return { ...state, doc: { path: action.path }, translation: null, error: null, notice: null, view: "split", job: idleJob };
    case "settings_loaded":
      return { ...state, settings: { ...state.settings, ...action.settings }, settingsLoaded: true };
    case "settings_changed":
      return { ...state, settings: { ...state.settings, ...action.settings } };
    case "core_checked":
      return { ...state, core: action.info ? { status: "ok", info: action.info } : { status: "missing", error: action.error } };
    case "recents_loaded":
      return { ...state, recents: action.recents };
    case "translation_found":
      if (state.doc?.path !== action.path || state.job.phase !== "idle") return state; // người dùng đã mở tài liệu khác hoặc đã bấm dịch
      return { ...state, translation: { mono: action.mono, dual: action.dual, result: action.result, date: action.date } };
    case "job_starting":
      return { ...state, error: null, notice: null, job: { ...idleJob, phase: "starting", startedAt: Date.now() } };
    case "job_started":
      return state.job.phase === "starting" ? { ...state, job: { ...state.job, phase: "running" } } : state;
    case "job_start_failed":
      return { ...state, job: idleJob, error: { message: action.message, logPath: null, tail: [] } };
    case "stderr":
      return { ...state, job: { ...state.job, stderr: [...state.job.stderr, action.line].slice(-STDERR_KEPT) } };
    case "event": {
      const e = action.event;
      if (e.type === "stage") return { ...state, job: { ...state.job, stage: e.stage, percent: 0, message: e.message } };
      if (e.type === "progress") return { ...state, job: { ...state.job, stage: e.stage, percent: e.percent, message: e.message || state.job.message } };
      if (e.type === "done") return { ...state, job: { ...state.job, outcome: { kind: "done", result: e.result } } };
      return { ...state, job: { ...state.job, outcome: e.cancelled ? state.job.outcome : { kind: "error", message: e.message, logPath: e.log_path } } };
    }
    case "cancel_requested":
      return state.job.phase === "idle" ? state : { ...state, job: { ...state.job, phase: "cancelling" } };
    case "exit": {
      const { job } = state;
      if (job.phase === "idle") return state;
      const tail = job.stderr.slice(-TAIL_LINES);
      if (job.outcome?.kind === "done" && action.code === 0) {
        const { mono, dual } = pickOutputs(job.outcome.result.outputs);
        return { ...state, job: idleJob, translation: { mono, dual, result: job.outcome.result, date: job.outcome.result.finished_at ?? new Date().toISOString() } };
      }
      if (action.cancelled) return { ...state, job: idleJob, notice: "Đã dừng việc dịch." };
      if (job.outcome?.kind === "error") return { ...state, job: idleJob, error: { message: job.outcome.message, logPath: job.outcome.logPath, tail } };
      const code = action.code === null ? "bị tín hiệu hệ thống dừng" : `mã ${action.code}`;
      return { ...state, job: idleJob, error: { message: `Lõi dịch đã thoát bất ngờ (${code}).`, logPath: null, tail } };
    }
    case "set_view":
      return { ...state, view: action.view, resumePage: action.page ?? null };
    case "set_sidebar":
      return { ...state, sidebar: { open: action.open ?? state.sidebar.open, tab: action.tab ?? state.sidebar.tab } };
    case "focus_search":
      return { ...state, sidebar: { open: true, tab: "search" }, searchFocus: state.searchFocus + 1 };
    case "resume_page_used":
      return { ...state, resumePage: null };
    case "dismiss_error":
      return { ...state, error: null };
    case "set_error":
      return { ...state, error: { message: action.message, logPath: null, tail: [] } };
  }
}

export const StateContext = createContext<AppState>(initialState);
export const DispatchContext = createContext<Dispatch<Action>>(() => undefined);
export const useAppState = () => useContext(StateContext);
export const useDispatch = () => useContext(DispatchContext);
