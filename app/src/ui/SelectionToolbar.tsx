import { Highlighter, MessageSquare, Pencil, Sparkles, StickyNote } from "lucide-react";
import type { MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import type { PaneSelection } from "../pdf/overlay";
import { Floating } from "./floating";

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

/** Thanh công cụ hiện trên vùng chọn ở khung gốc hay khung dịch: Highlight, Ghi chú, Hỏi, Explain và (bên dịch) Sửa. */
export function SelectionToolbar({ selection, highlightBlocked, onHighlight, onNote, onAsk, onExplain, edit }: Props) {
  // Không để nút lấy focus khi bấm: vùng chọn của trang phải còn nguyên tới lúc xử lý.
  const keep = (e: MouseEvent) => e.preventDefault();
  return (
    <Floating anchor={selection.anchor} role="toolbar" aria-label="Thao tác với phần đã chọn" className="w-auto flex-row gap-0.5 p-1" onMouseDown={keep}>
      <Button variant="ghost" size="sm" onClick={onHighlight} disabled={highlightBlocked !== null} title={highlightBlocked ?? "Highlight phần đã chọn"} aria-label="Highlight">
        <Highlighter />
        Highlight
      </Button>
      <Button variant="ghost" size="sm" onClick={onNote} disabled={highlightBlocked !== null} title={highlightBlocked ?? "Highlight và viết ghi chú ngay tại đây"} aria-label="Ghi chú">
        <StickyNote />
        Ghi chú
      </Button>
      <Button variant="ghost" size="sm" onClick={onAsk} title="Hỏi về phần đã chọn trong tab Chat" aria-label="Hỏi">
        <MessageSquare />
        Hỏi
      </Button>
      <Button variant="ghost" size="sm" onClick={onExplain} title="Giải thích phần đã chọn" aria-label="Explain">
        <Sparkles />
        Explain
      </Button>
      {edit && (
        <Button variant="ghost" size="sm" onClick={edit.onEdit} disabled={edit.blocked !== null} title={edit.blocked ?? "Sửa bản dịch của đoạn này"} aria-label="Sửa đoạn">
          <Pencil />
          Sửa
        </Button>
      )}
    </Floating>
  );
}
