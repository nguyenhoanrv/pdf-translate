import type { MouseEvent } from "react";
import type { PaneSelection } from "../pdf/overlay";

interface Props {
  selection: PaneSelection;
  /** Lý do không highlight được (chế độ một khung, ghi chú chưa nạp hoặc file hỏng); null thì bật. */
  highlightBlocked: string | null;
  onHighlight(): void;
  onAsk(): void;
  onExplain(): void;
}

/** Cao của thanh (px) và khoảng cách tới vùng chọn, để đặt thanh trên hoặc dưới vùng chọn. */
const BAR_H = 36;
const GAP = 8;
/** Vùng chọn sát mép trên hơn chừng này thì thanh nằm dưới vùng chọn (thanh công cụ của app ở trên). */
const TOP_MARGIN = 56;

/** Vị trí (fixed, px) của thanh: giữa vùng chọn theo chiều ngang, trên vùng chọn, hoặc dưới nếu sát mép trên. */
export function toolbarPosition(anchor: PaneSelection["anchor"], viewport: { width: number; height: number }): { top: number; left: number; below: boolean } {
  const below = anchor.top - BAR_H - GAP < TOP_MARGIN;
  const top = below ? Math.min(anchor.bottom + GAP, viewport.height - BAR_H - GAP) : anchor.top - BAR_H - GAP;
  const center = (anchor.left + anchor.right) / 2;
  const left = Math.min(Math.max(center, 90), Math.max(viewport.width - 90, 90));
  return { top, left, below };
}

const IconHighlight = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M10.5 1.5l4 4-7 7H3.5v-4z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    <path d="M1 15h14" stroke="#f4c430" strokeWidth="2.4" />
  </svg>
);
const IconAsk = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M2 3.5A1.5 1.5 0 013.5 2h9A1.5 1.5 0 0114 3.5v6a1.5 1.5 0 01-1.5 1.5H7l-3.5 3v-3h0A1.5 1.5 0 012 9.5z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
  </svg>
);
const IconExplain = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M8 1.5l1.6 3.9 3.9 1.6-3.9 1.6L8 12.5 6.4 8.6 2.5 7l3.9-1.6z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    <path d="M13 11.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z" fill="currentColor" />
  </svg>
);

/** Thanh công cụ hiện trên vùng chọn ở khung gốc hay khung dịch: Highlight, Hỏi, Explain. */
export function SelectionToolbar({ selection, highlightBlocked, onHighlight, onAsk, onExplain }: Props) {
  const pos = toolbarPosition(selection.anchor, { width: window.innerWidth, height: window.innerHeight });
  // Không để nút lấy focus khi bấm: vùng chọn của trang phải còn nguyên tới lúc xử lý.
  const keep = (e: MouseEvent) => e.preventDefault();
  return (
    <div className="sel-toolbar pt-ui" role="toolbar" aria-label="Thao tác với phần đã chọn" style={{ top: pos.top, left: pos.left }} data-below={pos.below} onMouseDown={keep}>
      <button onClick={onHighlight} disabled={highlightBlocked !== null} title={highlightBlocked ?? "Highlight phần đã chọn"} aria-label="Highlight">
        <IconHighlight />
        <span>Highlight</span>
      </button>
      <button onClick={onAsk} title="Hỏi về phần đã chọn trong tab Chat" aria-label="Hỏi">
        <IconAsk />
        <span>Hỏi</span>
      </button>
      <button onClick={onExplain} title="Giải thích phần đã chọn" aria-label="Explain">
        <IconExplain />
        <span>Explain</span>
      </button>
    </div>
  );
}
