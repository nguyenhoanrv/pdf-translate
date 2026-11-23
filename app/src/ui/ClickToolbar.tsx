import { List, Pencil, StickyNote, Trash2 } from "lucide-react";
import { useEffect, useState, type MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import type { Highlight } from "../translate/sidecar";
import { Floating } from "./floating";


interface Props {
  /** Điểm bấm trên màn hình (px, theo viewport), nơi đặt thanh công cụ. */
  x: number;
  y: number;
  /** Nút "Sửa đoạn" (đoạn bên dịch); null thì không hiện. `blocked` là lý do đang khóa. */
  edit: { blocked: string | null; onEdit(): void } | null;
  /** Highlight dưới chỗ bấm; null thì không hiện nút bỏ highlight và nút danh sách. */
  highlight: Highlight | null;
  onRemove(id: string): void;
  /** Mở ô ghi chú ngay trên trang cho highlight dưới chỗ bấm. */
  onNote(id: string): void;
  onList(): void;
}

/**
 * Thanh công cụ nổi ngay chỗ vừa bấm trên trang, cùng kiểu với thanh khi bôi chữ: "Sửa đoạn" cho đoạn bên dịch,
 * "Ghi chú", "Bỏ highlight" và "Danh sách" khi bấm vào highlight. Highlight có ghi chú phải bấm "Bỏ highlight" hai lần,
 * vì bỏ nó là mất cả ghi chú.
 */
export function ClickToolbar({ x, y, edit, highlight, onRemove, onNote, onList }: Props) {
  const [armed, setArmed] = useState(false);
  // đổi sang highlight khác (hoặc highlight biến mất) thì phải xác nhận lại từ đầu
  useEffect(() => setArmed(false), [highlight?.id]);
  if (!edit && !highlight) return null;
  const hasNote = !!highlight?.note?.trim();
  // Không để nút lấy focus khi bấm (giữ vùng chọn/đoạn đang sáng).
  const keep = (e: MouseEvent) => e.preventDefault();
  return (
    <Floating anchor={{ top: y, bottom: y, left: x, right: x }} role="toolbar" aria-label="Thao tác với chỗ vừa bấm" className="w-auto flex-row gap-0.5 p-1" onMouseDown={keep}>
      {edit && (
        <Button variant="ghost" size="sm" onClick={edit.onEdit} disabled={edit.blocked !== null} title={edit.blocked ?? "Sửa bản dịch của đoạn này"}>
          <Pencil />
          Sửa đoạn
        </Button>
      )}
      {highlight && (
        <>
          <Button variant="ghost" size="sm" onClick={() => onNote(highlight.id)} title={hasNote ? "Sửa ghi chú của highlight này" : "Thêm ghi chú cho highlight này"}>
            <StickyNote />
            {hasNote ? "Sửa ghi chú" : "Ghi chú"}
          </Button>
          <Button
            variant={armed ? "destructive" : "ghost"}
            size="sm"
            onClick={() => (hasNote && !armed ? setArmed(true) : onRemove(highlight.id))}
            title={hasNote ? "Highlight này có ghi chú; bấm hai lần để bỏ cả ghi chú" : "Bỏ highlight này"}
            data-armed={armed}
          >
            <Trash2 />
            {armed ? "Bỏ cả ghi chú?" : "Bỏ highlight"}
          </Button>
          <Button variant="ghost" size="sm" onClick={onList} title="Xem danh sách highlight và ghi chú">
            <List />
            Danh sách
          </Button>
        </>
      )}
    </Floating>
  );
}
