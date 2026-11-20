import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { useEffect, useMemo, useRef, useState } from "react";
import { parseGlossary, type GlossaryRow } from "../pdf/glossary-csv";
import { activeNode, loadOutlineWithFallback, type OutlineNode } from "../pdf/outline";
import type { Reader } from "../pdf/reader";
import type { SearchPane } from "../pdf/search";
import { useAppState, useDispatch, type SidebarTab } from "../state/store";
import { useReaderSnapshot, useSearchSnapshot } from "./use-reader";

const TABS: { id: SidebarTab; label: string }[] = [
  { id: "outline", label: "Mục lục" },
  { id: "search", label: "Tìm kiếm" },
  { id: "glossary", label: "Thuật ngữ" },
];

export function Sidebar({ reader }: { reader: Reader | null }) {
  const { sidebar } = useAppState();
  const dispatch = useDispatch();
  if (!sidebar.open) return null;
  return (
    <aside className="sidebar" aria-label="Thanh bên">
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={sidebar.tab === t.id} className={sidebar.tab === t.id ? "active" : ""} onClick={() => dispatch({ type: "set_sidebar", tab: t.id })}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="tab-body">
        {sidebar.tab === "outline" && <OutlineTab reader={reader} />}
        {sidebar.tab === "search" && <SearchTab reader={reader} />}
        {sidebar.tab === "glossary" && <GlossaryTab />}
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

function GlossaryTab() {
  const { translation } = useAppState();
  const path = translation?.result.glossary ?? null;
  const [rows, setRows] = useState<GlossaryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    setRows(null);
    setError(null);
    if (!path) return;
    let current = true;
    readTextFile(path)
      .then((text) => current && setRows(parseGlossary(text)))
      .catch((e) => current && setError(`Không đọc được bảng thuật ngữ: ${String(e)}`));
    return () => {
      current = false;
    };
  }, [path]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return rows ? (q ? rows.filter((r) => r.source.toLowerCase().includes(q) || r.target.toLowerCase().includes(q)) : rows) : [];
  }, [rows, filter]);

  if (!path) return <p className="muted pad">Dịch tài liệu để có bảng thuật ngữ đã dùng.</p>;
  if (error) return <p className="pad">{error}</p>;
  if (!rows) return <p className="muted pad">Đang đọc…</p>;
  return (
    <div className="glossary pad">
      <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Lọc thuật ngữ" aria-label="Lọc thuật ngữ" />
      <div className="row">
        <span className="muted" role="status">
          {filter ? `${shown.length}/${rows.length}` : rows.length} thuật ngữ
        </span>
        <button onClick={() => void revealItemInDir(path)}>Mở file CSV</button>
      </div>
      <p className="muted small">Chỉ xem. Muốn sửa, mở file CSV bằng trình soạn thảo rồi dịch lại.</p>
      <table>
        <tbody>
          {shown.map((r, i) => (
            <tr key={i}>
              <td>{r.source}</td>
              <td>{r.target}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
