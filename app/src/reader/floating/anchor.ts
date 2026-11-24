// Vị trí của thanh nổi và thẻ nổi trên trang: hình chữ nhật neo (theo viewport), mép trên được phép dùng (dưới thanh tiêu đề),
// hướng mở chốt một lần lúc mở, và cửa sổ hẹp thì thẻ thành ngăn kéo từ đáy.

/** Hình chữ nhật (px, theo viewport) mà thành phần nổi bám vào: vùng chọn, chỗ vừa bấm (top = bottom, left = right). */
export interface AnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Cửa sổ hẹp hơn mức này thì thẻ Giải thích và Ghi chú trượt lên từ đáy (mục 8 của design/redesign-report.md). */
export const COMPACT_QUERY = "(max-width: 559.98px)";

/** Khoảng cách giữ với mép cửa sổ và với vùng neo (px). */
export const EDGE = 8;

/** Thẻ không bao giờ thấp hơn chừng này, kể cả khi chỗ trống ít hơn (px). */
const MIN_CARD_HEIGHT = 160;

export const isCompact = (): boolean => typeof window.matchMedia === "function" && window.matchMedia(COMPACT_QUERY).matches;

/** Anchor ảo cho Base UI: Floating UI đọc lại hình chữ nhật mỗi lần tính vị trí. */
export function virtualAnchor({ top, bottom, left, right }: AnchorRect): { getBoundingClientRect(): DOMRect } {
  return { getBoundingClientRect: () => new DOMRect(left, top, right - left, bottom - top) };
}

/** Điểm bấm thành hình chữ nhật rỗng. */
export const pointAnchor = (x: number, y: number): AnchorRect => ({ top: y, bottom: y, left: x, right: x });

/**
 * Mép dưới của thanh tiêu đề đang hiện (px, theo viewport); 0 khi không có (chế độ Tập trung). Thành phần nổi không được
 * nằm đè lên thanh tiêu đề.
 */
export function topLimit(doc: Document = document): number {
  for (const header of doc.querySelectorAll<HTMLElement>("header")) {
    const r = header.getBoundingClientRect();
    if (r.height > 0 && r.top <= EDGE) return Math.max(0, r.bottom);
  }
  return 0;
}

/** Khoảng đệm khi tránh mép: phía trên tính từ mép dưới thanh tiêu đề. */
export const collisionPadding = (limit: number) => ({ top: limit + EDGE, left: EDGE, right: EDGE, bottom: EDGE });

export interface Placement {
  side: "top" | "bottom";
  /** Chiều cao tối đa của thẻ ở hướng đã chọn, để thẻ dài thêm (câu trả lời đang chạy) không tràn khỏi cửa sổ. */
  maxHeight: number;
}

/**
 * Hướng mở của thẻ, chốt một lần lúc mở: phía trên nếu đủ chỗ cho `needed` px hoặc phía trên rộng hơn phía dưới, không thì
 * phía dưới. Mép gần vùng neo đứng yên nên phần dài thêm lan ra xa chữ đang chọn thay vì che nó, và thẻ không nhảy qua lại.
 */
export function placeCard(anchor: AnchorRect, needed: number, limit: number, viewportHeight: number = window.innerHeight): Placement {
  const above = anchor.top - limit - EDGE;
  const below = viewportHeight - anchor.bottom - EDGE;
  if (above >= needed + EDGE || above > below) return { side: "top", maxHeight: Math.max(MIN_CARD_HEIGHT, above - 2 * EDGE) };
  return { side: "bottom", maxHeight: Math.max(MIN_CARD_HEIGHT, below - 2 * EDGE) };
}

/** Khung bao các ô sáng của highlight `id` đang vẽ trên trang; null khi trang của nó chưa vẽ. */
export function highlightRect(id: string, doc: Document = document): AnchorRect | null {
  let out: AnchorRect | null = null;
  for (const el of doc.querySelectorAll<HTMLElement>(`[data-highlight="${CSS.escape(id)}"]`)) {
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    out = out ? { top: Math.min(out.top, r.top), bottom: Math.max(out.bottom, r.bottom), left: Math.min(out.left, r.left), right: Math.max(out.right, r.right) } : { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  }
  return out;
}

/** Giữa cửa sổ, dưới thanh tiêu đề: chỗ neo khi không biết highlight nằm đâu trên màn hình. */
export const centerAnchor = (): AnchorRect => pointAnchor(window.innerWidth / 2, Math.max(topLimit() + 120, window.innerHeight / 3));
