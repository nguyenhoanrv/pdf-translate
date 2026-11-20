import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useState } from "react";
import "./App.css";
import type { Reader } from "./pdf/reader";
import { useController } from "./state/controller";
import { DispatchContext, StateContext } from "./state/store";
import { Home } from "./ui/Home";
import { LogPanel } from "./ui/LogPanel";
import { CoreMissing, ErrorBanner, InfoBar, NoticeBanner } from "./ui/Notices";
import { Panes } from "./ui/Panes";
import { Sidebar } from "./ui/Sidebar";
import { useShortcuts } from "./ui/shortcuts";
import { ProgressBar } from "./ui/ProgressBar";
import { Toolbar } from "./ui/Toolbar";
import { TranslateOptions } from "./ui/TranslateOptions";

function App() {
  const controller = useController();
  const { state, dispatch, openPdf } = controller;
  const [reader, setReader] = useState<Reader | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const busy = state.job.phase !== "idle";

  // Kéo thả PDF vào cửa sổ.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const payload = event.payload;
        setDragging(payload.type === "enter" || payload.type === "over");
        if (payload.type === "drop" && !busy) {
          const pdf = payload.paths.find((p) => p.toLowerCase().endsWith(".pdf"));
          if (pdf) openPdf(pdf);
          else dispatch({ type: "set_error", message: "Chỉ mở được file PDF. Hãy thả một file có đuôi .pdf." });
        }
      })
      .then((fn) => (disposed ? fn() : (unlisten = fn)));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [busy, openPdf, dispatch]);

  useShortcuts({
    open: () => !busy && void controller.pickPdf(),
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

  return (
    <StateContext.Provider value={state}>
      <DispatchContext.Provider value={dispatch}>
        <div className="shell">
          <Toolbar reader={reader} onOpen={() => void controller.pickPdf()} onTranslate={() => setOptionsOpen(true)} onCancel={() => void controller.cancel()} />
          <CoreMissing onRecheck={() => void controller.recheckCore()} />
          <ErrorBanner />
          <NoticeBanner />
          <InfoBar />
          <ProgressBar />
          <LogPanel />
          <div className="body">
            <Sidebar reader={reader} />
            <div className="stage">
              <Panes onReader={setReader} />
            {!state.doc && <Home onPick={() => void controller.pickPdf()} onOpen={openPdf} onForget={(pdf) => void controller.forgetRecent(pdf)} />}
            {dragging && <div className="drop-overlay">Thả PDF để mở</div>}
            </div>
          </div>
        </div>
        <TranslateOptions
          open={optionsOpen}
          settings={state.settings}
          core={state.core.info}
          hasTranslation={state.translation !== null}
          onChange={controller.changeSettings}
          onPickEnv={() => void controller.pickEnvFile()}
          onPickCore={() => void controller.pickCore()}
          onStart={start}
          onClose={() => setOptionsOpen(false)}
        />
      </DispatchContext.Provider>
    </StateContext.Provider>
  );
}

export default App;
