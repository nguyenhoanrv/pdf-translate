import { open, save } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { ParagraphMap, parseParagraphMap } from "../pdf/parmap";
import { assistConfigure, onAssistState } from "../translate/assist";
import {
  addRecent,
  cancelTranslate,
  checkEnvFile,
  coreInfo,
  defaultOutDir,
  dirName,
  exitAfterFlush,
  exportNotes as exportNotesCmd,
  listRecents,
  onExitRequested,
  onTranslate,
  probeTranslation,
  removeRecent,
  startTranslate,
  stem,
  type ExportReport,
  type TranslateResult,
} from "../translate/client";
import { loadParagraphMap, loadRebuildBaseline, type RebuildBaseline } from "../translate/sidecar";
import { ChatStore } from "./chat";
import { OverridesStore, UserGlossaryStore } from "./edits";
import { NotesStore } from "./notes";
import { emptySet, isEmpty, minus, parseSpec, toSpec, union, type PageSet } from "../pdf/page-set";
import { activeJob, appendPlan, newJobId, nextJob, pendingFor, pendingNonAppendFor, pendingPagesFor, type QueueAction, type QueueJob } from "./queue";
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

/** Các file cạnh bản dịch đang mở mà người dùng sửa được: ghi chú, chat, bản sửa đoạn, thuật ngữ. */
export interface DocStores {
  notes: NotesStore;
  chat: ChatStore;
  overrides: OverridesStore;
  glossary: UserGlossaryStore;
}

export interface Controller {
  state: AppState;
  dispatch: Dispatch<Action>;
  /** Hộp thoại Mở: một file thì mở, nhiều file thì thêm vào hàng đợi. */
  pickPdf(): Promise<void>;
  forgetRecent(pdf: string): Promise<void>;
  openPdf(path: string): void;
  /** Kéo thả hay chọn nhiều file: nhiều file thì thêm vào hàng đợi; một file thì mở nó, trừ khi đang dịch file khác và file này chưa có bản dịch (thêm vào hàng đợi). */
  openOrQueue(paths: string[]): Promise<void>;
  /** Thêm tài liệu đang mở vào hàng đợi dịch (theo tùy chọn trong Cài đặt). Cuốn sách đã dịch nhiều phần thì chỉ dịch lại các trang đã dịch. */
  translate(): Promise<void>;
  /**
   * Dịch thêm các trang `spec` (chuỗi trang, `numPages` là số trang của tài liệu) của tài liệu đang mở: vào bản dịch đã có (lõi `--append`),
   * hay là lần dịch đầu của cuốn sách khi chưa có bản dịch. Trang đã dịch hoặc đã nằm trong hàng đợi bị bỏ. Trả true nếu có gì được xếp hàng.
   */
  appendPages(spec: string, numPages: number): Promise<boolean>;
  /** Dựng lại bản dịch đang mở từ bộ nhớ dịch cộng chỗ sửa; chen lên đầu hàng đợi. */
  rebuild(): Promise<void>;
  /** Dừng job (đang dịch) hoặc bỏ nó khỏi hàng đợi (đang chờ). */
  cancelJob(id: string): Promise<void>;
  /** Bỏ một mục đã kết thúc hoặc đang chờ khỏi danh sách hàng đợi. */
  removeJob(id: string): void;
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

/** Nạp bản đồ đoạn của một thư mục bản dịch: null khi bản dịch cũ chưa có (hoặc file sai dạng thì báo lỗi). */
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

/** Mục thư viện cho một bản dịch vừa xong hoặc vừa mở. */
const recentOf = (pdf: string, result: TranslateResult, date: string) => ({
  pdf,
  out_dir: result.out_dir,
  date,
  total_pages: result.total_pages ?? null,
  model: result.model ?? null,
  pages: result.pages ?? null,
  status: result.status ?? "ok",
  opened_at: new Date().toISOString(),
});

export function useController(): Controller {
  const [state, dispatch] = useReducer(reducer, initialState);
  const queue = useCallback((action: QueueAction) => dispatch({ type: "queue", action }), []);
  // Giá trị mới nhất cho các tác vụ bất đồng bộ (job bắt đầu sau vài giây vẫn dùng Cài đặt lúc đó).
  const latest = useRef(state);
  latest.current = state;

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
      void Promise.allSettled([...flushing.current.values(), ...open.map((s) => s.flush())]).then(() => exitAfterFlush().catch(() => undefined));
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

  // Mở PDF: nếu cạnh nó đã có bản dịch thì mở luôn hai khung, không gọi LLM.
  const openPdf = useCallback((path: string) => {
    dispatch({ type: "open_doc", path });
    void probeTranslation(path)
      .then((probe) => {
        if (probe) {
          const date = probe.result.finished_at ?? new Date(probe.mtime_s * 1000).toISOString();
          dispatch({ type: "translation_found", path, mono: probe.mono, dual: probe.dual, result: probe.result, date });
        }
      })
      .catch((error) => console.warn("Không dò được bản dịch có sẵn:", error));
  }, []);

  // Ghi vào thư viện mỗi khi một bản dịch được mở, dù vừa dịch xong hay mở lại.
  useEffect(() => {
    const { doc, translation } = state;
    if (!doc || !translation) return;
    void addRecent(recentOf(doc.path, translation.result, translation.date))
      .then(refreshRecents)
      .catch((error) => console.warn("Không ghi được danh sách gần đây:", error));
    // chỉ ghi khi bản dịch đổi, không ghi lại mỗi lần state khác đổi
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.translation]);

  // Job xong trong hàng đợi (kể cả của tài liệu không mở): ghi vào thư viện, mỗi job một lần.
  const recorded = useRef(new Set<string>());
  useEffect(() => {
    for (const job of state.queue.jobs) {
      if (job.phase !== "done" || !job.result || recorded.current.has(job.id)) continue;
      recorded.current.add(job.id);
      void addRecent(recentOf(job.pdf, job.result, job.result.finished_at ?? new Date().toISOString()))
        .then(refreshRecents)
        .catch((error) => console.warn("Không ghi được thư viện:", error));
    }
  }, [state.queue, refreshRecents]);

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
      // job dịch thêm mang dải trang chụp lúc xếp hàng; job dịch thường đọc Cài đặt lúc chạy (cố ý: người dùng có thể đổi trang trong lúc chờ)
      const jobPages = job.kind === "rebuild" ? null : (job.pages ?? latest.current.settings.pages.trim()) || null;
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
          model: modelArg(settings.model),
          pages: jobPages,
          noReview: settings.noReview,
          ignoreCache: settings.ignoreCache,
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

  /** Thêm các file vào hàng đợi; báo file đã có trong hàng đợi. Kiểm Cài đặt trước để báo lỗi ngay. */
  const enqueue = useCallback(
    async (paths: string[], retranslate?: { pages: string; outDir: string }): Promise<number> => {
      const pdfs = [...new Set(paths)];
      if (!pdfs.length) return 0;
      const blocker = await blockerNow(retranslate?.pages ?? latest.current.settings.pages);
      if (blocker) {
        dispatch({ type: "set_error", message: blocker });
        return 0;
      }
      let added = 0;
      const dup: string[] = [];
      for (const pdf of pdfs) {
        if (pendingFor(latest.current.queue, pdf)) dup.push(pdf);
        else {
          queue({ type: "add", id: newJobId(), pdf, outDir: retranslate?.outDir ?? defaultOutDir(pdf), pages: retranslate?.pages ?? null });
          added++;
        }
      }
      const busy = activeJob(latest.current.queue) !== null;
      if (dup.length && !added) dispatch({ type: "set_notice", message: dup.length === 1 ? "File này đã có trong hàng đợi." : `${dup.length} file đã có trong hàng đợi.` });
      else if (added && (pdfs.length > 1 || busy || latest.current.doc?.path !== pdfs[0]))
        dispatch({ type: "set_notice", message: `Đã thêm ${added} file vào hàng đợi${dup.length ? ` (${dup.length} file đã có sẵn)` : ""}. Xem tiến độ trong Thư viện.` });
      return added;
    },
    [blockerNow, queue],
  );

  const openOrQueue = useCallback(
    async (paths: string[]) => {
      const pdfs = paths.filter(isPdf);
      if (!pdfs.length) {
        dispatch({ type: "set_error", message: "Chỉ mở được file PDF. Hãy chọn hoặc thả file có đuôi .pdf." });
        return;
      }
      if (pdfs.length === 1 && !activeJob(latest.current.queue)) openPdf(pdfs[0]);
      else if (pdfs.length === 1 && (await probeTranslation(pdfs[0]).catch(() => null))) openPdf(pdfs[0]); // đã có bản dịch: mở để đọc ngay trong lúc máy dịch file khác
      else await enqueue(pdfs);
    },
    [enqueue, openPdf],
  );

  const pickPdf = useCallback(async () => {
    const picked = await open({ multiple: true, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    const paths = Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
    if (paths.length === 1) openPdf(paths[0]);
    else if (paths.length > 1) await enqueue(paths);
  }, [enqueue, openPdf]);

  const pickEnvFile = useCallback(async () => {
    const path = await open({ multiple: false, title: "Chọn file cấu hình chứa key và model" });
    if (typeof path === "string") changeSettings({ envFile: path });
  }, [changeSettings]);

  const pickCore = useCallback(async () => {
    const path = await open({ multiple: false, title: "Chọn chương trình pdf-translate" });
    if (typeof path === "string") changeSettings({ corePath: path });
  }, [changeSettings]);

  const translate = useCallback(async () => {
    const { doc, translation } = latest.current;
    if (!doc) return;
    // cuốn sách đã dịch nhiều phần: "Dịch lại" chỉ dịch lại các trang đã dịch, không phải ô trang của Cài đặt (dịch cả cuốn là ~8 USD)
    const book = translation && (translation.result.segments?.length ?? 0) > 1 && translation.result.pages ? { pages: translation.result.pages, outDir: translation.result.out_dir } : undefined;
    await enqueue([doc.path], book);
  }, [enqueue]);

  const appendPages = useCallback(
    async (spec: string, numPages: number): Promise<boolean> => {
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
        queue({ type: "add", id: newJobId(), pdf: doc.path, outDir, pages: newSpec });
        dispatch({ type: "set_notice", message: `Đã xếp lần dịch trang ${newSpec}.` });
        return true;
      }
      const plan = appendPlan(latest.current.queue, doc.path);
      queue({ type: "append", id: newJobId(), pdf: doc.path, outDir, pages: newSpec, numPages });
      dispatch({ type: "set_notice", message: plan === "merge" ? "Đã thêm vào lần dịch đang chờ." : activeJob(latest.current.queue) ? "Đã xếp lần dịch thêm vào hàng đợi; nó chạy khi lần dịch hiện tại xong." : `Đã xếp lần dịch thêm trang ${newSpec}.` });
      return true;
    },
    [blockerNow, queue, stores],
  );

  const rebuild = useCallback(async () => {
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
    queue({ type: "rebuild", id: newJobId(), pdf: doc.path, outDir: translation.result.out_dir });
    if (behindAppend) dispatch({ type: "set_notice", message: "Đã xếp lần dựng lại sau lần dịch thêm; nó chạy khi lần dịch thêm xong." });
    else if (activeJob(latest.current.queue)) dispatch({ type: "set_notice", message: "Đã xếp lần dựng lại lên đầu hàng đợi; nó chạy ngay khi file đang dịch xong." });
  }, [blockerNow, queue, stores]);

  const cancelJob = useCallback(
    async (id: string) => {
      const job = latest.current.queue.jobs.find((j) => j.id === id);
      if (!job) return;
      cancelled.current.add(id);
      queue({ type: "cancel", id });
      if (job.phase !== "waiting") await cancelTranslate(id).catch((error) => console.warn("Không dừng được:", error));
    },
    [queue],
  );

  const removeJob = useCallback((id: string) => queue({ type: "remove", id }), [queue]);

  const cancel = useCallback(async () => {
    const { doc, queue: q } = latest.current;
    const job = activeJob(q);
    if (job && doc && job.pdf === doc.path) await cancelJob(job.id);
  }, [cancelJob]);

  const closeDoc = useCallback(() => dispatch({ type: "close_doc" }), []);

  const exportNotes = useCallback(
    async (side: "src" | "dst"): Promise<ExportReport | null> => {
      const { doc, translation, settings } = latest.current;
      const notesStore = stores?.notes;
      if (!doc || !translation || !notesStore) throw new Error("Chưa có bản dịch.");
      const pdf = side === "src" ? doc.path : translation.mono;
      if (!pdf) throw new Error("Bản dịch này không có PDF chỉ tiếng Việt (mono) để xuất.");
      const suggested = `${stem(doc.path)}-ghi-chu-${side === "src" ? "ban-goc" : "ban-dich"}.pdf`;
      const outPath = await save({ title: "Lưu PDF có ghi chú", defaultPath: `${dirName(doc.path)}/${suggested}`, filters: [{ name: "PDF", extensions: ["pdf"] }] });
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
      openOrQueue,
      translate,
      appendPages,
      rebuild,
      cancelJob,
      removeJob,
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
    [state, pickPdf, forgetRecent, openPdf, openOrQueue, translate, appendPages, rebuild, cancelJob, removeJob, cancel, closeDoc, changeSettings, pickEnvFile, pickCore, recheckCore, recheckEnv, exportNotes, current, base],
  );
}
