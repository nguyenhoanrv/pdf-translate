// Chat in the sidebar: one thread per document, stored in `<out>/chat.json`. Each `ChatStore` is bound to a single `outDir`:
// when the document changes, `dispose()` cancels the running answer and every late event is dropped, so history is never written
// into another document by mistake.
import { z } from "zod";
import { ask as realAsk, type AskHandle, type AskRequest, type ChatMessage, type Side } from "../translate/assist";
import { emptySidecar, loadChat, saveChat, type ChatEntry, type ChatFile } from "../translate/sidecar";
import { answerReducer, initialAnswer, isActive, pump, type AnswerState } from "./answer";
import { keepNewestWithin, SidecarList, type ListSnapshot } from "./sidecar-list";

/** Number of most recent messages sent to the LLM (the core side cuts at the same number). */
export const MAX_SENT = 20;
/** Maximum length of one outgoing message (the core cuts at 8000 characters). */
export const MAX_MESSAGE_CHARS = 8000;
/** Maximum length of the attached selection (the core cuts at 4000). */
export const MAX_SELECTION = 4000;
/** Maximum number of messages kept in chat.json; older messages are dropped on write. */
export const MAX_KEPT = 1000;
/** Default question of the first turn when "Hỏi tiếp" is pressed in the Explain card (matches the question the core uses for Explain). */
export const EXPLAIN_QUESTION = "Giải thích phần tôi đang chọn.";

export interface ChatIO {
  load(outDir: string): Promise<ChatFile>;
  save(outDir: string, chat: ChatFile): Promise<void>;
}

/** Context attached to the input box: the selection (quote card) and the paragraph containing it. */
export interface ChatContext {
  quote: string;
  paragraphId?: string;
  side?: Side;
}

export interface ChatSnapshot extends ListSnapshot<ChatEntry> {
  /** Answer currently streaming (not saved yet); null when there is none. */
  live: (AnswerState & { replyTo: string }) | null;
  /** Error of the last turn (kept until the next send). */
  lastError: string | null;
}

let seq = 0;
const newEntryId = (): string => `c${Date.now().toString(36)}${(seq++).toString(36)}`;

/**
 * Data-salvage rules for each field of a message in chat.json (the shape is the `ChatEntry` type generated from the schema; `satisfies` forces every
 * field to have a rule). `role` and `content` decide whether the message is kept or dropped; any other field with the wrong type falls back to its default.
 */
const chatEntrySchema = z.object({
  id: z.string().min(1).catch(() => newEntryId()),
  role: z.enum(["user", "assistant"] as const satisfies readonly ChatEntry["role"][]),
  content: z.string(),
  paragraph_id: z.string().min(1).optional().catch(undefined),
  quote: z.string().min(1).optional().catch(undefined),
  created_at: z.string().catch(() => new Date(0).toISOString()),
} satisfies Record<keyof ChatEntry, z.ZodType>);

/** Validate chat.json read from disk. Never throws. */
export function sanitizeChat(raw: unknown): ChatEntry[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as ChatFile).messages) ? (raw as ChatFile).messages : [];
  const out: ChatEntry[] = [];
  for (const m of list as unknown[]) {
    const parsed = chatEntrySchema.safeParse(m);
    if (!parsed.success) continue;
    const e = parsed.data;
    out.push({
      id: e.id,
      role: e.role,
      content: e.content,
      ...(e.paragraph_id ? { paragraph_id: e.paragraph_id } : {}),
      ...(e.quote ? { quote: e.quote } : {}),
      created_at: e.created_at,
    });
  }
  return out.slice(-MAX_KEPT);
}

/** LLM content of a message: a user message with a quote has the quote prepended (older turns keep their context). */
export function messageForLlm(e: ChatEntry): ChatMessage {
  const content = e.role === "user" && e.quote ? `Trích đoạn: "${e.quote.slice(0, MAX_SELECTION)}"\n\n${e.content}` : e.content;
  return { role: e.role, content: content.slice(0, MAX_MESSAGE_CHARS) };
}

/** The 20 most recent messages (empty ones dropped), starting with a user message if the cut falls in the middle of a question–answer pair. */
export function llmMessages(entries: readonly ChatEntry[], limit = MAX_SENT): ChatMessage[] {
  let recent = entries.filter((e) => e.content.trim()).slice(-limit);
  while (recent.length > 1 && recent[0].role === "assistant") recent = recent.slice(1);
  return recent.map(messageForLlm);
}

/** A message's quote card is only shown when it differs from the user message right before it (the same quote is not repeated). */
export function showQuote(entries: readonly ChatEntry[], index: number): boolean {
  const e = entries[index];
  if (e.role !== "user" || !e.quote) return false;
  for (let i = index - 1; i >= 0; i--) {
    if (entries[i].role === "user") return entries[i].quote !== e.quote || entries[i].paragraph_id !== e.paragraph_id;
  }
  return true;
}

export type AskFn = (request: AskRequest) => AskHandle;

export class ChatStore extends SidecarList<ChatEntry, ChatSnapshot> {
  private handle: AskHandle | null = null;

  constructor(
    outDir: string,
    onError: (message: string) => void,
    io: ChatIO = { load: loadChat, save: saveChat },
    private readonly askFn: AskFn = realAsk,
  ) {
    super(
      {
        outDir,
        label: "lịch sử chat (chat.json)",
        load: async (dir) => (await io.load(dir)) ?? emptySidecar.chat(),
        // Oldest messages are dropped on write: at most `MAX_KEPT` messages and no more than the size Rust accepts (answers have no length limit).
        save: (dir, messages) => io.save(dir, { version: 1, messages: keepNewestWithin(messages.slice(-MAX_KEPT)) }),
        sanitize: sanitizeChat,
        onError,
      },
      { status: "loading", items: [], error: null, live: null, lastError: null },
    );
  }

  get answering(): boolean {
    return !!this.snap.live && isActive(this.snap.live.status);
  }

  /**
   * Send a question. `context` is the quote card attached to the input box (kept for later turns until the user removes it).
   * Returns the reason it could not be sent, or null.
   */
  send(content: string, context: ChatContext | null, model: string): string | null {
    const text = content.trim().slice(0, MAX_MESSAGE_CHARS);
    if (!text) return "Hãy nhập câu hỏi.";
    if (this.snap.status !== "ready") return this.snap.status === "broken" ? (this.snap.error ?? "Không đọc được lịch sử chat.") : "Đang nạp lịch sử chat…";
    if (this.answering) return "Đợi câu trả lời hiện tại xong, hoặc bấm Dừng.";
    const entry: ChatEntry = {
      id: newEntryId(),
      role: "user",
      content: text,
      ...(context?.paragraphId ? { paragraph_id: context.paragraphId } : {}),
      ...(context?.quote ? { quote: context.quote.slice(0, MAX_SELECTION) } : {}),
      created_at: new Date().toISOString(),
    };
    if (!this.apply((items) => [...items, entry])) return "Không lưu được tin nhắn.";
    this.run(entry, context, model.trim());
    return null;
  }

  /**
   * First turn from the Explain card ("Hỏi tiếp"): the explain question with the selection, and the explanation as the answer.
   * No LLM call; the user continues asking from here.
   */
  seedFromExplain(context: ChatContext, explanation: string): boolean {
    if (this.answering) this.stop();
    const now = new Date().toISOString();
    const user: ChatEntry = {
      id: newEntryId(),
      role: "user",
      content: EXPLAIN_QUESTION,
      ...(context.paragraphId ? { paragraph_id: context.paragraphId } : {}),
      quote: context.quote.slice(0, MAX_SELECTION),
      created_at: now,
    };
    const answer: ChatEntry = { id: newEntryId(), role: "assistant", content: explanation, created_at: now };
    return this.apply((items) => [...items, user, answer]);
  }

  private run(entry: ChatEntry, context: ChatContext | null, model: string): void {
    const request: AskRequest = {
      mode: "chat",
      model,
      outDir: this.outDir,
      messages: llmMessages(this.snap.items),
      ...(context?.quote ? { selection: context.quote.slice(0, MAX_SELECTION) } : {}),
      ...(context?.paragraphId ? { paragraphId: context.paragraphId } : {}),
      ...(context?.side ? { side: context.side } : {}),
    };
    const handle = this.askFn(request);
    this.handle = handle;
    this.set({ live: { ...initialAnswer, replyTo: entry.id }, lastError: null });
    const alive = () => !this.disposed && this.handle === handle;
    void pump(
      handle,
      (action) => {
        const live = this.snap.live;
        if (!live) return;
        const next = answerReducer(live, action);
        if (next === live) return;
        if (isActive(next.status)) {
          this.set({ live: { ...next, replyTo: live.replyTo } });
          return;
        }
        this.handle = null;
        // Done or stopped: save what has arrived. Error: do not save the partial answer; show the error under the user's message.
        if (next.status === "error") {
          this.set({ live: null, lastError: next.error });
          return;
        }
        this.set({ live: null });
        if (next.text.trim()) this.apply((items) => [...items, { id: newEntryId(), role: "assistant", content: next.text, created_at: new Date().toISOString() }]);
      },
      alive,
    );
  }

  /** Stop pressed: send the cancel command; the streamed part is saved when the core confirms. */
  stop(): void {
    const live = this.snap.live;
    if (!this.handle || !live || !isActive(live.status)) return;
    this.handle.cancel();
    this.set({ live: { ...answerReducer(live, { type: "stop" }), replyTo: live.replyTo } });
  }

  /** Report an error for the running answer when the assistant process is dead for good (no longer waiting for events). */
  failLive(message: string): void {
    const live = this.snap.live;
    if (!live || !isActive(live.status)) return;
    this.handle?.cancel();
    this.handle = null;
    this.set({ live: null, lastError: message });
  }

  /** Clear history (confirmation already asked in the UI). The running answer is cancelled and not saved. */
  clear(): boolean {
    if (this.handle) {
      this.handle.cancel();
      this.handle = null;
    }
    this.set({ live: null, lastError: null });
    return this.apply((items) => (items.length ? [] : items));
  }

  override dispose(): void {
    this.handle?.cancel();
    this.handle = null;
    super.dispose();
  }
}
