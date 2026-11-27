import { BarChart3, Highlighter, Languages, LayoutGrid, List, Search as SearchIcon, Sparkles, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Reader } from "../../pdf/reader";
import type { ChatStore } from "../../state/chat";
import type { UserGlossaryStore } from "../../state/edits";
import type { NotesStore } from "../../state/notes";
import { useAppState, useDispatch, type SidebarTab } from "../../state/store";
import type { ExportReport } from "../../translate/client";
import type { ReviewEntry } from "../../translate/sidecar";
import { ChatTab } from "./chat-tab";
import { GlossaryTab } from "./glossary-tab";
import { NotesTab, useNotes } from "./notes-tab";
import { OutlineTab } from "./outline-tab";
import { PagesTab, type PageMarks } from "./pages-tab";
import { checkItems, ReportTab, useReview } from "./report-tab";
import { SearchTab } from "./search-tab";
import { keyHint } from "@/lib/platform";

interface TabDef {
  id: SidebarTab;
  label: string;
  hint: string;
  icon: LucideIcon;
}

/** Nhóm Đọc và nhóm Làm việc, cách nhau một vạch. */
const READ_TABS: TabDef[] = [
  { id: "outline", label: "Mục lục", hint: "Mục lục", icon: List },
  { id: "search", label: "Tìm trong tài liệu", hint: `Tìm (${keyHint(["⌘", "F"])})`, icon: SearchIcon },
  { id: "pages", label: "Ảnh các trang", hint: "Ảnh các trang", icon: LayoutGrid },
];
const WORK_TABS: TabDef[] = [
  { id: "report", label: "Thông tin bản dịch", hint: "Bản dịch: cần kiểm tra, lượt soát, chi phí", icon: BarChart3 },
  { id: "glossary", label: "Thuật ngữ", hint: "Thuật ngữ", icon: Languages },
  { id: "notes", label: "Highlight và ghi chú", hint: "Highlight và ghi chú", icon: Highlighter },
  { id: "chat", label: "Hỏi AI", hint: "Hỏi AI về tài liệu", icon: Sparkles },
];

/** Tab chỉ dùng được khi đã có bản dịch: bài chưa dịch mà đang ở một tab này thì chuyển sang Mục lục. */
export const NEEDS_TRANSLATION: ReadonlySet<SidebarTab> = new Set(["glossary", "notes", "chat"]);
/** Cửa sổ hẹp hơn mức này: mở tài liệu thì thanh bên đóng sẵn. */
export const OPEN_BY_DEFAULT_QUERY = "(min-width: 1100px)";
/** Từ mức này trở xuống thanh bên phủ lên trang (sheet) thay vì đẩy vùng đọc. */
export const OVERLAY_QUERY = "(max-width: 900px)";

const matches = (query: string) => typeof window.matchMedia === "function" && window.matchMedia(query).matches;

function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (fn: () => void) => {
      if (typeof window.matchMedia !== "function") return () => undefined;
      const mq = window.matchMedia(query);
      mq.addEventListener("change", fn);
      return () => mq.removeEventListener("change", fn);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => matches(query));
}

export interface SidebarProps {
  reader: Reader | null;
  notes: NotesStore | null;
  chat: ChatStore | null;
  glossary: UserGlossaryStore | null;
  /** Bản sửa đoạn bị lõi từ chối (mã đoạn → lý do). */
  rejected: ReadonlyMap<string, string>;
  /** Đoạn có chỗ sửa chưa dựng lại. */
  edited: readonly string[];
  /** Khung mà tab Các trang dựng ảnh. */
  pagesSide: "left" | "right";
  /** Chế độ Tập trung: ẩn thanh bên (vẫn giữ trạng thái của nó). */
  hidden: boolean;
  onExport(side: "src" | "dst"): Promise<ExportReport | null>;
  onOpenExported(path: string): Promise<void>;
  /** Mở hộp thoại Dịch. */
  onTranslate(): void;
  onRetry(jobId: string): void;
  /** Mở thẻ Ghi chú nổi của một highlight. */
  onEditNote(id: string): void;
  /** Mở hộp thoại các chỗ lượt soát đã sửa. */
  onOpenReview?(): void;
  /** Đọc `review.jsonl` (test thay bằng bản giả). */
  loadReview?(outDir: string): Promise<ReviewEntry[]>;
}

/**
 * Thanh bên của Trình đọc: cột icon 52px (tab dọc, tooltip, mũi tên chuyển tab) và khung của tab đang chọn. Mở tài liệu ở cửa sổ hẹp
 * hơn 1100px thì đóng sẵn; ≤900px mở dạng sheet phủ lên trang.
 */
export function Sidebar(props: SidebarProps) {
  const { reader, notes, rejected, edited, hidden } = props;
  const state = useAppState();
  const dispatch = useDispatch();
  const { sidebar, translation, parmap } = state;
  const docPath = state.doc?.path ?? null;
  const overlay = useMediaQuery(OVERLAY_QUERY);
  const notesSnap = useNotes(notes);
  const review = useReview(translation?.result ?? null, props.loadReview);
  const map = parmap.map;

  // mở tài liệu: thanh bên mở sẵn khi cửa sổ đủ rộng
  useEffect(() => {
    if (docPath) dispatch({ type: "set_sidebar", open: matches(OPEN_BY_DEFAULT_QUERY) });
  }, [docPath, dispatch]);
  // bài chưa dịch mà đang ở tab cần bản dịch: về Mục lục
  const untranslated = !translation;
  useEffect(() => {
    if (docPath && untranslated && NEEDS_TRANSLATION.has(sidebar.tab)) dispatch({ type: "set_sidebar", tab: "outline" });
    // chỉ xét khi đổi bài hay bản dịch, để người dùng vẫn bấm vào tab đó xem lời giải thích
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docPath, untranslated, dispatch]);

  const marks = useMemo((): PageMarks => {
    const pageOf = (id: string) => map?.byId(id)?.page;
    const pages = (ids: Iterable<string>) => new Set([...ids].map(pageOf).filter((p): p is number => typeof p === "number"));
    const check = checkItems(map, rejected, review);
    return {
      highlights: notesSnap.items,
      editedPages: pages(edited),
      rejectedPages: pages(rejected.keys()),
      checkPages: new Set(check.map((c) => c.page).filter((p): p is number => p !== null)),
    };
  }, [map, rejected, review, edited, notesSnap.items]);

  if (hidden || !sidebar.open) return null;

  const body = (
    <Tabs
      orientation="vertical"
      value={sidebar.tab}
      onValueChange={(tab) => dispatch({ type: "set_sidebar", tab: tab as SidebarTab })}
      className="flex h-full min-h-0 flex-row gap-0 bg-sidebar text-sidebar-foreground"
    >
      <TabsList variant="line" activateOnFocus aria-label="Công cụ" className="h-full! w-[52px] shrink-0 justify-start gap-1 rounded-none py-3">
        {READ_TABS.map((t) => (
          <RailTab key={t.id} tab={t} />
        ))}
        <span className="my-1.5 h-px w-6 bg-border" aria-hidden />
        {WORK_TABS.map((t) => (
          <RailTab key={t.id} tab={t} badge={t.id === "notes" && notesSnap.items.length > 0 ? notesSnap.items.length : null} />
        ))}
      </TabsList>
      <div className="flex w-[300px] min-w-0 flex-col border-l max-[1180px]:w-[248px]">
        <TabsContent value="outline" className="flex min-h-0 flex-col">
          <OutlineTab reader={reader} />
        </TabsContent>
        <TabsContent value="search" className="flex min-h-0 flex-col">
          <SearchTab reader={reader} />
        </TabsContent>
        <TabsContent value="pages" className="flex min-h-0 flex-col">
          <PagesTab reader={reader} side={props.pagesSide} marks={marks} />
        </TabsContent>
        <TabsContent value="report" className="flex min-h-0 flex-col">
          <ReportTab reader={reader} map={map} rejected={rejected} review={review} onTranslate={props.onTranslate} onRetry={props.onRetry} onOpenReview={props.onOpenReview} />
        </TabsContent>
        <TabsContent value="glossary" className="flex min-h-0 flex-col">
          <GlossaryTab store={props.glossary} />
        </TabsContent>
        <TabsContent value="notes" className="flex min-h-0 flex-col">
          <NotesTab store={notes} reader={reader} onEditNote={props.onEditNote} onExport={props.onExport} onOpenExported={props.onOpenExported} />
        </TabsContent>
        <TabsContent value="chat" className="flex min-h-0 flex-col">
          <ChatTab store={props.chat} reader={reader} />
        </TabsContent>
      </div>
    </Tabs>
  );

  if (overlay)
    return (
      <Sheet open onOpenChange={(open) => !open && dispatch({ type: "set_sidebar", open: false })}>
        <SheetContent side="left" showCloseButton={false} className="w-auto max-w-[calc(100vw-24px)] gap-0 bg-sidebar p-0 sm:max-w-none" aria-label="Thanh bên">
          <SheetTitle className="sr-only">Thanh bên</SheetTitle>
          {body}
        </SheetContent>
      </Sheet>
    );
  return (
    <aside className="flex shrink-0 border-r" aria-label="Thanh bên">
      {body}
    </aside>
  );
}

function RailTab({ tab, badge = null }: { tab: TabDef; badge?: number | null }) {
  const Icon = tab.icon;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <TabsTrigger
            value={tab.id}
            aria-label={badge ? `${tab.label}, ${badge} mục` : tab.label}
            className="relative size-10 flex-none justify-center! rounded-lg p-0 text-muted-foreground hover:bg-sidebar-accent data-active:bg-background data-active:text-primary data-active:shadow-sm after:hidden [&_svg:not([class*='size-'])]:size-[18px]"
          />
        }
      >
        <Icon aria-hidden />
        {badge !== null && (
          <span className="absolute top-0.5 right-0.5 h-[18px] min-w-[18px] rounded-full bg-primary px-1 text-[11px] leading-[18px] font-semibold text-primary-foreground" aria-hidden>
            {badge}
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent side="right">{tab.hint}</TooltipContent>
    </Tooltip>
  );
}
