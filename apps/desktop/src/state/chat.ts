// Chat ở sidebar: một luồng mỗi tài liệu, lưu ở `<out>/chat.json`. Mỗi `ChatStore` gắn chặt với một `outDir`:
// đổi tài liệu thì `dispose()` hủy câu trả lời đang chạy và mọi sự kiện đến muộn bị bỏ, nên không bao giờ ghi nhầm
// lịch sử sang tài liệu khác.
import { z } from "zod";
import { ask as realAsk, type AskHandle, type AskRequest, type ChatMessage, type Side } from "../translate/assist";
import { emptySidecar, loadChat, saveChat, type ChatEntry, type ChatFile } from "../translate/sidecar";
import { answerReducer, initialAnswer, isActive, pump, type AnswerState } from "./answer";
import { keepNewestWithin, SidecarList, type ListSnapshot } from "./sidecar-list";

/** Số tin gần nhất gửi cho LLM (phía lõi cắt ở cùng số này). */
export const MAX_SENT = 20;
/** Độ dài tối đa của một tin gửi đi (lõi cắt ở 8000 ký tự). */
export const MAX_MESSAGE_CHARS = 8000;
/** Độ dài tối đa của vùng chọn gửi kèm (lõi cắt ở 4000). */
export const MAX_SELECTION = 4000;
/** Số tin tối đa giữ trong chat.json; tin cũ hơn bị bỏ khi ghi. */
export const MAX_KEPT = 1000;
/** Câu hỏi mặc định của lượt đầu khi bấm "Hỏi tiếp" trong thẻ Explain (khớp câu lõi dùng cho Explain). */
export const EXPLAIN_QUESTION = "Giải thích phần tôi đang chọn.";

export interface ChatIO {
  load(outDir: string): Promise<ChatFile>;
  save(outDir: string, chat: ChatFile): Promise<void>;
}

/** Ngữ cảnh gắn vào ô nhập: vùng chọn (thẻ trích dẫn) và đoạn chứa nó. */
export interface ChatContext {
  quote: string;
  paragraphId?: string;
  side?: Side;
}

export interface ChatSnapshot extends ListSnapshot<ChatEntry> {
  /** Câu trả lời đang chạy (chưa lưu); null khi không có. */
  live: (AnswerState & { replyTo: string }) | null;
  /** Lỗi của lượt cuối (giữ tới lượt gửi sau). */
  lastError: string | null;
}

let seq = 0;
const newEntryId = (): string => `c${Date.now().toString(36)}${(seq++).toString(36)}`;

/**
 * Luật cứu dữ liệu của từng trường của một tin trong chat.json (hình dạng là kiểu `ChatEntry` sinh từ schema; `satisfies` buộc mỗi
 * trường có một luật). `role` và `content` quyết định giữ hay bỏ tin, còn lại sai kiểu thì rơi về mặc định.
 */
const chatEntrySchema = z.object({
  id: z.string().min(1).catch(() => newEntryId()),
  role: z.enum(["user", "assistant"] as const satisfies readonly ChatEntry["role"][]),
  content: z.string(),
  paragraph_id: z.string().min(1).optional().catch(undefined),
  quote: z.string().min(1).optional().catch(undefined),
  created_at: z.string().catch(() => new Date(0).toISOString()),
} satisfies Record<keyof ChatEntry, z.ZodType>);

/** Kiểm chat.json đọc từ đĩa. Không bao giờ ném lỗi. */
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

/** Nội dung gửi LLM của một tin: tin của người dùng có trích dẫn thì kèm trích dẫn ở đầu (lượt cũ vẫn giữ ngữ cảnh). */
export function messageForLlm(e: ChatEntry): ChatMessage {
  const content = e.role === "user" && e.quote ? `Trích đoạn: "${e.quote.slice(0, MAX_SELECTION)}"\n\n${e.content}` : e.content;
  return { role: e.role, content: content.slice(0, MAX_MESSAGE_CHARS) };
}

/** 20 tin gần nhất (bỏ tin rỗng), bắt đầu bằng tin của người dùng nếu cắt rơi vào giữa một cặp hỏi–đáp. */
export function llmMessages(entries: readonly ChatEntry[], limit = MAX_SENT): ChatMessage[] {
  let recent = entries.filter((e) => e.content.trim()).slice(-limit);
  while (recent.length > 1 && recent[0].role === "assistant") recent = recent.slice(1);
  return recent.map(messageForLlm);
}

/** Thẻ trích dẫn của một tin chỉ hiện khi khác tin của người dùng ngay trước (không lặp lại cùng một trích dẫn). */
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
        // Tin cũ nhất bị bỏ khi ghi: tối đa `MAX_KEPT` tin và không quá cỡ Rust nhận (câu trả lời không giới hạn độ dài).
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
   * Gửi một câu hỏi. `context` là thẻ trích dẫn đang gắn ở ô nhập (giữ cho các lượt sau tới khi người dùng bỏ).
   * Trả về lý do không gửi được, hoặc null.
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
   * Lượt đầu từ thẻ Explain ("Hỏi tiếp"): câu hỏi giải thích kèm vùng chọn, và lời giải thích làm câu trả lời.
   * Không gọi LLM; người dùng hỏi tiếp từ đây.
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
        // Xong hoặc đã dừng: lưu phần đã có. Lỗi: không lưu câu trả lời dở, báo lỗi dưới tin của người dùng.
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

  /** Bấm Dừng: gửi lệnh hủy; phần đã chạy ra được lưu khi lõi xác nhận. */
  stop(): void {
    const live = this.snap.live;
    if (!this.handle || !live || !isActive(live.status)) return;
    this.handle.cancel();
    this.set({ live: { ...answerReducer(live, { type: "stop" }), replyTo: live.replyTo } });
  }

  /** Báo lỗi cho câu trả lời đang chạy khi tiến trình trợ lý đã chết hẳn (không chờ sự kiện nữa). */
  failLive(message: string): void {
    const live = this.snap.live;
    if (!live || !isActive(live.status)) return;
    this.handle?.cancel();
    this.handle = null;
    this.set({ live: null, lastError: message });
  }

  /** Xóa lịch sử (đã hỏi xác nhận ở giao diện). Câu trả lời đang chạy bị hủy và không được lưu. */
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
