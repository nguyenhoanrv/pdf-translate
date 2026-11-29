import { zodResolver } from "@hookform/resolvers/zod";
import { cn } from "cn";
import { Check, Copy, CornerDownRight, Send, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Field, FieldError } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { Message } from "@/components/ui/message";
import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport } from "@/components/ui/message-scroller";
import { Spinner } from "@/components/ui/spinner";
import type { Reader } from "../../pdf/reader";
import { isActive } from "../../state/answer";
import { showQuote, type ChatSnapshot, type ChatStore } from "../../state/chat";
import { useAppState, useDispatch } from "../../state/store";
import type { ChatEntry } from "../../translate/sidecar";
import { SafeMarkdown } from "../safe-markdown";
import { PanelHead, PanelNote } from "./panel";

const EMPTY: ChatSnapshot = { status: "loading", items: [], error: null, live: null, lastError: null };
const none = () => () => undefined;

export const useChat = (store: ChatStore | null): ChatSnapshot => useSyncExternalStore(store?.subscribe ?? none, store?.getSnapshot ?? (() => EMPTY));

/** Question: trimmed, 1 to 8000 characters (the core also cuts at 8000). */
const questionSchema = z.object({ question: z.string().trim().min(1, "Nhập câu hỏi").max(8000, "Câu hỏi dài tối đa 8000 ký tự") });

/** Suggestions before anything is asked: generic questions, not tied to a specific document. */
export const SUGGESTIONS = ["Tóm tắt ý chính của tài liệu này", "Giải thích các thuật ngữ quan trọng", "Tài liệu đưa ra kết luận gì?"];

/** Ask AI tab: one Q&A thread per document, stored in chat.json. */
export function ChatTab({ store, reader }: { store: ChatStore | null; reader: Reader | null }) {
  const { chatContext, chatFocus, settings } = useAppState();
  const dispatch = useDispatch();
  const snap = useChat(store);
  const [confirmClear, setConfirmClear] = useState(false);
  const { control, handleSubmit, reset, setError, setFocus, formState } = useForm({ resolver: zodResolver(questionSchema), defaultValues: { question: "" } });
  const answering = !!snap.live && isActive(snap.live.status);

  useEffect(() => {
    setFocus("question");
  }, [chatFocus, setFocus]);

  if (!store)
    return (
      <>
        <PanelHead title="Hỏi AI" />
        <div className="px-3">
          <PanelNote>Dịch tài liệu để hỏi về nó. Câu trả lời dựa trên đoạn gốc, bản dịch và bảng thuật ngữ của tài liệu.</PanelNote>
        </div>
      </>
    );

  // A reason from the store (e.g. the core is missing) shows in FieldError; on a successful send the field is cleared.
  const send = handleSubmit(({ question }) => {
    const reason = store.send(question, chatContext, settings.model);
    if (reason) setError("root", { message: reason });
    else reset({ question: "" });
  });

  const ask = (question: string) => {
    const reason = store.send(question, chatContext, settings.model);
    if (reason) setError("root", { message: reason });
  };

  const jump = (e: ChatEntry) => {
    if (e.paragraph_id && reader?.overlay.revealParagraph(e.paragraph_id)) return;
    const p = reader?.overlay.getMap()?.byId(e.paragraph_id);
    if (p) reader?.goToPage(p.page);
  };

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
                store.clear();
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
          (snap.items.length > 0 || snap.live) && (
            <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)}>
              Xóa lịch sử
            </Button>
          )
        )}
      </PanelHead>
      {snap.status === "broken" && <p className="p-3 text-sm">{snap.error}</p>}

      <MessageScrollerProvider autoScroll>
        <MessageScroller>
          <MessageScrollerViewport>
            <MessageScrollerContent className="gap-3 p-3">
              {snap.items.length === 0 && !snap.live && snap.status === "ready" && (
                <div className="flex flex-col gap-2">
                  <PanelNote>Hỏi về nội dung bài. Câu trả lời dựa trên đoạn gốc, bản dịch và bảng thuật ngữ của tài liệu. Bôi chọn chữ trên trang rồi bấm Hỏi để hỏi về đoạn đó.</PanelNote>
                  <div className="flex flex-col gap-1.5" aria-label="Gợi ý câu hỏi">
                    {SUGGESTIONS.map((s) => (
                      <button key={s} type="button" className="rounded-lg bg-background px-3 py-2 text-left text-sm text-muted-foreground shadow-sm hover:text-primary disabled:opacity-60" disabled={answering} onClick={() => ask(s)}>
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {snap.items.map((e, i) => (
                <MessageScrollerItem key={e.id} messageId={e.id} scrollAnchor={e.role === "user"}>
                  <Message align={e.role === "user" ? "end" : "start"}>
                    <Bubble variant={e.role === "user" ? "muted" : "ghost"} align={e.role === "user" ? "end" : "start"}>
                      {showQuote(snap.items, i) && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-auto justify-start py-1 text-left whitespace-normal"
                          onClick={() => jump(e)}
                          disabled={!e.paragraph_id}
                          title={e.paragraph_id ? "Nhảy tới đoạn này" : "Đoạn này không có trong bản đồ đoạn"}
                        >
                          <span className="line-clamp-2">{e.quote}</span>
                        </Button>
                      )}
                      {e.role === "user" ? <BubbleContent className="whitespace-pre-wrap">{e.content}</BubbleContent> : <LongAnswer text={e.content} />}
                      {e.role === "assistant" && <CopyButton text={e.content} />}
                    </Bubble>
                  </Message>
                </MessageScrollerItem>
              ))}
              {snap.live && (
                <MessageScrollerItem messageId="live" aria-busy>
                  <Message align="start">
                    <Bubble variant="ghost">
                      {!snap.live.text && snap.live.status === "waiting" && <Spinner aria-label="Đang chờ trả lời" />}
                      {snap.live.text && (
                        <BubbleContent className="font-serif text-base leading-relaxed">
                          <SafeMarkdown text={snap.live.text} />
                        </BubbleContent>
                      )}
                      <div>
                        <Button variant="outline" size="xs" onClick={() => store.stop()} disabled={snap.live.status === "stopping"}>
                          {snap.live.status === "stopping" ? "Đang dừng…" : "Stop"}
                        </Button>
                      </div>
                    </Bubble>
                  </Message>
                </MessageScrollerItem>
              )}
              {snap.lastError && (
                <p className="text-sm text-destructive" role="alert">
                  {snap.lastError}
                </p>
              )}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>

      <form className="flex flex-col gap-2 border-t p-3" onSubmit={send}>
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
        <Controller
          name="question"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid || !!formState.errors.root}>
              <InputGroup>
                <InputGroupTextarea
                  rows={3}
                  placeholder={chatContext ? "Hỏi về phần đã chọn…" : "Hỏi về bài này…"}
                  aria-label="Câu hỏi"
                  aria-invalid={fieldState.invalid}
                  {...field}
                  onKeyDown={(e) => {
                    // Enter sends; Shift+Enter inserts a newline; while composing diacritics (Vietnamese input method) Enter belongs to the input method
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      if (!answering) void send();
                    }
                  }}
                />
                <InputGroupAddon align="block-end">
                  <InputGroupButton type="submit" variant="default" size="sm" className="ml-auto" disabled={answering || snap.status !== "ready"}>
                    <Send />
                    Gửi
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
              <FieldError errors={[fieldState.error, formState.errors.root]} />
              <p className="text-xs text-muted-foreground">Enter gửi · Shift+Enter xuống dòng</p>
            </Field>
          )}
        />
      </form>
    </div>
  );
}

/**
 * A finished answer: longer than two lines is clamped to two lines, with a "Xem thêm"/"Thu gọn" button (like `toggle-more` in the
 * mockup). The button shows only when the text really overflows the two-line box; re-measured when the text or the sidebar width changes.
 */
export function LongAnswer({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  const id = useId();

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || open) return;
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, open]);

  return (
    <>
      <BubbleContent ref={box} id={id} className={cn("font-serif text-base leading-relaxed", !open && "line-clamp-2")}>
        <SafeMarkdown text={text} />
      </BubbleContent>
      {(overflows || open) && (
        <div>
          <Button
            type="button"
            variant="link"
            size="xs"
            className="h-auto px-0 transition-colors motion-reduce:transition-none"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(!open)}
          >
            {open ? "Thu gọn" : "Xem thêm"}
          </Button>
        </div>
      )}
    </>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div>
      <Button
        variant="ghost"
        size="xs"
        onClick={() =>
          void navigator.clipboard.writeText(text).then(
            () => setDone(true),
            () => setDone(false),
          )
        }
      >
        {done ? <Check /> : <Copy />}
        {done ? "Đã chép" : "Sao chép"}
      </Button>
    </div>
  );
}
