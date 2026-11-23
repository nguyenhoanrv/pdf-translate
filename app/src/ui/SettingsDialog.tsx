import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown } from "lucide-react";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { modelSource, settingsNotices, settingsSchema } from "../state/settings";
import type { AppState, Settings } from "../state/store";
import type { CoreSource, EnvCheck } from "../translate/client";

interface Props {
  open: boolean;
  settings: Settings;
  envCheck: EnvCheck | null;
  core: AppState["core"];
  onChange(patch: Partial<Settings>): void;
  onPickEnv(): void;
  onPickCore(): void;
  onRecheckEnv(): void;
  onClose(): void;
}

const SOURCE_LABELS: Record<CoreSource, string> = {
  custom: "đường dẫn bạn đặt",
  repo: "mã nguồn trong repo (uv run)",
  installed: "bản cài trên máy",
};

/** Hai trường nhập của Cài đặt; `review` là đảo của `noReview` trong store. */
const formSchema = settingsSchema.pick({ model: true }).extend({ review: z.boolean() });

/**
 * Cài đặt (Cmd+, hoặc nút trên thanh công cụ): file cấu hình chứa key, model dùng cho cả dịch lẫn soát, công tắc soát, lõi dịch.
 * App không đọc giá trị key: Rust chỉ báo file có key cho model hay không, cùng tên các model đặt trong file.
 * Áp dụng ngay: mỗi trường gọi `onChange` của store khi đổi; `values` kéo ngược giá trị từ store về form.
 */
export function SettingsDialog({ open, settings, envCheck, core, onChange, onPickEnv, onPickCore, onRecheckEnv, onClose }: Props) {
  const { control } = useForm({
    resolver: zodResolver(formSchema),
    values: { model: settings.model, review: !settings.noReview },
    resetOptions: { keepDirtyValues: true },
  });

  // Mở lại Cài đặt thì kiểm lại file: người dùng có thể vừa sửa nó ngoài app.
  useEffect(() => {
    if (open) onRecheckEnv();
    // chỉ chạy khi hộp thoại vừa mở
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const notices = settingsNotices(settings, envCheck);
  const fromFile = settings.envFile && envCheck ? envCheck : null;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-auto sm:max-w-lg" aria-label="Cài đặt" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Cài đặt</DialogTitle>
          <DialogDescription>File cấu hình chứa key, model và lượt soát cho các lần dịch.</DialogDescription>
        </DialogHeader>

        <FieldGroup>
          <Field>
            <FieldLabel>File cấu hình chứa key</FieldLabel>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1 text-xs" title={settings.envFile ?? undefined}>
                {settings.envFile ?? "Chưa chọn"}
              </code>
              <Button type="button" variant="outline" size="sm" onClick={onPickEnv}>
                Chọn file…
              </Button>
            </div>
            <FieldDescription>Cùng định dạng .env.example. Lõi chỉ đọc file này; mọi file .env khác (cạnh PDF, trong repo) bị bỏ qua.</FieldDescription>
          </Field>

          <Controller
            name="model"
            control={control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="settings-model">Model</FieldLabel>
                <Input
                  id="settings-model"
                  placeholder={fromFile?.fileModel ?? envCheck?.model ?? "openrouter/deepseek/deepseek-chat"}
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="off"
                  aria-invalid={fieldState.invalid}
                  {...field}
                  onChange={(e) => {
                    field.onChange(e);
                    onChange({ model: e.target.value });
                  }}
                />
                <FieldDescription>{modelSource(settings, envCheck)}</FieldDescription>
              </Field>
            )}
          />

          {fromFile && (fromFile.reviewModel || fromFile.glossaryModel || fromFile.customApiBase) && (
            <Field>
              <FieldLabel>Đặt sẵn trong file cấu hình (chỉ đọc, sửa trong file)</FieldLabel>
              {fromFile.reviewModel && <code className="text-xs">PDF_TRANSLATE_REVIEW_MODEL = {fromFile.reviewModel} (lượt soát dùng model này)</code>}
              {fromFile.glossaryModel && <code className="text-xs">PDF_TRANSLATE_GLOSSARY_MODEL = {fromFile.glossaryModel} (lượt 0 rút thuật ngữ dùng model này)</code>}
              {fromFile.customApiBase && <code className="text-xs">PDF_TRANSLATE_API_BASE đã đặt: request đi tới máy chủ tự chọn</code>}
            </Field>
          )}

          <Controller
            name="review"
            control={control}
            render={({ field }) => (
              <Field orientation="horizontal">
                <Checkbox
                  id="settings-review"
                  checked={field.value}
                  onCheckedChange={(checked) => {
                    field.onChange(checked);
                    onChange({ noReview: !checked });
                  }}
                />
                <FieldContent>
                  <FieldLabel htmlFor="settings-review">Soát lại bản dịch bằng lượt biên tập (chậm và tốn hơn, chính xác hơn)</FieldLabel>
                </FieldContent>
              </Field>
            )}
          />
        </FieldGroup>

        {notices.length > 0 && (
          <div className="flex flex-col gap-1" role="status">
            {notices.map((n) => (
              <span key={n.text} className={n.level === "error" ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>
                {n.text}
              </span>
            ))}
          </div>
        )}
        {notices.length === 0 && envCheck?.status === "ok" && settings.envFile && <p className="text-xs text-muted-foreground">File cấu hình có key cho model {envCheck.model}.</p>}

        <Collapsible>
          <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>
            <ChevronDown />
            Lõi dịch
          </CollapsibleTrigger>
          <CollapsibleContent>
            <Field className="mt-2">
              <FieldLabel>Đang dùng</FieldLabel>
              {core.info ? (
                <>
                  <code className="truncate rounded-md bg-muted px-2 py-1 text-xs" title={core.info.command.display}>
                    {core.info.command.display}
                  </code>
                  <span className="text-xs text-muted-foreground">
                    {SOURCE_LABELS[core.info.command.source]}, {core.info.version}
                  </span>
                  {core.info.skipped.length > 0 && <span className="text-xs text-muted-foreground">Đã bỏ qua: {core.info.skipped.join("; ")}</span>}
                </>
              ) : (
                <span className="text-sm text-destructive">{core.status === "checking" ? "Đang tìm…" : "Chưa tìm thấy"}</span>
              )}
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1 text-xs">{settings.corePath ?? "Tự tìm"}</code>
                <Button type="button" variant="outline" size="sm" onClick={onPickCore}>
                  Đặt đường dẫn…
                </Button>
                {settings.corePath && (
                  <Button type="button" variant="outline" size="sm" onClick={() => onChange({ corePath: null })}>
                    Về tự tìm
                  </Button>
                )}
              </div>
            </Field>
          </CollapsibleContent>
        </Collapsible>

        <DialogFooter>
          <DialogClose render={<Button />}>Xong</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
