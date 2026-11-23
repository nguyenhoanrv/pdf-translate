import { useEffect, useState, type MouseEvent } from "react";
import type { Highlight } from "../translate/sidecar";
import { IconEdit, IconList, IconNote, IconTrash, toolbarPosition } from "./SelectionToolbar";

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

/** Nửa bề rộng lớn nhất của thanh (px), để thanh không tràn khỏi mép cửa sổ. */
const HALF_WIDTH = 220;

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
  const pos = toolbarPosition({ top: y, bottom: y, left: x, right: x }, { width: window.innerWidth, height: window.innerHeight }, HALF_WIDTH);
  // Không để nút lấy focus khi bấm (giữ vùng chọn/đoạn đang sáng).
  const keep = (e: MouseEvent) => e.preventDefault();
  return (
    <div className="sel-toolbar pt-ui" role="toolbar" aria-label="Thao tác với chỗ vừa bấm" style={{ top: pos.top, left: pos.left }} data-below={pos.below} onMouseDown={keep}>
      {edit && (
        <button onClick={edit.onEdit} disabled={edit.blocked !== null} title={edit.blocked ?? "Sửa bản dịch của đoạn này"}>
          <IconEdit />
          <span>Sửa đoạn</span>
        </button>
      )}
      {highlight && (
        <>
          <button onClick={() => onNote(highlight.id)} title={hasNote ? "Sửa ghi chú của highlight này" : "Thêm ghi chú cho highlight này"}>
            <IconNote />
            <span>{hasNote ? "Sửa ghi chú" : "Ghi chú"}</span>
          </button>
          <button
            onClick={() => (hasNote && !armed ? setArmed(true) : onRemove(highlight.id))}
            title={hasNote ? "Highlight này có ghi chú; bấm hai lần để bỏ cả ghi chú" : "Bỏ highlight này"}
            data-armed={armed}
          >
            <IconTrash />
            <span>{armed ? "Bỏ cả ghi chú?" : "Bỏ highlight"}</span>
          </button>
          <button onClick={onList} title="Xem danh sách highlight và ghi chú">
            <IconList />
            <span>Danh sách</span>
          </button>
        </>
      )}
    </div>
  );
}
