import { open } from "@tauri-apps/plugin-dialog";
import { exists } from "@tauri-apps/plugin-fs";
import { useCallback, useEffect, useMemo, useReducer } from "react";
import { addRecent, cancelTranslate, coreInfo, listRecents, onTranslate, probeTranslation, removeRecent, startTranslate } from "../translate/client";
import { loadSettings, saveSettings } from "./settings";
import { initialState, reducer, type AppState, type Settings, type Action } from "./store";
import type { Dispatch } from "react";

/** Cú pháp `--pages` của pdf2zh_next: 1,2,5-8. */
export function isValidPages(text: string): boolean {
  return /^\d+(-\d+)?(,\d+(-\d+)?)*$/.test(text.replace(/\s+/g, ""));
}

export interface Controller {
  state: AppState;
  dispatch: Dispatch<Action>;
  pickPdf(): Promise<void>;
  forgetRecent(pdf: string): Promise<void>;
  openPdf(path: string): void;
  translate(): Promise<void>;
  cancel(): Promise<void>;
  changeSettings(patch: Partial<Settings>): void;
  pickEnvFile(): Promise<void>;
  pickCore(): Promise<void>;
  recheckCore(): Promise<void>;
}

export function useController(): Controller {
  const [state, dispatch] = useReducer(reducer, initialState);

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

  // Sự kiện từ tiến trình lõi.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void onTranslate({
      onEvent: (event) => dispatch({ type: "event", event }),
      onStderr: (line) => dispatch({ type: "stderr", line }),
      onExit: (info) => dispatch({ type: "exit", code: info.code, cancelled: info.cancelled }),
    }).then((fn) => (disposed ? fn() : (unlisten = fn)));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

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

  // Ghi vào danh sách gần đây mỗi khi một bản dịch được mở, dù vừa dịch xong hay mở lại.
  useEffect(() => {
    const { doc, translation } = state;
    if (!doc || !translation) return;
    const { result } = translation;
    void addRecent({
      pdf: doc.path,
      out_dir: result.out_dir,
      date: translation.date,
      total_pages: result.total_pages ?? null,
      model: result.model ?? null,
      pages: result.pages ?? null,
      status: result.status ?? "ok",
      opened_at: new Date().toISOString(),
    })
      .then(refreshRecents)
      .catch((error) => console.warn("Không ghi được danh sách gần đây:", error));
    // chỉ ghi khi bản dịch đổi, không ghi lại mỗi lần state khác đổi
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.translation]);

  const forgetRecent = useCallback(
    async (pdf: string) => {
      await removeRecent(pdf);
      await refreshRecents();
    },
    [refreshRecents],
  );

  const pickPdf = useCallback(async () => {
    const path = await open({ multiple: false, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (typeof path === "string") openPdf(path);
  }, [openPdf]);

  const pickEnvFile = useCallback(async () => {
    const path = await open({ multiple: false, title: "Chọn file cấu hình chứa key và model" });
    if (typeof path === "string") changeSettings({ envFile: path });
  }, [changeSettings]);

  const pickCore = useCallback(async () => {
    const path = await open({ multiple: false, title: "Chọn chương trình pdf-translate" });
    if (typeof path === "string") changeSettings({ corePath: path });
  }, [changeSettings]);

  const translate = useCallback(async () => {
    if (!state.doc) return;
    const { settings } = state;
    if (settings.envFile && !(await exists(settings.envFile))) {
      dispatch({ type: "set_error", message: `File cấu hình ${settings.envFile} không còn tồn tại. Hãy chọn lại file chứa key và model trong bảng tùy chọn dịch.` });
      return;
    }
    if (settings.pages.trim() && !isValidPages(settings.pages)) {
      dispatch({ type: "set_error", message: `Khoảng trang "${settings.pages.trim()}" chưa đúng. Hãy nhập số trang, khoảng trang hoặc nhiều mục cách nhau bằng dấu phẩy, ví dụ 1-3,7. Để trống nếu muốn dịch cả tài liệu.` });
      return;
    }
    dispatch({ type: "job_starting" });
    try {
      await startTranslate(state.doc.path, {
        envFile: settings.envFile,
        pages: settings.pages.trim() || null,
        noReview: settings.noReview,
        ignoreCache: settings.ignoreCache,
        corePath: settings.corePath,
      });
      dispatch({ type: "job_started" });
    } catch (error) {
      // Dừng trước khi lõi kịp chạy: Rust trả "Đã hủy"; đó là việc người dùng chủ ý, không phải lỗi.
      if (String(error).includes("Đã hủy")) dispatch({ type: "exit", code: null, cancelled: true });
      else dispatch({ type: "job_start_failed", message: String(error) });
    }
  }, [state]);

  const cancel = useCallback(async () => {
    dispatch({ type: "cancel_requested" });
    await cancelTranslate();
  }, []);

  return useMemo(
    () => ({ state, dispatch, pickPdf, forgetRecent, openPdf, translate, cancel, changeSettings, pickEnvFile, pickCore, recheckCore }),
    [state, pickPdf, forgetRecent, openPdf, translate, cancel, changeSettings, pickEnvFile, pickCore, recheckCore],
  );
}
