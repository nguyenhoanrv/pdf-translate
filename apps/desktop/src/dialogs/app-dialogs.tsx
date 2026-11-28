// Hộp thoại Dịch (một bài và gộp nhiều bài) và Cài đặt của app, cùng đường đi giữa chúng: "Đổi model…" mở Cài đặt rồi quay lại hộp Dịch
// với đúng lựa chọn đang dở. Đây là nơi duy nhất (ngoài "Thử lại" của hàng đợi) gọi các lệnh xếp lần dịch của controller.
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { docView } from "../library/library-model";
import type { Controller } from "../state/controller";
import { activeJob } from "../state/queue";
import { docJob } from "../state/store";
import { baseName } from "../translate/client";
import { BatchTranslateDialog } from "./batch-translate-dialog";
import { countPdfChars, type CountPdf } from "./pdf-chars";
import { SettingsDialog, type SettingsServices } from "./settings-dialog";
import { TranslateDialog, type TranslateRequest } from "./translate-dialog";
import type { BookView } from "./use-book-plan";

/** Xếp lần dịch người dùng vừa chọn trong hộp thoại Dịch. */
export function startTranslation(controller: Pick<Controller, "translate" | "appendPages">, request: TranslateRequest): Promise<boolean> {
  const { pages, append, numPages, estimate, choice } = request;
  return append && pages ? controller.appendPages(pages, numPages, estimate, choice) : controller.translate(estimate, { ...choice, pages });
}

type Target = { key: number; kind: "doc"; page: number | null } | { key: number; kind: "batch"; pdfs: string[] };

export interface AppDialogs {
  /** Hộp Dịch của tài liệu đang mở; `page` là trang mở sẵn (băng "chưa dịch"). */
  openTranslate(page?: number | null): void;
  /** Hộp Dịch gộp cho các bài chọn trong Thư viện. */
  openBatch(pdfs: string[]): void;
  openSettings(): void;
  element: ReactNode;
}

interface Options {
  onOnboarding?(): void;
  countPdf?: CountPdf;
  settingsServices?: SettingsServices;
}

export function useAppDialogs(controller: Controller, book: BookView, { onOnboarding, countPdf = countPdfChars, settingsServices }: Options = {}): AppDialogs {
  const { state, dispatch } = controller;
  const [target, setTarget] = useState<Target | null>(null);
  const [translateOpen, setTranslateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** Cài đặt mở từ "Đổi model…": đóng Cài đặt thì mở lại hộp Dịch. */
  const [backToTranslate, setBackToTranslate] = useState(false);

  const openTranslate = useCallback((page: number | null = null) => {
    setTarget({ key: Date.now(), kind: "doc", page });
    setTranslateOpen(true);
  }, []);
  const openBatch = useCallback((pdfs: string[]) => {
    if (!pdfs.length) return;
    setTarget({ key: Date.now(), kind: "batch", pdfs });
    setTranslateOpen(true);
  }, []);
  const openSettings = useCallback(() => {
    setBackToTranslate(translateOpen);
    setTranslateOpen(false);
    setSettingsOpen(true);
  }, [translateOpen]);
  const closeSettings = () => {
    setSettingsOpen(false);
    if (backToTranslate) setTranslateOpen(true);
    setBackToTranslate(false);
  };
  const closeTranslate = () => setTranslateOpen(false);

  const history = state.runStats?.runs ?? [];
  const batchDocs = useMemo(
    () => (target?.kind === "batch" ? target.pdfs.flatMap((pdf) => state.recents.filter((r) => r.pdf === pdf).map((r) => docView(r, state.queue))) : []),
    [target, state.recents, state.queue],
  );

  const element = (
    <>
      {target?.kind === "doc" && state.doc && (
        <TranslateDialog
          key={target.key}
          open={translateOpen}
          fileName={baseName(state.doc.path)}
          settings={state.settings}
          envCheck={state.envCheck}
          core={state.core}
          history={history}
          translation={state.translation}
          book={book}
          preselectPage={target.page}
          queueBusy={!!activeJob(state.queue) && !docJob(state)}
          onOpenSettings={openSettings}
          onStart={(request) => {
            closeTranslate();
            void startTranslation(controller, request);
          }}
          onClose={closeTranslate}
        />
      )}
      {target?.kind === "batch" && (
        <BatchTranslateDialog
          key={target.key}
          open={translateOpen}
          docs={batchDocs}
          settings={state.settings}
          envCheck={state.envCheck}
          core={state.core}
          history={history}
          queueBusy={!!activeJob(state.queue)}
          countPdf={countPdf}
          onOpenSettings={openSettings}
          onStart={(items, choice) => {
            closeTranslate();
            void controller.translateFiles(items, choice);
          }}
          onClose={closeTranslate}
        />
      )}
      <SettingsDialog
        open={settingsOpen}
        settings={state.settings}
        envCheck={state.envCheck}
        core={state.core}
        services={settingsServices}
        onSave={(draft) => {
          const { settings } = state;
          controller.changeSettings(draft);
          // giá trị không đổi thì controller không tự kiểm lại: kiểm lại để Cài đặt và app cùng thấy trạng thái mới (vừa cài lõi, vừa sửa file)
          if (draft.corePath === settings.corePath) void controller.recheckCore();
          if (draft.envFile === settings.envFile && draft.model === settings.model) void controller.recheckEnv();
        }}
        onPreviewTheme={(theme) => dispatch({ type: "settings_changed", settings: { theme } })}
        onOnboarding={onOnboarding}
        onClose={closeSettings}
      />
    </>
  );

  return { openTranslate, openBatch, openSettings, element };
}
