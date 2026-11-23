import { zodResolver } from "@hookform/resolvers/zod";
import { X } from "lucide-react";
import { useMemo, useRef } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { editProblem, REASON_EMPTY, REASON_NUMBERS, REASON_TOKENS, splitTokens, tokenDiff, tokensOf, type OverrideEntry } from "../state/edits";
import type { ParagraphRecord } from "../translate/sidecar";

interface Props {
  paragraph: ParagraphRecord;
  /** Bản sửa đang có của đoạn (overrides.json), null nếu đoạn đang dùng bản máy dịch. */
  current: OverrideEntry | null;
  /** Lý do lõi từ chối bản sửa này ở lần chạy gần nhất. */
  rejected: string | null;
  /** Lý do đang khóa việc sửa (lõi đang chạy trên tài liệu này), hoặc null. */
  locked: string | null;
  /** Số đoạn khác cùng chữ nguồn (`sameSourceCount`): chỗ sửa khóa theo chữ nguồn nên chúng đổi theo. */
  sameSource?: number;
  /** Lưu; trả lý do nếu không lưu được. */
  onSave(translation: string): string | null;
  onRestore(): void;
  onClose(): void;
  /** Có thì hiện nút "Lưu và dựng lại": lưu xong gọi hàm này để dựng lại PDF ngay. */
  onRebuild?: () => void;
}

/** Chữ có placeholder/thẻ tô thành ô riêng, để người dùng thấy rõ chỗ không được xóa. */
export function TokenText({ text }: { text: string }) {
  return (
    <>
      {splitTokens(text).map((part, i) =>
        part.token ? (
          <code key={i} className="rounded bg-muted px-1 font-mono text-[0.85em]" title={part.text.startsWith("<") ? "Thẻ kiểu chữ: giữ nguyên" : "Placeholder công thức hay ký hiệu: giữ nguyên"}>
            {part.text}
          </code>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

/** Lời giải thích người đọc được cho lý do của chốt chặn. */
export function explainProblem(problem: string, missing: string[], extra: string[]): string {
  if (problem === REASON_EMPTY) return "Bản dịch không được để trống.";
  if (problem === REASON_TOKENS) {
    const parts: string[] = [];
    if (missing.length) parts.push(`đang thiếu ${missing.join(", ")}`);
    if (extra.length) parts.push(`có thêm ${extra.join(", ")} không có trong chữ gốc`);
    return `Placeholder và thẻ phải giữ đúng như chữ gốc: ${parts.join("; ") || "đã bị đổi"}. BabelDOC dùng chúng để dựng lại công thức và kiểu chữ, nên chưa lưu được.`;
  }
  if (problem === REASON_NUMBERS) return "Các chữ số phải giữ nguyên như chữ gốc (đổi dấu thập phân hay dấu hàng nghìn, như 3.5 thành 3,5, thì được).";
  return problem;
}

const textSchema = z.object({ text: z.string() });

/** Sửa chữ dịch của một đoạn: chữ gốc chỉ đọc, ô sửa chữ dịch thô (còn placeholder và thẻ), Lưu, Hủy, Khôi phục bản máy dịch. */
export function EditParagraph({ paragraph, current, rejected, locked, sameSource = 0, onSave, onRestore, onClose, onRebuild }: Props) {
  const initial = current?.translation ?? paragraph.dst_raw;
  const { control, handleSubmit, getValues, setValue, setError, clearErrors, formState } = useForm({ resolver: zodResolver(textSchema), defaultValues: { text: initial } });
  const text = useWatch({ control, name: "text" });
  const area = useRef<HTMLTextAreaElement | null>(null);
  const problem = editProblem(paragraph.src_raw, text);
  const { missing, extra } = useMemo(() => tokenDiff(paragraph.src_raw, text), [paragraph.src_raw, text]);
  const required = useMemo(() => [...new Set(tokensOf(paragraph.src_raw))], [paragraph.src_raw]);
  const unchanged = text === initial;
  const canSave = !locked && !problem && !unchanged && !!paragraph.source_key;
  const saveError = formState.errors.root?.message ?? null;

  const insert = (token: string) => {
    const el = area.current;
    const current = getValues("text");
    const at = el ? el.selectionStart : current.length;
    const end = el ? el.selectionEnd : current.length;
    setValue("text", current.slice(0, at) + token + current.slice(end), { shouldDirty: true });
    clearErrors("root");
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  };

  // Lưu qua `handleSubmit`; `rebuild` thì lưu xong dựng lại PDF ngay. Lý do từ store hiện bằng lỗi `root`, hộp vẫn mở.
  const save = (rebuild: boolean) =>
    handleSubmit((v) => {
      if (!canSave) return;
      const error = onSave(v.text);
      if (error) {
        setError("root", { message: error });
        return;
      }
      onClose();
      if (rebuild) onRebuild?.();
    });

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="max-h-[90vh] overflow-auto sm:max-w-2xl"
        aria-label="Sửa bản dịch của đoạn"
        showCloseButton={false}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void save(!!onRebuild)();
          }
        }}
      >
        <header className="flex items-center gap-2">
          <DialogTitle>Sửa bản dịch · trang {paragraph.page}</DialogTitle>
          {current && <Badge variant="secondary">Đã sửa tay</Badge>}
          <span className="flex-1" />
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Đóng" title="Đóng (Esc)">
            <X />
          </Button>
        </header>

        <section className="flex flex-col gap-1">
          <h3 className="text-sm font-medium">Chữ gốc</h3>
          <p className="max-h-32 overflow-auto rounded-md bg-muted/50 p-2 text-sm" aria-label="Chữ gốc (chỉ đọc)">
            {paragraph.src_text || "(không có chữ gốc)"}
          </p>
        </section>

        {rejected && (
          <p className="text-sm text-destructive" role="alert">
            Lần chạy gần nhất, lõi từ chối bản sửa này ({rejected}), nên đoạn đang dùng bản máy dịch. Sửa lại cho đúng rồi lưu.
          </p>
        )}
        {locked && (
          <p className="text-sm text-destructive" role="status">
            {locked}
          </p>
        )}
        {sameSource > 0 && !!paragraph.source_key && (
          <p className="text-sm text-amber-600 dark:text-amber-400" role="note">
            Có {sameSource} đoạn khác cùng chữ nguồn sẽ đổi theo.
          </p>
        )}
        {!paragraph.source_key && <p className="text-sm text-destructive">Bản dịch này làm từ phiên bản cũ, đoạn chưa có khóa nối với lõi. Dịch lại để sửa được.</p>}

        <form className="flex flex-col gap-2" onSubmit={save(!!onRebuild)}>
          <Controller
            name="text"
            control={control}
            render={({ field }) => (
              <Field data-invalid={!!problem}>
                <FieldLabel htmlFor="edit-dst">Bản dịch (thô)</FieldLabel>
                {required.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1" aria-label="Placeholder và thẻ phải giữ">
                    <span className="text-xs text-muted-foreground">Giữ nguyên:</span>
                    {required.map((t) =>
                      missing.includes(t) ? (
                        <Button key={t} type="button" variant="destructive" size="xs" onClick={() => insert(t)} disabled={!!locked} title={`Đã bị xóa. Bấm để chèn lại ${t} vào chỗ con trỏ.`}>
                          {t} +
                        </Button>
                      ) : (
                        <code key={t} className="rounded bg-muted px-1 font-mono text-xs" title="Còn đủ">
                          {t}
                        </code>
                      ),
                    )}
                  </div>
                )}
                {/* lý do nằm trên ô sửa để luôn thấy, kể cả khi đoạn dài */}
                {problem && <FieldError>{explainProblem(problem, missing, extra)}</FieldError>}
                {saveError && !problem && <FieldError>{saveError}</FieldError>}
                <Textarea
                  id="edit-dst"
                  autoFocus
                  spellCheck={false}
                  rows={Math.min(14, Math.max(4, Math.ceil(text.length / 70)))}
                  aria-invalid={!!problem}
                  {...field}
                  ref={(el) => {
                    field.ref(el);
                    area.current = el;
                  }}
                  onChange={(e) => {
                    field.onChange(e);
                    clearErrors("root");
                  }}
                />
                <div className="rounded-md border bg-muted/30 p-2 text-sm break-words whitespace-pre-wrap" aria-label="Xem trước">
                  <TokenText text={text} />
                </div>
              </Field>
            )}
          />

          <footer className="flex flex-wrap items-center gap-2">
            {current && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onRestore();
                  onClose();
                }}
                disabled={!!locked}
                title="Bỏ bản sửa tay, dùng lại bản dịch của máy ở lần dựng lại sau"
              >
                Khôi phục bản máy dịch
              </Button>
            )}
            <span className="flex-1" />
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Hủy
            </Button>
            {onRebuild ? (
              <>
                <Button type="button" variant="outline" size="sm" onClick={() => void save(false)()} disabled={!canSave} title={unchanged ? "Chưa có thay đổi" : "Chỉ lưu, để sửa thêm đoạn khác rồi dựng lại một lần"}>
                  Chỉ lưu
                </Button>
                <Button type="button" size="sm" onClick={() => void save(true)()} disabled={!canSave} title={unchanged ? "Chưa có thay đổi" : "Lưu rồi dựng lại PDF ngay (Cmd+Enter)"}>
                  Lưu và dựng lại
                </Button>
              </>
            ) : (
              <Button type="button" size="sm" onClick={() => void save(false)()} disabled={!canSave} title={unchanged ? "Chưa có thay đổi" : "Lưu (Cmd+Enter); bấm Dựng lại để áp vào PDF"}>
                Lưu
              </Button>
            )}
          </footer>
        </form>
        <p className="text-xs text-muted-foreground">
          {onRebuild
            ? "Sửa nhiều đoạn thì bấm Chỉ lưu từng đoạn, rồi Dựng lại một lần ở thanh trên. Chỗ sửa còn nguyên cả khi dịch lại."
            : "Lưu xong, bấm Dựng lại ở thanh trên để áp chỗ sửa vào PDF. Chỗ sửa còn nguyên cả khi dịch lại."}
        </p>
      </DialogContent>
    </Dialog>
  );
}
