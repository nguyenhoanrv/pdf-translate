// For tests: a fake assistant that goes through the real `ask()` with a fake `AskTransport`, so tests also cover how the app reads events.
import { ask, type AskHandle, type AskRequest, type AssistEvent, type RawAssistEvent } from "../translate/assist";

export interface FakeAssist {
  askFn: (request: AskRequest) => AskHandle;
  requests: { id: string; request: AskRequest }[];
  cancels: string[];
  /** Sends an event for request number `index` (default: the newest request). */
  emit(event: AssistEvent, index?: number): void;
  /** Number of `assist://event` listeners still open (to check for leaks). */
  listeners(): number;
  /** Makes `assist_ask` fail (e.g. Rust does not have the command yet). */
  failNextAsk(message: string): void;
}

export function fakeAssist(opts: { ackCancel?: boolean } = {}): FakeAssist {
  const ackCancel = opts.ackCancel ?? true;
  const subs = new Set<(e: RawAssistEvent) => void>();
  const requests: FakeAssist["requests"] = [];
  const cancels: string[] = [];
  let fail: string | null = null;
  const send = (e: RawAssistEvent) => [...subs].forEach((fn) => fn(e));
  const transport = {
    listen: async (fn: (e: RawAssistEvent) => void) => {
      subs.add(fn);
      return () => void subs.delete(fn);
    },
    ask: async (id: string, request: AskRequest) => {
      if (fail) {
        const m = fail;
        fail = null;
        throw new Error(m);
      }
      requests.push({ id, request });
    },
    cancel: async (id: string) => {
      cancels.push(id);
      if (ackCancel) queueMicrotask(() => send({ id, type: "cancelled" }));
    },
  };
  return {
    askFn: (request) => ask(request, transport),
    requests,
    cancels,
    emit(event, index) {
      const r = requests[index ?? requests.length - 1];
      if (!r) throw new Error("chưa có request nào");
      send({ id: r.id, ...event } as RawAssistEvent);
    },
    listeners: () => subs.size,
    failNextAsk(message) {
      fail = message;
    },
  };
}

/** Waits for pending promises and microtasks to finish. */
export const settle = async (rounds = 5) => {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setTimeout(r, 0));
};
