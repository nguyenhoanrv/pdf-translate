import { load, type Store } from "@tauri-apps/plugin-store";
import { z } from "zod";
import type { EnvCheck } from "../translate/client";
import type { Settings } from "./store";

let storePromise: Promise<Store> | null = null;
const store = () => (storePromise ??= load("settings.json", { defaults: {}, autoSave: true }));

/** Kiểu của từng khóa trong settings.json (dùng lại làm resolver cho form Cài đặt: `settingsSchema.pick(...)`). */
export const settingsSchema = z.object({
  envFile: z.string().nullable(),
  model: z.string(),
  corePath: z.string().nullable(),
  pages: z.string(),
  noReview: z.boolean(),
  ignoreCache: z.boolean(),
  theme: z.enum(["system", "light", "dark"]),
}) satisfies z.ZodType<Settings>;

/** Giữ các khóa đã biết có đúng kiểu (file có thể bị sửa tay); bỏ phần còn lại. Không bao giờ ném lỗi. */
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

/** Cùng luật với `normalize_model` của Rust: cú pháp LiteLLM, không khoảng trắng, không bắt đầu bằng `-`. */
const MODEL_RE = /^[A-Za-z0-9._:/@+][A-Za-z0-9._:/@+-]*$/;
const MAX_MODEL_LEN = 200;

/** Model gửi cho lõi: đã cắt khoảng trắng, hoặc null khi để trống (lõi theo file env). */
export function modelArg(model: string): string | null {
  const m = model.trim();
  return m ? m : null;
}

/** Lỗi cú pháp của ô model, hoặc null nếu hợp lệ hay để trống. */
export function modelError(model: string): string | null {
  const m = model.trim();
  if (!m || (m.length <= MAX_MODEL_LEN && MODEL_RE.test(m))) return null;
  return `Tên model "${m}" không hợp lệ. Viết theo cú pháp LiteLLM, ví dụ openrouter/deepseek/deepseek-chat.`;
}

export interface SettingsNotice {
  level: "error" | "warning";
  text: string;
}

/** Các thông báo hiện trong Cài đặt: lỗi chặn việc dịch, cảnh báo thì không. */
export function settingsNotices(settings: Pick<Settings, "envFile" | "model">, check: EnvCheck | null): SettingsNotice[] {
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

/** Lý do không cho bắt đầu dịch, hoặc null nếu được dịch. */
export function translateBlocker(settings: Pick<Settings, "envFile" | "model">, check: EnvCheck | null): string | null {
  const error = settingsNotices(settings, check).find((n) => n.level === "error");
  return error ? `${error.text} Mở Cài đặt (Cmd+,) để sửa.` : null;
}

/** Mô tả nguồn của model đang dùng, cho dòng phụ dưới ô model. */
export function modelSource(settings: Pick<Settings, "model">, check: EnvCheck | null): string {
  if (modelArg(settings.model)) return "Dùng cho cả lượt dịch lẫn lượt soát, đè PDF_TRANSLATE_MODEL trong file cấu hình.";
  if (check?.fileModel) return `Để trống: dùng PDF_TRANSLATE_MODEL trong file cấu hình (${check.fileModel}).`;
  return `Để trống: dùng model mặc định của lõi${check ? ` (${check.model})` : ""}.`;
}
