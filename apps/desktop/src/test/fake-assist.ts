// Cho test: trợ lý giả đi qua `ask()` thật với một `AskTransport` giả, để test cả cách app đọc sự kiện.
import { ask, type AskHandle, type AskRequest, type AssistEvent, type RawAssistEvent } from "../translate/assist";

export interface FakeAssist {
  askFn: (request: AskRequest) => AskHandle;
  requests: { id: string; request: AskRequest }[];
  cancels: string[];
  /** Gửi một sự kiện cho request thứ `index` (mặc định request mới nhất). */
  emit(event: AssistEvent, index?: number): void;
  /** Số người nghe `assist://event` còn mở (để kiểm không rò). */
  listeners(): number;
  /** Làm `assist_ask` thất bại (ví dụ Rust chưa có lệnh). */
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

/** Đợi các promise và microtask đang chờ chạy xong. */
export const settle = async (rounds = 5) => {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setTimeout(r, 0));
};
