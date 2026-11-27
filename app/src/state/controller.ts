import { open, save } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { ParagraphMap, parseParagraphMap } from "../pdf/parmap";
import { assistConfigure, onAssistState } from "../translate/assist";
import {
  addRecent,
  baseName,
  cancelTranslate,
  checkEnvFile,
  coreInfo,
  defaultOutDir,
  dirName,
  exitAfterFlush,
  exportNotes as exportNotesCmd,
  joinPath,
  listRecents,
  onExitRequested,
  onTranslate,
  probeTranslation,
  removeRecent,
  startTranslate,
  stem,
  type EnvStatus,
  type ExportReport,
  type RecentEntry,
  type RecentView,
  type TranslateResult,
} from "../translate/client";
import type { Estimate } from "../translate/estimate";
import type { SourceChoice } from "../translate/source-lang";
import { listRunStats, loadParagraphMap, loadRebuildBaseline, type RebuildBaseline } from "../translate/sidecar";
import { ChatStore } from "./chat";
import { OverridesStore, UserGlossaryStore } from "./edits";
import { NotesStore } from "./notes";
import { emptySet, isEmpty, minus, parseSpec, toSpec, union, type PageSet } from "../pdf/page-set";
import { LastPageSaver } from "./library";
import { toasts } from "./toasts";
import { activeJob, appendPlan, isFinishedPhase, newJobId, nextJob, pendingFor, pendingNonAppendFor, pendingPagesFor, queueReducer, type JobOptions, type QueueAction, type QueueJob } from "./queue";
import { loadSettings, modelArg, saveSettings, translateBlocker } from "./settings";
import { initialState, reducer, type AppState, type Settings, type Action } from "./store";
import type { Dispatch } from "react";

/** Cú pháp `--pages` của pdf2zh_next: 1,2,5-8. */
export function isValidPages(text: string): boolean {
  return /^\d+(-\d+)?(,\d+(-\d+)?)*$/.test(text.replace(/\s+/g, ""));
}

const pagesError = (pages: string) =>
  `Khoảng trang "${pages.trim()}" chưa đúng. Hãy nhập số trang, khoảng trang hoặc nhiều mục cách nhau bằng dấu phẩy, ví dụ 1-3,7. Để trống nếu muốn dịch cả tài liệu.`;

/** Chuỗi trang của một job (có thể có khoảng mở "5-", "-3"): đúng cú pháp của lõi. */
export function isValidPagesSpec(text: string): boolean {
  try {
    parseSpec(text, 1);
    return true;
  } catch {
    return false;
  }
}

const isPdf = (p: string) => p.toLowerCase().endsWith(".pdf");

/** Trạng thái file cấu hình khiến Màn chào tự hiện: không có file (chưa chọn, không thấy, không đọc được) hoặc file không có key. */
const ONBOARDING_ENV: readonly EnvStatus[] = ["no_file", "not_found", "unreadable", "missing_key"];

/**
 * Màn chào có tự hiện lúc khởi động không: true khi không tìm thấy lõi, hoặc file cấu hình thiếu hay không có key; null khi chưa kiểm
 * xong (Cài đặt chưa nạp, lõi đang kiểm, file cấu hình chưa có kết quả).
 */
export function onboardingNeeded(state: Pick<AppState, "settingsLoaded" | "envCheck" | "core">): boolean | null {
  if (!state.settingsLoaded || state.core.status === "checking") return null;
  if (state.core.status === "missing") return true;
  return state.envCheck ? ONBOARDING_ENV.includes(state.envCheck.status) : null;
}

/** Các file cạnh bản dịch đang mở mà người dùng sửa được: ghi chú, chat, bản sửa đoạn, thuật ngữ. */
export interface DocStores {
  notes: NotesStore;
  chat: ChatStore;
  overrides: OverridesStore;
  glossary: UserGlossaryStore;
}

/** Job vừa bỏ khỏi hàng đợi cùng vị trí của nó, để Hoàn tác. */
export interface RemovedJob {
  job: QueueJob;
  index: number;
}

/** Lựa chọn của hộp thoại Dịch cho một lần dịch; không ghi vào Cài đặt. */
export interface TranslateChoice {
  /** Có lượt soát không (mặc định trong hộp thoại lấy từ Cài đặt). */
  review: boolean;
  /** "Dịch lại từ đầu": bỏ bản dịch đã lưu tạm (`--ignore-cache`). */
  fresh: boolean;
  /** Dải trang của lần dịch (null là cả tài liệu); không có thì lấy ô trang của Cài đặt. */
  pages?: string | null;
  /** Ngôn ngữ nguồn người dùng chọn trong hộp thoại; thiếu hay `auto` là để lõi tự nhận. */
  sourceLang?: SourceChoice;
}

/** Một bài trong lần dịch nhiều file: dịch cả tài liệu, kèm ước tính lúc xếp hàng. */
export interface BatchItem {
  pdf: string;
  estimate: Estimate | null;
}

/** Lựa chọn của job chụp lúc xếp hàng: model từ Cài đặt; lượt soát và bỏ cache từ hộp thoại Dịch khi có, không thì từ Cài đặt. */
export const jobOptionsOf = (settings: Settings, choice?: TranslateChoice | null): JobOptions => ({
  model: modelArg(settings.model),
  noReview: choice ? !choice.review : settings.noReview,
  ignoreCache: choice ? choice.fresh : settings.ignoreCache,
  ...(choice?.sourceLang && choice.sourceLang !== "auto" ? { sourceLang: choice.sourceLang } : {}),
});

export interface Controller {
  state: AppState;
  dispatch: Dispatch<Action>;
  /** Hộp thoại Mở: một file thì mở, nhiều file thì chỉ thêm vào Thư viện. */
  pickPdf(): Promise<void>;
  forgetRecent(pdf: string): Promise<void>;
  /** Mở một PDF; chưa có bản dịch thì nó vào Thư viện với trạng thái "chưa dịch". */
  openPdf(path: string): void;
  /** Kéo thả hay chọn file: một file thì mở nó; nhiều file thì chỉ thêm vào Thư viện (mọi lần dịch đi qua hộp thoại Dịch có ước tính). */
  openOrAdd(paths: string[]): Promise<void>;
  /**
   * Thêm tài liệu đang mở vào hàng đợi dịch, chụp lựa chọn lúc này (model của Cài đặt; lượt soát, bỏ cache, dải trang từ `choice` của
   * hộp thoại Dịch, không có thì từ Cài đặt) và `estimate`. Cuốn sách đã dịch nhiều phần thì chỉ dịch lại các trang đã dịch.
   * Trả true nếu đã xếp hàng.
   */
  translate(estimate?: Estimate | null, choice?: TranslateChoice): Promise<boolean>;
  /**
   * Dịch thêm các trang `spec` (chuỗi trang, `numPages` là số trang của tài liệu) của tài liệu đang mở: vào bản dịch đã có (lõi `--append`),
   * hay là lần dịch đầu của cuốn sách khi chưa có bản dịch. Trang đã dịch hoặc đã nằm trong hàng đợi bị bỏ. Trả true nếu có gì được xếp hàng.
   */
  appendPages(spec: string, numPages: number, estimate?: Estimate | null, choice?: TranslateChoice): Promise<boolean>;
  /** Dịch cả tài liệu của nhiều bài (hộp Dịch gộp của Thư viện) với cùng lựa chọn; bài đã có trong hàng đợi bị bỏ. Trả số bài đã xếp hàng. */
  translateFiles(items: readonly BatchItem[], choice: TranslateChoice): Promise<number>;
  /** Dựng lại bản dịch đang mở từ bộ nhớ dịch cộng chỗ sửa; chen lên đầu hàng đợi. */
  rebuild(estimate?: Estimate | null): Promise<void>;
  /** Dừng job (đang dịch) hoặc bỏ nó khỏi hàng đợi (đang chờ: trả job và vị trí cũ để Hoàn tác). */
  cancelJob(id: string): Promise<RemovedJob | null>;
  /** Bỏ một mục đã kết thúc hoặc đang chờ khỏi danh sách hàng đợi; trả job và vị trí cũ để Hoàn tác. */
  removeJob(id: string): RemovedJob | null;
  /** Hoàn tác việc bỏ một job đang chờ: đặt lại đúng chỗ cũ. False khi không đặt lại được (tài liệu đã có job khác). */
  restoreJob(removed: RemovedJob): boolean;
  /** Thử lại job lỗi hay bị hủy: cùng loại và lựa chọn, không bỏ cache (không qua hộp thoại Dịch). */
  retryJob(id: string): void;
  /** Trang đang đọc của tài liệu đang mở; ghi vào Thư viện sau 1 giây kể từ lần đổi cuối. */
  reportPage(page: number): void;
  /** Đọc lại sổ lần chạy của Thư viện (Thống kê, ước tính). */
  refreshRunStats(): Promise<void>;
  /** Dừng job của tài liệu đang mở. */
  cancel(): Promise<void>;
  closeDoc(): void;
  changeSettings(patch: Partial<Settings>): void;
  pickEnvFile(): Promise<void>;
  pickCore(): Promise<void>;
  recheckCore(): Promise<void>;
  /** Kiểm lại file env (người dùng có thể vừa sửa file ngoài app). */
  recheckEnv(): Promise<void>;
  /** Xuất highlight và ghi chú ra PDF có annotation; null nếu người dùng đóng hộp thoại lưu. */
  exportNotes(side: "src" | "dst"): Promise<ExportReport | null>;
  /** Highlight/ghi chú, chat và chỗ sửa của bản dịch đang mở; null khi chưa có bản dịch. Đổi tài liệu thì thay bộ mới. */
  notes: NotesStore | null;
  chat: ChatStore | null;
  overrides: OverridesStore | null;
  userGlossary: UserGlossaryStore | null;
  /** Những gì lõi đã áp ở lần chạy gần nhất của bản dịch đang mở (để đếm thay đổi chưa dựng lại). */
  baseline: RebuildBaseline | null;
}

/** Nạp bản đồ đoạn của một thư mục bản dịch: null khi không có (lõi không dựng được bản đồ; file sai dạng thì báo lỗi). */
export async function readParagraphMap(outDir: string, load = loadParagraphMap): Promise<{ map: ParagraphMap | null; error?: string }> {
  try {
    const raw = await load(outDir);
    if (raw === null || raw === undefined) return { map: null };
    const file = parseParagraphMap(raw);
    if (!file) return { map: null, error: "paragraphs.json sai dạng" };
    return { map: new ParagraphMap(file) };
  } catch (error) {
    return { map: null, error: String(error) };
  }
}

/** Mục thư viện cho một bản dịch vừa xong hoặc vừa mở. Trang đang đọc không gửi: Rust giữ giá trị của mục cũ. */
const recentOf = (pdf: string, result: TranslateResult): RecentEntry => ({
  pdf,
  out_dir: result.out_dir,
  date: result.finished_at,
  total_pages: result.total_pages ?? null,
  model: result.model ?? null,
  pages: result.pages ?? null,
  status: result.status === "ok" ? "ok" : "error",
  opened_at: new Date().toISOString(),
  last_page: null,
  last_read_at: null,
  title: result.title,
  title_vi: result.title_vi,
});

/** Mục thư viện cho một PDF chưa có bản dịch đọc được: giữ mục đã có (chỉ đổi lần mở), không thì mục mới "chưa dịch". Trang đang
 * đọc không gửi (như `recentOf`): bản trong `recents` có thể đã cũ so với lần `set_last_page` mới nhất, Rust giữ giá trị đã lưu. */
const untranslatedOf = (pdf: string, existing: RecentView | undefined, status: RecentEntry["status"] = "new"): RecentEntry => {
  const now = new Date().toISOString();
  if (existing) {
    const { pdf_exists: _p, outputs_exist: _o, ...entry } = existing;
    return { ...entry, status: status === "new" ? entry.status : status, opened_at: now, last_page: null, last_read_at: null };
  }
  return { pdf, out_dir: defaultOutDir(pdf), date: now, total_pages: null, model: null, pages: null, status, opened_at: now, last_page: null, last_read_at: null, title: null, title_vi: null };
};

export function useController(): Controller {
  const [state, dispatch] = useReducer(reducer, initialState);
  const queue = useCallback((action: QueueAction) => dispatch({ type: "queue", action }), []);
  // Giá trị mới nhất cho các tác vụ bất đồng bộ (job bắt đầu sau vài giây vẫn dùng Cài đặt lúc đó).
  const latest = useRef(state);
  latest.current = state;

  // Trang đang đọc: ghi vào thư viện 1 giây sau lần đổi cuối; đổi tài liệu thì trang của tài liệu trước được ghi ngay.
  const pageSaver = useRef<LastPageSaver | null>(null);
  pageSaver.current ??= new LastPageSaver();
  const reportPage = useCallback((page: number) => {
    const doc = latest.current.doc;
    if (doc) pageSaver.current?.report(doc.path, page);
  }, []);

  // Nạp cài đặt đã lưu rồi kiểm tra lõi.
  useEffect(() => {
    void loadSettings().then((settings) => dispatch({ type: "settings_loaded", settings }));
  }, []);

  const recheckCore = useCallback(async () => {
    dispatch({ type: "core_checked" });
    try {
      dispatch({ type: "core_checked", info: await coreInfo(state.settings.corePath) });
    } catch (error) {
      dispatch({ type: "core_checked", error: String(error) });
    }
  }, [state.settings.corePath]);

  useEffect(() => {
    if (state.settingsLoaded) void recheckCore();
  }, [state.settingsLoaded, recheckCore]);

  // Kiểm file env có key cho model đang chọn mỗi khi một trong hai đổi; kết quả cũ đến muộn bị bỏ.
  const { envFile, model } = state.settings;
  const recheckEnv = useCallback(async () => {
    try {
      dispatch({ type: "env_checked", check: await checkEnvFile(envFile, modelArg(model)) });
    } catch (error) {
      console.warn("Không kiểm được file cấu hình:", error);
    }
  }, [envFile, model]);

  useEffect(() => {
    if (!state.settingsLoaded) return;
    let stale = false;
    void checkEnvFile(envFile, modelArg(model))
      .then((check) => stale || dispatch({ type: "env_checked", check }))
      .catch((error) => console.warn("Không kiểm được file cấu hình:", error));
    return () => {
      stale = true;
    };
  }, [state.settingsLoaded, envFile, model]);

  // Trợ lý (Explain, Chat): báo file env và lõi lúc khởi động và mỗi khi một trong hai đổi; Rust tự khởi động lại
  // tiến trình khi cần. Model đi kèm từng request nên không cần báo.
  const { corePath } = state.settings;
  useEffect(() => {
    if (!state.settingsLoaded) return;
    assistConfigure({ envFile, corePath }).catch((error) => console.warn("Không cấu hình được trợ lý:", error));
  }, [state.settingsLoaded, envFile, corePath]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    onAssistState((s) => {
      dispatch({ type: "assist_state", state: s });
      if (s.status === "failed") dispatch({ type: "set_notice", message: `Trợ lý Explain/Chat không chạy được${s.message ? `: ${s.message}` : "."} Kiểm tra lõi và file cấu hình trong Cài đặt.` });
    })
      .then((fn) => (disposed ? fn() : (unlisten = fn)))
      .catch((error) => console.warn("Không nghe được trạng thái trợ lý:", error));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // Bản đồ đoạn: nạp mỗi khi một bản dịch được mở hoặc vừa dịch lại / dựng lại xong (kể cả cùng thư mục).
  const outDir = state.translation?.result.out_dir ?? null;
  // Đổi tài liệu: đóng toast của tài liệu trước (nút Hoàn tác của chúng gắn với store cũ).
  useEffect(() => toasts.setDocument(outDir), [outDir]);
  useEffect(() => {
    if (!outDir) return;
    let stale = false;
    dispatch({ type: "parmap_loading", outDir });
    void readParagraphMap(outDir).then(({ map, error }) => {
      if (error) console.warn("Không đọc được paragraphs.json:", error);
      if (!stale) dispatch({ type: "parmap_loaded", outDir, map, error });
    });
    return () => {
      stale = true;
    };
  }, [outDir, state.translation]);

  // Mốc của lần chạy gần nhất (bảng thuật ngữ đã áp, bộ nhớ dịch): nạp lại sau mỗi lần dịch hay dựng lại.
  const [baseline, setBaseline] = useState<{ outDir: string; value: RebuildBaseline | null } | null>(null);
  useEffect(() => {
    if (!outDir) return;
    let stale = false;
    loadRebuildBaseline(outDir)
      .then((value) => stale || setBaseline({ outDir, value }))
      .catch((error) => {
        console.warn("Không đọc được mốc của lần chạy gần nhất:", error);
        if (!stale) setBaseline({ outDir, value: null });
      });
    return () => {
      stale = true;
    };
  }, [outDir, state.translation]);

  // Ghi chú, chat và chỗ sửa gắn với thư mục bản dịch. Đổi tài liệu: bộ cũ bị đóng (hủy câu trả lời đang chạy, các lần
  // ghi đã xếp vẫn ghi nốt vào đúng thư mục cũ), bộ mới nạp từ thư mục mới.
  const [stores, setStores] = useState<DocStores | null>(null);
  const storesRef = useRef(stores);
  storesRef.current = stores;
  // Lần ghi còn dở (kể cả đang thử lại) của bộ đã đóng, theo thư mục: mở lại đúng bản dịch đó thì đợi chúng xong rồi
  // mới đọc, để bộ mới không nạp bản cũ trên đĩa rồi ghi đè mất thay đổi cuối của bộ trước.
  const flushing = useRef(new Map<string, Promise<void>>());
  useEffect(() => {
    if (!outDir) {
      setStores(null);
      return;
    }
    const report = (message: string) => dispatch({ type: "set_notice", message });
    const next: DocStores = { notes: new NotesStore(outDir, report), chat: new ChatStore(outDir, report), overrides: new OverridesStore(outDir, report), glossary: new UserGlossaryStore(outDir, report) };
    const pending = flushing.current.get(outDir) ?? Promise.resolve();
    void pending.then(() => {
      for (const s of Object.values(next)) void s.load();
    });
    setStores(next);
    return () => {
      for (const s of Object.values(next)) s.dispose();
      // Gồm cả lần ghi của các bộ trước đó (bộ này có thể bị đóng trước khi kịp nạp).
      const done = Promise.all([pending, ...Object.values(next).map((s) => s.flush())]).then(() => undefined);
      flushing.current.set(outDir, done);
      void done.then(() => {
        if (flushing.current.get(outDir) === done) flushing.current.delete(outDir);
      });
    };
  }, [outDir]);

  // Thoát app: ghi nốt mọi thứ còn dở (bộ đang mở và các lần ghi của bộ đã đóng) rồi mới cho Rust thoát.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    onExitRequested(() => {
      const open = Object.values(storesRef.current ?? {});
      const page = pageSaver.current?.flush() ?? Promise.resolve();
      void Promise.allSettled([...flushing.current.values(), ...open.map((s) => s.flush()), page]).then(() => exitAfterFlush().catch(() => undefined));
    })
      .then((fn) => (disposed ? fn() : (unlisten = fn)))
      .catch((error) => console.warn("Không nghe được yêu cầu thoát app:", error));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // Sự kiện từ tiến trình lõi; mỗi sự kiện mang `job_id`, hàng đợi bỏ sự kiện của job không còn chạy.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void onTranslate({
      onEvent: (id, event) => queue({ type: "event", id, event }),
      onStderr: (id, line) => queue({ type: "stderr", id, line }),
      onExit: (id, info) => queue({ type: "exit", id, code: info.code, cancelled: info.cancelled }),
    })
      .then((fn) => (disposed ? fn() : (unlisten = fn)))
      .catch((error) => console.warn("Không nghe được sự kiện của lõi dịch:", error));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [queue]);

  const changeSettings = useCallback((patch: Partial<Settings>) => {
    dispatch({ type: "settings_changed", settings: patch });
    void saveSettings(patch);
  }, []);

  const refreshRecents = useCallback(async () => {
    try {
      dispatch({ type: "recents_loaded", recents: await listRecents() });
    } catch (error) {
      console.warn("Không đọc được danh sách gần đây:", error);
    }
  }, []);

  useEffect(() => void refreshRecents(), [refreshRecents]);

  const refreshRunStats = useCallback(async () => {
    try {
      const stats = await listRunStats();
      if (stats && Array.isArray(stats.runs)) dispatch({ type: "run_stats_loaded", stats });
    } catch (error) {
      console.warn("Không đọc được sổ lần chạy:", error);
    }
  }, []);

  useEffect(() => void refreshRunStats(), [refreshRunStats]);

  // Mở PDF: nếu cạnh nó đã có bản dịch thì mở luôn hai khung, không gọi LLM.
  /** Ghi một PDF chưa có bản dịch đọc được vào thư viện ("chưa dịch"). */
  const rememberUntranslated = useCallback(
    async (path: string) => {
      try {
        await addRecent(untranslatedOf(path, latest.current.recents.find((r) => r.pdf === path)));
        await refreshRecents();
      } catch (error) {
        console.warn("Không ghi được thư viện:", error);
      }
    },
    [refreshRecents],
  );

  const openPdf = useCallback(
    (path: string) => {
      dispatch({ type: "open_doc", path });
      void probeTranslation(path)
        .then((probe) => {
          if (probe) dispatch({ type: "translation_found", path, mono: probe.mono, dual: probe.dual, result: probe.result, date: probe.result.finished_at });
          else void rememberUntranslated(path);
        })
        .catch((error) => console.warn("Không dò được bản dịch có sẵn:", error));
    },
    [rememberUntranslated],
  );

  // Ghi vào thư viện mỗi khi một bản dịch được mở, dù vừa dịch xong hay mở lại.
  useEffect(() => {
    const { doc, translation } = state;
    if (!doc || !translation) return;
    void addRecent(recentOf(doc.path, translation.result))
      .then(refreshRecents)
      .catch((error) => console.warn("Không ghi được danh sách gần đây:", error));
    // chỉ ghi khi bản dịch đổi, không ghi lại mỗi lần state khác đổi
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.translation]);

  // Job kết thúc trong hàng đợi (kể cả của tài liệu không mở), mỗi job một lần: xong thì ghi vào thư viện; lần dịch đầu hỏng thì mục
  // thư viện báo lỗi (dịch thêm hay dựng lại hỏng thì bản cũ còn nguyên). Sổ lần chạy có dòng mới: đọc lại.
  const recorded = useRef(new Set<string>());
  useEffect(() => {
    for (const job of state.queue.jobs) {
      if (!isFinishedPhase(job.phase) || recorded.current.has(job.id)) continue;
      recorded.current.add(job.id);
      void refreshRunStats();
      const existing = latest.current.recents.find((r) => r.pdf === job.pdf);
      const entry =
        job.phase === "done" && job.result
          ? recentOf(job.pdf, job.result)
          : job.phase === "error" && job.kind === "translate" && (!existing || existing.status === "new")
            ? untranslatedOf(job.pdf, existing, "error")
            : null;
      if (entry)
        void addRecent(entry)
          .then(refreshRecents)
          .catch((error) => console.warn("Không ghi được thư viện:", error));
    }
  }, [state.queue, refreshRecents, refreshRunStats]);

  /** Lý do không chạy được với Cài đặt hiện tại (file env, model) và dải trang `pages` (null: job không có trang), hoặc null. Kiểm lại file env ngay lúc gọi. */
  const blockerNow = useCallback(async (pages: string | null): Promise<string | null> => {
    const { settings } = latest.current;
    let check;
    try {
      check = await checkEnvFile(settings.envFile, modelArg(settings.model));
    } catch (error) {
      return `Không kiểm được file cấu hình: ${String(error)}`;
    }
    dispatch({ type: "env_checked", check });
    const blocker = translateBlocker(settings, check);
    if (blocker) return blocker;
    if (pages && pages.trim() && !isValidPagesSpec(pages)) return pagesError(pages);
    return null;
  }, []);

  // Chạy job kế trong hàng đợi khi không có job nào đang chạy. Mỗi job chỉ được bắt đầu một lần.
  const begun = useRef(new Set<string>());
  const cancelled = useRef(new Set<string>());
  const next = nextJob(state.queue);
  useEffect(() => {
    if (!state.settingsLoaded || !next || begun.current.has(next.id)) return;
    const job: QueueJob = next;
    begun.current.add(job.id);
    queue({ type: "starting", id: job.id });
    void (async () => {
      // dải trang và lựa chọn đã chụp lúc xếp hàng; Cài đặt chỉ còn cho file env và lõi
      const jobPages = job.kind === "rebuild" ? null : job.pages;
      const blocker = await blockerNow(jobPages);
      if (cancelled.current.has(job.id)) return queue({ type: "start_failed", id: job.id, message: "Đã hủy" });
      if (blocker) return queue({ type: "start_failed", id: job.id, message: blocker });
      // lõi đọc chỗ sửa lúc bắt đầu: đợi các lần ghi đang xếp của bản dịch này xong
      const docStores = storesRef.current;
      if (docStores && docStores.overrides.outDir === job.outDir) await Promise.all([docStores.overrides.flush(), docStores.glossary.flush()]);
      const { settings } = latest.current;
      try {
        await startTranslate(job.id, job.pdf, {
          envFile: settings.envFile,
          model: job.options.model,
          pages: jobPages,
          noReview: job.options.noReview,
          ignoreCache: job.options.ignoreCache,
          sourceLang: job.options.sourceLang ?? "auto",
          corePath: settings.corePath,
          rebuild: job.kind === "rebuild",
          append: job.kind === "append",
          out: job.kind === "translate" && job.outDir === defaultOutDir(job.pdf) ? null : job.outDir,
        });
        queue({ type: "started", id: job.id });
        // lệnh dừng đến trong lúc Rust đang spawn (trước khi job giữ ô): gửi lại cho chắc
        if (cancelled.current.has(job.id)) void cancelTranslate(job.id).catch(() => undefined);
      } catch (error) {
        queue({ type: "start_failed", id: job.id, message: String(error) });
      }
    })();
  }, [next, state.settingsLoaded, queue, blockerNow]);

  const forgetRecent = useCallback(
    async (pdf: string) => {
      await removeRecent(pdf);
      await refreshRecents();
    },
    [refreshRecents],
  );

  /** Xếp tài liệu `pdf` vào hàng đợi với lựa chọn của Cài đặt lúc này; báo khi nó đã có trong hàng đợi. Kiểm Cài đặt trước để báo lỗi ngay. */
  const enqueue = useCallback(
    async (pdf: string, estimate: Estimate | null, retranslate?: { pages: string; outDir: string }, choice?: TranslateChoice): Promise<boolean> => {
      const { settings } = latest.current;
      const pages = retranslate?.pages ?? (choice && choice.pages !== undefined ? choice.pages : settings.pages.trim() || null);
      const blocker = await blockerNow(pages);
      if (blocker) {
        dispatch({ type: "set_error", message: blocker });
        return false;
      }
      if (pendingFor(latest.current.queue, pdf)) {
        dispatch({ type: "set_notice", message: "File này đã có trong hàng đợi." });
        return false;
      }
      const busy = activeJob(latest.current.queue) !== null;
      queue({ type: "add", id: newJobId(), pdf, outDir: retranslate?.outDir ?? defaultOutDir(pdf), pages, options: jobOptionsOf(latest.current.settings, choice), estimate });
      dispatch({ type: "set_notice", message: busy ? "Đã thêm vào hàng đợi; nó chạy khi file đang dịch xong. Xem tiến độ trong Thư viện." : "Đã thêm vào hàng đợi." });
      return true;
    },
    [blockerNow, queue],
  );

  /** Thêm các PDF vào Thư viện mà không dịch: đã có bản dịch thì ghi như bản đã dịch, chưa có thì "chưa dịch". */
  const addToLibrary = useCallback(
    async (pdfs: string[]) => {
      const unique = [...new Set(pdfs)];
      const entries = await Promise.all(
        unique.map(async (pdf) => {
          const probe = await probeTranslation(pdf).catch(() => null);
          return probe ? recentOf(pdf, probe.result) : untranslatedOf(pdf, latest.current.recents.find((r) => r.pdf === pdf));
        }),
      );
      const failed: string[] = [];
      for (const entry of entries) await addRecent(entry).catch((error) => (console.warn("Không ghi được thư viện:", error), failed.push(baseName(entry.pdf))));
      await refreshRecents();
      const added = entries.length - failed.length;
      if (failed.length) dispatch({ type: "set_error", message: `Không thêm được ${failed.join(", ")} vào Thư viện.` });
      if (added) dispatch({ type: "set_notice", message: `Đã thêm ${added} file vào Thư viện. Mở từng file rồi bấm Dịch để xem ước tính và dịch.` });
    },
    [refreshRecents],
  );

  const openOrAdd = useCallback(
    async (paths: string[]) => {
      const pdfs = paths.filter(isPdf);
      if (!pdfs.length) {
        dispatch({ type: "set_error", message: "Chỉ mở được file PDF. Hãy chọn hoặc thả file có đuôi .pdf." });
        return;
      }
      if (new Set(pdfs).size === 1) openPdf(pdfs[0]);
      else await addToLibrary(pdfs);
    },
    [addToLibrary, openPdf],
  );

  const pickPdf = useCallback(async () => {
    const picked = await open({ multiple: true, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    const paths = Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
    if (paths.length) await openOrAdd(paths);
  }, [openOrAdd]);

  const pickEnvFile = useCallback(async () => {
    const path = await open({ multiple: false, title: "Chọn file cấu hình chứa key và model" });
    if (typeof path === "string") changeSettings({ envFile: path });
  }, [changeSettings]);

  const pickCore = useCallback(async () => {
    const path = await open({ multiple: false, title: "Chọn chương trình pdf-translate" });
    if (typeof path === "string") changeSettings({ corePath: path });
  }, [changeSettings]);

  const translate = useCallback(
    async (estimate: Estimate | null = null, choice?: TranslateChoice): Promise<boolean> => {
      const { doc, translation } = latest.current;
      if (!doc) return false;
      // cuốn sách đã dịch nhiều phần: "Dịch lại" chỉ dịch lại các trang đã dịch, không phải ô trang của Cài đặt (dịch cả cuốn là ~8 USD)
      const book = translation && (translation.result.segments?.length ?? 0) > 1 && translation.result.pages ? { pages: translation.result.pages, outDir: translation.result.out_dir } : undefined;
      return enqueue(doc.path, estimate, book, choice);
    },
    [enqueue],
  );

  const translateFiles = useCallback(
    async (items: readonly BatchItem[], choice: TranslateChoice): Promise<number> => {
      const fresh = items.filter((item, i) => items.findIndex((x) => x.pdf === item.pdf) === i);
      if (!fresh.length) return 0;
      const blocker = await blockerNow(null);
      if (blocker) {
        dispatch({ type: "set_error", message: blocker });
        return 0;
      }
      const busy = activeJob(latest.current.queue) !== null;
      let added = 0;
      for (const { pdf, estimate } of fresh) {
        if (pendingFor(latest.current.queue, pdf)) continue;
        queue({ type: "add", id: newJobId(), pdf, outDir: defaultOutDir(pdf), pages: null, options: jobOptionsOf(latest.current.settings, choice), estimate });
        added++;
      }
      const skipped = fresh.length - added;
      const tail = skipped ? ` ${skipped} bài đã có trong hàng đợi nên được bỏ qua.` : "";
      dispatch({ type: "set_notice", message: added ? `Đã thêm ${added} bài vào hàng đợi${busy ? "; chúng chạy khi file đang dịch xong" : ""}.${tail}` : "Các bài đã chọn đều đã có trong hàng đợi." });
      return added;
    },
    [blockerNow, queue],
  );

  const appendPages = useCallback(
    async (spec: string, numPages: number, estimate: Estimate | null = null, choice?: TranslateChoice): Promise<boolean> => {
      const { doc, translation, queue: q } = latest.current;
      if (!doc) return false;
      let wanted: PageSet;
      try {
        wanted = parseSpec(spec, numPages);
      } catch {
        dispatch({ type: "set_error", message: pagesError(spec) });
        return false;
      }
      const done: PageSet = translation ? parseSpec(translation.result.pages ?? null, numPages) : emptySet;
      const queued = pendingPagesFor(q, doc.path).reduce<PageSet>((acc, j) => union(acc, parseSpec(j.pages, numPages)), emptySet);
      const fresh = minus(minus(wanted, done), queued);
      if (isEmpty(fresh)) {
        const why = isEmpty(wanted) ? "Khoảng trang này không có trang nào trong tài liệu." : isEmpty(minus(wanted, done)) ? "Các trang này đã được dịch rồi." : "Các trang này đã có trong hàng đợi dịch.";
        dispatch({ type: "set_notice", message: why });
        return false;
      }
      const newSpec = toSpec(fresh, numPages) ?? `1-${numPages}`;
      const blocker = await blockerNow(newSpec);
      if (blocker) {
        dispatch({ type: "set_error", message: blocker });
        return false;
      }
      // lõi đọc chỗ sửa lúc bắt đầu job: đợi các lần ghi đang xếp xong
      await Promise.all([stores?.overrides.flush(), stores?.glossary.flush()]);
      const pending = pendingFor(latest.current.queue, doc.path);
      const outDir = translation?.result.out_dir ?? pending?.outDir ?? defaultOutDir(doc.path);
      if (!translation && !pending) {
        // lần dịch đầu của cuốn sách: dịch thường với đúng dải trang này
        queue({ type: "add", id: newJobId(), pdf: doc.path, outDir, pages: newSpec, options: jobOptionsOf(latest.current.settings, choice), estimate });
        dispatch({ type: "set_notice", message: `Đã thêm vào hàng đợi: dịch trang ${newSpec}.` });
        return true;
      }
      const plan = appendPlan(latest.current.queue, doc.path);
      queue({ type: "append", id: newJobId(), pdf: doc.path, outDir, pages: newSpec, numPages, options: jobOptionsOf(latest.current.settings, choice), estimate });
      dispatch({ type: "set_notice", message: plan === "merge" ? "Đã thêm vào lần dịch đang chờ." : activeJob(latest.current.queue) ? "Đã thêm vào hàng đợi; lần dịch thêm chạy khi lần dịch hiện tại xong." : `Đã thêm vào hàng đợi: dịch thêm trang ${newSpec}.` });
      return true;
    },
    [blockerNow, queue, stores],
  );

  const rebuild = useCallback(
    async (estimate: Estimate | null = null) => {
      const { doc, translation } = latest.current;
      if (!doc || !translation) return;
      const blocker = await blockerNow(null);
      if (blocker) {
        dispatch({ type: "set_error", message: blocker });
        return;
      }
      // Đợi các lần ghi chỗ sửa đang xếp xong, để lõi đọc đúng bản mới nhất.
      await Promise.all([stores?.overrides.flush(), stores?.glossary.flush()]);
      if (pendingNonAppendFor(latest.current.queue, doc.path)) return; // đã có lần dịch hay dựng lại chờ: lần đó áp luôn chỗ sửa
      const behindAppend = pendingFor(latest.current.queue, doc.path) !== null; // job dịch thêm không dựng lại trang cũ: dựng lại xếp sau nó, không gộp
      queue({ type: "rebuild", id: newJobId(), pdf: doc.path, outDir: translation.result.out_dir, options: jobOptionsOf(latest.current.settings), estimate });
      if (behindAppend) dispatch({ type: "set_notice", message: "Đã xếp lần dựng lại sau lần dịch thêm; nó chạy khi lần dịch thêm xong." });
      else if (activeJob(latest.current.queue)) dispatch({ type: "set_notice", message: "Đã xếp lần dựng lại lên đầu hàng đợi; nó chạy ngay khi file đang dịch xong." });
    },
    [blockerNow, queue, stores],
  );

  /** Job đang chờ hay đã kết thúc `id` cùng vị trí của nó, trước khi bỏ khỏi danh sách. */
  const removable = (id: string): RemovedJob | null => {
    const jobs = latest.current.queue.jobs;
    const index = jobs.findIndex((j) => j.id === id);
    return index >= 0 ? { job: jobs[index], index } : null;
  };

  const cancelJob = useCallback(
    async (id: string): Promise<RemovedJob | null> => {
      const removed = removable(id);
      if (!removed) return null;
      cancelled.current.add(id);
      queue({ type: "cancel", id });
      if (removed.job.phase === "waiting") return removed;
      await cancelTranslate(id).catch((error) => console.warn("Không dừng được:", error));
      return null;
    },
    [queue],
  );

  const removeJob = useCallback(
    (id: string): RemovedJob | null => {
      const removed = removable(id);
      if (!removed || queueReducer(latest.current.queue, { type: "remove", id }) === latest.current.queue) return null;
      queue({ type: "remove", id });
      return removed;
    },
    [queue],
  );

  const restoreJob = useCallback(
    ({ job, index }: RemovedJob): boolean => {
      const action: QueueAction = { type: "restore", job, index };
      if (queueReducer(latest.current.queue, action) === latest.current.queue) return false;
      // job được đặt lại là job mới với cùng mã: cho phép chạy lại
      cancelled.current.delete(job.id);
      queue(action);
      return true;
    },
    [queue],
  );

  const retryJob = useCallback(
    (id: string) => {
      const job = latest.current.queue.jobs.find((j) => j.id === id);
      if (job) queue({ type: "retry", id: newJobId(), job });
    },
    [queue],
  );

  const cancel = useCallback(async () => {
    const { doc, queue: q } = latest.current;
    const job = activeJob(q);
    if (job && doc && job.pdf === doc.path) await cancelJob(job.id);
  }, [cancelJob]);

  const closeDoc = useCallback(() => {
    void pageSaver.current?.flush();
    dispatch({ type: "close_doc" });
  }, []);

  const exportNotes = useCallback(
    async (side: "src" | "dst"): Promise<ExportReport | null> => {
      const { doc, translation, settings } = latest.current;
      const notesStore = stores?.notes;
      if (!doc || !translation || !notesStore) throw new Error("Chưa có bản dịch.");
      const pdf = side === "src" ? doc.path : translation.mono;
      if (!pdf) throw new Error("Bản dịch này không có PDF chỉ tiếng Việt (mono) để xuất.");
      const suggested = `${stem(doc.path)}-ghi-chu-${side === "src" ? "ban-goc" : "ban-dich"}.pdf`;
      const outPath = await save({ title: "Lưu PDF có ghi chú", defaultPath: joinPath(dirName(doc.path), suggested), filters: [{ name: "PDF", extensions: ["pdf"] }] });
      if (!outPath) return null;
      await notesStore.flush(); // notes.json trên đĩa phải là bản mới nhất trước khi lõi đọc
      return exportNotesCmd({ pdf, outDir: translation.result.out_dir, side, outPath, corePath: settings.corePath });
    },
    [stores],
  );

  const current = stores && stores.notes.outDir === outDir ? stores : null;
  const base = baseline && baseline.outDir === outDir ? baseline.value : null;
  return useMemo(
    () => ({
      state,
      dispatch,
      pickPdf,
      forgetRecent,
      openPdf,
      openOrAdd,
      translate,
      appendPages,
      translateFiles,
      rebuild,
      cancelJob,
      removeJob,
      restoreJob,
      retryJob,
      reportPage,
      refreshRunStats,
      cancel,
      closeDoc,
      changeSettings,
      pickEnvFile,
      pickCore,
      recheckCore,
      recheckEnv,
      exportNotes,
      notes: current?.notes ?? null,
      chat: current?.chat ?? null,
      overrides: current?.overrides ?? null,
      userGlossary: current?.glossary ?? null,
      baseline: base,
    }),
    [state, pickPdf, forgetRecent, openPdf, openOrAdd, translate, appendPages, translateFiles, rebuild, cancelJob, removeJob, restoreJob, retryJob, reportPage, refreshRunStats, cancel, closeDoc, changeSettings, pickEnvFile, pickCore, recheckCore, recheckEnv, exportNotes, current, base],
  );
}
