// Nối trình đọc (lớp sáng, vùng chọn, bấm đoạn) với trạng thái của app: bản đồ đoạn, highlight 4 màu, thanh nổi khi bôi chọn
// hay bấm đoạn, thẻ Ghi chú và thẻ Giải thích, phím H/N/E sau khi bôi chọn, bám lại highlight sau khi dịch lại hoặc dựng lại,
// nút Sửa bản dịch và dấu trên đoạn đã sửa.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { OverlayMode, PaneSelection, ParagraphClick, ParagraphMark } from "../pdf/overlay";
import type { ParagraphMap } from "../pdf/parmap";
import type { Reader } from "../pdf/reader";
import { ESC_OWNERS, plainKeyBlocked } from "../shell/shortcuts";
import type { Controller } from "../state/controller";
import { editProblem, pendingChanges, rejectedOverrides, type OverrideEntry } from "../state/edits";
import { highlightsFromSelection, rebindHighlights } from "../state/notes";
import type { ListSnapshot } from "../state/sidecar-list";
import { toasts } from "../state/toasts";
import { newRequestId } from "../translate/assist";
import type { Highlight, HighlightColor } from "../translate/sidecar";
import { centerAnchor, highlightRect, pointAnchor, type AnchorRect } from "./floating/anchor";
import type { ExplainTarget } from "./floating/explain-card";
import { meaningOf } from "./floating/highlight-colors";
import { useReaderSnapshot } from "./use-reader";
import { keyHint } from "@/lib/platform";

export { ESC_OWNERS };

export interface ExplainOpen {
  /** Khóa của thẻ: thẻ mới có khóa mới, React unmount thẻ cũ nên request cũ bị hủy. */
  key: string;
  target: ExplainTarget;
  /** Lưu thành ghi chú vào đâu: tạo highlight cho vùng chọn, hay gắn vào highlight đã có. */
  saveTo: { kind: "selection"; selection: PaneSelection } | { kind: "highlight"; id: string };
}

/** Thẻ Ghi chú đang mở: cho vùng chọn (tạo highlight kèm ghi chú) hay cho một highlight đã có. */
export type NoteOpen = { anchor: AnchorRect } & ({ kind: "selection"; selection: PaneSelection; color: HighlightColor } | { kind: "highlight"; id: string });

/** Tag của tài liệu đang mở ở khung phải (đường dẫn và ngày dịch), để biết khung phải đã là bản dịch mới chưa. */
export const translationTag = (mono: string | null | undefined, date: string | undefined): string | null => (mono ? `${mono}#${date ?? ""}` : null);

/** Lý do khóa Sửa bản dịch khi vùng chọn chạm nhiều đoạn. */
export const MULTI_PARAGRAPH = "Vùng chọn vắt qua nhiều đoạn; chọn trong một đoạn để sửa bản dịch.";

const none = () => () => undefined;
const NO_OVERRIDES: ListSnapshot<OverrideEntry> = { status: "loading", items: [], error: null };
const NO_TERMS = { status: "loading" as const, items: [], error: null };

/** Vùng chọn chạm hơn một đoạn: mỗi dòng chọn (một hình chữ nhật) thuộc về đoạn chồng lên nó nhiều nhất. */
export function spansParagraphs(map: ParagraphMap, sel: PaneSelection): boolean {
  if (!sel.side) return false;
  const ids = new Set<string>();
  for (const part of sel.parts) {
    for (const rect of part.rects) {
      const p = map.fromSelection(sel.side, [{ page: part.page, rects: [rect], rotation: part.rotation }]);
      if (p) ids.add(p.id);
      if (ids.size > 1) return true;
    }
  }
  return false;
}

/** Phím một chữ sau khi bôi chọn: H highlight bằng màu gần nhất, N ghi chú, E giải thích. */
export function selectionKeyFor(e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "isComposing">): "highlight" | "note" | "explain" | null {
  if (e.isComposing || e.key === "Process" || e.metaKey || e.ctrlKey || e.altKey) return null;
  const k = e.key.toLowerCase();
  return k === "h" ? "highlight" : k === "n" ? "note" : k === "e" ? "explain" : null;
}

export function useReading(reader: Reader | null, controller: Controller) {
  const { state, notes, chat, dispatch, overrides, userGlossary, baseline } = controller;
  const { translation, view, parmap } = state;
  const [selection, setSelection] = useState<PaneSelection | null>(null);
  const [explain, setExplain] = useState<ExplainOpen | null>(null);
  /** Đoạn vừa bấm ở bên dịch, không trúng highlight (thanh nổi có Sửa bản dịch). */
  const [clicked, setClicked] = useState<ParagraphClick | null>(null);
  /** Mã đoạn đang mở trong hộp sửa. */
  const [editing, setEditing] = useState<string | null>(null);
  const [composing, setComposing] = useState<NoteOpen | null>(null);
  /** Màu highlight dùng gần nhất (phím H). */
  const [lastColor, setLastColor] = useState<HighlightColor>("yellow");
  const snap = useReaderSnapshot(reader);
  const outDir = translation?.result.out_dir ?? null;

  const mode: OverlayMode = !translation ? "off" : view === "split" && translation.mono ? "split" : "single";

  useEffect(() => reader?.overlay.setMode(mode), [reader, mode]);

  const map = parmap.outDir === outDir ? parmap.map : null;
  useEffect(() => reader?.overlay.setMap(map), [reader, map]);

  // Highlight của tài liệu đang mở → lớp sáng (đổi màu là danh sách mới, vẽ lại ngay).
  const notesSnap = useSyncExternalStore(notes?.subscribe ?? none, notes?.getSnapshot ?? (() => null));
  const highlights = notesSnap?.items;
  useEffect(() => reader?.overlay.setHighlights(highlights ?? []), [reader, highlights]);

  // Vùng chọn → thanh nổi; bấm highlight → thẻ Ghi chú; bấm đoạn → thanh có Sửa bản dịch; cuộn → ẩn thanh.
  useEffect(() => {
    if (!reader) return;
    const offSelect = reader.overlay.onSelect((s) => {
      setSelection(s);
      if (s) setClicked(null);
    });
    const offClick = reader.overlay.onParagraphClick((c) => {
      if (c?.highlightId) {
        setClicked(null);
        setComposing({ kind: "highlight", id: c.highlightId, anchor: pointAnchor(c.x, c.y) });
      } else setClicked(c);
    });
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

  // Esc: ẩn thanh nổi và tắt làm sáng chéo. Thẻ Giải thích và Ghi chú tự đóng bằng Esc (xem floating.tsx).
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

  // Đổi tài liệu (hoặc đóng bản dịch): đóng thẻ (hủy request) và ẩn thanh nổi.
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

  /** Tạo highlight cho vùng chọn (mỗi trang một highlight, cùng màu); `note` gắn vào phần chính. Trả các highlight đã lưu. */
  const createHighlights = useCallback(
    async (sel: PaneSelection, color: HighlightColor, note?: string): Promise<Highlight[]> => {
      if (!reader || !notes || !sel.side) return [];
      const side = sel.side;
      const list = await highlightsFromSelection(side, sel.parts, reader.overlay.getMap(), (s, p) => reader.overlay.pageText(s, p), color, note);
      const out: Highlight[] = [];
      for (const draft of list) {
        const h = notes.add(draft);
        if (!h) return [];
        // cùng chỗ đã có highlight màu khác: highlight lại bằng màu mới là đổi màu
        if (h.color !== color) notes.setColor(h.id, color);
        out.push({ ...h, color });
      }
      return out;
    },
    [reader, notes],
  );

  /** Mở trình sửa đoạn (từ Sửa bản dịch trên trang hay từ thẻ đoạn bị từ chối). */
  const openEditor = useCallback(
    (id: string) => {
      setClicked(null);
      if (map?.byId(id)) setEditing(id);
    },
    [map],
  );

  /** Mở thẻ Ghi chú của một highlight (từ trang, toast, hay tab Ghi chú); neo vào highlight nếu nó đang hiện trên trang. */
  const openHighlight = useCallback((id: string, anchor?: AnchorRect) => {
    setClicked(null);
    setComposing({ kind: "highlight", id, anchor: highlightRect(id) ?? anchor ?? centerAnchor() });
  }, []);

  const highlightBlocked = !selection?.side
    ? "Highlight dùng ở chế độ hai khung (bản gốc và bản dịch)."
    : !notes
      ? "Chưa có bản dịch."
      : notesSnap?.status === "broken"
        ? (notesSnap.error ?? "Không đọc được notes.json.")
        : null;

  const openChatWith = (context: { quote: string; paragraphId?: string; side?: "src" | "dst" }) => dispatch({ type: "open_chat", context });

  const toolbar = {
    highlight: (color: HighlightColor = lastColor) => {
      if (!selection || highlightBlocked) return;
      const sel = selection;
      dismissSelection();
      setLastColor(color);
      void createHighlights(sel, color).then((list) => {
        const main = list[0];
        if (!main) return;
        toasts.show("Đã highlight", {
          scope: outDir,
          description: meaningOf(color),
          action: { label: "Thêm ghi chú", onClick: () => openHighlight(main.id, sel.anchor) },
        });
      });
    },
    note: () => {
      if (!selection || highlightBlocked) return;
      const sel = selection;
      dismissSelection();
      setComposing({ kind: "selection", selection: sel, color: lastColor, anchor: sel.anchor });
    },
    ask: () => {
      if (!selection) return;
      openChatWith({ quote: selection.text, paragraphId: selection.paragraph?.id, side: selection.side ?? undefined });
      dismissSelection();
    },
    explain: () => {
      if (!selection) return;
      const { text, side, paragraph, anchor } = selection;
      setExplain({ key: newRequestId(), target: { text, side, paragraph, anchor }, saveTo: { kind: "selection", selection } });
      setSelection(null);
    },
    edit: () => {
      const id = selection?.paragraph?.id;
      if (!id) return;
      dismissSelection();
      openEditor(id);
    },
  };

  // Phím H, N, E khi thanh bôi chọn đang hiện; theo cùng luật chặn phím một chữ của phím tắt app (ô nhập, hộp thoại mở…).
  const keyActions = useRef(toolbar);
  keyActions.current = toolbar;
  const selectionOpen = !!(selection && outDir);
  useEffect(() => {
    if (!selectionOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const action = selectionKeyFor(e);
      if (!action || e.defaultPrevented || plainKeyBlocked(e.target, e.key)) return;
      e.preventDefault();
      keyActions.current[action]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectionOpen]);

  // Highlight của thẻ Ghi chú đang mở; bị xóa từ chỗ khác (tab Ghi chú) thì thẻ đóng.
  const composingHighlight = composing?.kind === "highlight" ? (notesSnap?.items.find((h) => h.id === composing.id) ?? null) : null;
  useEffect(() => {
    if (composing?.kind === "highlight" && notesSnap?.status === "ready" && !composingHighlight) setComposing(null);
  }, [composing, composingHighlight, notesSnap?.status]);

  /** Lưu thẻ Ghi chú; trả lý do nếu không lưu được. */
  const saveComposed = async (note: string, color: HighlightColor): Promise<string | null> => {
    if (!composing || !notes) return "Chưa có bản dịch.";
    if (composing.kind === "selection") {
      setLastColor(color);
      return (await createHighlights(composing.selection, color, note.trim() || undefined)).length ? null : "Không lưu được highlight cho phần đã chọn.";
    }
    if (!notes.items.some((h) => h.id === composing.id)) return "Highlight này đã bị xóa.";
    notes.setNote(composing.id, note);
    return null;
  };

  /** Thao tác của thẻ Ghi chú với highlight đang mở. */
  const highlightActions = (h: Highlight) => ({
    color: (color: HighlightColor) => {
      if (notes?.setColor(h.id, color)) setLastColor(color);
    },
    copy: () =>
      void navigator.clipboard.writeText(h.text).then(
        () => toasts.show("Đã sao chép đoạn highlight"),
        () => toasts.error(`Không sao chép được. Hãy bôi chọn rồi bấm ${keyHint(["⌘", "C"])}.`),
      ),
    explain: () => {
      const anchor = highlightRect(h.id) ?? composing?.anchor ?? centerAnchor();
      setComposing(null);
      setExplain({ key: newRequestId(), target: { text: h.text, side: h.side, paragraph: map?.byId(h.paragraph_id) ?? null, anchor }, saveTo: { kind: "highlight", id: h.id } });
    },
    ask: () => {
      setComposing(null);
      openChatWith({ quote: h.text, paragraphId: h.paragraph_id || undefined, side: h.side });
    },
    edit:
      h.side === "dst" && mode === "split" && map?.byId(h.paragraph_id) && overrides
        ? () => {
            setComposing(null);
            openEditor(h.paragraph_id);
          }
        : null,
    openNotes: () => {
      setComposing(null);
      dispatch({ type: "set_sidebar", open: true, tab: "notes" });
    },
    remove: () => {
      if (!notes) return;
      const store = notes;
      const index = store.items.findIndex((x) => x.id === h.id);
      store.remove(h.id);
      setComposing(null);
      toasts.show("Đã bỏ highlight", { scope: outDir, undo: () => store.reinstate(h, index) });
    },
  });

  /** Lưu lời giải thích thành ghi chú: highlight vùng chọn (màu gần nhất) hay gắn vào highlight đã có; xong thì toast có "Xem". */
  const saveExplain = async (open: ExplainOpen, explanation: string): Promise<boolean> => {
    if (!notes) return false;
    let ok: boolean;
    if (open.saveTo.kind === "selection") ok = (await createHighlights(open.saveTo.selection, lastColor, explanation)).length > 0;
    else {
      const id = open.saveTo.id;
      const h = notes.items.find((x) => x.id === id);
      ok = !!h;
      if (h) notes.setNote(id, h.note ? `${h.note}\n\n${explanation}` : explanation);
    }
    if (ok) toasts.show("Đã lưu giải thích thành ghi chú", { scope: outDir, action: { label: "Xem", onClick: () => dispatch({ type: "set_sidebar", open: true, tab: "notes" }) } });
    return ok;
  };

  const followUp = (open: ExplainOpen, explanation: string) => {
    const { target } = open;
    const context = { quote: target.text, paragraphId: target.paragraph?.id, side: target.side ?? undefined };
    chat?.seedFromExplain(context, explanation);
    openChatWith(context);
    setExplain(null);
  };

  // Tiến trình trợ lý chết hẳn: câu trả lời chat đang chạy báo lỗi thay vì chờ mãi.
  const assistDown = state.assist?.status === "failed" ? `Trợ lý đã dừng${state.assist.message ? `: ${state.assist.message}` : "."}` : null;
  useEffect(() => {
    if (assistDown) chat?.failLive(assistDown);
  }, [assistDown, chat]);

  const editParagraph = editing ? (map?.byId(editing) ?? null) : null;
  /** Sửa bản dịch trên thanh bôi chọn: chỉ bên dịch ở chế độ hai khung, khi có bản đồ và chỗ lưu bản sửa. */
  const selectionEditable = !!(selection && selection.side === "dst" && mode === "split" && map && overrides);
  const selectionEditBlocked = !selectionEditable ? null : !selection!.paragraph || !map!.byId(selection!.paragraph.id) ? "Vùng chọn không nằm trong đoạn nào của bản dịch." : spansParagraphs(map!, selection!) ? MULTI_PARAGRAPH : null;
  /** Bấm một đoạn bất kỳ bên bản dịch (không trúng highlight): thanh nổi có Sửa bản dịch. */
  const editTarget = clicked && clicked.side === "dst" && mode === "split" && map?.byId(clicked.id) && overrides ? clicked : null;

  return {
    selection,
    highlightBlocked,
    lastColor,
    toolbar,
    explain,
    closeExplain: () => setExplain(null),
    saveExplain,
    followUp,
    assistDown,
    outDir,
    map,
    editTarget,
    selectionEditable,
    selectionEditBlocked,
    composing,
    composingHighlight,
    highlightActions,
    openHighlight,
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
