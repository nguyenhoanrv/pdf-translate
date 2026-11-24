// Hộp Sửa bản dịch, Xem lại trước khi dựng lại và Các chỗ lượt soát đã sửa của tài liệu đang mở, cùng đường đi giữa chúng: lưu chỗ sửa thì
// toast "Xem và dựng lại" mở hộp xem trước; "Dựng lại · N" trên thanh tiêu đề cũng mở hộp xem trước thay vì dựng lại ngay.
import { readTextFile } from "@tauri-apps/plugin-fs";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { parseGlossary, type GlossaryRow } from "../pdf/glossary-csv";
import type { useReading } from "../reader/use-reading";
import type { Controller } from "../state/controller";
import { sameSourceCount } from "../state/edits";
import { editsLocked } from "../state/store";
import { toasts as appToasts, type Toasts } from "../state/toasts";
import { loadReview as loadReviewFile, type ReviewEntry } from "../translate/sidecar";
import { EditParagraphDialog } from "./edit-paragraph-dialog";
import { cancelChanges, paragraphLabel, rebuildItems, summarize, type RebuildItem } from "./rebuild-plan";
import { RebuildPreviewDialog } from "./rebuild-preview-dialog";
import { ReviewChangesDialog } from "./review-changes-dialog";
import { modelInUse } from "./translate-parts";

/** Lý do khóa sửa khi lõi đang chạy trên tài liệu đang mở. */
export const EDITS_LOCKED = "Lõi đang dịch hoặc dựng lại tài liệu này; chờ xong rồi sửa.";

const none = () => () => undefined;
const NO_TERMS = { status: "loading" as const, items: [], error: null };

/** Bảng thuật ngữ của lượt 0 (`<tên>.glossary.csv`) khi `path` khác null; đọc hỏng thì coi như rỗng. */
function useBaseGlossary(path: string | null): GlossaryRow[] | null {
  const [rows, setRows] = useState<{ path: string; rows: GlossaryRow[] } | null>(null);
  useEffect(() => {
    if (!path) return;
    let current = true;
    readTextFile(path)
      .then((text) => current && setRows({ path, rows: parseGlossary(text) }))
      .catch((error) => {
        console.warn("Không đọc được bảng thuật ngữ:", error);
        if (current) setRows({ path, rows: [] });
      });
    return () => {
      current = false;
    };
  }, [path]);
  return path && rows?.path === path ? rows.rows : null;
}

export interface EditDialogs {
  /** Mở "Xem lại trước khi dựng lại". */
  openRebuild(): void;
  /** Mở "Các chỗ lượt soát đã sửa". */
  openReview(): void;
  element: ReactNode;
}

interface Options {
  /** "Tới đoạn": nhảy tới đoạn bên bản dịch. */
  onGo(paragraphId: string): void;
  loadReview?(outDir: string): Promise<ReviewEntry[]>;
  toasts?: Toasts;
}

export function useEditDialogs(controller: Controller, reading: ReturnType<typeof useReading>, { onGo, loadReview = loadReviewFile, toasts = appToasts }: Options): EditDialogs {
  const { state, overrides, userGlossary, baseline } = controller;
  const latest = useRef(state);
  latest.current = state;
  const outDir = state.translation?.result.out_dir ?? null;
  const map = state.parmap.map;
  const [rebuildKey, setRebuildKey] = useState<number | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [review, setReview] = useState<{ entries: ReviewEntry[]; loading: boolean }>({ entries: [], loading: false });

  // đổi tài liệu: đóng các hộp của tài liệu cũ
  useEffect(() => {
    setRebuildKey(null);
    setReviewOpen(false);
  }, [outDir]);

  const locked = editsLocked(state) ? EDITS_LOCKED : reading.overrides.status === "broken" ? (reading.overrides.error ?? "Không đọc được overrides.json.") : null;
  const terms = useSyncExternalStore(userGlossary?.subscribe ?? none, userGlossary?.getSnapshot ?? (() => NO_TERMS));
  const base = useBaseGlossary(rebuildKey !== null ? (state.translation?.result.glossary ?? null) : null);
  const history = state.runStats?.runs;
  const input = useMemo(() => ({ history: history ?? [], model: modelInUse(state.settings, state.envCheck), review: !state.settings.noReview }), [history, state.settings, state.envCheck]);
  const items = useMemo(
    () => rebuildItems(map, reading.pending, reading.overrides.items, terms.items, baseline, base),
    [map, reading.pending, reading.overrides.items, terms.items, baseline, base],
  );
  const summarizeSelected = useCallback((selected: readonly RebuildItem[]) => summarize(map, selected, reading.overrides.items, input), [map, reading.overrides.items, input]);

  const openRebuild = useCallback(() => setRebuildKey(Date.now()), []);
  const openReview = useCallback(() => setReviewOpen(true), []);

  useEffect(() => {
    if (!reviewOpen || !outDir) return;
    let current = true;
    setReview({ entries: [], loading: true });
    loadReview(outDir)
      .then((entries) => current && setReview({ entries, loading: false }))
      .catch((error) => {
        if (!current) return;
        setReview({ entries: [], loading: false });
        toasts.error("Không đọc được nhật ký lượt soát (review.jsonl)", { scope: outDir, description: String(error) });
      });
    return () => {
      current = false;
    };
  }, [reviewOpen, outDir, loadReview, toasts]);

  /** Bấm nút chân hộp xem trước: hủy chỗ sửa của mục bị bỏ chọn (toast Hoàn tác, khóa khi lõi đã bắt đầu), dựng lại các mục còn chọn. */
  const confirm = (keep: RebuildItem[], drop: RebuildItem[]) => {
    setRebuildKey(null);
    const undo = drop.length && overrides && userGlossary ? cancelChanges(drop, { overrides, glossary: userGlossary }, baseline, base) : null;
    const guarded = undo && (() => !editsLocked(latest.current) && undo());
    if (keep.length) {
      void controller.rebuild(summarizeSelected(keep).estimate);
      if (guarded) toasts.show(`Đã hủy ${drop.length} chỗ sửa`, { scope: outDir, description: "Hoàn tác được tới khi lõi bắt đầu dựng lại.", undo: guarded });
    } else if (guarded) toasts.show("Đã hủy mọi chỗ sửa", { scope: outDir, description: "Trang giữ nguyên bản máy dịch.", undo: guarded });
  };

  const editing = reading.editParagraph;
  const element = (
    <>
      {editing && overrides && (
        <EditParagraphDialog
          key={editing.id}
          paragraph={editing}
          label={paragraphLabel(map, editing)}
          current={reading.overrides.items.find((o) => o.id === editing.id) ?? null}
          rejected={reading.rejected.get(editing.id) ?? null}
          sameSource={sameSourceCount(map, editing)}
          locked={locked}
          onSave={(text) => overrides.save(editing, text)}
          onSaved={() => toasts.show("Đã lưu chỗ sửa. Dựng lại để áp vào file PDF.", { scope: outDir, action: { label: "Xem và dựng lại", onClick: openRebuild } })}
          onRestore={() => overrides.restore(editing.id)}
          onClose={reading.closeEditor}
          onRebuild={() => void controller.rebuild(summarizeSelected(items).estimate)}
        />
      )}
      {rebuildKey !== null && (
        <RebuildPreviewDialog key={rebuildKey} open items={items} map={map} summarize={summarizeSelected} locked={editsLocked(state) ? EDITS_LOCKED : null} onConfirm={confirm} onClose={() => setRebuildKey(null)} />
      )}
      <ReviewChangesDialog
        open={reviewOpen}
        map={map}
        entries={review.entries}
        loading={review.loading}
        onGo={(id) => {
          setReviewOpen(false);
          onGo(id);
        }}
        onClose={() => setReviewOpen(false)}
      />
    </>
  );
  return { openRebuild, openReview, element };
}
