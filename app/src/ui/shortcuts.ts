import { useEffect, useRef } from "react";

export interface ShortcutHandlers {
  open(): void;
  settings(): void;
  find(): void;
  findNext(): void;
  findPrev(): void;
  zoomIn(): void;
  zoomOut(): void;
  zoomFit(): void;
}

/** Tên hành động ứng với tổ hợp phím (đã chuẩn hóa), hoặc null nếu không phải phím tắt của app. */
export function shortcutFor(e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">): keyof ShortcutHandlers | null {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (key === "o" && !e.shiftKey) return "open";
  if (key === "," && !e.shiftKey) return "settings";
  if (key === "f" && !e.shiftKey) return "find";
  if (key === "g") return e.shiftKey ? "findPrev" : "findNext";
  if (key === "=" || key === "+") return "zoomIn";
  if (key === "-" || key === "_") return "zoomOut";
  if (key === "0") return "zoomFit";
  return null;
}

/** Cmd+O mở, Cmd+, Cài đặt, Cmd+F tìm, Cmd+G / Cmd+Shift+G kết quả sau/trước, Cmd+= / Cmd+- zoom, Cmd+0 vừa chiều rộng. */
export function useShortcuts(handlers: ShortcutHandlers): void {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = shortcutFor(e);
      if (!action) return;
      e.preventDefault();
      ref.current[action]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
