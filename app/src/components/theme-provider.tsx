import { useEffect, type ReactNode } from "react";

/** Đặt class `dark` trên <html> theo giao diện hệ thống; không lưu lựa chọn nào. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => document.documentElement.classList.toggle("dark", query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);
  return <>{children}</>;
}
