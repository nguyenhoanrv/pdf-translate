import { useCallback, useEffect, useRef, useState } from "react";
import { onboardingNeeded } from "../state/controller";
import type { AppState } from "../state/store";

export interface OnboardingGate {
  open: boolean;
  /** Reopens the Welcome screen (Hướng dẫn cài đặt in Settings). */
  show(): void;
  /** Closes it (Skip or done); it does not show again automatically during this app session. */
  close(): void;
}

/** The Welcome screen shows once at startup, when the config file and core checks finish and either is missing (`onboardingNeeded`). */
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
