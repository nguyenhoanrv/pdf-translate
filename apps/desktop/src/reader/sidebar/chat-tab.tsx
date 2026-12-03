import { ActionBarPrimitive, AssistantRuntimeProvider, ComposerPrimitive, MessagePrimitive, ThreadPrimitive, useAui, useAuiState, type ThreadMessage } from "@assistant-ui/react";
import { ArrowDown, Check, Copy, CornerDownRight, Send, X } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { Message } from "@/components/ui/message";
import { Spinner } from "@/components/ui/spinner";
import type { Reader } from "../../pdf/reader";
import { chatMeta, MAX_MESSAGE_CHARS, showQuote } from "../../state/chat";
import { useAppState, useDispatch } from "../../state/store";
import { SafeMarkdown } from "../safe-markdown";
import type { ChatThread } from "./chat-runtime";
import { PanelHead, PanelNote } from "./panel";

/** Suggestions before anything is asked: generic questions, not tied to a specific document. */
export const SUGGESTIONS = ["Tóm tắt ý chính của tài liệu này", "Giải thích các thuật ngữ quan trọng", "Tài liệu đưa ra kết luận gì?"];

/** Shown for every message part the app has no renderer for: nothing, never raw JSON or HTML. */
const Nothing = () => null;

/**
 * The only renderers of message parts. Each part type and each tool is listed explicitly; anything else (a tool the app does not know,
 * a data part, a generative-UI part) renders nothing. Text goes through `SafeMarkdown` (answers) or plain text (questions).
 */
const explicitParts = {
  Reasoning: Nothing,
  Source: Nothing,
  Image: Nothing,
  File: Nothing,
  Unstable_Audio: Nothing,
  tools: { by_name: {}, Fallback: Nothing },
  data: { by_name: {}, Fallback: Nothing },
} satisfies ComponentProps<typeof MessagePrimitive.Parts>["components"];
const QUESTION_PARTS = { ...explicitParts, Text: ({ text }: { text: string }) => <>{text}</> } satisfies ComponentProps<typeof MessagePrimitive.Parts>["components"];
const ANSWER_PARTS = { ...explicitParts, Text: ({ text }: { text: string }) => <SafeMarkdown text={text} /> } satisfies ComponentProps<typeof MessagePrimitive.Parts>["components"];

/** What a message of the thread needs from the tab around it. */
const ReaderContext = createContext<Reader | null>(null);

const quoteInfo = (m: Pick<ThreadMessage, "role" | "metadata">) => ({ role: m.role === "user" ? ("user" as const) : ("assistant" as const), ...chatMeta(m.metadata.custom) });

/** Ask AI tab: one Q&A thread per document, stored in chat.json. `chat` is null until a translation is open. */
export function ChatTab({ chat, reader }: { chat: ChatThread | null; reader: Reader | null }) {
  if (!chat)
    return (
      <>
        <PanelHead title="Hỏi AI" />
        <div className="px-3">
          <PanelNote>Dịch tài liệu để hỏi về nó. Câu trả lời dựa trên đoạn gốc, bản dịch và bảng thuật ngữ của tài liệu.</PanelNote>
        </div>
      </>
    );
  return (
    <AssistantRuntimeProvider runtime={chat.runtime}>
      <ReaderContext.Provider value={reader}>
        <ChatPanel chat={chat} />
      </ReaderContext.Provider>
    </AssistantRuntimeProvider>
  );
}

function ChatPanel({ chat }: { chat: ChatThread }) {
  const { chatContext, chatFocus, settings } = useAppState();
  const dispatch = useDispatch();
  const aui = useAui();
  const file = useSyncExternalStore(chat.store.subscribe, chat.store.getSnapshot);
  const hasMessages = useAuiState((s) => s.thread.messages.length > 0);
  const running = useAuiState((s) => s.thread.isRunning);
  // False while answering, while the thread is locked (chat.json loading or broken), and while the input is empty.
  const canSend = useAuiState((s) => s.composer.canSend);
  const [confirmClear, setConfirmClear] = useState(false);
  const input = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    input.current?.focus();
  }, [chatFocus]);

  const send = (question: string) => chat.send(question.slice(0, MAX_MESSAGE_CHARS), chatContext, settings.model);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHead title="Hỏi AI">
        {confirmClear ? (
          <>
            <span className="text-xs">Xóa toàn bộ lịch sử?</span>
            <Button
              variant="destructive"
              size="xs"
              onClick={() => {
                chat.clear();
                setConfirmClear(false);
              }}
            >
              Xóa
            </Button>
            <Button variant="outline" size="xs" onClick={() => setConfirmClear(false)}>
              Không
            </Button>
          </>
        ) : (
          (hasMessages || running) && (
            <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)}>
              Xóa lịch sử
            </Button>
          )
        )}
      </PanelHead>
      {file.status === "broken" && <p className="p-3 text-sm">{file.error}</p>}

      <ThreadPrimitive.Root className="relative flex min-h-0 flex-1 flex-col">
        <ThreadPrimitive.Viewport className="size-full min-h-0 min-w-0 scroll-fade-b scrollbar-thin scrollbar-gutter-stable overflow-y-auto overscroll-contain">
          <div className="flex h-max min-h-full flex-col gap-3 p-3">
            {file.status === "ready" && (
              <ThreadPrimitive.Empty>
                <div className="flex flex-col gap-2">
                  <PanelNote>Hỏi về nội dung bài. Câu trả lời dựa trên đoạn gốc, bản dịch và bảng thuật ngữ của tài liệu. Bôi chọn chữ trên trang rồi bấm Hỏi để hỏi về đoạn đó.</PanelNote>
                  <div className="flex flex-col gap-1.5" aria-label="Gợi ý câu hỏi">
                    {SUGGESTIONS.map((s) => (
                      <button key={s} type="button" className="rounded-lg bg-background px-3 py-2 text-left text-sm text-muted-foreground shadow-sm hover:text-primary disabled:opacity-60" disabled={running} onClick={() => send(s)}>
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              </ThreadPrimitive.Empty>
            )}
            <ThreadPrimitive.Messages components={{ UserMessage: Question, AssistantMessage: Answer }} />
          </div>
        </ThreadPrimitive.Viewport>
        <ThreadPrimitive.ScrollToBottom
          render={<Button variant="secondary" size="icon-sm" className="absolute bottom-4 left-1/2 -translate-x-1/2 border-border bg-background text-foreground hover:bg-muted disabled:pointer-events-none disabled:opacity-0" />}
        >
          <ArrowDown />
          <span className="sr-only">Cuộn xuống cuối</span>
        </ThreadPrimitive.ScrollToBottom>
      </ThreadPrimitive.Root>

      <ComposerPrimitive.Root
        className="flex flex-col gap-2 border-t p-3"
        onSubmit={(e) => {
          // The question goes out with its quote card and model (`ChatThread.send`), not through the composer's own send.
          e.preventDefault();
          const composer = aui.composer();
          const text = composer.getState().text;
          if (!text.trim() || !canSend) return;
          send(text);
          composer.setText("");
        }}
      >
        {chatContext && (
          <div className="flex items-center gap-1.5 rounded-md bg-hl-yellow/60 py-0.5 pr-0.5 pl-2 text-xs">
            <CornerDownRight className="size-3.5 shrink-0" aria-hidden />
            <span className="line-clamp-2 flex-1" title={chatContext.quote}>
              {chatContext.quote}
            </span>
            <Button type="button" variant="ghost" size="icon-xs" onClick={() => dispatch({ type: "set_chat_context", context: null })} aria-label="Bỏ trích dẫn" title="Bỏ trích dẫn">
              <X />
            </Button>
          </div>
        )}
        <Field>
          <InputGroup>
            {/* Enter sends; Shift+Enter inserts a newline; while composing diacritics (Vietnamese input method) Enter belongs to the input method */}
            <ComposerPrimitive.Input
              ref={input}
              submitMode="enter"
              cancelOnEscape={false}
              maxLength={MAX_MESSAGE_CHARS}
              render={<InputGroupTextarea rows={3} placeholder={chatContext ? "Hỏi về phần đã chọn…" : "Hỏi về bài này…"} aria-label="Câu hỏi" />}
            />
            <InputGroupAddon align="block-end">
              {/* A plain submit button (not the composer's own Send): the form's onSubmit attaches the quote card and the model */}
              <InputGroupButton type="submit" variant="default" size="sm" className="ml-auto" disabled={!canSend}>
                <Send />
                Gửi
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
          <p className="text-xs text-muted-foreground">Enter gửi · Shift+Enter xuống dòng</p>
        </Field>
      </ComposerPrimitive.Root>
    </div>
  );
}

/** A question: its quote card (when it differs from the previous question's) jumps to the paragraph. */
function Question() {
  const reader = useContext(ReaderContext);
  // Select the stored object itself (a stable reference); parsing it in the selector would return a new object on every read.
  const custom = useAuiState((s) => s.message.metadata.custom);
  const meta = useMemo(() => chatMeta(custom), [custom]);
  const showsQuote = useAuiState((s) => showQuote(s.thread.messages.map(quoteInfo), s.message.index));

  const jump = () => {
    if (meta.paragraph_id && reader?.overlay.revealParagraph(meta.paragraph_id)) return;
    const p = reader?.overlay.getMap()?.byId(meta.paragraph_id);
    if (p) reader?.goToPage(p.page);
  };

  return (
    <MessagePrimitive.Root render={<Message align="end" />}>
      <Bubble variant="muted" align="end">
        {showsQuote && (
          <Button
            variant="outline"
            size="sm"
            className="h-auto justify-start py-1 text-left whitespace-normal"
            onClick={jump}
            disabled={!meta.paragraph_id}
            title={meta.paragraph_id ? "Nhảy tới đoạn này" : "Đoạn này không có trong bản đồ đoạn"}
          >
            <span className="line-clamp-2">{meta.quote}</span>
          </Button>
        )}
        <BubbleContent className="whitespace-pre-wrap">
          <MessagePrimitive.Parts components={QUESTION_PARTS} />
        </BubbleContent>
      </Bubble>
    </MessagePrimitive.Root>
  );
}

/** An answer, always shown in full: dots while waiting, the streaming text with Stop, then Copy; an error under it when it failed. */
function Answer() {
  const aui = useAui();
  const status = useAuiState((s) => s.message.status);
  const hasText = useAuiState((s) => s.message.content.some((p) => p.type === "text" && p.text.length > 0));
  const running = status?.type === "running";
  const error = status?.type === "incomplete" && status.reason === "error" ? (typeof status.error === "string" && status.error ? status.error : "Trợ lý báo lỗi.") : null;

  return (
    <MessagePrimitive.Root render={<Message align="start" />} aria-busy={running || undefined}>
      <Bubble variant="ghost">
        {running && !hasText && <Spinner aria-label="Đang chờ trả lời" />}
        {hasText && (
          <BubbleContent className="font-serif text-base leading-relaxed">
            <MessagePrimitive.Parts components={ANSWER_PARTS} />
          </BubbleContent>
        )}
        {running && (
          <div>
            <Button variant="outline" size="xs" onClick={() => aui.thread().cancelRun()}>
              Stop
            </Button>
          </div>
        )}
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        {!running && !error && hasText && (
          <div>
            <ActionBarPrimitive.Copy render={<Button variant="ghost" size="xs" />} className="group/copy">
              <Copy className="group-data-copied/copy:hidden" />
              <Check className="hidden group-data-copied/copy:block" />
              <CopyLabel />
            </ActionBarPrimitive.Copy>
          </div>
        )}
      </Bubble>
    </MessagePrimitive.Root>
  );
}

function CopyLabel() {
  const copied = useAuiState((s) => s.message.isCopied);
  return <>{copied ? "Đã chép" : "Sao chép"}</>;
}
