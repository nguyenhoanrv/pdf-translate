import { Search } from "./search";
import { createSyncScroll, type SyncScroll } from "./sync-scroll";
import { createPane, type PdfPane } from "./viewer";

export interface ReaderSnapshot {
  /** Trang đang đọc ở khung trái (từ 1) và tổng số trang của khung trái; 0 khi chưa mở gì. */
  page: number;
  pages: number;
  scale: number;
  syncOn: boolean;
  /** Tăng mỗi khi khung trái hoặc phải đổi tài liệu, để giao diện nạp lại mục lục. */
  docs: number;
}

const ZOOM_STEP = 1.1;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 5;

/**
 * Hai khung PDF.js cuộn đồng bộ, một mức zoom chung. Khung trái là khung gốc (hoặc bản dual ở chế độ một khung),
 * khung phải là bản dịch. Mọi thao tác điều hướng và zoom của giao diện đi qua đây.
 */
export class Reader {
  readonly left: PdfPane;
  readonly right: PdfPane;
  readonly sync: SyncScroll;
  readonly search: Search;
  private zoomValue = "page-width";
  private docs = 0;
  private listeners = new Set<() => void>();
  /** PDF.js không chịu hai lần load chồng lên nhau trên cùng một khung: mọi lần mở đi tuần tự. */
  private chain: Promise<unknown> = Promise.resolve();
  private snap: ReaderSnapshot = { page: 0, pages: 0, scale: 1, syncOn: true, docs: 0 };

  constructor(leftEl: HTMLDivElement, rightEl: HTMLDivElement) {
    this.left = createPane(leftEl);
    this.right = createPane(rightEl);
    this.sync = createSyncScroll(this.left, this.right);
    this.search = new Search({ left: this.left, right: this.right });
    this.left.eventBus.on("pagechanging", () => this.refresh());
    this.left.eventBus.on("scalechanging", () => this.refresh());
    this.left.eventBus.on("pagesinit", () => this.refresh());
  }

  private refresh(): void {
    const v = this.left.viewer;
    this.snap = { page: v.pagesCount ? v.currentPageNumber : 0, pages: v.pagesCount, scale: v.currentScale, syncOn: this.sync.enabled, docs: this.docs };
    this.listeners.forEach((fn) => fn());
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): ReaderSnapshot => this.snap;

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.chain.then(job, job);
    this.chain = run.catch(() => undefined);
    return run;
  }

  /** Mở PDF vào khung trái, hoặc đóng khung khi `bytes` là null. */
  openLeft(bytes: Uint8Array | null, page?: number | null): Promise<void> {
    return this.enqueue(async () => {
      if (bytes) await this.left.load(bytes, this.zoomValue);
      else await this.left.close();
      if (bytes && page && page <= this.left.viewer.pagesCount) this.left.viewer.currentPageNumber = page;
      this.alignIfBoth();
      this.docs++;
      this.refresh();
    });
  }

  /** Mở bản dịch vào khung phải, hoặc đóng khung phải khi `bytes` là null. */
  openRight(bytes: Uint8Array | null): Promise<void> {
    return this.enqueue(async () => {
      if (bytes) await this.right.load(bytes, this.zoomValue);
      else await this.right.close();
      this.alignIfBoth();
      this.docs++;
      this.refresh();
    });
  }

  private alignIfBoth(): void {
    if (this.left.doc && this.right.doc) this.sync.align(this.left, this.right);
  }

  /** `value` là giá trị của PDF.js: "page-width", "page-fit" hoặc số tỉ lệ. Áp cho cả hai khung. */
  setZoom(value: string): void {
    this.zoomValue = value;
    for (const pane of [this.left, this.right]) if (pane.doc) pane.viewer.currentScaleValue = value;
    this.alignIfBoth();
    this.refresh();
  }

  zoomBy(direction: 1 | -1): void {
    const next = Math.min(Math.max(this.left.viewer.currentScale * (direction > 0 ? ZOOM_STEP : 1 / ZOOM_STEP), ZOOM_MIN), ZOOM_MAX);
    this.setZoom(String(next));
  }

  /** Nhảy tới trang `page` (từ 1) ở cả hai khung, kể cả khi đang tắt đồng bộ cuộn. */
  goToPage(page: number): void {
    for (const pane of [this.left, this.right]) {
      if (pane.doc) pane.viewer.currentPageNumber = Math.min(Math.max(Math.round(page), 1), pane.viewer.pagesCount);
    }
    this.refresh();
  }

  setSync(on: boolean): void {
    this.sync.setEnabled(on);
    this.refresh();
  }
}
