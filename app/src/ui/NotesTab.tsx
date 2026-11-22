import { useMemo, useState, useSyncExternalStore } from "react";
import type { Reader } from "../pdf/reader";
import { sortHighlights, type NotesStore } from "../state/notes";
import { useAppState } from "../state/store";
import type { ExportReport } from "../translate/client";
import type { Highlight } from "../translate/sidecar";
import { SafeMarkdown } from "./safe-markdown";

const EMPTY = { status: "loading" as const, items: [] as Highlight[], error: null };
const none = () => () => undefined;

export const useNotes = (store: NotesStore | null) => useSyncExternalStore(store?.subscribe ?? none, store?.getSnapshot ?? (() => EMPTY));

interface NotesTabProps {
  store: NotesStore | null;
  reader: Reader | null;
  onExport?(side: "src" | "dst"): Promise<ExportReport | null>;
  onOpenExported?(path: string): Promise<void>;
}

/** Tab Ghi chú: các highlight xếp theo trang; bấm để nhảy tới; sửa ghi chú ngay tại chỗ; xóa; xuất ra PDF có annotation. */
export function NotesTab({ store, reader, onExport, onOpenExported }: NotesTabProps) {
  const snap = useNotes(store);
  const list = useMemo(() => sortHighlights(snap.items), [snap.items]);
  const [editing, setEditing] = useState<string | null>(null);

  if (!store) return <p className="muted pad">Dịch tài liệu để highlight và ghi chú.</p>;
  if (snap.status === "loading") return <p className="muted pad">Đang đọc…</p>;
  if (snap.status === "broken") return <p className="pad">{snap.error}</p>;
  if (!list.length) return <p className="muted pad">Chưa có highlight. Bôi đen chữ ở bản gốc hoặc bản dịch rồi bấm Highlight.</p>;

  return (
    <>
    {onExport && <ExportNotes onExport={onExport} onOpenExported={onOpenExported} />}
    <ul className="notes" aria-label="Highlight và ghi chú">
      {list.map((h) => (
        <NoteItem
          key={h.id}
          h={h}
          editing={editing === h.id}
          onGo={() => {
            if (!reader?.overlay.revealHighlight(h)) reader?.goToPage(h.page);
          }}
          onEdit={() => setEditing(h.id)}
          onSave={(note) => {
            store.setNote(h.id, note);
            setEditing(null);
          }}
          onCancel={() => setEditing(null)}
          onDelete={() => {
            if (editing === h.id) setEditing(null);
            store.remove(h.id);
          }}
        />
      ))}
    </ul>
    </>
  );
}

type ExportState = { kind: "idle" } | { kind: "busy" } | { kind: "done"; report: ExportReport } | { kind: "error"; message: string };

/**
 * "Xuất ghi chú…": chọn bên (bản gốc hay bản dịch), rồi nơi lưu bằng hộp thoại của macOS; lõi ghi PDF có highlight và
 * ghi chú dạng annotation. Hiện số annotation, các highlight bị bỏ qua kèm lý do, và nút mở file bằng Preview.
 */
export function ExportNotes({ onExport, onOpenExported }: { onExport(side: "src" | "dst"): Promise<ExportReport | null>; onOpenExported?(path: string): Promise<void> }) {
  const { translation } = useAppState();
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<"src" | "dst">("src");
  const [st, setSt] = useState<ExportState>({ kind: "idle" });
  const hasMono = !!translation?.mono;
  const run = async () => {
    setSt({ kind: "busy" });
    try {
      const report = await onExport(side);
      setSt(report ? { kind: "done", report } : { kind: "idle" });
    } catch (error) {
      setSt({ kind: "error", message: error instanceof Error ? error.message : String(error) });
    }
  };
  if (!open)
    return (
      <div className="row pad export-notes">
        <button onClick={() => setOpen(true)} title="Lưu highlight và ghi chú vào một PDF để mở bằng Preview">
          Xuất ghi chú…
        </button>
      </div>
    );
  return (
    <div className="export-notes pad" role="group" aria-label="Xuất ghi chú">
      <div className="row" role="radiogroup" aria-label="Xuất lên bản nào">
        <label className="check">
          <input type="radio" name="export-side" checked={side === "src"} onChange={() => setSide("src")} />
          Bản gốc
        </label>
        <label className="check" title={hasMono ? undefined : "Bản dịch này không có PDF chỉ tiếng Việt"}>
          <input type="radio" name="export-side" checked={side === "dst"} disabled={!hasMono} onChange={() => setSide("dst")} />
          Bản dịch
        </label>
      </div>
      <p className="muted small">Highlight làm ở bên kia được xuất thành highlight cả đoạn tương ứng.</p>
      <div className="row">
        <button className="primary" onClick={() => void run()} disabled={st.kind === "busy"}>
          {st.kind === "busy" ? "Đang xuất…" : "Chọn nơi lưu…"}
        </button>
        <button
          onClick={() => {
            setOpen(false);
            setSt({ kind: "idle" });
          }}
        >
          Đóng
        </button>
      </div>
      {st.kind === "error" && (
        <p className="error-text" role="alert">
          {st.message}
        </p>
      )}
      {st.kind === "done" && (
        <div role="status" className="export-result">
          <p>
            Đã xuất {st.report.annotations} annotation
            {st.report.skipped.length > 0 ? `, bỏ qua ${st.report.skipped.length}` : ""}.
          </p>
          {st.report.skipped.length > 0 && (
            <ul className="small">
              {st.report.skipped.slice(0, 10).map((s) => (
                <li key={s.id}>{s.reason}</li>
              ))}
            </ul>
          )}
          {onOpenExported && (
            <button
              onClick={() =>
                void onOpenExported(st.report.out_path).catch((error) => setSt({ kind: "error", message: error instanceof Error ? error.message : String(error) }))
              }
            >
              Mở trong Preview
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface ItemProps {
  h: Highlight;
  editing: boolean;
  onGo(): void;
  onEdit(): void;
  onSave(note: string): void;
  onCancel(): void;
  onDelete(): void;
}

function NoteItem({ h, editing, onGo, onEdit, onSave, onCancel, onDelete }: ItemProps) {
  const [draft, setDraft] = useState(h.note ?? "");
  return (
    <li className="note-item">
      <button className="note-quote" onClick={onGo} title="Nhảy tới chỗ này">
        <span className="note-meta">
          Tr. {h.page} · {h.side === "src" ? "Bản gốc" : "Bản dịch"}
          {h.needs_review && (
            <span className="badge" title="Bản dịch đã đổi và không còn tìm thấy chữ này; highlight đã chuyển thành cả đoạn.">
              Cần xem lại
            </span>
          )}
        </span>
        <span className="note-text">{h.text || "(không có chữ)"}</span>
      </button>
      {editing ? (
        <div className="note-edit">
          <textarea
            autoFocus
            value={draft}
            maxLength={20000}
            aria-label="Ghi chú"
            placeholder="Ghi chú"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onSave(draft);
              if (e.key === "Escape") {
                e.stopPropagation();
                setDraft(h.note ?? "");
                onCancel();
              }
            }}
          />
          <div className="row">
            <button className="primary" onClick={() => onSave(draft)}>
              Lưu
            </button>
            <button
              onClick={() => {
                setDraft(h.note ?? "");
                onCancel();
              }}
            >
              Hủy
            </button>
            <span className="muted small">Cmd+Enter để lưu</span>
          </div>
        </div>
      ) : (
        <>
          {h.note && (
            <div className="note-body" onDoubleClick={onEdit}>
              <SafeMarkdown text={h.note} />
            </div>
          )}
          <div className="row note-actions">
            <button
              onClick={() => {
                setDraft(h.note ?? "");
                onEdit();
              }}
            >
              {h.note ? "Sửa ghi chú" : "Thêm ghi chú"}
            </button>
            <button onClick={onDelete} aria-label={`Xóa highlight trang ${h.page}`}>
              Xóa
            </button>
          </div>
        </>
      )}
    </li>
  );
}
