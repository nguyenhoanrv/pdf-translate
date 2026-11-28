// Hợp đồng giữa giao diện và trợ lý `pdf-translate assist --stdio` (qua lệnh Rust `assist_*`).
// Webview không bao giờ gửi chuỗi thô xuống stdin của lõi: Rust nhận request có kiểu, kiểm kích thước rồi tự dựng dòng JSON.
// Khi đổi hợp đồng, sửa đồng thời packages/core/src/pdf_translate/assist.py, README gốc (mục `assist`) và apps/desktop/src-tauri/src/assist.rs.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type AssistMode = "explain" | "chat";
export type Side = "src" | "dst";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AskRequest {
  mode: AssistMode;
  /** Model của Cài đặt; đi kèm từng request nên đổi model có hiệu lực ngay. */
  model: string;
  /** Thư mục bản dịch (đã biết qua probe hoặc recents); Rust từ chối thư mục lạ. */
  outDir: string;
  /** Vùng chọn (Explain bắt buộc; chat tùy chọn). */
  selection?: string;
  paragraphId?: string;
  side?: Side;
  /** Chat: lịch sử, tin cuối là của người dùng. Explain: bỏ trống. */
  messages?: ChatMessage[];
}

export interface Usage {
  prompt_tokens: number;
  completion_tokens: number;
  cost_usd: number | null;
}

export type AssistEvent =
  | { type: "delta"; text: string }
  | { type: "done"; usage: Usage }
  | { type: "error"; message: string }
  | { type: "cancelled" };

/** Sự kiện thô `assist://event`: sự kiện của lõi kèm `id` (trừ `ready`), hoặc `error` không `id` cho lỗi chung. */
export type RawAssistEvent = ({ id: string } & AssistEvent) | { type: "ready"; version: string } | { type: "error"; message: string };

/** Trạng thái tiến trình trợ lý, kênh `assist://state`. */
export interface AssistState {
  status: "starting" | "ready" | "restarting" | "failed" | "stopped";
  message?: string;
}

export interface AssistConfig {
  envFile: string | null;
  corePath: string | null;
}

/** Đặt file env và lõi cho trợ lý. Đổi file env thì Rust khởi động lại tiến trình; đổi model thì không cần. */
export const assistConfigure = (config: AssistConfig) => invoke<void>("assist_configure", { config });
export const assistAsk = (id: string, request: AskRequest) => invoke<void>("assist_ask", { id, request });
export const assistCancel = (id: string) => invoke<void>("assist_cancel", { id });

export const onAssistState = (fn: (s: AssistState) => void): Promise<UnlistenFn> => listen<AssistState>("assist://state", (e) => fn(e.payload));
export const onAssistEvent = (fn: (e: RawAssistEvent) => void): Promise<UnlistenFn> => listen<RawAssistEvent>("assist://event", (e) => fn(e.payload));

let counter = 0;
export const newRequestId = (): string => `q${Date.now().toString(36)}-${(counter++).toString(36)}`;

export interface AskHandle {
  id: string;
  events: AsyncIterable<AssistEvent>;
  cancel(): void;
}

/**
 * Gửi một câu hỏi và nhận về các sự kiện của nó dưới dạng AsyncIterable (kết thúc sau `done`, `error` hoặc `cancelled`).
 * `cancel()` gửi lệnh dừng; iterable vẫn kết thúc bằng `cancelled` khi lõi xác nhận. Gọi `cancel()` nhiều lần không sao.
 */
export function ask(request: AskRequest, transport: AskTransport = defaultTransport): AskHandle {
  const id = newRequestId();
  const queue: AssistEvent[] = [];
  let wake: (() => void) | null = null;
  let finished = false;
  let unlisten: UnlistenFn | null = null;
  let failedToStart: string | null = null;

  const push = (e: AssistEvent) => {
    queue.push(e);
    if (e.type !== "delta") finished = true;
    wake?.();
  };
  let askSettled = false;
  const listening = transport
    .listen((raw) => {
      if ("id" in raw && raw.id === id) push(raw);
    })
    .then((un) => {
      unlisten = un;
    });
  const ready = listening.then(async () => {
    try {
      await transport.ask(id, request);
    } catch (e) {
      failedToStart = e instanceof Error ? e.message : String(e);
      push({ type: "error", message: failedToStart });
    } finally {
      askSettled = true;
    }
  });

  async function* iterate(): AsyncGenerator<AssistEvent> {
    try {
      // Chỉ chờ đã nghe sự kiện, không chờ `assist_ask`: `cancelled` của câu đang chờ khởi động đến trước khi nó trả về.
      await listening;
      for (;;) {
        while (queue.length) {
          const e = queue.shift()!;
          yield e;
          if (e.type !== "delta") return;
        }
        if (finished) return;
        await new Promise<void>((r) => (wake = r));
        wake = null;
      }
    } finally {
      unlisten?.();
      unlisten = null;
    }
  }

  return {
    id,
    events: iterate(),
    cancel: () => {
      const send = () => (finished ? undefined : transport.cancel(id).catch(() => undefined));
      // `assist_ask` chỉ trả về khi lõi đã sẵn sàng (lần đầu có thể lâu): gửi lệnh dừng ngay, Rust dừng được câu đang
      // chờ khởi động. Gửi lại sau khi `assist_ask` trả về, phòng lệnh dừng tới Rust trước câu hỏi.
      if (!askSettled) void listening.then(send);
      void ready.then(send);
    },
  };
}

/** Cho test: thay `invoke` và `listen` thật bằng bản giả. */
export interface AskTransport {
  listen(fn: (e: RawAssistEvent) => void): Promise<UnlistenFn>;
  ask(id: string, request: AskRequest): Promise<void>;
  cancel(id: string): Promise<void>;
}

const defaultTransport: AskTransport = { listen: onAssistEvent, ask: assistAsk, cancel: assistCancel };
