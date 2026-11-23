import { useMemo, type ComponentProps, type ReactNode } from "react";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** Hình chữ nhật (px, theo viewport) mà thành phần nổi bám vào: vùng chọn, chỗ vừa bấm (top = bottom, left = right). */
export interface AnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

type PopupProps = Omit<ComponentProps<typeof PopoverContent>, "anchor" | "children" | "positionerClassName">;

interface FloatingProps extends PopupProps {
  anchor: AnchorRect;
  children: ReactNode;
  /** Gọi khi Base UI muốn đổi trạng thái mở; bên ngoài tự quyết đóng hay không (mặc định bỏ qua mọi lý do). */
  onOpenChange?: (open: boolean, reason: string, cancel: () => void) => void;
  /** Có lấy focus khi mở không. Thanh công cụ trên vùng chọn KHÔNG được lấy (sẽ làm mất vùng chọn); ô nhập thì cần. */
  takeFocus?: boolean;
}

/**
 * Thành phần nổi bám vào một vùng chữ nhật trên trang, qua Popover của Base UI với anchor ảo (không có trigger).
 * `open` do bên ngoài điều khiển: thành phần chỉ được dựng khi cha dựng nó. Cả Positioner lẫn Popup mang `pt-ui`, để thả
 * chuột lên chúng không bị `overlay.ts` coi là chọn chữ mới (nó sẽ xóa vùng chọn).
 */
export function Floating({ anchor, children, onOpenChange, takeFocus = false, className, side = "top", align = "center", sideOffset = 8, collisionPadding = { top: 56, left: 8, right: 8, bottom: 8 }, ...popup }: FloatingProps) {
  const { top, bottom, left, right } = anchor;
  // Anchor ảo: Floating UI đọc lại hình chữ nhật mỗi lần cần tính vị trí.
  const virtual = useMemo(() => ({ getBoundingClientRect: () => new DOMRect(left, top, right - left, bottom - top) }), [top, bottom, left, right]);
  return (
    <Popover open modal={false} onOpenChange={(open, details) => onOpenChange?.(open, details.reason, details.cancel)}>
      <PopoverContent
        anchor={virtual}
        side={side}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        positionerClassName="pt-ui"
        initialFocus={takeFocus}
        finalFocus={false}
        className={cn("pt-ui", className)}
        {...popup}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
