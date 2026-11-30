import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ShortcutsDialog } from "../shell/shortcuts-dialog";
import { INSTALL_COMMAND } from "../shell/use-notice-toasts";
import { modelArg, modelError, modelSource, settingsNotices } from "../state/settings";
import type { AppState, Settings } from "../state/store";
import { UpdateSettingsRow } from "../update/update-settings-row";
import { checkEnvFile, coreInfo, type CoreInfo, type CoreSource, type EnvCheck } from "../translate/client";

/** Editable Settings fields; applied to the app when "Lưu cài đặt" is pressed. */
export type SettingsDraft = Pick<Settings, "envFile" | "model" | "corePath" | "noReview" | "theme">;

/** What the Settings dialog does to the machine (tests replace it with a fake). None of it reads the key value: Rust only reports whether it is there. */
export interface SettingsServices {
  pickFile(title: string): Promise<string | null>;
  checkEnv(envFile: string | null, model: string | null): Promise<EnvCheck>;
  checkCore(corePath: string | null): Promise<CoreInfo>;
  copyText(text: string): Promise<void>;
}

export const appSettingsServices: SettingsServices = {
  pickFile: async (title) => {
    const path = await openFileDialog({ multiple: false, title });
    return typeof path === "string" ? path : null;
  },
  checkEnv: checkEnvFile,
  checkCore: (corePath) => coreInfo(corePath),
  copyText: (text) => navigator.clipboard.writeText(text),
};

interface Props {
  open: boolean;
  settings: Settings;
  envCheck: EnvCheck | null;
  core: AppState["core"];
  services?: SettingsServices;
  onSave(draft: SettingsDraft): void;
  /** Preview the theme as soon as it is picked (not saved); closing without Save calls this again with the old theme. */
  onPreviewTheme(theme: Settings["theme"]): void;
  /** Reopen the Welcome screen (setup guide). */
  onOnboarding?(): void;
  onClose(): void;
}

const SOURCE_LABELS: Record<CoreSource, string> = {
  custom: "đường dẫn bạn đặt",
  repo: "mã nguồn trong repo (uv run)",
  installed: "bản cài trên máy",
};

const THEMES: readonly { value: Settings["theme"]; label: string }[] = [
  { value: "system", label: "Hệ thống" },
  { value: "light", label: "Sáng" },
  { value: "dark", label: "Tối" },
];

const draftOf = (s: Settings): SettingsDraft => ({ envFile: s.envFile, model: s.model, corePath: s.corePath, noReview: s.noReview, theme: s.theme });
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

type CoreView = AppState["core"];
type EnvView = { status: "checking" } | { status: "done"; check: EnvCheck } | { status: "failed"; error: string };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-2" aria-label={title}>
      <h3 className="text-[13px] font-semibold text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Row({ title, detail, children, className }: { title: string; detail?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5", className)}>
      <div className="grid min-w-0 flex-1 basis-48">
        <b className="font-medium">{title}</b>
        {detail}
      </div>
      {children}
    </div>
  );
}

/**
 * Settings: Connection (config file holding the key, translation core), Model, Appearance. Changes only apply when "Lưu cài đặt" is pressed; closing without Save discards
 * everything, including the theme (the theme is previewed as soon as it is picked). The app never reads the key value: Rust only reports whether the file has a key for the model.
 */
export function SettingsDialog({ open, settings, envCheck, core, services = appSettingsServices, onSave, onPreviewTheme, onOnboarding, onClose }: Props) {
  // Draft captured when the dialog opens; `base` tells which theme to restore when closing without Save.
  const [base, setBase] = useState<SettingsDraft>(() => draftOf(settings));
  const [draft, setDraft] = useState<SettingsDraft>(base);
  const [wasOpen, setWasOpen] = useState(open);
  const [coreView, setCoreView] = useState<CoreView>(core);
  const [env, setEnv] = useState<EnvView>(envCheck ? { status: "done", check: envCheck } : { status: "checking" });
  const [copied, setCopied] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      const fresh = draftOf(settings);
      setBase(fresh);
      setDraft(fresh);
      setCoreView(core);
      setEnv(envCheck ? { status: "done", check: envCheck } : { status: "checking" });
      setCopied(false);
    }
  }
  const patch = (p: Partial<SettingsDraft>) => setDraft((d) => ({ ...d, ...p }));

  // Check the draft's config file: when the dialog opens (the user may have just edited the file outside the app) and when the file or model changes.
  useEffect(() => {
    if (!open) return;
    let stale = false;
    const timer = setTimeout(() => {
      services.checkEnv(draft.envFile, modelArg(draft.model)).then(
        (check) => stale || setEnv({ status: "done", check }),
        (error: unknown) => stale || setEnv({ status: "failed", error: message(error) }),
      );
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [open, draft.envFile, draft.model, services]);

  const recheckCore = (corePath: string | null) => {
    setCoreView({ status: "checking" });
    services.checkCore(corePath).then(
      (info) => setCoreView({ status: "ok", info }),
      (error: unknown) => setCoreView({ status: "missing", error: message(error) }),
    );
  };
  const pickEnv = async () => {
    const path = await services.pickFile("Chọn file cấu hình chứa key và model").catch(() => null);
    if (path) patch({ envFile: path });
  };
  const pickCore = async () => {
    const path = await services.pickFile("Chọn chương trình pdf-translate").catch(() => null);
    if (!path) return;
    patch({ corePath: path });
    recheckCore(path);
  };
  const copyInstall = () => {
    services.copyText(INSTALL_COMMAND).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  const close = () => {
    if (draft.theme !== base.theme) onPreviewTheme(base.theme);
    onClose();
  };
  const save = () => {
    onSave(draft);
    onClose();
  };

  const check = env.status === "done" ? env.check : null;
  const syntax = modelError(draft.model);
  // model syntax error is shown under the model field, not repeated in the Connection group
  const notices = syntax ? [] : env.status === "failed" ? [{ level: "error" as const, text: `Không kiểm được file cấu hình: ${env.error}` }] : settingsNotices(draft, check);
  const envError = notices.find((n) => n.level === "error");
  const envChip = !draft.envFile ? ["Chưa chọn", "destructive"] : env.status === "checking" ? ["Đang kiểm…", "outline"] : envError ? [check?.status === "missing_key" ? "Thiếu key" : "Lỗi", "destructive"] : ["Đã có key", "secondary"];
  const fromFile = draft.envFile && check ? check : null;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="border-b p-4 pr-12">
          <DialogTitle>Cài đặt</DialogTitle>
          <DialogDescription>Key và model nằm trong file cấu hình của bạn. Ứng dụng không lưu key.</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 flex-1 gap-6 overflow-y-auto p-4" data-testid="settings-body">
          <Section title="Kết nối">
            <div className="divide-y rounded-lg border">
              <Row
                title="File cấu hình"
                detail={
                  <span className="truncate text-xs text-muted-foreground" title={draft.envFile ?? undefined}>
                    {draft.envFile ?? "Chưa chọn file (cùng định dạng .env.example)"}
                  </span>
                }
              >
                <Badge variant={envChip[1] as "destructive" | "outline" | "secondary"}>{envChip[0]}</Badge>
                <Button type="button" variant="outline" size="sm" onClick={() => void pickEnv()}>
                  Chọn…
                </Button>
              </Row>
              {(notices.length > 0 || (fromFile && (fromFile.reviewModel || fromFile.glossaryModel || fromFile.customApiBase))) && (
                <div className="grid gap-1 px-3 py-2.5" role="status">
                  {notices.map((n) => (
                    <span key={n.text} className={n.level === "error" ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>
                      {n.text}
                    </span>
                  ))}
                  {fromFile && (fromFile.reviewModel || fromFile.glossaryModel || fromFile.customApiBase) && (
                    <>
                      <span className="text-xs font-medium text-muted-foreground">Đặt sẵn trong file cấu hình (chỉ đọc, sửa trong file):</span>
                      {fromFile.reviewModel && <code className="text-xs break-all">PDF_TRANSLATE_REVIEW_MODEL = {fromFile.reviewModel} (lượt soát dùng model này)</code>}
                      {fromFile.glossaryModel && <code className="text-xs break-all">PDF_TRANSLATE_GLOSSARY_MODEL = {fromFile.glossaryModel} (lượt rút thuật ngữ dùng model này)</code>}
                      {fromFile.customApiBase && <code className="text-xs break-all">PDF_TRANSLATE_API_BASE đã đặt: request đi tới máy chủ tự chọn</code>}
                    </>
                  )}
                </div>
              )}
              <Row
                title="Lõi dịch"
                detail={
                  coreView.info ? (
                    <>
                      <span className="truncate font-mono text-xs text-muted-foreground" title={coreView.info.command.display}>
                        {coreView.info.command.display}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {SOURCE_LABELS[coreView.info.command.source]} · {coreView.info.version}
                      </span>
                      {coreView.info.skipped.length > 0 && <span className="text-xs text-muted-foreground">Đã bỏ qua: {coreView.info.skipped.join("; ")}</span>}
                    </>
                  ) : (
                    <span className="truncate text-xs text-muted-foreground">{draft.corePath ?? "Tự tìm"}</span>
                  )
                }
              >
                <Badge variant={coreView.status === "ok" ? "secondary" : coreView.status === "missing" ? "destructive" : "outline"}>
                  {coreView.status === "ok" ? "Sẵn sàng" : coreView.status === "missing" ? "Chưa tìm thấy" : "Đang tìm…"}
                </Badge>
              </Row>
              <div className="flex flex-wrap gap-2 px-3 py-2.5">
                <Button type="button" variant="outline" size="sm" onClick={() => void pickCore()}>
                  Chọn…
                </Button>
                {draft.corePath && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      patch({ corePath: null });
                      recheckCore(null);
                    }}
                  >
                    Về tự tìm
                  </Button>
                )}
                <Button type="button" variant="outline" size="sm" disabled={coreView.status === "checking"} onClick={() => recheckCore(draft.corePath)}>
                  Kiểm tra lại
                </Button>
              </div>
              {coreView.status === "missing" && (
                <div className="grid gap-2 px-3 py-2.5" role="alert">
                  <span className="text-sm">Bạn vẫn đọc được PDF, nhưng chưa dịch được. Cài lõi bằng lệnh sau rồi bấm Kiểm tra lại, hoặc chọn đường dẫn tới lõi:</span>
                  <code className="rounded-md bg-muted px-2 py-1 font-mono text-xs break-all">{INSTALL_COMMAND}</code>
                  <div className="flex items-center gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={copyInstall}>
                      Sao chép lệnh
                    </Button>
                    {copied && <span className="text-xs text-muted-foreground">Đã sao chép.</span>}
                  </div>
                  {coreView.error && <span className="text-xs break-all text-muted-foreground">Chi tiết: {coreView.error}</span>}
                </div>
              )}
            </div>
          </Section>

          <Section title="Model">
            <Field data-invalid={!!syntax || undefined}>
              <FieldLabel htmlFor="settings-model">Model dịch</FieldLabel>
              <Input
                id="settings-model"
                placeholder={fromFile?.fileModel ?? check?.model ?? "openrouter/deepseek/deepseek-chat"}
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                autoComplete="off"
                value={draft.model}
                aria-invalid={!!syntax || undefined}
                onChange={(e) => patch({ model: e.target.value })}
              />
              {syntax ? (
                <FieldError>{syntax}</FieldError>
              ) : (
                <FieldDescription>
                  Cú pháp LiteLLM <code className="font-mono">nhà-cung-cấp/model</code>, ví dụ openrouter/deepseek/deepseek-chat hay anthropic/claude-sonnet-4-5. {modelSource(draft, check)}
                </FieldDescription>
              )}
            </Field>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="settings-review">Soát lại bản dịch</FieldLabel>
                <FieldDescription>Mặc định của hộp thoại Dịch: lượt biên tập thứ hai, chậm và tốn hơn, chính xác hơn.</FieldDescription>
              </FieldContent>
              <Switch id="settings-review" checked={!draft.noReview} onCheckedChange={(on) => patch({ noReview: !on })} />
            </Field>
          </Section>

          <Section title="Cập nhật">
            <div className="rounded-lg border">
              <UpdateSettingsRow />
            </div>
          </Section>

          <Section title="Giao diện">
            <div className="rounded-lg border">
              <Row title="Chủ đề" detail={<span className="text-xs text-muted-foreground">Theo hệ thống, sáng hoặc tối.</span>}>
                <ToggleGroup
                  aria-label="Chủ đề"
                  value={[draft.theme]}
                  onValueChange={(value: unknown[]) => {
                    const next = THEMES.find((t) => t.value === value[0]);
                    if (!next) return;
                    patch({ theme: next.value });
                    onPreviewTheme(next.value);
                  }}
                  variant="outline"
                  size="sm"
                  spacing={0}
                >
                  {THEMES.map((t) => (
                    <ToggleGroupItem key={t.value} value={t.value}>
                      {t.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </Row>
            </div>
          </Section>
        </div>
        <DialogFooter className="m-0 rounded-b-xl">
          <Button type="button" variant="ghost" className="sm:mr-auto" onClick={() => setShortcuts(true)}>
            Phím tắt
          </Button>
          {onOnboarding && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                close();
                onOnboarding();
              }}
            >
              Hướng dẫn cài đặt
            </Button>
          )}
          <Button type="button" disabled={!!syntax} onClick={save}>
            Lưu cài đặt
          </Button>
        </DialogFooter>
        <ShortcutsDialog open={shortcuts} onClose={() => setShortcuts(false)} />
      </DialogContent>
    </Dialog>
  );
}
