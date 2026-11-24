import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { chapterOf } from "../pdf/chapters";
import { count, has } from "../pdf/page-set";
import type { Reader } from "../pdf/reader";
import { LibraryScreen } from "../library/library-screen";
import { useJobToasts } from "../library/use-job-toasts";
import { ReaderScreen } from "../reader/reader-screen";
import { StatsScreen } from "../stats/stats-screen";
import type { Controller } from "../state/controller";
import { activeJob } from "../state/queue";
import { DispatchContext, docJob, docWaiting, StateContext } from "../state/store";
import { toasts } from "../state/toasts";
import { SettingsDialog } from "../ui/SettingsDialog";
import { TranslateOptions } from "../ui/TranslateOptions";
import { useBookPlan } from "../ui/use-book-plan";
import { useReading } from "../ui/use-reading";
import { LogDialog, type LogSnapshot } from "./log-dialog";
import { useShortcuts } from "./shortcuts";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { linkOffReason, StatusButton, statusOf } from "./status-button";
import { LibraryTitleBar, ReaderTitleBar, type NarrowPane, type TranslateLabel } from "./title-bar";
import { useNoticeToasts } from "./use-notice-toasts";

/** Màn đang hiện; App chọn theo trạng thái. */
export type Screen = "library" | "reader" | "stats";

/**
 * Điểm ngắt của app (mục 8 trong design/redesign-report.md), viết bằng tiền tố Tailwind `max-[…px]:` (bề rộng nhỏ hơn giá trị):
 * 1180 dòng phụ của tên bài ẩn; 1024 cụm zoom và chữ của Song song/Song ngữ ẩn; 900 tên bài ẩn, thanh bên phủ lên trang;
 * 760 một khung, nút Dịch và nút trạng thái chỉ còn icon; 560 Tập trung ẩn, Mở PDF chỉ còn icon.
 * Ở đây chỉ cần trong JS điểm 760 (một khung).
 */
const NARROW_QUERY = "(max-width: 759.98px)";
/** Gợi ý vuốt ở chế độ một khung chỉ hiện lần đầu (lưu qua các lần mở app). */
const SWIPE_HINT_KEY = "pdf-translate.swipe-hint-shown";

function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (fn: () => void) => {
      if (typeof window.matchMedia !== "function") return () => undefined;
      const mq = window.matchMedia(query);
      mq.addEventListener("change", fn);
      return () => mq.removeEventListener("change", fn);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => typeof window.matchMedia === "function" && window.matchMedia(query).matches);
}

function swipeHintShown(): boolean {
  try {
    if (window.localStorage.getItem(SWIPE_HINT_KEY)) return true;
    window.localStorage.setItem(SWIPE_HINT_KEY, "1");
  } catch {
    // localStorage không dùng được: vẫn hiện gợi ý (mỗi lần mở app một lần)
  }
  return false;
}

/** Kéo thả PDF vào cửa sổ: `onDrop` nhận danh sách đường dẫn; trả trạng thái đang kéo để hiện lớp phủ. */
function useFileDrop(onDrop: (paths: string[]) => void): boolean {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        const payload = event.payload;
        setDragging(payload.type === "enter" || payload.type === "over");
        if (payload.type === "drop") onDrop(payload.paths);
      })
      .then((fn) => (disposed ? fn() : (unlisten = fn)))
      .catch((error) => console.warn("Không nghe được kéo thả file:", error));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [onDrop]);
  return dragging;
}

/** Khung ứng dụng: thanh tiêu đề, màn đang chọn, hộp thoại, toast thông báo, phím tắt, chế độ Tập trung, kéo thả. */
export function AppShell({ controller, screen, onStats }: { controller: Controller; screen: Screen; onStats?(open: boolean): void }) {
  const { state, dispatch } = controller;
  const [reader, setReader] = useState<Reader | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  /** Trang mở sẵn trong hộp Dịch (từ băng "chưa dịch"); null khi mở từ nút Dịch. */
  const [preselectPage, setPreselectPage] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [log, setLog] = useState<{ open: boolean; snapshot: LogSnapshot | null }>({ open: false, snapshot: null });
  const [focusMode, setFocusMode] = useState(false);
  const narrow = useMediaQuery(NARROW_QUERY);
  const [pane, setPane] = useState<NarrowPane>("dst");
  const reading = useReading(reader, controller);
  const book = useBookPlan(reader, state.translation, state.queue, state.doc?.path ?? null);
  const inReader = screen === "reader";
  const focus = focusMode && inReader;

  const openSettings = useCallback(() => {
    setOptionsOpen(false);
    setSettingsOpen(true);
  }, []);
  const showLog = useCallback((snapshot: LogSnapshot | null) => setLog({ open: true, snapshot }), []);
  useJobToasts(controller);
  useNoticeToasts(state, dispatch, { onShowLog: showLog, onOpenSettings: openSettings, onTranslate: () => openOptions() });

  // Thả hay chọn một file thì mở nó; nhiều file thì chỉ thêm vào Thư viện (mọi lần dịch đi qua hộp thoại Dịch).
  const { openOrAdd } = controller;
  const dragging = useFileDrop(useCallback((paths: string[]) => void openOrAdd(paths), [openOrAdd]));

  const openOptions = (page: number | null = null) => {
    setPreselectPage(page);
    setOptionsOpen(true);
  };
  // Băng "chưa dịch" ở khung bản dịch: chỉ khi bản dịch không phủ cả cuốn; tập trang thuộc về bản dịch đang mở nên đặt lại khi nó đổi
  const partial = state.translation !== null && state.translation.result.pages != null && book.numPages > 0;
  const { translated: translatedPages, queued: queuedPages, chapters: bookChapters } = book;
  useEffect(() => {
    reader?.overlay.setTranslatedPages(
      partial ? translatedPages : null,
      partial ? { titleOf: (page) => chapterOf(bookChapters, page)?.title ?? null, queued: (page) => has(queuedPages, page), onTranslate: (page) => openOptions(page) } : null,
    );
    // openOptions chỉ đặt state nên không cần nằm trong danh sách phụ thuộc
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader, partial, translatedPages, queuedPages, bookChapters]);

  const translateLabel: TranslateLabel = !state.translation ? "Dịch" : partial && count(translatedPages) < book.numPages ? "Dịch thêm" : "Dịch lại";

  // Một khung: mở bài có bản dịch thì xem bản dịch; chưa có thì bản gốc. Gợi ý vuốt chỉ hiện lần đầu.
  const translatedDoc = state.translation?.mono ? state.translation.result.out_dir : null;
  useEffect(() => setPane(translatedDoc ? "dst" : "src"), [translatedDoc]);
  useEffect(() => {
    if (narrow && inReader && translatedDoc && state.view === "split" && !swipeHintShown()) toasts.show("Vuốt ngang trên trang để chuyển giữa bản gốc và bản dịch.");
  }, [narrow, inReader, translatedDoc, state.view]);

  const floatingOpen = !!(reading.selection || reading.clickedHighlight || reading.editTarget || reading.composing || reading.explain);
  const toggleSidebar = () => {
    if (!state.doc) return;
    setFocusMode(false);
    dispatch({ type: "set_sidebar", open: !(state.sidebar.open && !focus) });
  };
  const turn = (delta: number) => {
    if (!inReader || !reader) return;
    reader.goToPage(reader.getSnapshot().page + delta);
  };

  useShortcuts({
    open: () => void controller.pickPdf(),
    settings: openSettings,
    find: () => {
      if (!state.doc) return;
      setFocusMode(false);
      dispatch({ type: "focus_search" });
    },
    findNext: () => reader?.search.next(),
    findPrev: () => reader?.search.prev(),
    zoomIn: () => reader?.zoomBy(1),
    zoomOut: () => reader?.zoomBy(-1),
    zoomFit: () => reader?.setZoom("page-width"),
    sidebar: toggleSidebar,
    help: () => setHelpOpen(true),
    nextPage: () => turn(1),
    prevPage: () => turn(-1),
    focus: () => inReader && setFocusMode((on) => !on),
    // Esc đóng thanh nổi trước (use-reading), lần sau mới thoát Tập trung
    escape: () => focus && !floatingOpen && setFocusMode(false),
  });

  const status = statusOf({
    job: docJob(state),
    waiting: docWaiting(state),
    rejected: reading.rejected,
    map: reading.map,
    pending: reading.pending.total,
    mapLoading: state.parmap.status === "loading",
    linkOff: linkOffReason(state),
  });
  const showRejected = (id: string) => {
    if (narrow) setPane("dst");
    reader?.overlay.revealParagraph(id);
  };

  const start = () => {
    setOptionsOpen(false);
    void controller.translate();
  };
  const appendChosen = (spec: string) => {
    setOptionsOpen(false);
    if (book.numPages) void controller.appendPages(spec, book.numPages);
    else void controller.translate();
  };
  const othersRunning = !!activeJob(state.queue) && !docJob(state);

  return (
    <StateContext.Provider value={state}>
      <DispatchContext.Provider value={dispatch}>
        <div className="flex h-screen flex-col">
          {inReader && !focus && (
            <ReaderTitleBar
              onLibrary={controller.closeDoc}
              onToggleSidebar={toggleSidebar}
              onToggleFocus={() => setFocusMode(true)}
              onTranslate={() => openOptions()}
              onSettings={openSettings}
              onView={(view) => dispatch({ type: "set_view", view, page: reader?.getSnapshot().page || null })}
              narrow={narrow}
              pane={pane}
              onPane={setPane}
              translateLabel={translateLabel}
              status={
                <StatusButton
                  view={status}
                  onStop={() => void controller.cancel()}
                  onUnqueue={(id) => void controller.cancelJob(id)}
                  onShowRejected={showRejected}
                  onRebuild={() => void controller.rebuild()}
                  onShowLog={() => showLog(null)}
                />
              }
            />
          )}
          {screen === "library" && <LibraryTitleBar onOpen={() => void controller.pickPdf()} onStats={onStats && (() => onStats(true))} onSettings={openSettings} />}
          {screen === "stats" && <LibraryTitleBar onSettings={openSettings} />}
          {screen === "stats" ? (
            <StatsScreen stats={state.runStats} recents={state.recents} onLibrary={() => onStats?.(false)} onOpen={() => void controller.pickPdf()} />
          ) : inReader ? (
            <ReaderScreen
              controller={controller}
              reader={reader}
              onReader={setReader}
              reading={reading}
              focus={focus}
              onExitFocus={() => setFocusMode(false)}
              narrow={narrow}
              pane={pane}
              onPane={setPane}
              onTranslate={() => openOptions()}
              onOpenSettings={openSettings}
              onShowLog={showLog}
            />
          ) : (
            <div className="relative min-h-0 flex-1">
              <LibraryScreen
                controller={controller}
                onTranslate={(pdf) => {
                  controller.openPdf(pdf);
                  openOptions();
                }}
                onSettings={openSettings}
                onShowLog={showLog}
                onStats={onStats && (() => onStats(true))}
              />
            </div>
          )}
        </div>
        {dragging && (
          <div className="pt-ui pointer-events-none fixed inset-0 z-50 flex items-center justify-center border-2 border-dashed border-primary bg-background/80 text-lg font-medium">
            Thả PDF để thêm vào Thư viện
          </div>
        )}
        <TranslateOptions
          open={optionsOpen}
          settings={state.settings}
          envCheck={state.envCheck}
          hasTranslation={state.translation !== null}
          queueBusy={othersRunning}
          book={book}
          preselectPage={preselectPage}
          onChange={controller.changeSettings}
          onOpenSettings={openSettings}
          onStart={start}
          onAppend={appendChosen}
          onClose={() => setOptionsOpen(false)}
        />
        <SettingsDialog
          open={settingsOpen}
          settings={state.settings}
          envCheck={state.envCheck}
          core={state.core}
          onChange={controller.changeSettings}
          onPickEnv={() => void controller.pickEnvFile()}
          onPickCore={() => void controller.pickCore()}
          onRecheckEnv={() => void controller.recheckEnv()}
          onClose={() => setSettingsOpen(false)}
        />
        <ShortcutsDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
        <LogDialog open={log.open} snapshot={log.snapshot} onClose={() => setLog((l) => ({ ...l, open: false }))} />
      </DispatchContext.Provider>
    </StateContext.Provider>
  );
}
