import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown, ChevronUp, FileSpreadsheet, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { parseGlossary, type GlossaryRow } from "../pdf/glossary-csv";
import { mergeGlossary, pyStrip, type MergedTerm, type UserGlossaryStore } from "../state/edits";
import { activeNode, loadReaderOutline, type OutlineNode } from "../pdf/outline";
import { parseSpec, type PageSet } from "../pdf/page-set";
import type { Reader } from "../pdf/reader";
import type { SearchPane } from "../pdf/search";
import type { ChatStore } from "../state/chat";
import type { NotesStore } from "../state/notes";
import { editsLocked, useAppState, useDispatch, type SidebarTab } from "../state/store";
import type { ExportReport } from "../translate/client";
import { ChatTab } from "./ChatTab";
import { NotesTab } from "./NotesTab";
import { useReaderSnapshot, useSearchSnapshot } from "../reader/use-reader";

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
    <aside className="flex w-80 shrink-0 flex-col border-r" aria-label="Thanh bên">
      <Tabs value={sidebar.tab} onValueChange={(tab) => dispatch({ type: "set_sidebar", tab: tab as SidebarTab })} className="min-h-0 flex-1 gap-0">
        <TabsList className="m-2 h-auto w-auto flex-wrap">
          {TABS.map((t) => (
            <TabsTrigger key={t.id} value={t.id}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {/* chỉ dựng nội dung tab đang chọn, để các tab nặng không chạy ngầm */}
        <div className={sidebar.tab === "chat" ? "flex min-h-0 flex-1 flex-col" : "min-h-0 flex-1 overflow-auto"}>
          {sidebar.tab === "outline" && <OutlineTab reader={reader} />}
          {sidebar.tab === "search" && <SearchTab reader={reader} />}
          {sidebar.tab === "glossary" && <GlossaryTab store={glossary} />}
          {sidebar.tab === "notes" && <NotesTab store={notes} reader={reader} onExport={onExport} onOpenExported={onOpenExported} />}
          {sidebar.tab === "chat" && <ChatTab store={chat} reader={reader} />}
        </div>
      </Tabs>
    </aside>
  );
}

/** Các trang đã dịch của bản dịch đang mở; null là cả tài liệu (chuỗi trang hỏng cũng coi như cả tài liệu). */
function translatedPagesOf(pages: string | null | undefined, numPages: number): PageSet | null {
  if (!pages) return null;
  try {
    return parseSpec(pages, numPages);
  } catch {
    return null;
  }
}

function OutlineTab({ reader }: { reader: Reader | null }) {
  const snap = useReaderSnapshot(reader);
  const { parmap, translation, view } = useAppState();
  const [nodes, setNodes] = useState<OutlineNode[] | null>(null);
  const [generated, setGenerated] = useState(false);
  // mục lục tự tạo chỉ dùng bản đồ đoạn khi khung trái là bản gốc (bản song ngữ đánh số trang khác)
  const map = view === "split" ? parmap.map : null;
  const pagesSpec = translation?.result.pages;

  useEffect(() => {
    if (!reader || !snap.pages) {
      setNodes(null);
      return;
    }
    let current = true;
    const translated = map && reader.left.doc ? translatedPagesOf(pagesSpec, reader.left.doc.numPages) : null;
    void loadReaderOutline(reader.right.doc, reader.left.doc, { map, translated }).then((o) => {
      if (!current) return;
      setNodes(o.nodes);
      setGenerated(o.generated);
    });
    return () => {
      current = false;
    };
    // nạp lại khi một trong hai khung đổi tài liệu
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader, snap.docs, snap.pages > 0, map, pagesSpec]);

  const active = useMemo(() => (nodes ? activeNode(nodes, snap.page) : null), [nodes, snap.page]);
  if (nodes === null) return <p className="p-3 text-sm text-muted-foreground">Mở một tài liệu để xem mục lục.</p>;
  if (nodes.length === 0) return <p className="p-3 text-sm text-muted-foreground">Tài liệu không có mục lục.</p>;
  // nhảy tới một mục: đoạn tiêu đề (mục tự tạo) thì làm sáng và nháy đoạn đó; không thì tới trang và nháy viền trang
  const go = (node: OutlineNode) => {
    if (!reader || node.page === null) return;
    if (node.paragraphId && reader.overlay.revealParagraph(node.paragraphId)) return;
    reader.goToPage(node.page);
    reader.overlay.flashPage(node.page);
  };
  return (
    <>
      {generated && <p className="px-3 pb-1 text-xs text-muted-foreground">Mục lục tự tạo: tài liệu không có mục lục, app dựng từ các tiêu đề.</p>}
      <ul className="flex flex-col px-2 pb-2" role="tree" aria-label={generated ? "Mục lục tự tạo" : "Mục lục"}>
        <OutlineItems nodes={nodes} active={active} onGo={go} />
      </ul>
    </>
  );
}

function OutlineItems({ nodes, active, onGo }: { nodes: OutlineNode[]; active: OutlineNode | null; onGo(node: OutlineNode): void }) {
  return (
    <>
      {nodes.map((n, i) => (
        <li key={`${i}-${n.title}`} role="treeitem">
          <Button
            variant={n === active ? "secondary" : "ghost"}
            size="sm"
            className="h-auto w-full justify-start py-1 text-left whitespace-normal"
            aria-current={n === active ? "true" : undefined}
            disabled={n.page === null}
            onClick={() => onGo(n)}
            title={n.page ? `Trang ${n.page}` : undefined}
          >
            {n.title}
          </Button>
          {n.children.length > 0 && (
            <ul className="ml-3 border-l pl-1">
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
  const hasRight = translation?.mono != null;
  const pane: SearchPane = hasRight ? snap.pane : "left";
  const { control, handleSubmit, reset, setFocus, getValues } = useForm<{ query: string; pane: SearchPane }>({
    values: { query: snap.query, pane },
    resetOptions: { keepDirtyValues: true },
  });

  useEffect(() => {
    setFocus("query", { shouldSelect: true });
  }, [searchFocus, setFocus]);

  // Enter: tìm khi chữ đổi, ngược lại sang kết quả sau; Shift+Enter sang kết quả trước
  const submit = (query: string, shift: boolean) => {
    if (!reader) return;
    if (query !== snap.query) reader.search.find(query, pane);
    else if (shift) reader.search.prev();
    else reader.search.next();
  };

  return (
    <div className="flex flex-col gap-3 p-3">
      <Controller
        name="query"
        control={control}
        render={({ field }) => (
          <Input
            placeholder="Tìm trong tài liệu"
            aria-label="Từ cần tìm"
            {...field}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                const shift = e.shiftKey;
                void handleSubmit((v) => submit(v.query, shift))();
              }
              if (e.key === "Escape") {
                reset({ query: "", pane });
                reader?.search.clear();
              }
            }}
          />
        )}
      />
      {hasRight && (
        <Controller
          name="pane"
          control={control}
          render={({ field }) => (
            <RadioGroup
              className="flex w-auto gap-4"
              aria-label="Khung cần tìm"
              value={field.value}
              onValueChange={(value) => {
                field.onChange(value);
                reader?.search.setPane(value as SearchPane);
              }}
            >
              {(["left", "right"] as const).map((side) => (
                <div key={side} className="flex items-center gap-1.5">
                  <RadioGroupItem id={`search-pane-${side}`} value={side} />
                  <Label htmlFor={`search-pane-${side}`}>{side === "left" ? "Bản gốc" : "Bản dịch"}</Label>
                </div>
              ))}
            </RadioGroup>
          )}
        />
      )}
      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon-sm" onClick={() => submit(getValues("query"), true)} disabled={!snap.query} aria-label="Kết quả trước">
          <ChevronUp />
        </Button>
        <Button variant="outline" size="icon-sm" onClick={() => submit(getValues("query"), false)} aria-label="Kết quả sau">
          <ChevronDown />
        </Button>
        <span className="text-sm text-muted-foreground" role="status">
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
  const [editing, setEditing] = useState<string | null>(null);
  const { control: filterControl } = useForm({ defaultValues: { filter: "" } });
  const filter = useWatch({ control: filterControl, name: "filter" });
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

  if (!path) return <p className="p-3 text-sm text-muted-foreground">Dịch tài liệu để có bảng thuật ngữ đã dùng.</p>;
  if (error) return <p className="p-3 text-sm">{error}</p>;
  if (!base) return <p className="p-3 text-sm text-muted-foreground">Đang đọc…</p>;
  const editable = !!store && user.status === "ready" && !locked;
  const commit = (source: string, target: string) => {
    if (store?.setTarget(base, source, target)) setEditing(null);
  };
  return (
    <div className="flex flex-col gap-3 p-3">
      <Controller name="filter" control={filterControl} render={({ field }) => <Input placeholder="Lọc thuật ngữ" aria-label="Lọc thuật ngữ" {...field} />} />
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground" role="status">
          {filter ? `${shown.length}/${rows.length}` : rows.length} thuật ngữ{user.items.length ? ` · ${user.items.length} đã sửa` : ""}
        </span>
        <Button variant="outline" size="xs" onClick={() => void revealItemInDir(path)}>
          <FileSpreadsheet />
          Mở file CSV
        </Button>
      </div>
      {user.status === "broken" && <p className="text-xs text-destructive">{user.error}</p>}
      {locked ? (
        <p className="text-xs text-muted-foreground">Đang dịch hoặc dựng lại tài liệu này; chờ xong rồi sửa thuật ngữ.</p>
      ) : (
        <p className="text-xs text-muted-foreground">Bấm vào bản dịch để sửa (Enter lưu, Esc hủy), rồi bấm Dựng lại: chỉ các đoạn chứa thuật ngữ đã sửa được dịch lại.</p>
      )}
      <Table>
        <TableBody>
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
        </TableBody>
      </Table>
      {editable && <AddTerm onAdd={(s, t) => store?.setTarget(base, s, t) ?? false} />}
    </div>
  );
}

/** Ô bản dịch của một thuật ngữ: không được rỗng sau khi cắt khoảng trắng như lõi (`pyStrip`). */
const termTargetSchema = z.object({ target: z.string().refine((v) => pyStrip(v) !== "", "Bản dịch không được để trống") });

/** Sửa tại chỗ: Enter lưu, Esc hủy, rời ô thì lưu nếu đã đổi. */
function TermEditor({ row, onCancel, onCommit }: { row: MergedTerm; onCancel(): void; onCommit(target: string): void }) {
  const { control, handleSubmit, getValues, reset } = useForm({ resolver: zodResolver(termTargetSchema), defaultValues: { target: row.target } });
  const save = handleSubmit((v) => onCommit(v.target));
  return (
    <Controller
      name="target"
      control={control}
      render={({ field, fieldState }) => (
        <Input
          autoFocus
          className="h-7"
          aria-label={`Bản dịch của ${row.source}`}
          aria-invalid={fieldState.invalid}
          {...field}
          onBlur={() => {
            const draft = getValues("target");
            if (draft.trim() && draft.trim() !== row.target) void save();
            else onCancel();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
            if (e.key === "Escape") {
              e.stopPropagation();
              reset({ target: row.target });
              onCancel();
            }
          }}
        />
      )}
    />
  );
}

function TermRow({ row, editable, editing, onEdit, onCancel, onCommit, onReset }: { row: MergedTerm; editable: boolean; editing: boolean; onEdit(): void; onCancel(): void; onCommit(target: string): void; onReset(): void }) {
  return (
    <TableRow className={row.edited ? "bg-muted/50" : undefined}>
      <TableCell className="align-top whitespace-normal">{row.source}</TableCell>
      <TableCell className="whitespace-normal">
        {editing ? (
          <TermEditor row={row} onCancel={onCancel} onCommit={onCommit} />
        ) : (
          <Button variant="ghost" size="sm" className="h-auto justify-start py-0.5 text-left whitespace-normal" disabled={!editable} onClick={onEdit} title={editable ? "Bấm để sửa bản dịch" : undefined}>
            {row.target}
          </Button>
        )}
        {row.edited && !editing && (
          <span className="ml-1 inline-flex items-center gap-1">
            <Badge variant="secondary" title={row.base ? `Bản của lượt 0: ${row.base}` : "Thuật ngữ bạn thêm"}>
              {row.base ? "đã sửa" : "đã thêm"}
            </Badge>
            {editable && (
              <Button variant="ghost" size="icon-xs" onClick={onReset} aria-label={`Bỏ chỗ sửa của ${row.source}`} title={row.base ? `Quay về bản của lượt 0: ${row.base}` : "Xóa thuật ngữ đã thêm"}>
                <RotateCcw />
              </Button>
            )}
          </span>
        )}
      </TableCell>
    </TableRow>
  );
}

/** Thêm thuật ngữ: cả hai ô phải khác rỗng sau khi cắt khoảng trắng. */
const addTermSchema = z.object({
  source: z.string().refine((v) => pyStrip(v) !== ""),
  target: z.string().refine((v) => pyStrip(v) !== ""),
});

function AddTerm({ onAdd }: { onAdd(source: string, target: string): boolean }) {
  const { control, handleSubmit, reset } = useForm({ resolver: zodResolver(addTermSchema), defaultValues: { source: "", target: "" } });
  const [source, target] = useWatch({ control, name: ["source", "target"] });
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={handleSubmit((v) => {
        if (onAdd(v.source, v.target)) reset();
      })}
    >
      <Controller
        name="source"
        control={control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="new-term-source" className="sr-only">
              Thuật ngữ gốc mới
            </FieldLabel>
            <Input id="new-term-source" placeholder="Thuật ngữ gốc" aria-invalid={fieldState.invalid} {...field} />
            <FieldError errors={[fieldState.error]} />
          </Field>
        )}
      />
      <Controller
        name="target"
        control={control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="new-term-target" className="sr-only">
              Bản dịch của thuật ngữ mới
            </FieldLabel>
            <Input id="new-term-target" placeholder="Bản dịch" aria-invalid={fieldState.invalid} {...field} />
            <FieldError errors={[fieldState.error]} />
          </Field>
        )}
      />
      <Button type="submit" size="sm" disabled={!source.trim() || !target.trim()}>
        Thêm
      </Button>
    </form>
  );
}
