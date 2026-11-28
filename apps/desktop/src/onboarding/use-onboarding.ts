import { useCallback, useEffect, useRef, useState } from "react";
import { onboardingNeeded } from "../state/controller";
import type { AppState } from "../state/store";

export interface OnboardingGate {
  open: boolean;
  /** Mở lại Màn chào (Hướng dẫn cài đặt trong Cài đặt). */
  show(): void;
  /** Đóng (Bỏ qua hay xong); lần mở app này không tự hiện lại. */
  close(): void;
}

/** Màn chào tự hiện một lần lúc khởi động, khi kiểm xong file cấu hình và lõi mà thiếu một trong hai (`onboardingNeeded`). */
export function useOnboarding(state: Pick<AppState, "settingsLoaded" | "envCheck" | "core">): OnboardingGate {
  const [open, setOpen] = useState(false);
  const decided = useRef(false);
  const need = onboardingNeeded(state);
  useEffect(() => {
    if (decided.current || need === null) return;
    decided.current = true;
    if (need) setOpen(true);
  }, [need]);
  const show = useCallback(() => setOpen(true), []);
  const close = useCallback(() => setOpen(false), []);
  return { open, show, close };
}
