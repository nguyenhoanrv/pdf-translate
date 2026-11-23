import { Overlay } from "./overlay";
import { Search } from "./search";
import { createSyncScroll, getPosition, setPosition, type SyncScroll } from "./sync-scroll";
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

/** Đợi `n` khung hình (bố cục của PDF.js ổn định sau khi đổi tài liệu hay tỉ lệ). */
const frames = (n: number) => new Promise<void>((resolve) => {
  const step = (left: number) => (left <= 0 ? resolve() : requestAnimationFrame(() => step(left - 1)));
  step(n);
});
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
  /** Lớp sáng chéo và highlight, sự kiện bấm và chọn chữ (khung trái là bản gốc, khung phải là bản dịch). */
  readonly overlay: Overlay;
  /** Nhãn của tài liệu đang mở ở khung phải (do bên gọi đặt), để biết khung phải đã là bản dịch mới chưa. */
  rightTag: string | null = null;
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
    this.overlay = new Overlay({ src: this.left, dst: this.right }, this.sync);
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

  /** Mở bản dịch vào khung phải, hoặc đóng khung phải khi `bytes` là null. `tag` gắn nhãn cho tài liệu vừa mở. */
  openRight(bytes: Uint8Array | null, tag: string | null = null): Promise<void> {
    return this.enqueue(async () => {
      this.rightTag = null;
      // Đóng rồi mở lại khung phải (dịch lại, dựng lại) làm nó cuộn về đầu, và PDF.js giữ tỉ lệ cũ dù giá trị vẫn là
      // "page-width". Trong lúc nạp, đồng bộ cuộn bị tắt để khung trái không bị kéo theo; tỉ lệ được áp lại khi bố cục đã
      // ổn định, khung trái giữ chỗ đang đọc, khung phải căn theo nó, rồi mới bật lại đồng bộ.
      const keep = this.left.doc ? getPosition(this.left) : null;
      const syncOn = this.sync.enabled;
      this.sync.enabled = false;
      try {
        if (bytes) {
          await this.right.load(bytes, this.zoomValue);
          await frames(2);
          // cả hai khung cùng một mức zoom (khung trái có thể còn tỉ lệ tính theo bề rộng cũ, ví dụ trước khi mở thanh bên)
          for (const pane of [this.left, this.right]) if (pane.doc) pane.viewer.currentScaleValue = this.zoomValue;
          await frames(1);
        } else await this.right.close();
        if (keep && this.left.doc) setPosition(this.left, keep);
        this.alignIfBoth();
        await frames(1); // sự kiện cuộn do việc nạp gây ra tới khi đồng bộ còn tắt
      } finally {
        this.sync.enabled = syncOn;
      }
      this.rightTag = bytes ? tag : null;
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

  /**
   * Bề rộng của khung đổi (kéo thanh chia, mở hay thu khung phải): áp lại tỉ lệ kiểu "page-width" hoặc "page-fit" cho cả hai
   * khung mà không đổi mức zoom đã chọn. Zoom số (người dùng đã phóng to hay thu nhỏ) thì giữ nguyên.
   */
  relayout(): Promise<void> {
    return this.enqueue(async () => {
      if (this.zoomValue !== "page-width" && this.zoomValue !== "page-fit") return;
      for (const pane of [this.left, this.right]) if (pane.doc) pane.viewer.currentScaleValue = this.zoomValue;
      await frames(1);
      this.alignIfBoth();
      this.refresh();
    });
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

  destroy(): void {
    this.overlay.destroy();
    this.sync.destroy();
  }
}
