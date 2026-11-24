import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import type { Settings } from "@/state/store";

export type ThemeSetting = Settings["theme"];
export type ResolvedTheme = "light" | "dark";

/** Bản sao `theme` của settings.json trong localStorage: đọc được đồng bộ trước lần vẽ đầu, khi store Tauri chưa nạp. */
const STORAGE_KEY = "pdf-translate.theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

function isThemeSetting(value: unknown): value is ThemeSetting {
  return value === "system" || value === "light" || value === "dark";
}

/** Chủ đề đã lưu ở lần chạy trước; `system` khi chưa có, giá trị lạ hay localStorage không dùng được. */
export function readStoredTheme(): ThemeSetting {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return isThemeSetting(value) ? value : "system";
  } catch {
    return "system";
  }
}

function storeTheme(theme: ThemeSetting): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Không ghi được (bộ nhớ đầy, bị chặn): lần khởi động sau chỉ nháy chủ đề, settings.json vẫn là nguồn chính.
  }
}

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches;
}

export function resolveTheme(theme: ThemeSetting, systemDark: boolean): ResolvedTheme {
  return theme === "system" ? (systemDark ? "dark" : "light") : theme;
}

function applyTheme(resolved: ResolvedTheme): void {
  document.documentElement.classList.toggle("dark", resolved === "dark");
}

/** Gọi trước `render` đầu tiên: đặt class `dark` theo bản sao đã lưu để không nháy sáng khi app mở ở chủ đề tối. */
export function applyStoredTheme(): void {
  applyTheme(resolveTheme(readStoredTheme(), systemPrefersDark()));
}

const ResolvedThemeContext = createContext<ResolvedTheme | null>(null);

/** Chủ đề đang hiển thị (`light`/`dark`); ngoài `ThemeProvider` thì theo hệ thống. */
export function useResolvedTheme(): ResolvedTheme {
  return useContext(ResolvedThemeContext) ?? (systemPrefersDark() ? "dark" : "light");
}

/**
 * Đặt class `dark` trên <html> theo `theme` (lấy từ settings), chỉ nghe `prefers-color-scheme` khi là `system`,
 * và ghi bản sao vào localStorage cho lần khởi động sau.
 */
export function ThemeProvider({ theme, children }: { theme: ThemeSetting; children: ReactNode }) {
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  useEffect(() => {
    if (theme !== "system" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(DARK_QUERY);
    const sync = () => setSystemDark(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, [theme]);

  const resolved = resolveTheme(theme, systemDark);
  useLayoutEffect(() => applyTheme(resolved), [resolved]);
  useEffect(() => storeTheme(theme), [theme]);

  return <ResolvedThemeContext.Provider value={resolved}>{children}</ResolvedThemeContext.Provider>;
}
