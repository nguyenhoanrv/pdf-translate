import { zodResolver } from "@hookform/resolvers/zod";
import { CircleAlert, RotateCcw, TriangleAlert } from "lucide-react";
import { useMemo, useRef } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { editProblem, numberDiff, REASON_EMPTY, REASON_NUMBERS, REASON_TOKENS, tokenDiff, tokensOf, type OverrideEntry } from "../state/edits";
import type { ParagraphRecord } from "../translate/sidecar";
import { TokenEditor, type TokenEditorHandle, tokenLabel } from "./token-editor";

interface Props {
  paragraph: ParagraphRecord;
  /** "Trang 3 · đoạn 2" (`paragraphLabel`). */
  label: string;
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
  /** Đã lưu bằng "Lưu chỗ sửa" (không dựng lại ngay). */
  onSaved?(): void;
  onRestore(): void;
  onClose(): void;
  /** Có thì hiện nút "Lưu và dựng lại": lưu xong gọi hàm này để dựng lại PDF ngay. */
  onRebuild?: () => void;
}

const list = (xs: string[]) => xs.join(", ");

/** Lời giải thích người đọc được cho lý do của chốt chặn, kèm placeholder/thẻ và chữ số đang thiếu hay thừa. */
export function explainProblem(problem: string, tokens: { missing: string[]; extra: string[] }, numbers: { missing: string[]; extra: string[] } = { missing: [], extra: [] }): string {
  if (problem === REASON_EMPTY) return "Bản dịch đang trống. Gõ nội dung hoặc bấm Hủy để giữ bản cũ.";
  if (problem === REASON_TOKENS) {
    const parts: string[] = [];
    if (tokens.missing.length) parts.push(`đang thiếu ${list(tokens.missing)}`);
    if (tokens.extra.length) parts.push(`có thêm ${list(tokens.extra)} không có trong chữ gốc`);
    return `Placeholder và thẻ phải giữ đúng như chữ gốc: ${parts.join("; ") || "đã bị đổi"}. BabelDOC dùng chúng để dựng lại công thức và kiểu chữ, nên chưa lưu được.`;
  }
  if (problem === REASON_NUMBERS) {
    const parts: string[] = [];
    if (numbers.missing.length) parts.push(`Thiếu ${numbers.missing.length > 1 ? "các số" : "số"} ${list(numbers.missing)} có trong bản gốc`);
    if (numbers.extra.length) parts.push(`${parts.length ? "có" : "Có"} thêm ${numbers.extra.length > 1 ? "các số" : "số"} ${list(numbers.extra)} không có trong bản gốc`);
    return `${parts.join("; ") || "Các chữ số khác bản gốc"}. Giữ nguyên các con số để lõi nhận chỗ sửa (đổi dấu thập phân hay dấu hàng nghìn, như 3.5 thành 3,5, thì được).`;
  }
  return problem;
}

const textSchema = z.object({ text: z.string() });

/**
 * Hộp Sửa bản dịch: bên trái chữ gốc chỉ đọc, bên phải ô sửa chữ dịch thô (placeholder và thẻ là chip, hàng nút chèn lại thẻ đã xóa).
 * Kiểm ngay khi gõ theo đúng chốt chặn của lõi; Lưu chỗ sửa, Lưu và dựng lại, Về bản máy dịch, Hủy.
 */
export function EditParagraphDialog({ paragraph, label, current, rejected, locked, sameSource = 0, onSave, onSaved, onRestore, onClose, onRebuild }: Props) {
  // CodeMirror chuẩn hóa xuống dòng về \n; so "chưa đổi" trên cùng dạng chuẩn hóa.
  const initial = (current?.translation ?? paragraph.dst_raw).replace(/\r\n?/g, "\n");
  const { control, handleSubmit, setError, clearErrors, formState } = useForm({ resolver: zodResolver(textSchema), defaultValues: { text: initial } });
  const text = useWatch({ control, name: "text" });
  const editor = useRef<TokenEditorHandle>(null);
  const problem = editProblem(paragraph.src_raw, text);
  const tokens = useMemo(() => tokenDiff(paragraph.src_raw, text), [paragraph.src_raw, text]);
  const numbers = useMemo(() => numberDiff(paragraph.src_raw, text), [paragraph.src_raw, text]);
  const required = useMemo(() => [...new Set(tokensOf(paragraph.src_raw))], [paragraph.src_raw]);
  const unchanged = text === initial;
  const canSave = !locked && !problem && !unchanged && !!paragraph.source_key;
  const saveError = formState.errors.root?.message ?? null;
  const why = unchanged ? "Chưa có thay đổi" : undefined;

  // Chèn vào chỗ con trỏ của ô sửa; ô báo thay đổi qua `onChange` nên giá trị của form tự cập nhật.
  const insert = (token: string) => {
    clearErrors("root");
    editor.current?.insert(token);
  };

  // `rebuild`: lưu xong dựng lại PDF ngay. Lý do từ store hiện bằng lỗi `root`, hộp vẫn mở.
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
      else onSaved?.();
    });

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void save(!!onRebuild)();
          }
        }}
      >
        <DialogHeader className="border-b p-4 pr-12">
          <DialogTitle className="flex items-center gap-2">
            Sửa bản dịch
            {current && <Badge variant="secondary">Đã sửa tay</Badge>}
          </DialogTitle>
          <DialogDescription>{label}</DialogDescription>
        </DialogHeader>

        <form className="flex min-h-0 flex-col overflow-auto" onSubmit={save(!!onRebuild)}>
          <div className="grid gap-4 p-4 md:grid-cols-2">
            <section className="flex min-w-0 flex-col gap-2">
              <h3 className="text-sm font-medium">Bản gốc</h3>
              <p className="max-h-72 overflow-auto rounded-md bg-muted/50 p-3 font-serif text-[15px] leading-relaxed whitespace-pre-wrap" aria-label="Chữ gốc (chỉ đọc)">
                {paragraph.src_text || "(không có chữ gốc)"}
              </p>
            </section>
            <Controller
              name="text"
              control={control}
              render={({ field }) => (
                <Field data-invalid={!!problem} className="min-w-0">
                  <FieldLabel id="edit-dst-label" onClick={() => editor.current?.focus()}>
                    Bản dịch
                  </FieldLabel>
                  {required.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1" aria-label="Placeholder và thẻ phải giữ">
                      <span className="text-xs text-muted-foreground">Giữ nguyên:</span>
                      {required.map((t) =>
                        tokens.missing.includes(t) ? (
                          <Button key={t} type="button" variant="destructive" size="xs" onClick={() => insert(t)} disabled={!!locked} aria-label={`${t} +`} title={`Đã bị xóa. Bấm để chèn lại ${t} vào chỗ con trỏ.`}>
                            {tokenLabel(t)} +
                          </Button>
                        ) : (
                          <code key={t} className="rounded bg-muted px-1 font-mono text-xs" title={`${t} (còn đủ)`}>
                            {tokenLabel(t)}
                          </code>
                        ),
                      )}
                    </div>
                  )}
                  <TokenEditor
                    ref={editor}
                    value={field.value}
                    labelledBy="edit-dst-label"
                    invalid={!!problem}
                    known={required}
                    autoFocus
                    onChange={(next) => {
                      field.onChange(next);
                      clearErrors("root");
                    }}
                  />
                  <FieldDescription>Giữ nguyên các con số và ký hiệu như bản gốc, nếu không lõi dịch sẽ từ chối chỗ sửa.</FieldDescription>
                  {problem && <FieldError>{explainProblem(problem, tokens, numbers)}</FieldError>}
                  {saveError && !problem && <FieldError>{saveError}</FieldError>}
                </Field>
              )}
            />
          </div>

          <div className="flex flex-col gap-2 px-4 pb-4 empty:hidden">
            {rejected && (
              <p className="flex items-start gap-2 rounded-md bg-destructive/10 p-2 text-sm text-destructive" role="alert">
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                Lần sửa trước bị từ chối: {rejected}. Trang đang hiện bản máy dịch; sửa lại cho đúng rồi lưu.
              </p>
            )}
            {sameSource > 0 && !!paragraph.source_key && (
              <p className="flex items-start gap-2 rounded-md bg-warning/10 p-2 text-sm" role="note">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                Có {sameSource} đoạn khác có chữ gốc giống hệt. Chúng cũng đổi theo.
              </p>
            )}
            {locked && (
              <p className="text-sm text-destructive" role="status">
                {locked}
              </p>
            )}
            {!paragraph.source_key && <p className="text-sm text-destructive">Bản dịch này làm từ phiên bản cũ, đoạn chưa có khóa nối với lõi. Dịch lại để sửa được.</p>}
          </div>

          <DialogFooter className="mx-0 mb-0 items-center sm:justify-start">
            {current && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  onRestore();
                  onClose();
                }}
                disabled={!!locked}
                title="Bỏ bản sửa tay, dùng lại bản dịch của máy ở lần dựng lại sau"
              >
                <RotateCcw />
                Về bản máy dịch
              </Button>
            )}
            <span className="flex-1" />
            <Button type="button" variant="outline" onClick={onClose}>
              Hủy
            </Button>
            <Button type="button" variant={onRebuild ? "outline" : "default"} onClick={() => void save(false)()} disabled={!canSave} title={why ?? "Lưu, để sửa thêm đoạn khác rồi dựng lại một lần"}>
              Lưu chỗ sửa
            </Button>
            {onRebuild && (
              <Button type="button" onClick={() => void save(true)()} disabled={!canSave} title={why ?? "Lưu rồi dựng lại PDF ngay (Cmd+Enter)"}>
                Lưu và dựng lại
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
