import type { MouseEvent } from "react";
import type { PaneSelection } from "../pdf/overlay";

interface Props {
  selection: PaneSelection;
  /** Lý do không highlight được (chế độ một khung, ghi chú chưa nạp hoặc file hỏng); null thì bật. */
  highlightBlocked: string | null;
  onHighlight(): void;
  /** Highlight kèm ghi chú: mở ô ghi chú ngay trên trang. */
  onNote(): void;
  onAsk(): void;
  onExplain(): void;
  /** Sửa bản dịch của đoạn chứa vùng chọn; chỉ có khi vùng chọn ở bên dịch và đã có bản đồ đoạn. */
  edit?: { blocked: string | null; onEdit(): void };
}

/** Cao của thanh (px) và khoảng cách tới vùng chọn, để đặt thanh trên hoặc dưới vùng chọn. */
const BAR_H = 36;
const GAP = 8;
/** Vùng chọn sát mép trên hơn chừng này thì thanh nằm dưới vùng chọn (thanh công cụ của app ở trên). */
const TOP_MARGIN = 56;

/** Vị trí (fixed, px) của thanh: giữa vùng chọn theo chiều ngang, trên vùng chọn, hoặc dưới nếu sát mép trên. */
export function toolbarPosition(anchor: PaneSelection["anchor"], viewport: { width: number; height: number }, half = 90): { top: number; left: number; below: boolean } {
  const below = anchor.top - BAR_H - GAP < TOP_MARGIN;
  const top = Math.min(below ? anchor.bottom + GAP : anchor.top - BAR_H - GAP, viewport.height - BAR_H - GAP);
  const center = (anchor.left + anchor.right) / 2;
  const left = Math.min(Math.max(center, half), Math.max(viewport.width - half, half));
  return { top, left, below };
}

const IconHighlight = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M10.5 1.5l4 4-7 7H3.5v-4z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    <path d="M1 15h14" stroke="#f4c430" strokeWidth="2.4" />
  </svg>
);
export const IconNote = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M3 2h10v8.5L9.5 14H3z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    <path d="M9.5 14v-3.5H13M5.5 5.5h5M5.5 8h3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const IconAsk = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M2 3.5A1.5 1.5 0 013.5 2h9A1.5 1.5 0 0114 3.5v6a1.5 1.5 0 01-1.5 1.5H7l-3.5 3v-3h0A1.5 1.5 0 012 9.5z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
  </svg>
);
export const IconEdit = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M2 14l.8-3.4L11 2.4a1.4 1.4 0 012 2L4.8 12.6z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
  </svg>
);
export const IconTrash = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.6 6.5v4.5M9.4 6.5v4.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
export const IconList = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M5.5 4h8M5.5 8h8M5.5 12h8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    <circle cx="2.5" cy="4" r="1" fill="currentColor" />
    <circle cx="2.5" cy="8" r="1" fill="currentColor" />
    <circle cx="2.5" cy="12" r="1" fill="currentColor" />
  </svg>
);
const IconExplain = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M8 1.5l1.6 3.9 3.9 1.6-3.9 1.6L8 12.5 6.4 8.6 2.5 7l3.9-1.6z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    <path d="M13 11.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z" fill="currentColor" />
  </svg>
);

/** Thanh công cụ hiện trên vùng chọn ở khung gốc hay khung dịch: Highlight, Ghi chú, Hỏi, Explain và (bên dịch) Sửa. */
export function SelectionToolbar({ selection, highlightBlocked, onHighlight, onNote, onAsk, onExplain, edit }: Props) {
  const pos = toolbarPosition(selection.anchor, { width: window.innerWidth, height: window.innerHeight });
  // Không để nút lấy focus khi bấm: vùng chọn của trang phải còn nguyên tới lúc xử lý.
  const keep = (e: MouseEvent) => e.preventDefault();
  return (
    <div className="sel-toolbar pt-ui" role="toolbar" aria-label="Thao tác với phần đã chọn" style={{ top: pos.top, left: pos.left }} data-below={pos.below} onMouseDown={keep}>
      <button onClick={onHighlight} disabled={highlightBlocked !== null} title={highlightBlocked ?? "Highlight phần đã chọn"} aria-label="Highlight">
        <IconHighlight />
        <span>Highlight</span>
      </button>
      <button onClick={onNote} disabled={highlightBlocked !== null} title={highlightBlocked ?? "Highlight và viết ghi chú ngay tại đây"} aria-label="Ghi chú">
        <IconNote />
        <span>Ghi chú</span>
      </button>
      <button onClick={onAsk} title="Hỏi về phần đã chọn trong tab Chat" aria-label="Hỏi">
        <IconAsk />
        <span>Hỏi</span>
      </button>
      <button onClick={onExplain} title="Giải thích phần đã chọn" aria-label="Explain">
        <IconExplain />
        <span>Explain</span>
      </button>
      {edit && (
        <button onClick={edit.onEdit} disabled={edit.blocked !== null} title={edit.blocked ?? "Sửa bản dịch của đoạn này"} aria-label="Sửa đoạn">
          <IconEdit />
          <span>Sửa</span>
        </button>
      )}
    </div>
  );
}
