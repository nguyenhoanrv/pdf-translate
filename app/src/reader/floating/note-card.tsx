import { zodResolver } from "@hookform/resolvers/zod";
import { Copy, MessageSquare, PanelRight, Pencil, Sparkles, StickyNote, Trash2 } from "lucide-react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useId, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { MAX_NOTE } from "../../state/notes";
import type { HighlightColor } from "../../translate/sidecar";
import type { AnchorRect } from "./anchor";
import { FloatingCard } from "./floating";
import { HIGHLIGHT_META, meaningOf } from "./highlight-colors";
import type { Gate } from "./selection-bar";
import { keyHint } from "@/lib/platform";

/** Thao tác với một highlight đã có (thẻ mở khi bấm vào highlight trên trang). */
export interface HighlightTools {
  onCopy(): void;
  onExplain(): void;
  onAsk(): void;
  /** Sửa bản dịch của đoạn chứa highlight; chỉ có với highlight bên bản dịch. */
  edit?: Gate & { onEdit(): void };
  onOpenNotes(): void;
  onRemove(): void;
}

interface Props {
  anchor: AnchorRect;
  /** Chữ được highlight, hiện ngắn ở đầu thẻ. */
  quote: string;
  color: HighlightColor;
  /** Ghi chú đang có; rỗng khi thêm mới. */
  initial?: string;
  /** Có khi thẻ mở cho một highlight đã có: đổi màu áp ngay, có các nút thao tác và Bỏ highlight. */
  tools?: HighlightTools;
  /** Đổi màu của highlight đã có (áp ngay trên trang và trong tab Ghi chú). */
  onColor?(color: HighlightColor): void;
  /** Lưu; trả lý do nếu không lưu được (thẻ vẫn mở để không mất chữ). */
  onSave(note: string, color: HighlightColor): Promise<string | null> | string | null;
  onClose(): void;
}

const noteSchema = z.object({ note: z.string().max(MAX_NOTE, `Ghi chú dài tối đa ${MAX_NOTE} ký tự`) });

/**
 * Thẻ Ghi chú: thêm ghi chú cho chỗ vừa bôi chọn (tạo highlight với màu đã chọn) hoặc xem và sửa một highlight đã có (đổi màu,
 * ghi chú, Sao chép, Giải thích, Hỏi, Sửa bản dịch, Mở trong tab Ghi chú, Bỏ highlight). Cmd+Enter lưu; Esc và ✕ đóng không lưu;
 * bấm ra ngoài không đóng.
 */
export function NoteCard({ anchor, quote, color: initialColor, initial = "", tools, onColor, onSave, onClose }: Props) {
  const [color, setColor] = useState(initialColor);
  const textId = useId();
  const { control, handleSubmit, setError, clearErrors, formState } = useForm({ resolver: zodResolver(noteSchema), defaultValues: { note: initial } });
  const note = useWatch({ control, name: "note" });
  const existing = !!tools;
  // highlight mới lưu được cả khi chưa gõ gì (chỉ highlight); highlight đã có thì phải sửa ghi chú (màu áp ngay)
  const canSave = !formState.isSubmitting && (!existing || note.trim() !== initial.trim());

  const save = handleSubmit(async (v) => {
    const reason = await onSave(v.note, color);
    if (reason) setError("root", { message: reason });
    else onClose();
  });

  const pick = (next: HighlightColor) => {
    setColor(next);
    onColor?.(next);
  };

  return (
    <FloatingCard
      anchor={anchor}
      label={existing ? "Highlight" : "Thêm ghi chú"}
      title={
        <>
          <StickyNote className="size-4" />
          {existing ? "Highlight" : "Ghi chú"}
        </>
      }
      onClose={onClose}
      takeFocus
      estimatedHeight={existing ? 360 : 280}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          if (canSave) void save();
        }
      }}
    >
      <p className="line-clamp-2 text-xs text-muted-foreground" title={quote}>
        {quote ? `“${quote}”` : "(không có chữ)"}
      </p>
      <div className="flex items-center gap-2">
        <ToggleGroup
          aria-label="Màu highlight"
          size="sm"
          spacing={1}
          value={[color]}
          onValueChange={(v: unknown[]) => {
            const next = v.find((x): x is HighlightColor => HIGHLIGHT_META.some((m) => m.color === x));
            if (next) pick(next);
          }}
        >
          {HIGHLIGHT_META.map((m) => (
            <ToggleGroupItem key={m.color} value={m.color} aria-label={`${m.meaning} (${m.name})`} title={m.meaning} className="size-7 min-w-7 p-0">
              <span aria-hidden className={cn("size-4 rounded-full ring-1 ring-foreground/20", m.swatch, m.color === color && "ring-2 ring-foreground/60")} />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <span className="text-xs text-muted-foreground">{meaningOf(color)}</span>
      </div>
      {tools && (
        <div role="group" aria-label="Thao tác với đoạn highlight" className="flex flex-wrap gap-1">
          <Button variant="outline" size="xs" onClick={tools.onCopy} title="Sao chép chữ được highlight">
            <Copy />
            Sao chép
          </Button>
          <Button variant="outline" size="xs" onClick={tools.onExplain} title="Giải thích đoạn highlight">
            <Sparkles />
            Giải thích
          </Button>
          <Button variant="outline" size="xs" onClick={tools.onAsk} title="Hỏi AI về đoạn highlight">
            <MessageSquare />
            Hỏi
          </Button>
          {tools.edit && (
            <Button variant="outline" size="xs" onClick={tools.edit.onEdit} disabled={tools.edit.blocked !== null} title={tools.edit.blocked ?? "Sửa bản dịch của đoạn này"}>
              <Pencil />
              Sửa bản dịch
            </Button>
          )}
          <Button variant="outline" size="xs" onClick={tools.onOpenNotes} title="Xem highlight này trong tab Ghi chú">
            <PanelRight />
            Mở trong tab Ghi chú
          </Button>
        </div>
      )}
      <form className="flex flex-col gap-2" onSubmit={save}>
        <Controller
          name="note"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid || !!formState.errors.root}>
              <FieldLabel htmlFor={textId} className="text-xs">
                Nội dung ghi chú
              </FieldLabel>
              <Textarea
                id={textId}
                autoFocus
                rows={3}
                placeholder="Có thể để trống"
                aria-invalid={fieldState.invalid}
                {...field}
                onChange={(e) => {
                  field.onChange(e);
                  clearErrors("root");
                }}
              />
              <FieldError errors={[fieldState.error, formState.errors.root]} />
            </Field>
          )}
        />
        <div className="flex flex-wrap items-center gap-2">
          {tools ? (
            <Button type="button" variant="destructive" size="sm" onClick={tools.onRemove}>
              <Trash2 />
              Bỏ highlight
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">{keyHint(["⌘", "Enter"])} để lưu</span>
          )}
          <span className="flex-1" />
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Hủy
          </Button>
          <Button type="submit" size="sm" disabled={!canSave}>
            Lưu ghi chú
          </Button>
        </div>
      </form>
    </FloatingCard>
  );
}
