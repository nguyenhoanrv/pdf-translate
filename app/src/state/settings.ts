import { load, type Store } from "@tauri-apps/plugin-store";
import type { Settings } from "./store";

let storePromise: Promise<Store> | null = null;
const store = () => (storePromise ??= load("settings.json", { defaults: {}, autoSave: true }));

const KEYS: (keyof Settings)[] = ["envFile", "corePath", "pages", "noReview", "ignoreCache"];

export async function loadSettings(): Promise<Partial<Settings>> {
  try {
    const s = await store();
    const out: Record<string, unknown> = {};
    for (const key of KEYS) {
      const value = await s.get(key);
      if (value !== undefined && value !== null) out[key] = value;
    }
    return out as Partial<Settings>;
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
