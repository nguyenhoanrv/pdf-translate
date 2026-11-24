import { createContext, useContext, type Dispatch } from "react";
import type { CoreInfo, EnvCheck, RecentView, TranslateResult } from "../translate/client";
import { pickOutputs } from "../translate/client";
import type { ParagraphMap } from "../pdf/parmap";
import type { AssistState } from "../translate/assist";
import type { ChatContext } from "./chat";
import type { RunStats } from "../translate/sidecar";
import { actionJobId, activeJob, emptyQueue, isFinishedPhase, queueReducer, type QueueAction, type QueueJob, type QueueState } from "./queue";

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
  /** Model cho cả dịch lẫn soát; rỗng thì dùng `PDF_TRANSLATE_MODEL` trong file env. */
  model: string;
  corePath: string | null;
  pages: string;
  noReview: boolean;
  ignoreCache: boolean;
  /** Chủ đề giao diện; `system` theo `prefers-color-scheme`. */
  theme: "system" | "light" | "dark";
}

/** Bản đồ đoạn của bản dịch đang mở (`paragraphs.json`). */
export interface ParmapState {
  /** none: chưa có bản dịch; missing: không có bản đồ vì lõi không dựng được (`paragraph_map_error` của result.json; tắt làm sáng chéo); error: file hỏng. */
  status: "none" | "loading" | "ready" | "missing" | "error";
  outDir: string | null;
  map: ParagraphMap | null;
  /** Bản đồ trước đó của cùng thư mục (trước khi dịch lại), để bám lại highlight; null nếu không có. */
  previous: ParagraphMap | null;
  error: string | null;
  /** Người dùng đã đóng gợi ý "dịch lại để bật". */
  hintHidden: boolean;
}

export const noParmap: ParmapState = { status: "none", outDir: null, map: null, previous: null, error: null, hintHidden: false };

export interface AppState {
  doc: { path: string } | null;
  translation: Translation | null;
  recents: RecentView[];
  /** Sổ lần chạy của các bài trong Thư viện (Thống kê, ước tính); null khi chưa đọc. */
  runStats: RunStats | null;
  /** Hàng đợi dịch, tách khỏi tài liệu đang mở: mở tài liệu khác không đụng tới nó. */
  queue: QueueState;
  error: AppError | null;
  notice: string | null;
  settings: Settings;
  settingsLoaded: boolean;
  /** Kết quả kiểm file env cho model đang chọn (Rust), null khi chưa kiểm. */
  envCheck: EnvCheck | null;
  core: { status: "checking" | "ok" | "missing"; info?: CoreInfo; error?: string };
  /** split: gốc và bản dịch cạnh nhau; dual: một khung mở bản song ngữ của lõi. */
  view: "split" | "dual";
  /** Trang cần mở tiếp khi đổi giữa hai khung và một khung dual; dùng một lần rồi bỏ. */
  resumePage: number | null;
  sidebar: { open: boolean; tab: SidebarTab };
  /** Tăng mỗi lần có yêu cầu đưa con trỏ vào ô tìm kiếm (Cmd+F). */
  searchFocus: number;
  parmap: ParmapState;
  /** Trạng thái tiến trình trợ lý (Explain, Chat); null khi chưa nghe gì từ Rust. */
  assist: AssistState | null;
  /** Thẻ trích dẫn gắn ở ô nhập của tab Chat (nút Hỏi của thanh công cụ). */
  chatContext: ChatContext | null;
  /** Tăng mỗi lần cần đưa con trỏ vào ô nhập chat. */
  chatFocus: number;
}

/** Tab của thanh bên: nhóm Đọc (mục lục, tìm, các trang) và nhóm Làm việc (bản dịch, thuật ngữ, ghi chú, hỏi AI). */
export type SidebarTab = "outline" | "search" | "pages" | "report" | "glossary" | "notes" | "chat";

export const initialState: AppState = {
  doc: null,
  translation: null,
  recents: [],
  runStats: null,
  queue: emptyQueue,
  error: null,
  notice: null,
  settings: { envFile: null, model: "", corePath: null, pages: "", noReview: false, ignoreCache: false, theme: "system" },
  settingsLoaded: false,
  envCheck: null,
  core: { status: "checking" },
  view: "split",
  resumePage: null,
  sidebar: { open: false, tab: "outline" },
  searchFocus: 0,
  parmap: noParmap,
  assist: null,
  chatContext: null,
  chatFocus: 0,
};

export type Action =
  | { type: "open_doc"; path: string }
  /** Đóng tài liệu, về thư viện. Hàng đợi chạy tiếp. */
  | { type: "close_doc" }
  | { type: "settings_loaded"; settings: Partial<Settings> }
  | { type: "settings_changed"; settings: Partial<Settings> }
  | { type: "core_checked"; info?: CoreInfo; error?: string }
  | { type: "env_checked"; check: EnvCheck }
  | { type: "recents_loaded"; recents: RecentView[] }
  | { type: "run_stats_loaded"; stats: RunStats }
  | { type: "translation_found"; path: string; mono: string | null; dual: string | null; result: TranslateResult; date: string }
  | { type: "queue"; action: QueueAction }
  | { type: "set_view"; view: AppState["view"]; page?: number | null }
  | { type: "set_sidebar"; open?: boolean; tab?: SidebarTab }
  | { type: "focus_search" }
  | { type: "resume_page_used" }
  | { type: "dismiss_error" }
  | { type: "set_error"; message: string }
  | { type: "set_notice"; message: string }
  | { type: "dismiss_notice" }
  | { type: "parmap_loading"; outDir: string }
  | { type: "parmap_loaded"; outDir: string; map: ParagraphMap | null; error?: string }
  | { type: "parmap_hint_hidden" }
  | { type: "assist_state"; state: AssistState }
  | { type: "open_chat"; context?: ChatContext | null }
  | { type: "set_chat_context"; context: ChatContext | null };

export { TAIL_LINES } from "./queue";

/** Job đang chạy (starting, running, cancelling) cho tài liệu đang mở; null nếu không có. */
export const docJob = (state: AppState): QueueJob | null => {
  const job = activeJob(state.queue);
  return job && state.doc && job.pdf === state.doc.path ? job : null;
};

/** Job đang chờ trong hàng đợi cho tài liệu đang mở. */
export const docWaiting = (state: AppState): QueueJob | null =>
  (state.doc && state.queue.jobs.find((j) => j.pdf === state.doc!.path && j.phase === "waiting")) || null;

/** Lõi đang chạy trên tài liệu đang mở (dịch hay dựng lại): khóa việc sửa, vì lõi đọc chỗ sửa lúc bắt đầu. */
export const editsLocked = (state: AppState): boolean => docJob(state) !== null;

const translationOf = (result: TranslateResult): Translation => {
  const { mono, dual } = pickOutputs(result.outputs);
  return { mono, dual, result, date: result.finished_at ?? new Date().toISOString() };
};

/** Áp một thao tác hàng đợi; job của tài liệu đang mở kết thúc thì cập nhật bản dịch và báo lỗi/thông báo như trước. */
function onQueue(state: AppState, action: QueueAction): AppState {
  const queue = queueReducer(state.queue, action);
  if (queue === state.queue) return state;
  const next = { ...state, queue };
  const id = actionJobId(action);
  const job = queue.jobs.find((j) => j.id === id);
  const mine = !!job && !!state.doc && job.pdf === state.doc.path;
  if (!mine || !job) return next;
  if (action.type === "starting") return { ...next, error: null, notice: null };
  const before = state.queue.jobs.find((j) => j.id === id);
  const ended = !!before && !isFinishedPhase(before.phase) && isFinishedPhase(job.phase);
  if (!ended) return next;
  const rebuild = job.kind === "rebuild";
  const append = job.kind === "append";
  if (job.phase === "done" && job.result) {
    const translation = translationOf(job.result);
    return append && job.result.appended ? { ...next, translation, notice: `Đã dịch thêm trang ${job.result.appended}.` } : { ...next, translation };
  }
  if (job.phase === "cancelled") return { ...next, notice: rebuild ? "Đã dừng dựng lại. Bản dịch cũ vẫn còn nguyên." : append ? "Đã dừng dịch thêm. Bản dịch cũ vẫn còn nguyên." : "Đã dừng việc dịch." };
  const err = job.error ?? { message: "Không rõ lỗi.", logPath: null, tail: [] };
  if (rebuild) return { ...next, error: { ...err, message: `Dựng lại không thành công: ${err.message} Bản dịch cũ vẫn còn nguyên.` } };
  return { ...next, error: append ? { ...err, message: `Dịch thêm không thành công: ${err.message} Bản dịch cũ vẫn còn nguyên.` } : err };
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "open_doc":
      return { ...state, doc: { path: action.path }, translation: null, error: null, notice: null, view: "split", parmap: noParmap, chatContext: null };
    case "close_doc":
      return { ...state, doc: null, translation: null, error: null, notice: null, view: "split", parmap: noParmap, chatContext: null, resumePage: null };
    case "settings_loaded":
      return { ...state, settings: { ...state.settings, ...action.settings }, settingsLoaded: true };
    case "settings_changed":
      return { ...state, settings: { ...state.settings, ...action.settings } };
    case "core_checked":
      // không có kết quả lẫn lỗi: đang kiểm lại (không phải thiếu lõi)
      return { ...state, core: action.info ? { status: "ok", info: action.info } : action.error !== undefined ? { status: "missing", error: action.error } : { status: "checking" } };
    case "env_checked":
      return { ...state, envCheck: action.check };
    case "recents_loaded":
      return { ...state, recents: action.recents };
    case "run_stats_loaded":
      return { ...state, runStats: action.stats };
    case "translation_found":
      // người dùng đã mở tài liệu khác, hoặc một job vừa xong đã đặt bản dịch mới hơn
      if (state.doc?.path !== action.path || state.translation) return state;
      return { ...state, translation: { mono: action.mono, dual: action.dual, result: action.result, date: action.date } };
    case "queue":
      return onQueue(state, action.action);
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
    case "set_notice":
      return { ...state, notice: action.message };
    case "dismiss_notice":
      return { ...state, notice: null };
    case "parmap_loading": {
      const same = state.parmap.outDir === action.outDir;
      return { ...state, parmap: { ...noParmap, status: "loading", outDir: action.outDir, map: same ? state.parmap.map : null, hintHidden: same && state.parmap.hintHidden } };
    }
    case "parmap_loaded": {
      if (state.parmap.outDir !== action.outDir) return state; // đã mở bản dịch khác
      const previous = state.parmap.map && action.map && state.parmap.map.file.run_started_at !== action.map.file.run_started_at ? state.parmap.map : null;
      const status = action.map ? "ready" : action.error ? "error" : "missing";
      return { ...state, parmap: { ...state.parmap, status, map: action.map, previous, error: action.error ?? null } };
    }
    case "parmap_hint_hidden":
      return { ...state, parmap: { ...state.parmap, hintHidden: true } };
    case "assist_state":
      return { ...state, assist: action.state };
    case "open_chat":
      return {
        ...state,
        sidebar: { open: true, tab: "chat" },
        chatContext: action.context === undefined ? state.chatContext : action.context,
        chatFocus: state.chatFocus + 1,
      };
    case "set_chat_context":
      return { ...state, chatContext: action.context };
  }
}

export const StateContext = createContext<AppState>(initialState);
export const DispatchContext = createContext<Dispatch<Action>>(() => undefined);
export const useAppState = () => useContext(StateContext);
export const useDispatch = () => useContext(DispatchContext);
