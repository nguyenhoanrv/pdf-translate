// Contract between the UI and the assistant `pdf-translate assist --stdio` (through the Rust `assist_*` commands).
// The webview never sends raw strings to the core's stdin: Rust receives a typed request, checks its size, then builds the JSON line itself.
// The contract for the stdin and stdout lines lives in packages/contracts/schema/ (assist-request, assist-event); the event types here are
// generated from it (@pdf-translate/contracts). `AskRequest` below is the request the webview sends to Rust, not a stdin line.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type * as assistEvent from "@pdf-translate/contracts/assist-event";
import type * as assistRequest from "@pdf-translate/contracts/assist-request";
import type * as notes from "@pdf-translate/contracts/notes";

export type AssistMode = assistRequest.AskRequest["mode"];
export type Side = notes.Side;

export type ChatMessage = assistRequest.ChatMessage;

export interface AskRequest {
  mode: AssistMode;
  /** Model from Settings; sent with every request so changing the model takes effect immediately. */
  model: string;
  /** Translation folder (already known through probe or recents); Rust rejects unknown folders. */
  outDir: string;
  /** Selection (required for Explain; optional for chat). */
  selection?: string;
  paragraphId?: string;
  side?: Side;
  /** Chat: history, the last message is the user's. Explain: left empty. */
  messages?: ChatMessage[];
}

export type Usage = assistEvent.AssistUsage;

/** Raw `assist://event` event (one stdout line of the core): an event with an `id` (except `ready`), or an `error` without `id` for general errors. */
export type RawAssistEvent = assistEvent.AssistEvent;

type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never;

/** Events of one question, with `id` removed: `delta`, `done`, `error`, `cancelled`. */
export type AssistEvent = WithoutId<Exclude<RawAssistEvent, assistEvent.ReadyEvent>>;

/** State of the assistant process, channel `assist://state`. */
export interface AssistState {
  status: "starting" | "ready" | "restarting" | "failed" | "stopped";
  message?: string;
}

export interface AssistConfig {
  envFile: string | null;
  corePath: string | null;
}

/** Sets the env file and the core for the assistant. Changing the env file makes Rust restart the process; changing the model does not. */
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
 * Sends a question and returns its events as an AsyncIterable (ends after `done`, `error` or `cancelled`).
 * `cancel()` sends a stop command; the iterable still ends with `cancelled` once the core confirms. Calling `cancel()` several times is fine.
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
      // Only wait until events are being listened to, not for `assist_ask`: the `cancelled` of a question waiting for startup arrives before it returns.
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
      // `assist_ask` only returns once the core is ready (the first time can be slow): send the stop command now, Rust can stop a question
      // waiting for startup. Send it again after `assist_ask` returns, in case the stop command reaches Rust before the question.
      if (!askSettled) void listening.then(send);
      void ready.then(send);
    },
  };
}

/** For tests: replaces the real `invoke` and `listen` with fakes. */
export interface AskTransport {
  listen(fn: (e: RawAssistEvent) => void): Promise<UnlistenFn>;
  ask(id: string, request: AskRequest): Promise<void>;
  cancel(id: string): Promise<void>;
}

const defaultTransport: AskTransport = { listen: onAssistEvent, ask: assistAsk, cancel: assistCancel };
