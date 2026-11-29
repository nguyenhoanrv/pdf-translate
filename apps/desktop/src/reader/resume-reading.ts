// Remember the reading position: a document with `last_page` (Library, Rust's `set_last_page`) opens straight at that page and
// says so in a toast with "Về trang đầu" (back to the first page).
import { useEffect, useRef } from "react";
import type { Reader } from "../pdf/reader";
import { toasts as appToasts, type ToastId, type Toasts } from "../state/toasts";
import type { RecentView } from "../translate/client";

/** Page of `pdf` to resume at; null when reading never reached page 2 (open at the start as usual). */
export function resumePageOf(recents: readonly RecentView[], pdf: string): number | null {
  const page = recents.find((r) => r.pdf === pdf)?.last_page;
  return typeof page === "number" && Number.isInteger(page) && page > 1 ? page : null;
}

export const resumeMessage = (page: number) => `Tiếp tục ở trang ${page}, chỗ bạn đọc lần trước`;

/** Toast saying the document opened at the previously read page, with "Về trang đầu" (back to the first page). */
export function announceResume(page: number, goFirst: () => void, toasts: Toasts = appToasts): ToastId {
  return toasts.show(resumeMessage(page), { action: { label: "Về trang đầu", onClick: goFirst } });
}

/**
 * Reports the current page of the left pane whenever it changes (the caller writes it to the Library, debounced). Reports only when
 * `enabled` (the left pane shows the original and has finished opening, including the jump to the previously read page), so page 1
 * right after loading does not overwrite the remembered position.
 */
export function usePageReport(reader: Reader | null, enabled: boolean, report: (page: number) => void): void {
  const latest = useRef(report);
  latest.current = report;
  useEffect(() => {
    if (!reader || !enabled) return;
    let last = 0;
    const check = () => {
      const { page } = reader.getSnapshot();
      if (page > 0 && page !== last) {
        last = page;
        latest.current(page);
      }
    };
    check();
    return reader.subscribe(check);
  }, [reader, enabled]);
}
