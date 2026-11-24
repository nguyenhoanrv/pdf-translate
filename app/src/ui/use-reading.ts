// Nối trình đọc (lớp sáng, vùng chọn) với trạng thái của app: bản đồ đoạn, highlight, thanh công cụ bôi đen, thẻ Explain,
// bám lại highlight sau khi dịch lại hoặc dựng lại, nút Sửa và dấu trên đoạn đã sửa.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { OverlayMode, PaneSelection, ParagraphClick, ParagraphMark } from "../pdf/overlay";
import type { Reader } from "../pdf/reader";
import type { Controller } from "../state/controller";
import { editProblem, pendingChanges, rejectedOverrides, type OverrideEntry } from "../state/edits";
import type { ListSnapshot } from "../state/sidecar-list";
import { highlightsFromSelection, rebindHighlights } from "../state/notes";
import { newRequestId } from "../translate/assist";
import { useReaderSnapshot } from "../reader/use-reader";

export interface ExplainOpen {
  /** Khóa của thẻ: thẻ mới có khóa mới, React unmount thẻ cũ nên request cũ bị hủy. */
  key: string;
  selection: PaneSelection;
}

/** Ô ghi chú đang mở trên trang: cho vùng chọn (tạo highlight kèm ghi chú) hay cho một highlight đã có. */
export interface NoteOpen {
  anchor: PaneSelection["anchor"];
  quote: string;
  initial: string;
  target: { kind: "selection"; selection: PaneSelection } | { kind: "highlight"; id: string };
}

/** Tag của tài liệu đang mở ở khung phải (đường dẫn và ngày dịch), để biết khung phải đã là bản dịch mới chưa. */
export const translationTag = (mono: string | null | undefined, date: string | undefined): string | null => (mono ? `${mono}#${date ?? ""}` : null);

const none = () => () => undefined;
const NO_OVERRIDES: ListSnapshot<OverrideEntry> = { status: "loading", items: [], error: null };
const NO_TERMS = { status: "loading" as const, items: [], error: null };

/** Esc đến từ trong các phần tử này thuộc về chúng (đóng hộp thoại, thoát ô nhập): không xóa vùng chọn của trang. */
export const ESC_OWNERS = "input, textarea, select, dialog, [role='dialog'], [contenteditable='true']";

export function useReading(reader: Reader | null, controller: Controller) {
  const { state, notes, chat, dispatch, overrides, userGlossary, baseline } = controller;
  const { translation, view, parmap } = state;
  const [selection, setSelection] = useState<PaneSelection | null>(null);
  const [explain, setExplain] = useState<ExplainOpen | null>(null);
  /** Đoạn vừa bấm ở bên dịch (hiện nút "Sửa đoạn"). */
  const [clicked, setClicked] = useState<ParagraphClick | null>(null);
  /** Mã đoạn đang mở trong EditParagraph. */
  const [editing, setEditing] = useState<string | null>(null);
  const [composing, setComposing] = useState<NoteOpen | null>(null);
  const snap = useReaderSnapshot(reader);
  const outDir = translation?.result.out_dir ?? null;

  const mode: OverlayMode = !translation ? "off" : view === "split" && translation.mono ? "split" : "single";

  useEffect(() => reader?.overlay.setMode(mode), [reader, mode]);

  const map = parmap.outDir === outDir ? parmap.map : null;
  useEffect(() => reader?.overlay.setMap(map), [reader, map]);

  // Highlight của tài liệu đang mở → lớp sáng.
  const notesSnap = useSyncExternalStore(notes?.subscribe ?? none, notes?.getSnapshot ?? (() => null));
  const highlights = notesSnap?.items;
  useEffect(() => reader?.overlay.setHighlights(highlights ?? []), [reader, highlights]);

  // Vùng chọn → thanh công cụ; bấm đoạn → nút Sửa; cuộn → ẩn cả hai.
  useEffect(() => {
    if (!reader) return;
    const offSelect = reader.overlay.onSelect((s) => {
      setSelection(s);
      if (s) setClicked(null);
    });
    const offClick = reader.overlay.onParagraphClick(setClicked);
    const offDismiss = reader.overlay.onDismiss(() => {
      setSelection(null);
      setClicked(null);
    });
    return () => {
      offSelect();
      offClick();
      offDismiss();
    };
  }, [reader]);

  // Chỗ sửa của bản dịch đang mở: dấu trên đoạn, số thay đổi chưa dựng lại, lý do bị từ chối.
  const overridesSnap = useSyncExternalStore(overrides?.subscribe ?? none, overrides?.getSnapshot ?? (() => NO_OVERRIDES));
  const termsSnap = useSyncExternalStore(userGlossary?.subscribe ?? none, userGlossary?.getSnapshot ?? (() => NO_TERMS));
  const rejected = useMemo(() => rejectedOverrides(translation?.result.override_rejected, overridesSnap.items), [translation, overridesSnap.items]);
  const pending = useMemo(() => pendingChanges(map, overridesSnap.items, termsSnap.items, baseline), [map, overridesSnap.items, termsSnap.items, baseline]);
  const marks = useMemo(() => {
    const out = new Map<string, ParagraphMark>();
    if (!map) return out;
    const byKey = new Map(map.file.paragraphs.map((p) => [p.source_key, p.id] as const));
    for (const o of overridesSnap.items) {
      const p = map.byId(o.id) ?? map.byId(byKey.get(o.source_key));
      if (!p) continue;
      // bản sửa đã nằm trong PDF (đã dựng lại) thì không còn dấu; chỉ bản chưa dựng lại có gạch đứt
      if (rejected.has(o.id) || editProblem(p.src_raw, o.translation)) out.set(p.id, "rejected");
      else if (pending.edited.includes(o.id)) out.set(p.id, "edited");
    }
    // đoạn vừa bỏ bản sửa mà PDF còn chữ sửa: cũng chờ dựng lại
    for (const id of pending.restored) if (!out.has(id) && map.byId(id)) out.set(id, "edited");
    return out;
  }, [map, overridesSnap.items, rejected, pending]);
  useEffect(() => reader?.overlay.setMarks(marks), [reader, marks]);

  // Esc: ẩn thanh công cụ và tắt làm sáng chéo. Thẻ Explain chỉ đóng bằng ✕ (xem ExplainCard).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest(ESC_OWNERS)) return;
      setSelection(null);
      setClicked(null);
      reader?.overlay.clearActive();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reader]);

  // Đổi tài liệu (hoặc đóng bản dịch): đóng thẻ Explain (hủy request) và ẩn thanh công cụ.
  useEffect(() => {
    setExplain(null);
    setSelection(null);
    setClicked(null);
    setEditing(null);
    setComposing(null);
  }, [outDir]);

  // Bám lại highlight sau khi dịch lại: khi có bản đồ mới thay cho bản cũ của cùng thư mục, ghi chú đã nạp, và khung
  // phải đã mở đúng bản dịch mới (chữ trang được đọc từ PDF mới).
  const rebound = useRef<object | null>(null);
  const tag = translationTag(translation?.mono, translation?.date);
  useEffect(() => {
    const { previous } = parmap;
    if (!reader || !notes || !map || !previous || notesSnap?.status !== "ready" || rebound.current === map) return;
    if (mode === "split" && reader.rightTag !== tag) return; // khung phải chưa nạp xong bản dịch mới
    rebound.current = map;
    const before = notes.items;
    void rebindHighlights(before, map, (side, page) => reader.overlay.pageText(side, page), previous).then((r) => {
      // người dùng có thể đã thêm/xóa trong lúc bám lại: chỉ thay khi danh sách chưa đổi
      if (r.changed && notes.items === before) notes.replaceAll(r.highlights);
    });
  }, [reader, notes, map, parmap, notesSnap?.status, mode, tag, snap.docs]);

  const dismissSelection = useCallback(() => {
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }, []);

  /** Tạo highlight cho vùng chọn (mỗi trang một highlight); `note` gắn vào phần chính. */
  const saveHighlight = useCallback(
    async (sel: PaneSelection, note?: string): Promise<boolean> => {
      if (!reader || !notes || !sel.side) return false;
      const side = sel.side;
      const list = await highlightsFromSelection(side, sel.parts, reader.overlay.getMap(), (s, p) => reader.overlay.pageText(s, p), "yellow", note);
      if (!list.length) return false;
      let ok = true;
      for (const h of list) ok = notes.add(h) !== null && ok;
      return ok;
    },
    [reader, notes],
  );

  /** Mở trình sửa đoạn (từ nút Sửa trên trang hay từ băng báo bản sửa bị từ chối). */
  const openEditor = useCallback(
    (id: string) => {
      setClicked(null);
      if (map?.byId(id)) setEditing(id);
    },
    [map],
  );

  const highlightBlocked = !selection?.side
    ? "Highlight dùng ở chế độ hai khung (bản gốc và bản dịch)."
    : !notes
      ? "Chưa có bản dịch."
      : notesSnap?.status === "broken"
        ? (notesSnap.error ?? "Không đọc được notes.json.")
        : null;

  const toolbar = {
    highlight: () => {
      if (!selection) return;
      const sel = selection;
      dismissSelection();
      void saveHighlight(sel);
    },
    note: () => {
      if (!selection) return;
      const sel = selection;
      dismissSelection();
      setComposing({ anchor: sel.anchor, quote: sel.text, initial: "", target: { kind: "selection", selection: sel } });
    },
    ask: () => {
      if (!selection) return;
      dispatch({ type: "open_chat", context: { quote: selection.text, paragraphId: selection.paragraph?.id, side: selection.side ?? undefined } });
      dismissSelection();
    },
    explain: () => {
      if (!selection) return;
      setExplain({ key: newRequestId(), selection });
      setSelection(null);
    },
    edit: () => {
      const id = selection?.paragraph?.id;
      if (!id) return;
      dismissSelection();
      openEditor(id);
    },
  };

  /** Highlight dưới chỗ vừa bấm (nút Bỏ highlight / Mở ghi chú); null nếu highlight đã bị xóa từ chỗ khác. */
  const clickedHighlight = clicked?.highlightId ? (notesSnap?.items.find((h) => h.id === clicked.highlightId) ?? null) : null;
  const removeHighlight = (id: string) => {
    notes?.remove(id);
    setClicked(null);
  };
  /** Mở ô ghi chú cho highlight dưới chỗ vừa bấm. */
  const noteHighlight = (id: string) => {
    const h = notesSnap?.items.find((x) => x.id === id);
    if (!h || !clicked) return;
    setComposing({ anchor: { top: clicked.y, bottom: clicked.y, left: clicked.x, right: clicked.x }, quote: h.text, initial: h.note ?? "", target: { kind: "highlight", id } });
    setClicked(null);
  };
  /** Lưu ô ghi chú; trả lý do nếu không lưu được. */
  const saveComposed = async (note: string): Promise<string | null> => {
    const target = composing?.target;
    if (!target || !notes) return "Chưa có bản dịch.";
    if (target.kind === "selection") return (await saveHighlight(target.selection, note.trim() || undefined)) ? null : "Không lưu được highlight cho phần đã chọn.";
    if (!notes.items.some((h) => h.id === target.id)) return "Highlight này đã bị xóa.";
    notes.setNote(target.id, note);
    return null;
  };

  const followUp = (sel: PaneSelection, explanation: string) => {
    const context = { quote: sel.text, paragraphId: sel.paragraph?.id, side: sel.side ?? undefined };
    chat?.seedFromExplain(context, explanation);
    dispatch({ type: "open_chat", context });
    setExplain(null);
  };

  // Tiến trình trợ lý chết hẳn: câu trả lời chat đang chạy báo lỗi thay vì chờ mãi.
  const assistDown = state.assist?.status === "failed" ? `Trợ lý đã dừng${state.assist.message ? `: ${state.assist.message}` : "."}` : null;
  useEffect(() => {
    if (assistDown) chat?.failLive(assistDown);
  }, [assistDown, chat]);

  const editParagraph = editing ? (map?.byId(editing) ?? null) : null;
  // Nút Sửa chỉ hiện cho đoạn bên dịch, khi có bản đồ và chỗ lưu bản sửa.
  /** Sửa từ thanh công cụ: vùng chọn ở bên dịch, chạm một đoạn, và có chỗ lưu bản sửa. */
  const selectionEditable = !!(selection && selection.side === "dst" && mode === "split" && selection.paragraph && map?.byId(selection.paragraph.id) && overrides);
  const editTarget = clicked && clicked.side === "dst" && mode === "split" && map?.byId(clicked.id) && overrides ? clicked : null;

  return {
    selection,
    highlightBlocked,
    toolbar,
    explain,
    closeExplain: () => setExplain(null),
    saveHighlight,
    followUp,
    assistDown,
    outDir,
    map,
    editTarget,
    selectionEditable,
    clickedHighlight: clickedHighlight ? { highlight: clickedHighlight, x: clicked!.x, y: clicked!.y } : null,
    removeHighlight,
    noteHighlight,
    composing,
    saveComposed,
    closeComposer: () => setComposing(null),
    openEditor,
    editParagraph,
    closeEditor: () => setEditing(null),
    pending,
    rejected,
    overrides: overridesSnap,
  };
}
