import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Field, FieldError } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { z } from "zod";
import { MAX_NOTE } from "../state/notes";
import { Floating, type AnchorRect } from "./floating";

interface Props {
  /** Vùng (px, theo viewport) mà ô ghi chú bám vào: vùng chọn hoặc chỗ vừa bấm. */
  anchor: AnchorRect;
  /** Chữ được highlight, hiện ngắn gọn ở đầu ô để biết ghi chú cho chỗ nào. */
  quote: string;
  /** Ghi chú đang có (sửa ghi chú của highlight cũ); rỗng khi thêm mới. */
  initial?: string;
  /** Lưu; trả lý do nếu không lưu được (ô vẫn mở để không mất chữ). */
  onSave(note: string): Promise<string | null> | string | null;
  onClose(): void;
}

const noteSchema = z.object({ note: z.string().max(MAX_NOTE, `Ghi chú dài tối đa ${MAX_NOTE} ký tự`) });

/**
 * Ô ghi chú nổi ngay trên trang: thêm ghi chú cho chỗ vừa bôi đen (tạo highlight kèm ghi chú) hoặc sửa ghi chú của một
 * highlight, khỏi phải mở tab Ghi chú. Cmd+Enter lưu, Esc đóng không lưu.
 */
export function NoteComposer({ anchor, quote, initial = "", onSave, onClose }: Props) {
  const { control, handleSubmit, setError, clearErrors, formState } = useForm({ resolver: zodResolver(noteSchema), defaultValues: { note: initial } });
  const note = useWatch({ control, name: "note" });
  const isNew = !initial;
  // Highlight mới thì được lưu khi chưa gõ gì (chỉ highlight); sửa ghi chú cũ thì phải có thay đổi.
  const canSave = !formState.isSubmitting && (isNew || note.trim() !== initial.trim());

  const save = handleSubmit(async (v) => {
    const reason = await onSave(v.note);
    if (reason) setError("root", { message: reason });
    else onClose();
  });

  return (
    <Floating
      anchor={anchor}
      takeFocus
      side="bottom"
      role="dialog"
      aria-label={isNew ? "Thêm ghi chú" : "Sửa ghi chú"}
      className="w-80 gap-2"
      // Esc đóng không lưu; mọi lý do khác (bấm ra ngoài, mất focus) bỏ qua để khỏi mất chữ đang gõ
      onOpenChange={(_open, reason, cancel) => {
        if (reason === "escape-key") onClose();
        cancel();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          if (canSave) void save();
        }
      }}
    >
      <p className="line-clamp-2 text-xs text-muted-foreground" title={quote}>
        {quote || "(không có chữ)"}
      </p>
      <form className="flex flex-col gap-2" onSubmit={save}>
        <Controller
          name="note"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid || !!formState.errors.root}>
              <Textarea
                autoFocus
                placeholder="Ghi chú (có thể để trống)"
                aria-label="Ghi chú"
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
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Cmd+Enter để lưu</span>
          <span className="flex-1" />
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Hủy
          </Button>
          <Button type="submit" size="sm" disabled={!canSave}>
            Lưu
          </Button>
        </div>
      </form>
    </Floating>
  );
}
