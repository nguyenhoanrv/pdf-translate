import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useState } from "react";
import { readStoredTheme, ThemeProvider } from "./components/theme-provider";
import { chapterOf } from "./pdf/chapters";
import { has } from "./pdf/page-set";
import type { Reader } from "./pdf/reader";
import { useController } from "./state/controller";
import { sameSourceCount } from "./state/edits";
import { activeJob } from "./state/queue";
import { DispatchContext, docJob, docWaiting, editsLocked, StateContext } from "./state/store";
import { openExported } from "./translate/client";
import { ChangesBar, RejectedBanner } from "./ui/ChangesBar";
import { EditParagraph } from "./ui/EditParagraph";
import { Library } from "./ui/Library";
import { LogPanel } from "./ui/LogPanel";
import { ExplainCard } from "./ui/ExplainCard";
import { BookRevWarning, CoreMissing, ErrorBanner, InfoBar, NoticeBanner, ParmapHint } from "./ui/Notices";
import { Panes } from "./ui/Panes";
import { ClickToolbar } from "./ui/ClickToolbar";
import { NoteComposer } from "./ui/NoteComposer";
import { SelectionToolbar } from "./ui/SelectionToolbar";
import { Sidebar } from "./ui/Sidebar";
import { useShortcuts } from "./ui/shortcuts";
import { ProgressBar } from "./ui/ProgressBar";
import { SettingsDialog } from "./ui/SettingsDialog";
import { Toolbar } from "./ui/Toolbar";
import { TranslateOptions } from "./ui/TranslateOptions";
import { useBookPlan } from "./ui/use-book-plan";
import { useReading } from "./ui/use-reading";

const LOCKED = "Lõi đang dịch hoặc dựng lại tài liệu này; chờ xong rồi sửa.";

function App() {
  const controller = useController();
  const { state, dispatch, openPdf } = controller;
  const [reader, setReader] = useState<Reader | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  /** Trang mở sẵn trong hộp Dịch (từ băng "chưa dịch"); null khi mở từ nút Dịch. */
  const [preselectPage, setPreselectPage] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  // Trước khi settings.json nạp xong giữ chủ đề của lần chạy trước (main.tsx đã áp nó), để khỏi nháy sang `system`.
  const [storedTheme] = useState(readStoredTheme);
  const theme = state.settingsLoaded ? state.settings.theme : storedTheme;
  const reading = useReading(reader, controller);
  const book = useBookPlan(reader, state.translation, state.queue, state.doc?.path ?? null);
  const locked = editsLocked(state);
  const { openOrQueue } = controller;

  // Kéo thả PDF vào cửa sổ: một file khi không có gì đang dịch thì mở; nhiều file, hoặc trong lúc đang dịch, thì thêm vào
  // hàng đợi.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const payload = event.payload;
        setDragging(payload.type === "enter" || payload.type === "over");
        if (payload.type === "drop") void openOrQueue(payload.paths);
      })
      .then((fn) => (disposed ? fn() : (unlisten = fn)));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [openOrQueue]);

  useShortcuts({
    open: () => void controller.pickPdf(),
    settings: () => {
      setOptionsOpen(false);
      setSettingsOpen(true);
    },
    find: () => state.doc && dispatch({ type: "focus_search" }),
    findNext: () => reader?.search.next(),
    findPrev: () => reader?.search.prev(),
    zoomIn: () => reader?.zoomBy(1),
    zoomOut: () => reader?.zoomBy(-1),
    zoomFit: () => reader?.setZoom("page-width"),
  });

  const start = () => {
    setOptionsOpen(false);
    void controller.translate();
  };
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
  const appendChosen = (spec: string) => {
    setOptionsOpen(false);
    if (book.numPages) void controller.appendPages(spec, book.numPages);
    else void controller.translate();
  };

  const editTarget = reading.editTarget;
  const editing = reading.editParagraph;
  const waiting = docWaiting(state);
  const othersRunning = !!activeJob(state.queue) && !docJob(state);

  return (
    <ThemeProvider theme={theme}>
    <StateContext.Provider value={state}>
      <DispatchContext.Provider value={dispatch}>
        <div className="flex h-screen flex-col">
          <Toolbar
            reader={reader}
            onOpen={() => void controller.pickPdf()}
            onTranslate={() => openOptions()}
            onCancel={() => void controller.cancel()}
            onSettings={() => setSettingsOpen(true)}
            onLibrary={controller.closeDoc}
            onUnqueue={(id) => void controller.cancelJob(id)}
          />
          <CoreMissing onRecheck={() => void controller.recheckCore()} />
          <ErrorBanner />
          <NoticeBanner />
          {state.translation && (
            // bản đồ mới đang nạp sau khi dựng lại: ẩn để khỏi nháy số đếm theo bản đồ cũ
            <ChangesBar pending={reading.pending} running={locked || state.parmap.status === "loading"} queued={waiting?.kind === "rebuild"} onRebuild={() => void controller.rebuild()} />
          )}
          {state.translation && !locked && (
            <RejectedBanner rejected={reading.rejected} map={reading.map} onShow={(id) => reader?.overlay.revealParagraph(id)} onEdit={reading.openEditor} />
          )}
          <InfoBar />
          <ParmapHint />
          <BookRevWarning />
          <ProgressBar />
          <LogPanel />
          <div className="flex min-h-0 flex-1">
            <Sidebar
              reader={reader}
              notes={controller.notes}
              chat={controller.chat}
              glossary={controller.userGlossary}
              onExport={controller.exportNotes}
              onOpenExported={openExported}
            />
            <div className="relative min-w-0 flex-1">
              <Panes onReader={setReader} />
              {!state.doc && (
                <Library
                  onPick={() => void controller.pickPdf()}
                  onOpen={openPdf}
                  onForget={(pdf) => void controller.forgetRecent(pdf)}
                  onCancelJob={(id) => void controller.cancelJob(id)}
                  onRemoveJob={controller.removeJob}
                />
              )}
              {dragging && <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center border-2 border-dashed border-primary bg-background/80 text-lg font-medium">{activeJob(state.queue) ? "Thả PDF: đã có bản dịch thì mở, chưa thì vào hàng đợi" : "Thả PDF để mở (nhiều file: thêm vào hàng đợi)"}</div>}
            </div>
          </div>
        </div>
        {reading.selection && reading.outDir && (
          <SelectionToolbar
            selection={reading.selection}
            highlightBlocked={reading.highlightBlocked}
            onHighlight={reading.toolbar.highlight}
            onNote={reading.toolbar.note}
            onAsk={reading.toolbar.ask}
            onExplain={reading.toolbar.explain}
            edit={
              reading.selectionEditable
                ? { blocked: locked ? LOCKED : reading.overrides.status === "broken" ? (reading.overrides.error ?? "Không đọc được overrides.json.") : null, onEdit: reading.toolbar.edit }
                : undefined
            }
          />
        )}
        {!reading.selection && (editTarget || reading.clickedHighlight) && (
          <ClickToolbar
            x={(editTarget ?? reading.clickedHighlight!).x}
            y={(editTarget ?? reading.clickedHighlight!).y}
            edit={editTarget ? { blocked: locked ? LOCKED : null, onEdit: () => reading.openEditor(editTarget.id) } : null}
            highlight={reading.clickedHighlight?.highlight ?? null}
            onRemove={reading.removeHighlight}
            onNote={reading.noteHighlight}
            onList={() => dispatch({ type: "set_sidebar", open: true, tab: "notes" })}
          />
        )}
        {reading.composing && (
          <NoteComposer
            key={reading.composing.target.kind === "highlight" ? reading.composing.target.id : "new"}
            anchor={reading.composing.anchor}
            quote={reading.composing.quote}
            initial={reading.composing.initial}
            onSave={reading.saveComposed}
            onClose={reading.closeComposer}
          />
        )}
        {editing && controller.overrides && (
          <EditParagraph
            key={editing.id}
            paragraph={editing}
            current={reading.overrides.items.find((o) => o.id === editing.id) ?? null}
            rejected={reading.rejected.get(editing.id) ?? null}
            sameSource={sameSourceCount(state.parmap.map, editing)}
            locked={locked ? LOCKED : reading.overrides.status === "broken" ? (reading.overrides.error ?? "Không đọc được overrides.json.") : null}
            onSave={(text) => (controller.overrides ? controller.overrides.save(editing, text) : "Chưa có bản dịch.")}
            onRestore={() => controller.overrides?.restore(editing.id)}
            onClose={reading.closeEditor}
            onRebuild={() => void controller.rebuild()}
          />
        )}
        {reading.explain && reading.outDir && (
          <ExplainCard
            key={reading.explain.key}
            selection={reading.explain.selection}
            outDir={reading.outDir}
            model={state.settings.model}
            assistDown={reading.assistDown}
            onClose={reading.closeExplain}
            onSaveNote={(text) => reading.saveHighlight(reading.explain!.selection, text)}
            onFollowUp={(text) => reading.followUp(reading.explain!.selection, text)}
          />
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
          onOpenSettings={() => {
            setOptionsOpen(false);
            setSettingsOpen(true);
          }}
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
      </DispatchContext.Provider>
    </StateContext.Provider>
    </ThemeProvider>
  );
}

export default App;
