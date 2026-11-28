import type { PdfPane } from "./viewer";

/** Vị trí đọc: chỉ số trang (từ 0) và phần lẻ trong trang (0 ≤ frac < 1), độc lập với mức zoom của từng khung. */
export interface ReadingPosition {
  page: number;
  frac: number;
}

function pageGeometry(pane: PdfPane, index: number): { top: number; pitch: number } | null {
  const view = pane.viewer.getPageView(index);
  if (!view?.div) return null;
  const top = view.div.offsetTop + view.div.clientTop;
  const next = pane.viewer.getPageView(index + 1);
  const pitch = next?.div ? next.div.offsetTop + next.div.clientTop - top : view.div.offsetHeight + 2 * view.div.clientTop;
  return { top, pitch: Math.max(pitch, 1) };
}

export function getPosition(pane: PdfPane): ReadingPosition {
  const scrollTop = pane.container.scrollTop;
  const count = pane.viewer.pagesCount;
  let page = 0;
  for (let i = 0; i < count; i++) {
    const g = pageGeometry(pane, i);
    if (!g || g.top > scrollTop + 1) break;
    page = i;
  }
  const g = pageGeometry(pane, page);
  if (!g) return { page: 0, frac: 0 };
  return { page, frac: Math.min(Math.max((scrollTop - g.top) / g.pitch, 0), 0.999) };
}

/** Đặt vị trí cuộn của khung theo ReadingPosition và trả về scrollTop thực sau khi trình duyệt chặn biên. */
export function setPosition(pane: PdfPane, pos: ReadingPosition): number {
  const page = Math.min(Math.max(pos.page, 0), Math.max(pane.viewer.pagesCount - 1, 0));
  const g = pageGeometry(pane, page);
  if (!g) return pane.container.scrollTop;
  pane.container.scrollTop = g.top + pos.frac * g.pitch;
  return pane.container.scrollTop;
}

export interface SyncScroll {
  enabled: boolean;
  setEnabled(on: boolean): void;
  /** Kéo `follower` về đúng vị trí của `leader` ngay lập tức (dùng sau khi mở tài liệu hoặc đổi zoom). */
  align(leader: PdfPane, follower: PdfPane): void;
  /**
   * Cuộn một khung tới `top` bằng chương trình (ví dụ đưa đoạn tương ứng vào màn hình) mà KHÔNG kéo khung kia theo:
   * scroll của chính lần đặt này được nhận là dội lại và bỏ qua, nên không có vòng phản hồi.
   */
  scrollPane(pane: PdfPane, top: number): void;
  destroy(): void;
}

/**
 * Đồng bộ cuộn hai khung theo (trang, phần lẻ). Chống vòng lặp phản hồi bằng cách nhớ scrollTop mà chính ta vừa đặt
 * cho khung đích: sự kiện scroll của khung đích có đúng giá trị đó là dội lại của ta nên bị bỏ qua, còn mọi giá trị
 * khác là người dùng cuộn thật. Mỗi khung gom sự kiện theo requestAnimationFrame.
 */
export function createSyncScroll(a: PdfPane, b: PdfPane): SyncScroll {
  const expected = new Map<PdfPane, number>();
  const scheduled = new Set<PdfPane>();
  const state: SyncScroll = {
    enabled: true,
    setEnabled(on) {
      state.enabled = on;
      if (on) state.align(a, b);
    },
    align(leader, follower) {
      expected.set(follower, setPosition(follower, getPosition(leader)));
    },
    scrollPane(pane, top) {
      const before = pane.container.scrollTop;
      pane.container.scrollTop = Math.max(0, top);
      if (Math.abs(pane.container.scrollTop - before) >= 1) expected.set(pane, pane.container.scrollTop);
    },
    destroy() {
      for (const pane of [a, b]) pane.container.removeEventListener("scroll", handlers.get(pane)!);
    },
  };

  const handlers = new Map<PdfPane, () => void>();
  for (const [source, target] of [[a, b], [b, a]] as const) {
    const onScroll = () => {
      if (!state.enabled) return;
      const echo = expected.get(source);
      if (echo !== undefined && Math.abs(source.container.scrollTop - echo) < 1) {
        expected.delete(source);
        return;
      }
      expected.delete(source);
      if (scheduled.has(source)) return;
      scheduled.add(source);
      requestAnimationFrame(() => {
        scheduled.delete(source);
        if (state.enabled) state.align(source, target);
      });
    };
    handlers.set(source, onScroll);
    source.container.addEventListener("scroll", onScroll, { passive: true });
  }
  return state;
}
