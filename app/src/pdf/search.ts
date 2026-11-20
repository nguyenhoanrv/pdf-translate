import type { PdfPane } from "./viewer";

export type SearchPane = "left" | "right";

/** Giá trị của `FindState` trong pdf.js. */
const FIND_NOT_FOUND = 1;
const FIND_PENDING = 3;

export interface SearchSnapshot {
  query: string;
  pane: SearchPane;
  current: number;
  total: number;
  /** pending: đang đếm; found; empty: không có kết quả; idle: chưa tìm. */
  status: "idle" | "pending" | "found" | "empty";
}

interface MatchesCount {
  current: number;
  total: number;
}

/**
 * Tìm kiếm trên viewer của khung được chọn. Khung kia theo trang kết quả nhờ đồng bộ cuộn.
 * Khung dịch khớp đúng dấu tiếng Việt (chú ý khác chủ y); khung gốc dùng cách khớp mặc định của pdf.js.
 */
export class Search {
  private snap: SearchSnapshot = { query: "", pane: "right", current: 0, total: 0, status: "idle" };
  private listeners = new Set<() => void>();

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
    this.set({ current: count.current, total: count.total, status });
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
    this.set({ query, pane, current: 0, total: 0, status: "pending" });
    this.dispatch(pane, "", query, false);
  }

  next(): void {
    if (this.snap.query) this.dispatch(this.snap.pane, "again", this.snap.query, false);
  }

  prev(): void {
    if (this.snap.query) this.dispatch(this.snap.pane, "again", this.snap.query, true);
  }

  clear(): void {
    for (const side of ["left", "right"] as const) this.panes[side].eventBus.dispatch("findbarclose", { source: this.panes[side] });
    this.set({ query: "", current: 0, total: 0, status: "idle" });
  }

  /** Đổi khung tìm kiếm và tìm lại cùng từ khóa. */
  setPane(pane: SearchPane): void {
    const { query } = this.snap;
    this.set({ pane });
    if (query) this.find(query, pane);
  }
}
