// Nhớ chỗ đọc: mở bài có `last_page` (Thư viện, `set_last_page` của Rust) thì mở thẳng ở trang đó và báo bằng toast có "Về trang đầu".
import { useEffect, useRef } from "react";
import type { Reader } from "../pdf/reader";
import { toasts as appToasts, type ToastId, type Toasts } from "../state/toasts";
import type { RecentView } from "../translate/client";

/** Trang cần mở tiếp của `pdf`; null khi chưa đọc tới trang 2 (mở ở đầu như thường). */
export function resumePageOf(recents: readonly RecentView[], pdf: string): number | null {
  const page = recents.find((r) => r.pdf === pdf)?.last_page;
  return typeof page === "number" && Number.isInteger(page) && page > 1 ? page : null;
}

export const resumeMessage = (page: number) => `Tiếp tục ở trang ${page}, chỗ bạn đọc lần trước`;

/** Toast báo đã mở ở trang đọc lần trước, có "Về trang đầu". */
export function announceResume(page: number, goFirst: () => void, toasts: Toasts = appToasts): ToastId {
  return toasts.show(resumeMessage(page), { action: { label: "Về trang đầu", onClick: goFirst } });
}

/**
 * Báo trang đang đọc ở khung trái mỗi khi nó đổi (bên gọi ghi vào Thư viện, có debounce). Chỉ báo khi `enabled` (khung trái là bản gốc và
 * đã mở xong, kể cả việc nhảy tới trang đọc lần trước), để trang 1 lúc mới nạp không đè lên chỗ đọc đã nhớ.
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
