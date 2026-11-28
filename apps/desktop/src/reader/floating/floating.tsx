import { X } from "lucide-react";
import { useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { collisionPadding, EDGE, isCompact, placeCard, topLimit, virtualAnchor, type AnchorRect } from "./anchor";

/** Phần chi tiết của Base UI khi nó muốn đóng một popover hay ngăn kéo (đủ để quyết định và cho Esc đi tiếp). */
interface ChangeDetails {
  reason: string;
  event: Event;
  cancel(): void;
  allowPropagation(): void;
}

/**
 * Bộ quyết định đóng dùng chung: Esc đóng (khi có `onEscape`), mọi lý do khác (bấm ra ngoài, mất focus) bị bỏ qua để không mất
 * câu trả lời đang chạy hay chữ đang gõ. Base UI nghe Esc trên document và mặc định chặn phím (preventDefault,
 * stopPropagation), nên bộ nghe Esc toàn cục trên window (xóa vùng chọn, tắt làm sáng chéo, thoát Tập trung) sẽ không thấy nó:
 * cho phím đi tiếp. Không còn bị chặn nên cùng một phím có thể tới Base UI hai lần (popup rồi document): chỉ xử lý một lần.
 */
function useCloseRule(onEscape?: () => void) {
  const handled = useRef<Event | null>(null);
  return (_open: boolean, details: ChangeDetails) => {
    if (details.reason !== "escape-key") {
      details.cancel();
      return;
    }
    details.allowPropagation();
    details.cancel();
    if (handled.current === details.event) return;
    handled.current = details.event;
    onEscape?.();
  };
}

type PopupProps = Omit<ComponentProps<typeof PopoverContent>, "anchor" | "children" | "positionerClassName">;

interface FloatingProps extends PopupProps {
  anchor: AnchorRect;
  children: ReactNode;
}

/**
 * Thanh nổi bám vào một vùng trên trang, qua Popover của Base UI với anchor ảo (không có trigger), không lấy focus (lấy focus
 * sẽ làm mất vùng chọn của trang). Chỉ đóng khi cha thôi dựng nó; Esc vẫn đi tiếp tới bộ nghe toàn cục. Cả Positioner lẫn Popup
 * mang `pt-ui`, để thả chuột lên chúng không bị `overlay.ts` coi là chọn chữ mới.
 */
export function Floating({ anchor, children, className, side = "top", align = "center", sideOffset = 8, ...popup }: FloatingProps) {
  const { top, bottom, left, right } = anchor;
  const virtual = useMemo(() => virtualAnchor({ top, bottom, left, right }), [top, bottom, left, right]);
  const [padding] = useState(() => collisionPadding(topLimit()));
  const onOpenChange = useCloseRule();
  return (
    <Popover open modal={false} onOpenChange={onOpenChange}>
      <PopoverContent anchor={virtual} side={side} align={align} sideOffset={sideOffset} collisionPadding={padding} positionerClassName="pt-ui" initialFocus={false} finalFocus={false} className={cn("pt-ui", className)} {...popup}>
        {children}
      </PopoverContent>
    </Popover>
  );
}

interface CardProps {
  anchor: AnchorRect;
  /** Tên của hộp thoại cho trình đọc màn hình. */
  label: string;
  title: ReactNode;
  /** Đổi giá trị này thì vị trí được tính lại (ví dụ khi câu trả lời vừa chạy xong). */
  layoutKey?: unknown;
  onClose(): void;
  children: ReactNode;
  className?: string;
  /** Chiều cao ước chừng của thẻ, để chọn hướng mở (px). */
  estimatedHeight?: number;
  /** Lấy focus khi mở (ô nhập của thẻ Ghi chú); thẻ Giải thích không lấy để khỏi cuộn trang. */
  takeFocus?: boolean;
  onKeyDown?: ComponentProps<"div">["onKeyDown"];
  "data-status"?: string;
}

/**
 * Thẻ nổi (Giải thích, Ghi chú): popover bám vào vùng neo, hướng mở chốt một lần lúc mở; cửa sổ ≤560px thì là ngăn kéo trượt lên
 * từ đáy. Đóng bằng ✕ hoặc Esc; bấm ra ngoài không đóng. Mọi lớp mang `pt-ui`.
 */
export function FloatingCard({ anchor, label, title, layoutKey, onClose, children, className, estimatedHeight = 320, takeFocus = false, onKeyDown, ...data }: CardProps) {
  const [compact] = useState(isCompact);
  const [limit] = useState(topLimit);
  const [placement] = useState(() => placeCard(anchor, estimatedHeight, limit));
  const { top, bottom, left, right } = anchor;
  // anchor mới (cùng hình) khi `layoutKey` đổi: Floating UI tính lại vị trí theo cỡ hiện tại của thẻ
  const virtual = useMemo(() => virtualAnchor({ top, bottom, left, right }), [top, bottom, left, right, layoutKey]);
  const onOpenChange = useCloseRule(onClose);
  const close = (
    <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Đóng" title="Đóng (Esc)">
      <X />
    </Button>
  );

  if (compact)
    return (
      <Drawer open modal={false} onOpenChange={onOpenChange}>
        <DrawerContent className="pt-ui" role="dialog" aria-label={label} onKeyDown={onKeyDown} {...data}>
          <DrawerHeader className="flex-row items-center justify-between text-left">
            <DrawerTitle className="flex items-center gap-2 text-sm">{title}</DrawerTitle>
            {close}
          </DrawerHeader>
          <div className={cn("flex min-h-0 flex-col gap-2.5 overflow-y-auto px-4 pt-2 pb-4", className)}>{children}</div>
        </DrawerContent>
      </Drawer>
    );

  return (
    <Popover open modal={false} onOpenChange={onOpenChange}>
      <PopoverContent
        anchor={virtual}
        side={placement.side}
        align="center"
        sideOffset={EDGE}
        collisionPadding={collisionPadding(limit)}
        collisionAvoidance={{ side: "none", align: "shift" }}
        positionerClassName="pt-ui"
        initialFocus={takeFocus}
        finalFocus={false}
        role="dialog"
        aria-label={label}
        onKeyDown={onKeyDown}
        style={{ maxHeight: placement.maxHeight }}
        className={cn("pt-ui w-[min(380px,calc(100vw-16px))] overflow-y-auto", className)}
        {...data}
      >
        <header className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-medium">{title}</h3>
          {close}
        </header>
        {children}
      </PopoverContent>
    </Popover>
  );
}
