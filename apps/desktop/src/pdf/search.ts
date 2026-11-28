import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PdfPane } from "./viewer";

export type SearchPane = "left" | "right";

/** Giá trị của `FindState` trong pdf.js. */
const FIND_NOT_FOUND = 1;
const FIND_PENDING = 3;

/** Số ký tự trích quanh chỗ khớp trong danh sách kết quả. */
const BEFORE_CHARS = 40;
const AFTER_CHARS = 70;

/** Một chỗ khớp: trang, thứ tự trong trang (trùng `matchIdx` của pdf.js) và trích đoạn quanh nó. */
export interface SearchResult {
  page: number;
  index: number;
  before: string;
  match: string;
  after: string;
}

export interface SearchSnapshot {
  query: string;
  pane: SearchPane;
  current: number;
  total: number;
  /** pending: đang đếm; found; empty: không có kết quả; idle: chưa tìm. */
  status: "idle" | "pending" | "found" | "empty";
  /** Các chỗ khớp theo thứ tự trang, cùng cách khớp và cùng số lượng với pdf.js. */
  results: SearchResult[];
  /** Vị trí trong `results` của chỗ pdf.js đang chọn; -1 khi chưa chọn. */
  active: number;
}

const NONE_SELECTED = { pageIdx: -1, matchIdx: -1 };

interface MatchesCount {
  current: number;
  total: number;
}

const IDLE: Omit<SearchSnapshot, "pane"> = { query: "", current: 0, total: 0, status: "idle", results: [], active: -1 };

/** Gộp khoảng trắng (cả xuống dòng giữa các dòng chữ) thành một dấu cách cho trích đoạn. */
const squash = (s: string) => s.replace(/\s+/g, " ");

/**
 * Trích đoạn cho các chỗ khớp của một trang. `text` là chữ của trang dựng đúng như pdf.js (nối `str` của các mục, thêm "\n" sau mục
 * có `hasEOL`); `starts`, `lengths` là `pageMatches`, `pageMatchesLength` của pdf.js, tính trên chính chuỗi đó.
 */
export function pageResults(page: number, text: string, starts: readonly number[], lengths: readonly number[]): SearchResult[] {
  return starts.map((at, index) => {
    const len = lengths[index] ?? 0;
    const from = Math.max(0, at - BEFORE_CHARS);
    const to = Math.min(text.length, at + len + AFTER_CHARS);
    return {
      page,
      index,
      before: (from > 0 ? "…" : "") + squash(text.slice(from, at)).trimStart(),
      match: squash(text.slice(at, at + len)),
      after: squash(text.slice(at + len, to)).trimEnd() + (to < text.length ? "…" : ""),
    };
  });
}

/** Chữ của một trang theo đúng cách pdf.js dựng để tìm (nhờ vậy vị trí trong `pageMatches` dùng được trên chuỗi này). */
async function readPageText(doc: PDFDocumentProxy, pageIdx: number): Promise<string> {
  const page = await doc.getPage(pageIdx + 1);
  const content = await page.getTextContent({ disableNormalization: true });
  const parts: string[] = [];
  for (const item of content.items) {
    if (!("str" in item)) continue;
    parts.push(item.str);
    if (item.hasEOL) parts.push("\n");
  }
  return parts.join("");
}

/**
 * Tìm kiếm trên viewer của khung được chọn. Khung kia theo trang kết quả nhờ đồng bộ cuộn.
 * Khung dịch khớp đúng dấu tiếng Việt (chú ý khác chủ y); khung gốc dùng cách khớp mặc định của pdf.js.
 * Danh sách kết quả lấy từ chính các chỗ khớp của pdf.js (`pageMatches`), kèm trích đoạn từ chữ của trang.
 */
export class Search {
  private snap: SearchSnapshot = { ...IDLE, pane: "right" };
  private listeners = new Set<() => void>();
  /** Chữ của từng trang, theo tài liệu (đổi tài liệu thì bộ nhớ cũ tự mất). */
  private texts = new WeakMap<PDFDocumentProxy, Map<number, Promise<string>>>();
  /** Lần dựng danh sách kết quả mới nhất; lần cũ hơn bỏ kết quả của nó. */
  private build = 0;
  private building = false;
  private rebuildAgain = false;
  /** Chỗ khớp người dùng bấm trong danh sách, chờ pdf.js chọn tới trang của nó. */
  private target: SearchResult | null = null;

  constructor(private readonly panes: Record<SearchPane, PdfPane>) {
    for (const side of ["left", "right"] as const) {
      const bus = panes[side].eventBus;
      bus.on("updatefindmatchescount", (e: { matchesCount: MatchesCount }) => this.onCount(side, e.matchesCount));
      bus.on("updatefindcontrolstate", (e: { state: number; matchesCount: MatchesCount }) => this.onCount(side, e.matchesCount, e.state));
    }
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): SearchSnapshot => this.snap;

  private set(patch: Partial<SearchSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  private onCount(side: SearchPane, count: MatchesCount, state?: number): void {
    if (side !== this.snap.pane || !this.snap.query) return;
    // updatefindmatchescount không mang state: tổng 0 lúc đang đếm chưa có nghĩa là không thấy, chỉ NOT_FOUND mới kết luận
    const status = state === FIND_PENDING ? "pending" : count.total > 0 ? "found" : state === FIND_NOT_FOUND ? "empty" : this.snap.status;
    this.set({ current: count.current, total: count.total, status, active: this.activeIndex(this.snap.results) });
    if (count.total !== this.snap.results.length) this.scheduleResults();
    if (state !== undefined) this.stepToTarget();
  }

  /** Vị trí trong `results` của chỗ pdf.js đang chọn. */
  private activeIndex(results: readonly SearchResult[]): number {
    const { pageIdx, matchIdx } = this.panes[this.snap.pane].findController.selected ?? NONE_SELECTED;
    if (pageIdx < 0 || matchIdx < 0) return -1;
    return results.findIndex((r) => r.page === pageIdx + 1 && r.index === matchIdx);
  }

  private pageText(doc: PDFDocumentProxy, pageIdx: number): Promise<string> {
    let pages = this.texts.get(doc);
    if (!pages) this.texts.set(doc, (pages = new Map()));
    let text = pages.get(pageIdx);
    if (!text) {
      text = readPageText(doc, pageIdx).catch(() => "");
      pages.set(pageIdx, text);
    }
    return text;
  }

  /** Dựng lại danh sách kết quả từ các chỗ khớp pdf.js đã tính; gọi dồn khi đang dựng thì dựng thêm một lần sau cùng. */
  private scheduleResults(): void {
    if (this.building) {
      this.rebuildAgain = true;
      return;
    }
    this.building = true;
    void this.buildResults().finally(() => {
      this.building = false;
      if (this.rebuildAgain) {
        this.rebuildAgain = false;
        this.scheduleResults();
      }
    });
  }

  private async buildResults(): Promise<void> {
    const token = ++this.build;
    const { query, pane } = this.snap;
    const target = this.panes[pane];
    const doc = target.doc;
    if (!doc || !query) return;
    const starts: readonly (readonly number[] | undefined)[] = target.findController.pageMatches ?? [];
    const lengths: readonly (readonly number[] | undefined)[] = target.findController.pageMatchesLength ?? [];
    const pages: number[] = [];
    starts.forEach((m, i) => {
      if (m && m.length) pages.push(i);
    });
    const texts = await Promise.all(pages.map((i) => this.pageText(doc, i)));
    if (token !== this.build || this.snap.query !== query || this.snap.pane !== pane) return;
    const results = pages.flatMap((i, k) => pageResults(i + 1, texts[k], starts[i] ?? [], lengths[i] ?? []));
    this.set({ results, active: this.activeIndex(results) });
  }

  private dispatch(pane: SearchPane, type: "" | "again", query: string, findPrevious: boolean): void {
    const target = this.panes[pane];
    if (!target.doc) return;
    target.eventBus.dispatch("find", { source: target, type, query, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious, matchDiacritics: pane === "right" });
  }

  /** Tìm mới `query` trong `pane`; xóa tô sáng ở khung còn lại. */
  find(query: string, pane: SearchPane): void {
    const other: SearchPane = pane === "left" ? "right" : "left";
    if (this.snap.pane !== pane || !query) this.panes[other].eventBus.dispatch("findbarclose", { source: this.panes[other] });
    if (!query.trim()) return this.clear();
    this.target = null;
    this.build++;
    this.set({ ...IDLE, query, pane, status: "pending" });
    this.dispatch(pane, "", query, false);
  }

  next(): void {
    this.target = null;
    if (this.snap.query) this.dispatch(this.snap.pane, "again", this.snap.query, false);
  }

  prev(): void {
    this.target = null;
    if (this.snap.query) this.dispatch(this.snap.pane, "again", this.snap.query, true);
  }

  /**
   * Tới kết quả thứ `i` của danh sách. Cùng trang với chỗ đang chọn thì bước tới; khác trang thì mở trang đó và tìm lại từ đầu trang
   * (pdf.js bắt đầu ở trang đang xem), rồi bước tới đúng thứ tự trong trang khi pdf.js báo đã chọn.
   */
  select(i: number): void {
    const r = this.snap.results[i];
    const { query, pane } = this.snap;
    const target = this.panes[pane];
    if (!r || !query || !target.doc) return;
    const { pageIdx, matchIdx } = target.findController.selected ?? NONE_SELECTED;
    if (pageIdx === r.page - 1 && matchIdx >= 0) {
      this.target = null;
      this.step(r.index - matchIdx);
      return;
    }
    this.target = r;
    target.viewer.currentPageNumber = r.page;
    this.dispatch(pane, "", query, false);
  }

  private step(delta: number): void {
    for (let k = 0; k < Math.abs(delta); k++) this.dispatch(this.snap.pane, "again", this.snap.query, delta < 0);
  }

  private stepToTarget(): void {
    const r = this.target;
    if (!r) return;
    const { pageIdx, matchIdx } = this.panes[this.snap.pane].findController.selected ?? NONE_SELECTED;
    if (pageIdx !== r.page - 1 || matchIdx < 0) return;
    this.target = null;
    this.step(r.index - matchIdx);
  }

  clear(): void {
    for (const side of ["left", "right"] as const) this.panes[side].eventBus.dispatch("findbarclose", { source: this.panes[side] });
    this.target = null;
    this.build++;
    this.set({ ...IDLE });
  }

  /** Đổi khung tìm kiếm và tìm lại cùng từ khóa. */
  setPane(pane: SearchPane): void {
    const { query } = this.snap;
    this.set({ pane });
    if (query) this.find(query, pane);
  }
}
