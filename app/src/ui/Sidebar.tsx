import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { parseGlossary, type GlossaryRow } from "../pdf/glossary-csv";
import { mergeGlossary, type MergedTerm, type UserGlossaryStore } from "../state/edits";
import { activeNode, loadOutlineWithFallback, type OutlineNode } from "../pdf/outline";
import type { Reader } from "../pdf/reader";
import type { SearchPane } from "../pdf/search";
import type { ChatStore } from "../state/chat";
import type { NotesStore } from "../state/notes";
import { editsLocked, useAppState, useDispatch, type SidebarTab } from "../state/store";
import type { ExportReport } from "../translate/client";
import { ChatTab } from "./ChatTab";
import { NotesTab } from "./NotesTab";
import { useReaderSnapshot, useSearchSnapshot } from "./use-reader";

const TABS: { id: SidebarTab; label: string }[] = [
  { id: "outline", label: "Mục lục" },
  { id: "search", label: "Tìm kiếm" },
  { id: "glossary", label: "Thuật ngữ" },
  { id: "notes", label: "Ghi chú" },
  { id: "chat", label: "Chat" },
];

interface Props {
  reader: Reader | null;
  notes: NotesStore | null;
  chat: ChatStore | null;
  glossary: UserGlossaryStore | null;
  onExport(side: "src" | "dst"): Promise<ExportReport | null>;
  onOpenExported(path: string): Promise<void>;
}

export function Sidebar({ reader, notes, chat, glossary, onExport, onOpenExported }: Props) {
  const { sidebar } = useAppState();
  const dispatch = useDispatch();
  if (!sidebar.open) return null;
  return (
    <aside className="app-sidebar" aria-label="Thanh bên">
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={sidebar.tab === t.id} className={sidebar.tab === t.id ? "active" : ""} onClick={() => dispatch({ type: "set_sidebar", tab: t.id })}>
            {t.label}
          </button>
        ))}
      </div>
      <div className={sidebar.tab === "chat" ? "tab-body tab-body-chat" : "tab-body"}>
        {sidebar.tab === "outline" && <OutlineTab reader={reader} />}
        {sidebar.tab === "search" && <SearchTab reader={reader} />}
        {sidebar.tab === "glossary" && <GlossaryTab store={glossary} />}
        {sidebar.tab === "notes" && <NotesTab store={notes} reader={reader} onExport={onExport} onOpenExported={onOpenExported} />}
        {sidebar.tab === "chat" && <ChatTab store={chat} reader={reader} />}
      </div>
    </aside>
  );
}

function OutlineTab({ reader }: { reader: Reader | null }) {
  const snap = useReaderSnapshot(reader);
  const [nodes, setNodes] = useState<OutlineNode[] | null>(null);

  useEffect(() => {
    if (!reader || !snap.pages) {
      setNodes(null);
      return;
    }
    let current = true;
    void loadOutlineWithFallback(reader.right.doc, reader.left.doc).then((n) => current && setNodes(n));
    return () => {
      current = false;
    };
    // nạp lại khi một trong hai khung đổi tài liệu
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader, snap.docs, snap.pages > 0]);

  const active = useMemo(() => (nodes ? activeNode(nodes, snap.page) : null), [nodes, snap.page]);
  if (nodes === null) return <p className="muted pad">Mở một tài liệu để xem mục lục.</p>;
  if (nodes.length === 0) return <p className="muted pad">Tài liệu không có mục lục.</p>;
  return (
    <ul className="outline" role="tree">
      <OutlineItems nodes={nodes} active={active} onGo={(page) => reader?.goToPage(page)} />
    </ul>
  );
}

function OutlineItems({ nodes, active, onGo }: { nodes: OutlineNode[]; active: OutlineNode | null; onGo(page: number): void }) {
  return (
    <>
      {nodes.map((n, i) => (
        <li key={`${i}-${n.title}`} role="treeitem">
          <button className={n === active ? "outline-item active" : "outline-item"} disabled={n.page === null} onClick={() => n.page !== null && onGo(n.page)} title={n.page ? `Trang ${n.page}` : undefined}>
            {n.title}
          </button>
          {n.children.length > 0 && (
            <ul>
              <OutlineItems nodes={n.children} active={active} onGo={onGo} />
            </ul>
          )}
        </li>
      ))}
    </>
  );
}

function SearchTab({ reader }: { reader: Reader | null }) {
  const { translation, searchFocus } = useAppState();
  const snap = useSearchSnapshot(reader);
  const [text, setText] = useState(snap.query);
  const input = useRef<HTMLInputElement>(null);
  const hasRight = translation?.mono != null;
  const pane: SearchPane = hasRight ? snap.pane : "left";

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [searchFocus]);

  const submit = (shift: boolean) => {
    if (!reader) return;
    if (text !== snap.query) reader.search.find(text, pane);
    else if (shift) reader.search.prev();
    else reader.search.next();
  };

  return (
    <div className="search-tab pad">
      <input
        ref={input}
        value={text}
        placeholder="Tìm trong tài liệu"
        aria-label="Từ cần tìm"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit(e.shiftKey);
          if (e.key === "Escape") {
            setText("");
            reader?.search.clear();
          }
        }}
      />
      {hasRight && (
        <div className="row" role="radiogroup" aria-label="Khung cần tìm">
          {(["left", "right"] as const).map((side) => (
            <label key={side} className="check">
              <input
                type="radio"
                name="search-pane"
                checked={pane === side}
                onChange={() => {
                  reader?.search.setPane(side);
                }}
              />
              {side === "left" ? "Bản gốc" : "Bản dịch"}
            </label>
          ))}
        </div>
      )}
      <div className="row">
        <button onClick={() => submit(true)} disabled={!snap.query} aria-label="Kết quả trước">
          ↑
        </button>
        <button onClick={() => submit(false)} aria-label="Kết quả sau">
          ↓
        </button>
        <span className="muted" role="status">
          {snap.status === "idle" && ""}
          {snap.status === "pending" && snap.total === 0 && "Đang tìm…"}
          {(snap.status === "found" || (snap.status === "pending" && snap.total > 0)) && `${snap.current}/${snap.total}`}
          {snap.status === "empty" && "Không có kết quả"}
        </span>
      </div>
    </div>
  );
}

const NO_TERMS = { status: "loading" as const, items: [], error: null };
const noSub = () => () => undefined;

/**
 * Tab Thuật ngữ: bảng gộp = bảng của lượt 0 (`<tên>.glossary.csv`) với chỗ người dùng sửa đè lên. Sửa cột bản dịch ngay
 * tại chỗ (Enter lưu, Esc hủy); chỉ các dòng đã sửa hoặc thêm được ghi vào `glossary-user.csv`. Bỏ chỗ sửa thì dòng quay
 * về bản của lượt 0.
 */
export function GlossaryTab({ store }: { store: UserGlossaryStore | null }) {
  const state = useAppState();
  const { translation } = state;
  const locked = editsLocked(state);
  const path = translation?.result.glossary ?? null;
  const [base, setBase] = useState<GlossaryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const user = useSyncExternalStore(store?.subscribe ?? noSub, store?.getSnapshot ?? (() => NO_TERMS));

  useEffect(() => {
    setBase(null);
    setError(null);
    if (!path) return;
    let current = true;
    readTextFile(path)
      .then((text) => current && setBase(parseGlossary(text)))
      .catch((e) => current && setError(`Không đọc được bảng thuật ngữ: ${String(e)}`));
    return () => {
      current = false;
    };
  }, [path]);

  const rows = useMemo(() => (base ? mergeGlossary(base, user.items) : []), [base, user.items]);
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? rows.filter((r) => r.source.toLowerCase().includes(q) || r.target.toLowerCase().includes(q)) : rows;
  }, [rows, filter]);

  if (!path) return <p className="muted pad">Dịch tài liệu để có bảng thuật ngữ đã dùng.</p>;
  if (error) return <p className="pad">{error}</p>;
  if (!base) return <p className="muted pad">Đang đọc…</p>;
  const editable = !!store && user.status === "ready" && !locked;
  const commit = (source: string, target: string) => {
    if (store?.setTarget(base, source, target)) setEditing(null);
  };
  return (
    <div className="glossary pad">
      <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Lọc thuật ngữ" aria-label="Lọc thuật ngữ" />
      <div className="row">
        <span className="muted" role="status">
          {filter ? `${shown.length}/${rows.length}` : rows.length} thuật ngữ{user.items.length ? ` · ${user.items.length} đã sửa` : ""}
        </span>
        <button onClick={() => void revealItemInDir(path)}>Mở file CSV</button>
      </div>
      {user.status === "broken" && <p className="warn small">{user.error}</p>}
      {locked ? (
        <p className="muted small">Đang dịch hoặc dựng lại tài liệu này; chờ xong rồi sửa thuật ngữ.</p>
      ) : (
        <p className="muted small">Bấm vào bản dịch để sửa (Enter lưu, Esc hủy), rồi bấm Dựng lại: chỉ các đoạn chứa thuật ngữ đã sửa được dịch lại.</p>
      )}
      <table>
        <tbody>
          {shown.map((r) => (
            <TermRow
              key={r.source.toLowerCase()}
              row={r}
              editable={editable}
              editing={editing === r.source}
              onEdit={() => setEditing(r.source)}
              onCancel={() => setEditing(null)}
              onCommit={(target) => commit(r.source, target)}
              onReset={() => store?.remove(r.source)}
            />
          ))}
        </tbody>
      </table>
      {editable && <AddTerm onAdd={(s, t) => store?.setTarget(base, s, t) ?? false} />}
    </div>
  );
}

function TermRow({ row, editable, editing, onEdit, onCancel, onCommit, onReset }: { row: MergedTerm; editable: boolean; editing: boolean; onEdit(): void; onCancel(): void; onCommit(target: string): void; onReset(): void }) {
  const [draft, setDraft] = useState(row.target);
  return (
    <tr className={row.edited ? "term-edited" : undefined}>
      <td>{row.source}</td>
      <td>
        {editing ? (
          <input
            autoFocus
            value={draft}
            aria-label={`Bản dịch của ${row.source}`}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => (draft.trim() && draft.trim() !== row.target ? onCommit(draft) : onCancel())}
            onKeyDown={(e) => {
              if (e.key === "Enter") onCommit(draft);
              if (e.key === "Escape") {
                e.stopPropagation();
                setDraft(row.target);
                onCancel();
              }
            }}
          />
        ) : (
          <button
            className="term-target"
            disabled={!editable}
            onClick={() => {
              setDraft(row.target);
              onEdit();
            }}
            title={editable ? "Bấm để sửa bản dịch" : undefined}
          >
            {row.target}
          </button>
        )}
        {row.edited && !editing && (
          <span className="term-meta">
            <span className="badge" title={row.base ? `Bản của lượt 0: ${row.base}` : "Thuật ngữ bạn thêm"}>
              {row.base ? "đã sửa" : "đã thêm"}
            </span>
            {editable && (
              <button onClick={onReset} aria-label={`Bỏ chỗ sửa của ${row.source}`} title={row.base ? `Quay về bản của lượt 0: ${row.base}` : "Xóa thuật ngữ đã thêm"}>
                ↺
              </button>
            )}
          </span>
        )}
      </td>
    </tr>
  );
}

function AddTerm({ onAdd }: { onAdd(source: string, target: string): boolean }) {
  const [source, setSource] = useState("");
  const [target, setTarget] = useState("");
  return (
    <form
      className="add-term"
      onSubmit={(e) => {
        e.preventDefault();
        if (onAdd(source, target)) {
          setSource("");
          setTarget("");
        }
      }}
    >
      <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="Thuật ngữ gốc" aria-label="Thuật ngữ gốc mới" />
      <input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Bản dịch" aria-label="Bản dịch của thuật ngữ mới" />
      <button type="submit" disabled={!source.trim() || !target.trim()}>
        Thêm
      </button>
    </form>
  );
}
