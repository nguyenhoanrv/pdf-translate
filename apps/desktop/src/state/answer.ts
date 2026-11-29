// State machine of one answer streaming in (the Explain card and each Chat turn), and the event-reading loop of `ask()`.
import type { AskHandle, AssistEvent, Usage } from "../translate/assist";

/**
 * waiting: sent, no text yet (shows three dots); streaming: text arriving; stopping: Stop pressed, waiting for the core to confirm;
 * stopped: stopped (keeps what has arrived); done: finished; error: failed (including the assistant process dying midway).
 */
export type AnswerStatus = "waiting" | "streaming" | "stopping" | "stopped" | "done" | "error";

export interface AnswerState {
  status: AnswerStatus;
  text: string;
  error: string | null;
  usage: Usage | null;
}

export type AnswerAction = AssistEvent | { type: "stop" } | { type: "fail"; message: string };

export const initialAnswer: AnswerState = { status: "waiting", text: "", error: null, usage: null };

export const isActive = (s: AnswerStatus): boolean => s === "waiting" || s === "streaming" || s === "stopping";

/** Longest answer kept in memory (characters); the core side also caps the number of returned tokens. */
export const MAX_ANSWER = 100_000;

export function answerReducer(state: AnswerState, action: AnswerAction): AnswerState {
  // Once finished, drop every late event (e.g. `cancelled` after `done`, or a process error after stopping).
  if (!isActive(state.status)) return state;
  switch (action.type) {
    case "delta":
      if (!action.text) return state;
      return { ...state, status: state.status === "stopping" ? "stopping" : "streaming", text: (state.text + action.text).slice(0, MAX_ANSWER) };
    case "done":
      return { ...state, status: "done", usage: action.usage ?? null };
    case "cancelled":
      return { ...state, status: "stopped" };
    case "error":
      // An error after the user pressed Stop is still "stopped": they stopped it on purpose.
      return state.status === "stopping" ? { ...state, status: "stopped" } : { ...state, status: "error", error: action.message || "Trợ lý báo lỗi." };
    case "stop":
      return { ...state, status: "stopping" };
    case "fail":
      return { ...state, status: "error", error: action.message };
  }
}

/** With no event for this long the assistant is considered hung: report an error instead of showing three dots forever. */
export const SILENCE_TIMEOUT_MS = 90_000;

/**
 * Read events from `handle` and pass them to `onAction` until the end. When `alive()` returns false (card closed, document changed)
 * stop reading and stop calling `onAction`. Silence beyond `SILENCE_TIMEOUT_MS` cancels the request and reports an error.
 */
export async function pump(handle: AskHandle, onAction: (a: AnswerAction) => void, alive: () => boolean, silenceMs = SILENCE_TIMEOUT_MS): Promise<void> {
  const it = handle.events[Symbol.asyncIterator]();
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const silence = new Promise<"silence">((resolve) => (timer = setTimeout(() => resolve("silence"), silenceMs)));
    let next: IteratorResult<AssistEvent> | "silence";
    try {
      next = await Promise.race([it.next(), silence]);
    } catch (error) {
      clearTimeout(timer);
      if (alive()) onAction({ type: "fail", message: String(error) });
      return;
    }
    clearTimeout(timer);
    if (!alive()) {
      void it.return?.();
      return;
    }
    if (next === "silence") {
      handle.cancel();
      void it.return?.();
      onAction({ type: "fail", message: "Trợ lý không phản hồi. Hãy thử lại; nếu vẫn vậy, kiểm tra lõi trong Cài đặt." });
      return;
    }
    if (next.done) return;
    onAction(next.value);
    if (next.value.type !== "delta") {
      // close the iterator so `ask()` removes the `assist://event` listener (its finally block)
      void it.return?.();
      return;
    }
  }
}
