// Lớp sáng phía trên text layer của PDF.js (làm sáng chéo theo đoạn, highlight) và các sự kiện bấm/chọn chữ trên hai khung.
//
// - Lớp là một div `pt-layer` trong div của từng trang, `pointer-events: none` nên không chặn việc chọn chữ hay bấm link.
//   Các khung vẽ theo phần trăm của trang nên tự co giãn theo zoom. PDF.js xóa mọi lớp lạ khi dựng lại trang
//   (`PDFPageView.reset`, ví dụ khi đổi zoom), nên lớp được vẽ lại ở mỗi sự kiện `pagerendered`/`textlayerrendered`.
// - Mọi khung của bản đồ đoạn được quy đổi sang khung hiển thị theo góc xoay của trang (`rotateBox`).
import type { Side } from "../translate/assist";
import type { Box, Highlight, ParagraphRecord } from "../translate/sidecar";
import { has, type PageSet } from "./page-set";
import { mergeRects, normalizeRotation, otherSide, rotateBox, type ParagraphMap, type Rotation, type SelectionPart } from "./parmap";
import type { SyncScroll } from "./sync-scroll";
import { cleanText, spansFromTextContent, type PageText } from "./text-locate";
import type { PdfPane } from "./viewer";

/** Một phần của vùng chọn trên một trang, kèm chữ của phần đó. */
export interface SelectionPartText extends SelectionPart {
  text: string;
}

/** Vùng chọn vừa xong trên một khung (nhả chuột). */
export interface PaneSelection {
  /** Bên của vùng chọn; null ở chế độ một khung (bản song ngữ), khi không có bản gốc/bản dịch riêng. */
  side: Side | null;
  /** Chữ đã chọn (gộp khoảng trắng). */
  text: string;
  parts: SelectionPartText[];
  /** Đoạn chứa phần lớn vùng chọn; null khi không có bản đồ hoặc vùng chọn không chạm đoạn nào. */
  paragraph: ParagraphRecord | null;
  /** Khung của vùng chọn trên màn hình (px, theo viewport của cửa sổ), để đặt thanh công cụ và thẻ Explain. */
  anchor: { top: number; bottom: number; left: number; right: number };
}

/** Bấm (không kéo) vào một đoạn: đoạn đó vừa được làm sáng ở cả hai bên. */
export interface ParagraphClick {
  id: string;
  side: Side;
  /** Điểm bấm trên màn hình (px, theo viewport của cửa sổ), để đặt nút "Sửa". */
  x: number;
  y: number;
  /** Điểm bấm nằm trên highlight này (highlight của chính bên đó): giao diện cho bỏ highlight hay mở ghi chú. */
  highlightId?: string;
}

/**
 * Dấu trên đoạn ở bên dịch: edited là đoạn đã sửa tay mà PDF chưa dựng lại (gạch đứt dưới đoạn), rejected là bản sửa bị chốt chặn của lõi
 * từ chối (gạch lượn sóng màu nguy hiểm, kèm nhãn "Bị từ chối" bấm được).
 */
export type ParagraphMark = "edited" | "rejected";

/** Bấm nhãn "Bị từ chối" của một đoạn: `anchor` là khung của nhãn trên màn hình (px, theo viewport của cửa sổ). */
export interface RejectedClick {
  id: string;
  anchor: { top: number; bottom: number; left: number; right: number };
}

/** split: hai khung gốc và dịch, có sáng chéo; single: một khung (chỉ chọn chữ); off: chưa có bản dịch, không làm gì. */
export type OverlayMode = "split" | "single" | "off";

/** Băng "chưa dịch" ở đầu mỗi trang chưa dịch của một bản dịch một phần (khung bản dịch). */
export interface UntranslatedBanner {
  /** Tên chương chứa trang; null khi sách không có mục lục (băng ghi "Trang này chưa dịch"). */
  titleOf(page: number): string | null;
  /** Trang đã nằm trong lần dịch thêm đang chờ hay đang chạy: băng ghi "Đang chờ dịch". */
  queued(page: number): boolean;
  /** Bấm nút của băng: mở hộp Dịch với chương (hay trang) này chọn sẵn. */
  onTranslate(page: number): void;
}

/** PDF.js: `RenderingStates.FINISHED`. */
const RENDER_FINISHED = 3;

interface Active {
  id: string;
  /** Các bên được làm sáng. Bấm vào đoạn: cả hai; bôi đen: chỉ bên kia (bên này đã có vùng chọn). */
  sides: Side[];
}

const CLICK_SLOP_PX = 4;
const FLASH_MS = 1600;
/** Cuộn bằng chương trình gây ra sự kiện scroll; trong khoảng này không coi là người dùng cuộn (không ẩn thanh công cụ). */
const PROGRAMMATIC_SCROLL_MS = 400;

const percent = (v: number) => `${(v * 100).toFixed(3)}%`;

/** Chữ của trang (text content của PDF.js) theo từng tài liệu đang mở; đổi tài liệu thì bỏ. */
type TextCache = WeakMap<object, Map<number, Promise<PageText | null>>>;

export class Overlay {
  private map: ParagraphMap | null = null;
  private mode: OverlayMode = "off";
  private highlights: Highlight[] = [];
  private marks = new Map<string, ParagraphMark>();
  private active: Active | null = null;
  private flashId: string | null = null;
  /** Đoạn vừa được nhảy tới (mục lục, Chat, danh sách cần kiểm tra): nháy sáng một lần ở cả hai bên. */
  private flashParagraphId: string | null = null;
  private pageFlash = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  private rejectedListeners = new Set<(c: RejectedClick) => void>();
  private flashTimer: ReturnType<typeof setTimeout> | undefined;
  private drawn = new Map<PdfPane, Set<number>>();
  private down: { x: number; y: number } | null = null;
  private lastProgrammatic = new Map<PdfPane, number>();
  private selectListeners = new Set<(s: PaneSelection | null) => void>();
  private dismissListeners = new Set<() => void>();
  private jumpListeners = new Set<(side: Side) => void>();
  private clickListeners = new Set<(c: ParagraphClick | null) => void>();
  private textCache: TextCache = new WeakMap();
  private cleanup: (() => void)[] = [];
  private translated: PageSet | null = null;
  private banner: UntranslatedBanner | null = null;
  private bannered = new Set<number>();

  constructor(
    private readonly panes: Record<Side, PdfPane>,
    private readonly sync: SyncScroll,
  ) {
    for (const side of ["src", "dst"] as const) {
      const pane = panes[side];
      this.drawn.set(pane, new Set());
      const redraw = ({ pageNumber }: { pageNumber: number }) => this.drawPage(side, pageNumber);
      pane.eventBus.on("pagerendered", redraw);
      pane.eventBus.on("textlayerrendered", redraw);
      pane.eventBus.on("pagesinit", () => {
        this.drawn.get(pane)!.clear();
        this.redrawAll();
      });
      const el = pane.container;
      const onDown = (e: PointerEvent) => {
        this.down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
      };
      const onClick = (e: MouseEvent) => this.onClick(side, e);
      const onScroll = () => {
        if (performance.now() - (this.lastProgrammatic.get(pane) ?? -Infinity) < PROGRAMMATIC_SCROLL_MS) return;
        this.dismissListeners.forEach((fn) => fn());
      };
      el.addEventListener("pointerdown", onDown);
      el.addEventListener("click", onClick);
      el.addEventListener("scroll", onScroll, { passive: true });
      this.cleanup.push(() => {
        el.removeEventListener("pointerdown", onDown);
        el.removeEventListener("click", onClick);
        el.removeEventListener("scroll", onScroll);
      });
    }
    const onUp = (e: PointerEvent) => {
      // bấm trong thanh công cụ hay thẻ Explain không phải là chọn chữ mới
      if (e.button !== 0 || (e.target as Element | null)?.closest?.(".pt-ui")) return;
      // đợi trình duyệt chốt vùng chọn (nhấp đúp/ba lần chọn từ/dòng sau pointerup)
      requestAnimationFrame(() => this.readSelection());
    };
    document.addEventListener("pointerup", onUp);
    this.cleanup.push(() => document.removeEventListener("pointerup", onUp));
  }

  destroy(): void {
    this.cleanup.forEach((fn) => fn());
    clearTimeout(this.flashTimer);
    this.pageFlash.forEach((timer) => clearTimeout(timer));
  }

  /** Bấm nhãn "Bị từ chối" trên một đoạn của khung bản dịch: giao diện mở thẻ lý do. */
  onRejectedClick(fn: (c: RejectedClick) => void): () => void {
    this.rejectedListeners.add(fn);
    return () => this.rejectedListeners.delete(fn);
  }

  /** Nhận vùng chọn mới (null khi vùng chọn bị bỏ hoặc rỗng). */
  onSelect(fn: (s: PaneSelection | null) => void): () => void {
    this.selectListeners.add(fn);
    return () => this.selectListeners.delete(fn);
  }

  /** Bấm vào một đoạn (đoạn được làm sáng) hoặc ra ngoài đoạn (null). */
  onParagraphClick(fn: (c: ParagraphClick | null) => void): () => void {
    this.clickListeners.add(fn);
    return () => this.clickListeners.delete(fn);
  }

  /** Người dùng cuộn một khung: thanh công cụ bôi đen nên ẩn. */
  onDismiss(fn: () => void): () => void {
    this.dismissListeners.add(fn);
    return () => this.dismissListeners.delete(fn);
  }

  /** Chương trình đưa một bên tới highlight của bên đó (danh sách ghi chú): khung hẹp chỉ hiện một bên thì chuyển sang bên này. */
  onJump(fn: (side: Side) => void): () => void {
    this.jumpListeners.add(fn);
    return () => this.jumpListeners.delete(fn);
  }

  setMode(mode: OverlayMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    if (mode !== "split") this.active = null;
    this.redrawAll();
  }

  getMode(): OverlayMode {
    return this.mode;
  }

  /**
   * Các trang đã dịch của bản dịch đang mở; `null` (cả cuốn, hay chưa có bản dịch) thì không vẽ băng nào. Trang ngoài tập này ở khung bản
   * dịch hiện trang gốc kèm băng báo chưa dịch. Tập này thuộc về bản dịch đang mở: bên gọi đặt lại khi đổi tài liệu hay nạp lại bản dịch.
   */
  setTranslatedPages(pages: PageSet | null, banner: UntranslatedBanner | null = null): void {
    this.translated = pages;
    this.banner = banner;
    this.redrawAll();
  }

  setMap(map: ParagraphMap | null): void {
    this.map = map;
    this.active = null;
    this.redrawAll();
  }

  getMap(): ParagraphMap | null {
    return this.map;
  }

  setHighlights(list: Highlight[]): void {
    this.highlights = list;
    this.redrawAll();
  }

  /** Dấu nhỏ ở góc đoạn bên dịch (mã đoạn → loại dấu). */
  setMarks(marks: ReadonlyMap<string, ParagraphMark>): void {
    const same = marks.size === this.marks.size && [...marks].every(([id, m]) => this.marks.get(id) === m);
    if (same) return;
    this.marks = new Map(marks);
    this.redrawAll();
  }

  /** Tắt làm sáng chéo (Esc, bấm ra ngoài). */
  clearActive(): void {
    if (!this.active) return;
    this.active = null;
    this.redrawAll();
  }

  /**
   * Làm sáng đoạn `id` ở các bên `sides`, và cuộn các bên trong `scroll` để đoạn hiện ra nếu nó đang ngoài màn hình.
   */
  activate(id: string, sides: Side[], scroll: Side[] = []): boolean {
    if (this.mode !== "split" || !this.map?.byId(id)) return false;
    this.active = { id, sides };
    this.redrawAll();
    for (const side of scroll) {
      const place = this.map.place(id, side);
      if (place) this.reveal(side, place.page, place.boxes, true);
    }
    return true;
  }

  /** Nhảy tới một highlight (tab Ghi chú) và nháy nó vài giây. Trả false nếu khung của nó chưa mở. */
  revealHighlight(h: Highlight): boolean {
    const pane = this.mode === "split" ? this.panes[h.side] : this.panes.src;
    if (!pane.doc) return false;
    this.jumpListeners.forEach((fn) => fn(this.mode === "split" ? h.side : "src"));
    const rects = h.rects.length ? h.rects : null;
    if (this.mode === "split") {
      if (rects) this.reveal(h.side, h.page, rects, false);
      else {
        const place = this.map?.place(h.paragraph_id, h.side);
        if (place) this.reveal(h.side, place.page, place.boxes, true);
        else this.goToPage(pane, h.page);
      }
      // bên kia theo tới đoạn tương ứng nếu có bản đồ
      const other = this.map?.place(h.paragraph_id, otherSide(h.side));
      if (other) this.reveal(otherSide(h.side), other.page, other.boxes, true);
    } else this.goToPage(pane, h.page);
    this.flash(h.id);
    return true;
  }

  /** Nhảy tới đoạn (mục lục tự tạo, thẻ trích dẫn trong Chat, danh sách cần kiểm tra), làm sáng nó ở cả hai bên và nháy sáng một lần. */
  revealParagraph(id: string): boolean {
    if (this.mode !== "split" || !this.activate(id, ["src", "dst"], ["src", "dst"])) return false;
    this.flash(null, id);
    return true;
  }

  /** Nháy sáng một lần trang `page` ở các khung đang mở (nhảy tới một mục lục không có đoạn cụ thể). */
  flashPage(page: number): void {
    for (const pane of [this.panes.src, this.panes.dst]) {
      const div = pane.doc ? (pane.viewer.getPageView(page - 1)?.div as HTMLElement | undefined) : undefined;
      if (!div) continue;
      clearTimeout(this.pageFlash.get(div));
      div.classList.remove("pt-page-flash");
      // đọc bố cục để trình duyệt chạy lại hiệu ứng khi nháy cùng trang hai lần liền
      void div.offsetWidth;
      div.classList.add("pt-page-flash");
      this.pageFlash.set(
        div,
        setTimeout(() => {
          div.classList.remove("pt-page-flash");
          this.pageFlash.delete(div);
        }, FLASH_MS),
      );
    }
  }

  private flash(highlightId: string | null, paragraphId: string | null = null): void {
    clearTimeout(this.flashTimer);
    this.flashId = highlightId;
    this.flashParagraphId = paragraphId;
    this.redrawAll();
    this.flashTimer = setTimeout(() => {
      this.flashId = null;
      this.flashParagraphId = null;
      this.redrawAll();
    }, FLASH_MS);
  }

  private goToPage(pane: PdfPane, page: number): void {
    if (pane.doc) pane.viewer.currentPageNumber = Math.min(Math.max(page, 1), pane.viewer.pagesCount);
  }

  /**
   * Đưa các khung `boxes` của trang `page` vào màn hình nếu chưa thấy hết. `mapFrame`: khung ở khung của bản đồ
   * (chưa xoay), cần quy đổi; ngược lại là khung hiển thị.
   */
  private reveal(side: Side, page: number, boxes: Box[], mapFrame: boolean): void {
    const pane = this.panes[side];
    const view = pane.doc ? pane.viewer.getPageView(page - 1) : null;
    if (!view?.div || !boxes.length) return;
    const rotation = normalizeRotation(view.viewport?.rotation ?? 0);
    const shown = mapFrame ? boxes.map((b) => rotateBox(b, rotation)) : boxes;
    const y0 = Math.min(...shown.map((b) => b[1]));
    const y1 = Math.max(...shown.map((b) => b[3]));
    const div = view.div;
    const base = div.offsetTop + div.clientTop;
    const top = base + y0 * div.clientHeight;
    const bottom = base + y1 * div.clientHeight;
    const c = pane.container;
    if (top >= c.scrollTop && bottom <= c.scrollTop + c.clientHeight) return;
    this.lastProgrammatic.set(pane, performance.now());
    this.sync.scrollPane(pane, top - c.clientHeight * 0.25);
  }

  private sideOf(pane: PdfPane): Side {
    return pane === this.panes.src ? "src" : "dst";
  }

  private redrawAll(): void {
    for (const side of ["src", "dst"] as const) {
      const pane = this.panes[side];
      const want = this.pagesWithContent(side);
      const drawn = this.drawn.get(pane)!;
      for (const p of new Set([...drawn, ...want])) this.drawPage(side, p);
    }
    // băng chưa dịch: các trang đã có băng, và các trang đã dựng xong ở khung bản dịch
    const pane = this.panes.dst;
    const rendered = this.wantsBanner() && pane.doc ? Array.from({ length: pane.viewer.pagesCount }, (_, i) => i + 1).filter((p) => pane.viewer.getPageView(p - 1)?.renderingState === RENDER_FINISHED) : [];
    for (const p of new Set([...this.bannered, ...rendered])) this.syncBanner(p);
  }

  private wantsBanner(): boolean {
    return this.mode === "split" && this.translated !== null && this.banner !== null;
  }

  /** Vẽ, cập nhật hay bỏ băng "chưa dịch" của trang `page` ở khung bản dịch. */
  private syncBanner(page: number): void {
    const pane = this.panes.dst;
    const div = (pane.doc ? pane.viewer.getPageView(page - 1)?.div : null) as HTMLDivElement | null | undefined;
    if (!div) {
      this.bannered.delete(page);
      return;
    }
    const existing = div.querySelector<HTMLDivElement>(":scope > .pt-banner");
    const banner = this.banner;
    if (!banner || !this.wantsBanner() || has(this.translated as PageSet, page)) {
      existing?.remove();
      this.bannered.delete(page);
      return;
    }
    // Thẻ giữa trang kiểu `empty` của shadcn, dựng bằng DOM vì nằm trong trang của PDF.js (ngoài React); kiểu ở pdf-layer.css.
    const el = existing ?? document.createElement("div");
    el.className = "pt-banner pt-ui";
    const title = banner.titleOf(page);
    const queued = banner.queued(page);
    const card = document.createElement("div");
    card.className = "pt-banner-card";
    card.setAttribute("role", "note");
    const heading = document.createElement("p");
    heading.className = "pt-banner-title";
    heading.textContent = title ?? `Trang ${page}`;
    const text = document.createElement("p");
    text.className = "pt-banner-text";
    text.textContent = title ? "Chương này chưa dịch" : "Trang này chưa dịch";
    let action: HTMLElement;
    if (queued) {
      action = document.createElement("p");
      action.className = "pt-banner-status";
      action.textContent = "Đang chờ dịch";
    } else {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = title ? "Dịch chương này" : "Dịch trang này";
      button.addEventListener("click", (e) => {
        e.stopPropagation();
        banner.onTranslate(page);
      });
      action = button;
    }
    card.replaceChildren(heading, text, action);
    el.replaceChildren(card);
    if (div.lastElementChild !== el) div.append(el);
    this.bannered.add(page);
  }

  private pagesWithContent(side: Side): Set<number> {
    const pages = new Set<number>();
    if (this.mode !== "split") return pages;
    if (this.active?.sides.includes(side)) {
      const p = this.map?.byId(this.active.id);
      if (p) pages.add(p.page);
    }
    for (const h of this.highlights) {
      if (h.side === side) pages.add(h.page);
      else {
        const p = this.map?.byId(h.paragraph_id);
        if (p) pages.add(p.page);
      }
    }
    if (side === "dst") {
      for (const id of this.marks.keys()) {
        const p = this.map?.byId(id);
        if (p) pages.add(p.page);
      }
    }
    const flashed = this.map?.byId(this.flashParagraphId);
    if (flashed) pages.add(flashed.page);
    return pages;
  }

  /** Các khung cần vẽ trên trang `page` bên `side`, ở khung hiển thị. */
  private boxesFor(side: Side, page: number, rotation: Rotation): { box: Box; cls: string; id?: string }[] {
    const out: { box: Box; cls: string; id?: string }[] = [];
    if (this.mode !== "split") return out;
    const map = this.map;
    for (const h of this.highlights) {
      const flash = h.id === this.flashId ? " pt-flash" : "";
      if (h.side === side && h.page === page) {
        const review = h.needs_review ? " pt-review" : "";
        for (const r of h.rects) out.push({ box: r, cls: `pt-hl pt-color-${h.color}${review}${flash}`, id: h.id });
      } else if (h.side !== side && map) {
        const p = map.byId(h.paragraph_id);
        if (p && p.page === page) for (const b of map.boxes(p, side)) out.push({ box: rotateBox(b, rotation), cls: `pt-hl-soft pt-color-${h.color}${flash}`, id: h.id });
      }
    }
    if (this.active?.sides.includes(side) && map) {
      const p = map.byId(this.active.id);
      const flash = this.flashParagraphId === this.active.id ? " pt-flash" : "";
      if (p && p.page === page) for (const b of map.boxes(p, side)) out.push({ box: rotateBox(b, rotation), cls: `pt-active${flash}` });
    }
    if (side === "dst" && map) {
      for (const [id, kind] of this.marks) {
        const p = map.byId(id);
        if (p && p.page === page) for (const b of map.boxes(p, side)) out.push({ box: rotateBox(b, rotation), cls: `pt-${kind}` });
      }
    }
    return out;
  }

  /** Nhãn "Bị từ chối" ở góc trên trái của đoạn bị từ chối trên trang `page` của khung bản dịch, ở khung hiển thị. */
  private flagsFor(page: number, rotation: Rotation): { id: string; box: Box }[] {
    const map = this.map;
    if (this.mode !== "split" || !map) return [];
    const out: { id: string; box: Box }[] = [];
    for (const [id, kind] of this.marks) {
      const p = map.byId(id);
      const first = kind === "rejected" && p && p.page === page ? map.boxes(p, "dst")[0] : undefined;
      if (first) out.push({ id, box: rotateBox(first, rotation) });
    }
    return out;
  }

  private drawPage(side: Side, page: number): void {
    const pane = this.panes[side];
    const drawn = this.drawn.get(pane)!;
    const view = pane.doc ? pane.viewer.getPageView(page - 1) : null;
    const div = view?.div as HTMLDivElement | undefined;
    if (side === "dst") this.syncBanner(page);
    if (!div) {
      drawn.delete(page);
      return;
    }
    const rotation = normalizeRotation(view?.viewport?.rotation ?? 0);
    if (side === "dst") this.drawFlags(div, page, rotation);
    const boxes = this.boxesFor(side, page, rotation);
    let layer = div.querySelector<HTMLDivElement>(":scope > .pt-layer");
    if (!boxes.length) {
      layer?.remove();
      drawn.delete(page);
      return;
    }
    if (!layer) {
      layer = document.createElement("div");
      layer.className = "pt-layer";
      layer.setAttribute("aria-hidden", "true");
    }
    // luôn đặt cuối để nằm trên text layer (PDF.js có thể chèn lớp mới sau lớp của ta)
    if (div.lastElementChild !== layer) div.append(layer);
    layer.replaceChildren(
      ...boxes.map(({ box, cls, id }) => {
        const el = document.createElement("div");
        el.className = cls;
        if (id) el.dataset.highlight = id;
        el.style.left = percent(box[0]);
        el.style.top = percent(box[1]);
        el.style.width = percent(Math.max(box[2] - box[0], 0));
        el.style.height = percent(Math.max(box[3] - box[1], 0));
        return el;
      }),
    );
    drawn.add(page);
  }

  /**
   * Nhãn "Bị từ chối" trên trang của khung bản dịch: lớp riêng (không `aria-hidden` như lớp sáng, vì nhãn là nút bấm được), mang `pt-ui`
   * để bấm vào không bị coi là chọn chữ hay bấm đoạn.
   */
  private drawFlags(div: HTMLDivElement, page: number, rotation: Rotation): void {
    const flags = this.flagsFor(page, rotation);
    let host = div.querySelector<HTMLDivElement>(":scope > .pt-flags");
    if (!flags.length) {
      host?.remove();
      return;
    }
    if (!host) {
      host = document.createElement("div");
      host.className = "pt-flags pt-ui";
    }
    if (div.lastElementChild !== host) div.append(host);
    host.replaceChildren(
      ...flags.map(({ id, box }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "pt-flag";
        button.dataset.paragraph = id;
        button.textContent = "Bị từ chối";
        button.setAttribute("aria-label", "Chỗ sửa bị từ chối. Xem lý do");
        button.style.left = percent(box[0]);
        button.style.top = percent(box[1]);
        button.addEventListener("click", (e) => {
          e.stopPropagation();
          const r = button.getBoundingClientRect();
          const click: RejectedClick = { id, anchor: { top: r.top, bottom: r.bottom, left: r.left, right: r.right } };
          this.rejectedListeners.forEach((fn) => fn(click));
        });
        return button;
      }),
    );
  }

  /** Điểm bấm (px màn hình) → vị trí chuẩn hóa trên trang. */
  private pointOnPage(pageDiv: HTMLElement, clientX: number, clientY: number): [number, number] {
    const r = pageDiv.getBoundingClientRect();
    return [(clientX - r.left - pageDiv.clientLeft) / (pageDiv.clientWidth || 1), (clientY - r.top - pageDiv.clientTop) / (pageDiv.clientHeight || 1)];
  }

  private onClick(side: Side, e: MouseEvent): void {
    if (this.mode !== "split" || e.button !== 0) return;
    const down = this.down;
    this.down = null;
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_SLOP_PX) return; // kéo để chọn, không phải bấm
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) return; // nhấp đúp/ba lần đã chọn chữ: phần chọn lo
    const target = e.target as Element | null;
    if (target?.closest("a, button, input, textarea, select, .annotationLayer section")) return;
    const pageDiv = target?.closest<HTMLElement>(".page");
    const page = Number(pageDiv?.dataset.pageNumber);
    if (!pageDiv || !page || !this.map) {
      this.clearActive();
      this.clickListeners.forEach((fn) => fn(null));
      return;
    }
    const view = this.panes[side].viewer.getPageView(page - 1);
    const rotation = normalizeRotation(view?.viewport?.rotation ?? 0);
    const [x, y] = this.pointOnPage(pageDiv, e.clientX, e.clientY);
    const highlight = hitHighlight(this.highlights, side, page, x, y);
    const hit = this.map.hitTest(side, page, x, y, rotation) ?? (highlight ? this.map.byId(highlight.paragraph_id) : null);
    if (hit) this.activate(hit.id, ["src", "dst"], [otherSide(side)]);
    else this.clearActive();
    const click = hit ? { id: hit.id, side, x: e.clientX, y: e.clientY, highlightId: highlight?.id } : null;
    this.clickListeners.forEach((fn) => fn(click));
  }

  /** Đọc vùng chọn hiện tại của cửa sổ và báo cho người nghe (null khi rỗng hay nằm ngoài hai khung). */
  readSelection(): void {
    const result = this.mode === "off" ? null : this.currentSelection();
    if (result?.paragraph && result.side && this.mode === "split") this.activate(result.paragraph.id, [otherSide(result.side)], [otherSide(result.side)]);
    this.selectListeners.forEach((fn) => fn(result));
  }

  private currentSelection(): PaneSelection | null {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    const sideEntry = (["src", "dst"] as const).find((s) => this.panes[s].container.contains(range.commonAncestorContainer));
    if (!sideEntry) return null;
    const pane = this.panes[sideEntry];
    const parts = selectionParts(range, (page) => normalizeRotation(pane.viewer.getPageView(page - 1)?.viewport?.rotation ?? 0));
    const text = cleanText(sel.toString());
    if (!text || !parts.length) return null;
    const box = range.getBoundingClientRect();
    const side = this.mode === "split" ? this.sideOf(pane) : null;
    const paragraph = side && this.map ? this.map.fromSelection(side, parts) : null;
    return { side, text, parts, paragraph, anchor: { top: box.top, bottom: box.bottom, left: box.left, right: box.right } };
  }

  /** Chữ của trang `page` (từ 1) bên `side` trong tài liệu đang mở; null nếu chưa mở hay không đọc được. */
  pageText(side: Side, page: number): Promise<PageText | null> {
    const doc = this.panes[side].doc;
    if (!doc || page < 1 || page > doc.numPages) return Promise.resolve(null);
    let perDoc = this.textCache.get(doc);
    if (!perDoc) this.textCache.set(doc, (perDoc = new Map()));
    let cached = perDoc.get(page);
    if (!cached) {
      cached = (async () => {
        const pdfPage = await doc.getPage(page);
        const content = await pdfPage.getTextContent();
        const viewport = pdfPage.getViewport({ scale: 1 });
        return { spans: spansFromTextContent(content.items, viewport), rotation: normalizeRotation(viewport.rotation) };
      })().catch((error) => {
        console.warn(`Không đọc được chữ trang ${page}:`, error);
        return null;
      });
      perDoc.set(page, cached);
    }
    return cached;
  }
}

const HIGHLIGHT_HIT_PAD = 0.002;

/** Highlight của bên `side` trên trang `page` nằm dưới điểm (x, y) chuẩn hóa ở khung hiển thị; cái tạo sau cùng nằm trên cùng. */
export function hitHighlight(list: readonly Highlight[], side: Side, page: number, x: number, y: number): Highlight | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const h = list[i]!;
    if (h.side !== side || h.page !== page) continue;
    if (h.rects.some((r) => x >= r[0] - HIGHLIGHT_HIT_PAD && x <= r[2] + HIGHLIGHT_HIT_PAD && y >= r[1] - HIGHLIGHT_HIT_PAD && y <= r[3] + HIGHLIGHT_HIT_PAD)) return h;
  }
  return null;
}

/**
 * Tách vùng chọn theo trang: với mỗi nút chữ trong text layer nằm trong vùng chọn, lấy các hình chữ nhật của phần được
 * chọn (chỉ nút chữ, không lấy khung của cả phần tử, nên không có hình to bất thường), chuẩn hóa theo div của trang.
 */
export function selectionParts(range: Range, rotationOf: (page: number) => Rotation): SelectionPartText[] {
  const root = range.commonAncestorContainer;
  const walker = document.createTreeWalker(root.nodeType === Node.TEXT_NODE ? root.parentNode! : root, NodeFilter.SHOW_TEXT);
  const byPage = new Map<number, { div: HTMLElement; rects: Box[]; chunks: { text: string; top: number }[] }>();
  for (let node = walker.currentNode.nodeType === Node.TEXT_NODE ? walker.currentNode : walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    const el = node.parentElement;
    if (!el?.closest(".textLayer")) continue;
    const pageDiv = el.closest<HTMLElement>(".page");
    const page = Number(pageDiv?.dataset.pageNumber);
    if (!pageDiv || !page) continue;
    const len = node.textContent?.length ?? 0;
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : len;
    if (end <= start) continue;
    const sub = document.createRange();
    sub.setStart(node, start);
    sub.setEnd(node, end);
    const r = pageDiv.getBoundingClientRect();
    const w = pageDiv.clientWidth || 1;
    const h = pageDiv.clientHeight || 1;
    const entry = byPage.get(page) ?? { div: pageDiv, rects: [], chunks: [] };
    let top = Infinity;
    for (const cr of Array.from(sub.getClientRects())) {
      if (cr.width <= 0 || cr.height <= 0) continue;
      const x0 = (cr.left - r.left - pageDiv.clientLeft) / w;
      const y0 = (cr.top - r.top - pageDiv.clientTop) / h;
      entry.rects.push([x0, y0, x0 + cr.width / w, y0 + cr.height / h].map((v) => Math.min(Math.max(v, 0), 1)) as Box);
      top = Math.min(top, y0);
    }
    entry.chunks.push({ text: (node.textContent ?? "").slice(start, end), top: Number.isFinite(top) ? top : (entry.chunks[entry.chunks.length - 1]?.top ?? 0) });
    byPage.set(page, entry);
  }
  return [...byPage.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([page, e]) => ({ page, rotation: rotationOf(page), rects: mergeRects(e.rects), text: joinChunks(e.chunks) }))
    .filter((p) => p.rects.length > 0 && p.text);
}

/** Ghép chữ của các nút: sang dòng mới thì thêm một khoảng trắng, cùng dòng thì ghép liền (text layer hay tách giữa từ). */
export function joinChunks(chunks: { text: string; top: number }[]): string {
  let out = "";
  let lastTop: number | null = null;
  for (const c of chunks) {
    if (lastTop !== null && Math.abs(c.top - lastTop) > 0.004 && !/\s$/.test(out)) out += " ";
    out += c.text;
    lastTop = c.top;
  }
  return cleanText(out);
}
