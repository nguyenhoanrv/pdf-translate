import { MessageSquare, Pencil, Sparkles, StickyNote } from "lucide-react";
import type { MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import type { HighlightColor } from "../../translate/sidecar";
import type { AnchorRect } from "./anchor";
import { Floating } from "./floating";
import { HIGHLIGHT_META } from "./highlight-colors";

/** Nút có thể bị khóa: `blocked` là lý do (hiện ở tooltip), null thì bấm được. */
export interface Gate {
  blocked: string | null;
}

export interface SelectionActions {
  /** Lý do không highlight hay ghi chú được (một khung, ghi chú chưa nạp, file hỏng); null thì bật. */
  highlightBlocked: string | null;
  /** Màu dùng gần nhất: phím H dùng màu này, ô của nó có viền. */
  lastColor: HighlightColor;
  onHighlight(color: HighlightColor): void;
  onNote(): void;
  onExplain(): void;
  onAsk(): void;
}

interface Props {
  anchor: AnchorRect;
  /** Có khi bôi chọn: ô màu, Ghi chú, Giải thích, Hỏi. Không có khi chỉ bấm vào một đoạn. */
  selection?: SelectionActions;
  /** Sửa bản dịch của đoạn (chỉ bên bản dịch). */
  edit?: Gate & { onEdit(): void };
}

/**
 * Thanh nổi duy nhất trên trang: khi bôi chọn (4 ô màu highlight, Ghi chú, Giải thích, Hỏi, và Sửa bản dịch bên bản dịch) và
 * khi bấm một đoạn bên bản dịch (Sửa bản dịch). Nút không lấy focus khi bấm để vùng chọn của trang còn nguyên tới lúc xử lý.
 * Cửa sổ hẹp thì các nút tự xuống dòng.
 */
export function SelectionBar({ anchor, selection, edit }: Props) {
  if (!selection && !edit) return null;
  const keep = (e: MouseEvent) => e.preventDefault();
  const hlBlocked = selection?.highlightBlocked ?? null;
  return (
    <Floating
      anchor={anchor}
      role="toolbar"
      aria-label={selection ? "Thao tác với đoạn đã chọn" : "Thao tác với đoạn vừa bấm"}
      className="w-auto max-w-[calc(100vw-16px)] flex-row flex-wrap items-center gap-0.5 p-1"
      onMouseDown={keep}
    >
      {selection && (
        <>
          <div role="group" aria-label="Highlight theo màu" className="flex items-center gap-0.5 px-0.5">
            {HIGHLIGHT_META.map(({ color, name, meaning, swatch }) => {
              const last = color === selection.lastColor;
              return (
                <Button
                  key={color}
                  variant="ghost"
                  size="icon-sm"
                  data-color={color}
                  data-last={last}
                  disabled={hlBlocked !== null}
                  aria-label={`Highlight ${name}: ${meaning}`}
                  title={hlBlocked ?? (last ? `${meaning} (H)` : meaning)}
                  onClick={() => selection.onHighlight(color)}
                >
                  <span aria-hidden className={cn("size-4 rounded-full ring-1 ring-foreground/20", swatch, last && "ring-2 ring-foreground/60")} />
                </Button>
              );
            })}
          </div>
          <Separator orientation="vertical" className="mx-0.5 h-5" />
          <Button variant="ghost" size="sm" onClick={selection.onNote} disabled={hlBlocked !== null} title={hlBlocked ?? "Highlight và viết ghi chú (N)"}>
            <StickyNote />
            Ghi chú
          </Button>
          <Separator orientation="vertical" className="mx-0.5 h-5" />
          <Button variant="ghost" size="sm" onClick={selection.onExplain} title="Giải thích phần đã chọn (E)">
            <Sparkles />
            Giải thích
          </Button>
          <Button variant="ghost" size="sm" onClick={selection.onAsk} title="Hỏi AI về phần đã chọn trong tab Hỏi AI">
            <MessageSquare />
            Hỏi
          </Button>
        </>
      )}
      {edit && (
        <>
          {selection && <Separator orientation="vertical" className="mx-0.5 h-5" />}
          <Button variant="ghost" size="sm" onClick={edit.onEdit} disabled={edit.blocked !== null} title={edit.blocked ?? "Sửa bản dịch của đoạn này"}>
            <Pencil />
            Sửa bản dịch
          </Button>
        </>
      )}
    </Floating>
  );
}
