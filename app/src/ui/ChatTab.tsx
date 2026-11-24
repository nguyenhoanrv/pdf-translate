import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Copy, Send, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Field, FieldError } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { Message } from "@/components/ui/message";
import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport } from "@/components/ui/message-scroller";
import { Spinner } from "@/components/ui/spinner";
import type { Reader } from "../pdf/reader";
import { isActive } from "../state/answer";
import { showQuote, type ChatSnapshot, type ChatStore } from "../state/chat";
import { useAppState, useDispatch } from "../state/store";
import type { ChatEntry } from "../translate/sidecar";
import { SafeMarkdown } from "../reader/safe-markdown";

const EMPTY: ChatSnapshot = { status: "loading", items: [], error: null, live: null, lastError: null };
const none = () => () => undefined;

export const useChat = (store: ChatStore | null): ChatSnapshot => useSyncExternalStore(store?.subscribe ?? none, store?.getSnapshot ?? (() => EMPTY));

/** Câu hỏi: bỏ khoảng trắng đầu cuối, 1 đến 8000 ký tự (lõi cũng cắt ở 8000). */
const questionSchema = z.object({ question: z.string().trim().min(1, "Nhập câu hỏi").max(8000, "Câu hỏi dài tối đa 8000 ký tự") });

/** Tab Chat: một luồng hỏi đáp mỗi tài liệu, lưu ở chat.json. */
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

  if (!store) return <p className="p-3 text-sm text-muted-foreground">Dịch tài liệu để hỏi về nó.</p>;

  // Lý do từ store (ví dụ chưa có lõi) hiện ở FieldError; gửi được thì xóa ô.
  const send = handleSubmit(({ question }) => {
    const reason = store.send(question, chatContext, settings.model);
    if (reason) setError("root", { message: reason });
    else reset({ question: "" });
  });

  const jump = (e: ChatEntry) => {
    if (e.paragraph_id && reader?.overlay.revealParagraph(e.paragraph_id)) return;
    const p = reader?.overlay.getMap()?.byId(e.paragraph_id);
    if (p) reader?.goToPage(p.page);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b px-3 py-1.5">
        {confirmClear ? (
          <>
            <span className="text-xs">Xóa toàn bộ lịch sử chat của tài liệu này?</span>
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
          <>
            <span className="text-xs text-muted-foreground">{snap.status === "ready" ? `${snap.items.length} tin` : snap.status === "loading" ? "Đang đọc…" : ""}</span>
            <span className="flex-1" />
            <Button variant="ghost" size="xs" onClick={() => setConfirmClear(true)} disabled={!snap.items.length && !snap.live}>
              Xóa lịch sử
            </Button>
          </>
        )}
      </div>
      {snap.status === "broken" && <p className="p-3 text-sm">{snap.error}</p>}

      <MessageScrollerProvider autoScroll>
        <MessageScroller>
          <MessageScrollerViewport>
            <MessageScrollerContent className="gap-3 p-3">
              {snap.items.length === 0 && !snap.live && snap.status === "ready" && <p className="text-sm text-muted-foreground">Bôi đen chữ trên trang rồi bấm Hỏi, hoặc gõ câu hỏi về tài liệu bên dưới.</p>}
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
                      <BubbleContent className={e.role === "user" ? "whitespace-pre-wrap" : undefined}>{e.role === "user" ? e.content : <SafeMarkdown text={e.content} />}</BubbleContent>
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
                        <BubbleContent>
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
          <div className="flex items-center gap-2 rounded-md border bg-muted/50 px-2 py-1 text-xs">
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
                  placeholder={chatContext ? "Hỏi về phần đã chọn…" : "Hỏi về tài liệu…"}
                  aria-label="Câu hỏi"
                  aria-invalid={fieldState.invalid}
                  {...field}
                  onKeyDown={(e) => {
                    // Enter gửi; Shift+Enter xuống dòng; đang gõ dấu (bộ gõ tiếng Việt) thì Enter thuộc bộ gõ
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
            </Field>
          )}
        />
      </form>
    </div>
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
