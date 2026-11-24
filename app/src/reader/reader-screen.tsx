import { Kbd } from "@/components/ui/kbd";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import type { Reader } from "../pdf/reader";
import type { Controller } from "../state/controller";
import { sameSourceCount } from "../state/edits";
import { editsLocked } from "../state/store";
import { PageBar } from "../shell/page-bar";
import type { NarrowPane } from "../shell/title-bar";
import { openExported } from "../translate/client";
import { ClickToolbar } from "../ui/ClickToolbar";
import { EditParagraph } from "../ui/EditParagraph";
import { ExplainCard } from "../ui/ExplainCard";
import { NoteComposer } from "../ui/NoteComposer";
import { SelectionToolbar } from "../ui/SelectionToolbar";
import { Sidebar } from "../ui/Sidebar";
import type { useReading } from "../ui/use-reading";
import { Panes } from "./panes";

const LOCKED = "Lõi đang dịch hoặc dựng lại tài liệu này; chờ xong rồi sửa.";

interface Props {
  controller: Controller;
  reader: Reader | null;
  onReader(reader: Reader | null): void;
  reading: ReturnType<typeof useReading>;
  /** Chế độ Tập trung: ẩn thanh bên, hiện nút thoát. */
  focus: boolean;
  onExitFocus(): void;
  narrow: boolean;
  pane: NarrowPane;
  onPane(pane: NarrowPane): void;
}

/** Màn Trình đọc dưới thanh tiêu đề: thanh bên, hai khung, thanh trang nổi, và các thanh nổi khi bôi chọn hay bấm đoạn. */
export function ReaderScreen({ controller, reader, onReader, reading, focus, onExitFocus, narrow, pane, onPane }: Props) {
  const { state, dispatch } = controller;
  const [area, setArea] = useState<HTMLDivElement | null>(null);
  const locked = editsLocked(state);
  const editTarget = reading.editTarget;
  const editing = reading.editParagraph;
  const overridesBroken = reading.overrides.status === "broken" ? (reading.overrides.error ?? "Không đọc được overrides.json.") : null;
  const canSync = state.view === "split" && !!state.translation?.mono && !narrow;

  return (
    <>
      <div className="relative flex min-h-0 flex-1">
        {!focus && (
          // ≤900px: thanh bên phủ lên trang thay vì đẩy vùng đọc
          <div className="flex bg-background max-[900px]:absolute max-[900px]:inset-y-0 max-[900px]:left-0 max-[900px]:z-30 max-[900px]:shadow-xl">
            <Sidebar reader={reader} notes={controller.notes} chat={controller.chat} glossary={controller.userGlossary} onExport={controller.exportNotes} onOpenExported={openExported} />
          </div>
        )}
        <div ref={setArea} className="relative min-w-0 flex-1 bg-desk">
          <Panes onReader={onReader} narrow={narrow} pane={pane} onPane={onPane} />
          <PageBar reader={reader} area={area} canSync={canSync} />
          {focus && (
            <Button variant="secondary" className="pt-ui absolute top-3 left-1/2 z-30 -translate-x-1/2 shadow-lg" onClick={onExitFocus}>
              Thoát chế độ tập trung · <Kbd>Esc</Kbd>
            </Button>
          )}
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
          edit={reading.selectionEditable ? { blocked: locked ? LOCKED : overridesBroken, onEdit: reading.toolbar.edit } : undefined}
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
          locked={locked ? LOCKED : overridesBroken}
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
    </>
  );
}
