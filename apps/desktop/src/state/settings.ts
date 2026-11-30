import { load, type Store } from "@tauri-apps/plugin-store";
import type { ProviderInfo } from "@pdf-translate/contracts/model-catalog";
import { z } from "zod";
import type { EnvCheck } from "../translate/client";
import type { Settings } from "./store";

let storePromise: Promise<Store> | null = null;
const store = () => (storePromise ??= load("settings.json", { defaults: {}, autoSave: true }));

/** Type of each key in settings.json (reused as the resolver of the Settings form: `settingsSchema.pick(...)`). */
export const settingsSchema = z.object({
  envFile: z.string().nullable(),
  model: z.string(),
  corePath: z.string().nullable(),
  pages: z.string(),
  noReview: z.boolean(),
  ignoreCache: z.boolean(),
  theme: z.enum(["system", "light", "dark"]),
  provider: z.string().nullable(),
  apiBase: z.string().nullable(),
}) satisfies z.ZodType<Settings>;

/** Keep known keys that have the right type (the file may be edited by hand); drop the rest. Never throws. */
export function sanitizeSettings(raw: Record<string, unknown>): Partial<Settings> {
  const out: Record<string, unknown> = {};
  for (const key of settingsSchema.keyof().options) {
    const value = raw[key];
    if (value === undefined || value === null) continue;
    const parsed = settingsSchema.shape[key].safeParse(value);
    if (parsed.success) out[key] = parsed.data;
  }
  return out as Partial<Settings>;
}

export async function loadSettings(): Promise<Partial<Settings>> {
  try {
    const s = await store();
    const raw: Record<string, unknown> = {};
    for (const key of settingsSchema.keyof().options) raw[key] = await s.get(key);
    return sanitizeSettings(raw);
  } catch (error) {
    console.warn("Không đọc được settings.json, dùng giá trị mặc định:", error);
    return {};
  }
}

export async function saveSettings(settings: Partial<Settings>): Promise<void> {
  try {
    const s = await store();
    for (const [key, value] of Object.entries(settings)) await s.set(key, value);
  } catch (error) {
    console.warn("Không ghi được settings.json:", error);
  }
}

/** Same rules as Rust's `normalize_model`: LiteLLM syntax, no whitespace, not starting with `-`. */
const MODEL_RE = /^[A-Za-z0-9._:/@+][A-Za-z0-9._:/@+-]*$/;
const MAX_MODEL_LEN = 200;

/** Model sent to the core: whitespace trimmed, or null when left empty (the core follows the env file). */
export function modelArg(model: string): string | null {
  const m = model.trim();
  return m ? m : null;
}

/** Syntax error of the model field, or null if valid or left empty. */
export function modelError(model: string): string | null {
  const m = model.trim();
  if (!m || (m.length <= MAX_MODEL_LEN && MODEL_RE.test(m))) return null;
  return `Tên model "${m}" không hợp lệ. Viết theo cú pháp LiteLLM, ví dụ openrouter/deepseek/deepseek-chat.`;
}

export interface SettingsNotice {
  level: "error" | "warning";
  text: string;
}

/** The fields the notices read; `provider` and `apiBase` only matter for the app's own model configuration. */
export type NoticeSettings = Pick<Settings, "envFile" | "model"> & Partial<Pick<Settings, "provider" | "apiBase">>;

/**
 * What tells the two configuration modes apart: `managedPath` is the managed model file (`model_config_path`); `providers` is the
 * core's provider table when it has been loaded (it gives each provider's key variable). Without a context the notices are those of the env file mode.
 */
export interface ModelContext {
  managedPath: string | null;
  providers?: readonly ProviderInfo[] | null;
}

/** A path compared as the operating system would: `\` and `/` alike, no repeated or trailing separator, Windows drive paths case-insensitive. */
export function normalizePath(path: string): string {
  let p = path.trim().replace(/\\/g, "/").replace(/\/{2,}/g, "/");
  if (p.length > 1) p = p.replace(/\/+$/, "");
  return /^[A-Za-z]:(\/|$)/.test(p) ? p.toLowerCase() : p;
}

/** The app's own model configuration is in use: the env file is the managed file. */
export function isAppMode(envFile: string | null | undefined, managedPath: string | null | undefined): boolean {
  return !!envFile && !!managedPath && normalizePath(envFile) === normalizePath(managedPath);
}

/** Messages shown in Settings: errors block translation, warnings do not. */
export function settingsNotices(settings: NoticeSettings, check: EnvCheck | null, context?: ModelContext): SettingsNotice[] {
  if (context && isAppMode(settings.envFile, context.managedPath)) return appNotices(settings, check, context.providers ?? null);
  const syntax = modelError(settings.model);
  if (syntax) return [{ level: "error", text: syntax }];
  if (!settings.envFile) return [{ level: "error", text: check?.message ?? "Chưa chọn file cấu hình chứa key. Hãy chọn file (cùng định dạng .env.example)." }];
  if (!check) return [];
  const notices: SettingsNotice[] = [];
  if (check.status !== "ok") notices.push({ level: "error", text: check.message ?? "File cấu hình chưa dùng được." });
  for (const model of check.unverified) {
    notices.push({ level: "warning", text: `Không biết biến key của nhà cung cấp trong model ${model}; LiteLLM sẽ tự kiểm khi dịch.` });
  }
  return notices;
}

/** Notices of the app's own model configuration: model, provider, base URL and key, never the env file wording ("chọn lại file"). */
function appNotices(settings: NoticeSettings, check: EnvCheck | null, providers: readonly ProviderInfo[] | null): SettingsNotice[] {
  const syntax = modelError(settings.model);
  if (syntax) return [{ level: "error", text: syntax }];
  if (!settings.provider) return [{ level: "error", text: "Chưa chọn nhà cung cấp model." }];
  if (!modelArg(settings.model)) return [{ level: "error", text: "Chưa chọn model dịch." }];
  const provider = providers?.find((p) => p.id === settings.provider) ?? null;
  if (provider?.needs_base_url && !settings.apiBase?.trim()) return [{ level: "error", text: `Chưa nhập base URL cho ${provider.label}.` }];
  if (!check) return [];
  if (check.status === "no_file" || check.status === "not_found") {
    return [{ level: "error", text: "Cấu hình model của ứng dụng chưa được lưu (file key chưa có hoặc đã bị xóa). Nhập lại key rồi bấm Lưu." }];
  }
  if (check.status === "unreadable" || check.status === "invalid_model") return [{ level: "error", text: check.message ?? "Cấu hình model của ứng dụng chưa dùng được." }];
  const present = check.keyVarsPresent ?? [];
  if (provider?.requires_key && !present.includes(provider.key_var)) return [{ level: "error", text: `Chưa lưu key ${provider.key_var} cho ${provider.label}.` }];
  if (check.status === "missing_key") {
    const parts = check.missing.map((m) => `${m.keyVar} cho model ${m.model}`);
    return [{ level: "error", text: `Chưa lưu key ${parts.join("; ")}.` }];
  }
  return check.unverified.map((model) => ({ level: "warning" as const, text: `Không biết biến key của nhà cung cấp trong model ${model}; LiteLLM sẽ tự kiểm khi dịch.` }));
}

/** Why translation cannot start, or null if it can. */
export function translateBlocker(settings: NoticeSettings, check: EnvCheck | null, context?: ModelContext): string | null {
  const error = settingsNotices(settings, check, context).find((n) => n.level === "error");
  return error ? `${error.text} Mở Cài đặt (Cmd+,) để sửa.` : null;
}

/** Description of where the model in use comes from, for the hint line under the model field. */
export function modelSource(settings: Pick<Settings, "model">, check: EnvCheck | null): string {
  if (modelArg(settings.model)) return "Dùng cho cả lượt dịch lẫn lượt soát, đè PDF_TRANSLATE_MODEL trong file cấu hình.";
  if (check?.fileModel) return `Để trống: dùng PDF_TRANSLATE_MODEL trong file cấu hình (${check.fileModel}).`;
  return `Để trống: dùng model mặc định của lõi${check ? ` (${check.model})` : ""}.`;
}
