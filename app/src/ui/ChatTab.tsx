import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Reader } from "../pdf/reader";
import { isActive } from "../state/answer";
import { showQuote, type ChatSnapshot, type ChatStore } from "../state/chat";
import { useAppState, useDispatch } from "../state/store";
import type { ChatEntry } from "../translate/sidecar";
import { SafeMarkdown } from "./safe-markdown";

const EMPTY: ChatSnapshot = { status: "loading", items: [], error: null, live: null, lastError: null };
const none = () => () => undefined;

export const useChat = (store: ChatStore | null): ChatSnapshot => useSyncExternalStore(store?.subscribe ?? none, store?.getSnapshot ?? (() => EMPTY));

/** Tab Chat: một luồng hỏi đáp mỗi tài liệu, lưu ở chat.json. */
export function ChatTab({ store, reader }: { store: ChatStore | null; reader: Reader | null }) {
  const { chatContext, chatFocus, settings } = useAppState();
  const dispatch = useDispatch();
  const snap = useChat(store);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const answering = !!snap.live && isActive(snap.live.status);

  useEffect(() => {
    input.current?.focus();
  }, [chatFocus]);

  // Giữ cuộn ở cuối khi có tin mới hay câu trả lời chạy ra.
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [snap.items.length, snap.live?.text, snap.lastError]);

  if (!store) return <p className="muted pad">Dịch tài liệu để hỏi về nó.</p>;

  const send = () => {
    const reason = store.send(draft, chatContext, settings.model);
    setProblem(reason);
    if (!reason) setDraft("");
  };

  const jump = (e: ChatEntry) => {
    if (e.paragraph_id && reader?.overlay.revealParagraph(e.paragraph_id)) return;
    const p = reader?.overlay.getMap()?.byId(e.paragraph_id);
    if (p) reader?.goToPage(p.page);
  };

  return (
    <div className="chat">
      <div className="chat-head row">
        {confirmClear ? (
          <>
            <span className="small">Xóa toàn bộ lịch sử chat của tài liệu này?</span>
            <button
              className="danger"
              onClick={() => {
                store.clear();
                setConfirmClear(false);
              }}
            >
              Xóa
            </button>
            <button onClick={() => setConfirmClear(false)}>Không</button>
          </>
        ) : (
          <>
            <span className="muted small">{snap.status === "ready" ? `${snap.items.length} tin` : snap.status === "loading" ? "Đang đọc…" : ""}</span>
            <span className="spacer" />
            <button onClick={() => setConfirmClear(true)} disabled={!snap.items.length && !snap.live}>
              Xóa lịch sử
            </button>
          </>
        )}
      </div>
      {snap.status === "broken" && <p className="pad">{snap.error}</p>}
      <div className="chat-list" ref={list} aria-live="polite">
        {snap.items.length === 0 && !snap.live && snap.status === "ready" && <p className="muted pad">Bôi đen chữ trên trang rồi bấm Hỏi, hoặc gõ câu hỏi về tài liệu bên dưới.</p>}
        {snap.items.map((e, i) => (
          <div key={e.id} className={`chat-msg ${e.role}`}>
            {showQuote(snap.items, i) && (
              <button className="chat-quote" onClick={() => jump(e)} disabled={!e.paragraph_id} title={e.paragraph_id ? "Nhảy tới đoạn này" : "Đoạn này không có trong bản đồ đoạn"}>
                <span className="chat-quote-text">{e.quote}</span>
              </button>
            )}
            {e.role === "user" ? <p className="chat-text">{e.content}</p> : <SafeMarkdown text={e.content} />}
            {e.role === "assistant" && <CopyButton text={e.content} />}
          </div>
        ))}
        {snap.live && (
          <div className="chat-msg assistant live">
            {!snap.live.text && snap.live.status === "waiting" && (
              <span className="dots" role="status" aria-label="Đang chờ trả lời">
                <i />
                <i />
                <i />
              </span>
            )}
            {snap.live.text && <SafeMarkdown text={snap.live.text} />}
            <button onClick={() => store.stop()} disabled={snap.live.status === "stopping"}>
              {snap.live.status === "stopping" ? "Đang dừng…" : "Stop"}
            </button>
          </div>
        )}
        {snap.lastError && (
          <p className="chat-error" role="alert">
            {snap.lastError}
          </p>
        )}
      </div>
      <div className="chat-input">
        {chatContext && (
          <div className="chat-context">
            <span className="chat-context-text" title={chatContext.quote}>
              {chatContext.quote}
            </span>
            <button className="icon" onClick={() => dispatch({ type: "set_chat_context", context: null })} aria-label="Bỏ trích dẫn" title="Bỏ trích dẫn">
              ✕
            </button>
          </div>
        )}
        <textarea
          ref={input}
          value={draft}
          rows={3}
          maxLength={8000}
          placeholder={chatContext ? "Hỏi về phần đã chọn…" : "Hỏi về tài liệu…"}
          aria-label="Câu hỏi"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Enter gửi; Shift+Enter xuống dòng; đang gõ dấu (bộ gõ tiếng Việt) thì Enter thuộc bộ gõ
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!answering) send();
            }
          }}
        />
        <div className="row">
          {problem && (
            <span className="warn small" role="alert">
              {problem}
            </span>
          )}
          <span className="spacer" />
          <button className="primary" onClick={send} disabled={answering || !draft.trim() || snap.status !== "ready"}>
            Gửi
          </button>
        </div>
      </div>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="chat-copy"
      onClick={() =>
        void navigator.clipboard.writeText(text).then(
          () => setDone(true),
          () => setDone(false),
        )
      }
    >
      {done ? "Đã chép" : "Sao chép"}
    </button>
  );
}
