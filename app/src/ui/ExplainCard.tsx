import { useEffect, useReducer, useRef, useState } from "react";
import type { PaneSelection } from "../pdf/overlay";
import { answerReducer, initialAnswer, isActive, pump } from "../state/answer";
import { MAX_SELECTION } from "../state/chat";
import { ask as realAsk, type AskHandle, type AskRequest } from "../translate/assist";
import { SafeMarkdown } from "./safe-markdown";

export type AskFn = (request: AskRequest) => AskHandle;

interface Props {
  selection: Pick<PaneSelection, "text" | "side" | "paragraph" | "anchor">;
  outDir: string;
  model: string;
  /** Tiến trình trợ lý đã chết hẳn (Rust báo `failed`): câu trả lời đang chờ chuyển thành lỗi. */
  assistDown: string | null;
  onClose(): void;
  /** Lưu vùng chọn thành highlight với lời giải thích làm ghi chú; trả false nếu không lưu được. */
  onSaveNote(explanation: string): Promise<boolean>;
  onFollowUp(explanation: string): void;
  ask?: AskFn;
}

const CARD_W = 380;
const MARGIN = 8;
/** Chừng này chỗ trống dưới vùng chọn thì thẻ mở xuống dưới; không thì mở lên trên (lớn dần lên). */
const ROOM_BELOW = 280;

/** Phần đã chọn khi mở hết: chỉ phần được gửi cho trợ lý (lõi cũng cắt ở cùng độ dài). */
export const clipQuote = (text: string): string => (text.length > MAX_SELECTION ? `${text.slice(0, MAX_SELECTION)} […]` : text);

/** Vị trí thẻ (fixed, px): dưới vùng chọn nếu đủ chỗ, không thì phía trên; luôn trong cửa sổ. */
export function cardPosition(anchor: PaneSelection["anchor"], viewport: { width: number; height: number }): { left: number; top?: number; bottom?: number } {
  const left = Math.min(Math.max(anchor.left, MARGIN), Math.max(viewport.width - CARD_W - MARGIN, MARGIN));
  if (viewport.height - anchor.bottom >= ROOM_BELOW || anchor.top < viewport.height - anchor.bottom) return { left, top: Math.max(Math.min(anchor.bottom + MARGIN, viewport.height - ROOM_BELOW), MARGIN) };
  return { left, bottom: Math.max(viewport.height - anchor.top + MARGIN, MARGIN) };
}

/**
 * Thẻ "Explain this": giải thích phần đã chọn theo ngữ cảnh. Gắn `key` mới cho mỗi lần Explain: thẻ cũ unmount thì
 * request cũ bị hủy (mỗi lúc chỉ một thẻ). Thẻ chỉ đóng bằng ✕ hoặc khi mở thẻ mới, không đóng khi bấm ra ngoài hay
 * nhấn Esc (người dùng thường vừa đọc lời giải thích vừa chọn chữ khác trên trang).
 */
export function ExplainCard({ selection, outDir, model, assistDown, onClose, onSaveNote, onFollowUp, ask = realAsk }: Props) {
  const [answer, dispatch] = useReducer(answerReducer, initialAnswer);
  const [expanded, setExpanded] = useState(false);
  const [saved, setSaved] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [copied, setCopied] = useState(false);
  const handle = useRef<AskHandle | null>(null);

  useEffect(() => {
    if (!model.trim()) {
      dispatch({ type: "fail", message: "Chưa chọn model. Mở Cài đặt (Cmd+,) để chọn model cho trợ lý." });
      return;
    }
    const h = ask({
      mode: "explain",
      model: model.trim(),
      outDir,
      selection: selection.text.slice(0, MAX_SELECTION),
      ...(selection.paragraph ? { paragraphId: selection.paragraph.id } : {}),
      ...(selection.side ? { side: selection.side } : {}),
    });
    handle.current = h;
    let alive = true;
    void pump(h, dispatch, () => alive);
    return () => {
      alive = false;
      h.cancel();
      handle.current = null;
    };
    // một thẻ = một request; thẻ mới có key mới
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (assistDown && isActive(answer.status)) {
      handle.current?.cancel();
      dispatch({ type: "fail", message: assistDown });
    }
  }, [assistDown, answer.status]);

  const stop = () => {
    handle.current?.cancel();
    dispatch({ type: "stop" });
  };

  const finished = answer.status === "done" || (answer.status === "stopped" && answer.text.trim() !== "");
  const pos = cardPosition(selection.anchor, { width: window.innerWidth, height: window.innerHeight });

  return (
    <section className="explain-card pt-ui" role="dialog" aria-label="Explain this" style={pos} data-status={answer.status}>
      <header className="explain-head">
        <strong>Explain this</strong>
        <button className="icon" onClick={onClose} aria-label="Đóng" title="Đóng">
          ✕
        </button>
      </header>
      <div className={expanded ? "explain-quote open" : "explain-quote"}>
        <span className="explain-quote-text">{expanded ? clipQuote(selection.text) : selection.text.slice(0, 400)}</span>
        <button className="icon" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-label={expanded ? "Thu gọn" : "Xem hết phần đã chọn"} title={expanded ? "Thu gọn" : "Xem hết"}>
          {expanded ? "⌃" : "⌄"}
        </button>
      </div>
      <div className="explain-body" aria-live="polite">
        {answer.status === "waiting" && !answer.text && (
          <span className="dots" role="status" aria-label="Đang chờ trả lời">
            <i />
            <i />
            <i />
          </span>
        )}
        {answer.text && <SafeMarkdown text={answer.text} />}
        {answer.status === "error" && (
          <p className="explain-error" role="alert">
            {answer.error}
          </p>
        )}
        {answer.status === "stopped" && <p className="muted small">Đã dừng.</p>}
      </div>
      <footer className="explain-foot">
        {isActive(answer.status) && (
          <button onClick={stop} disabled={answer.status === "stopping"}>
            {answer.status === "stopping" ? "Đang dừng…" : "Stop"}
          </button>
        )}
        {finished && (
          <>
            <button
              onClick={() => {
                setSaved("saving");
                void onSaveNote(answer.text).then((ok) => setSaved(ok ? "saved" : "failed"));
              }}
              disabled={saved === "saving" || saved === "saved"}
              title="Highlight phần đã chọn và lưu lời giải thích làm ghi chú"
            >
              {saved === "saved" ? "Đã lưu" : saved === "failed" ? "Thử lưu lại" : "Lưu ghi chú"}
            </button>
            <button onClick={() => onFollowUp(answer.text)} title="Mở tab Chat với phần đã chọn và lời giải thích này">
              Hỏi tiếp
            </button>
            <button
              onClick={() =>
                void navigator.clipboard.writeText(answer.text).then(
                  () => setCopied(true),
                  () => setCopied(false),
                )
              }
            >
              {copied ? "Đã chép" : "Sao chép"}
            </button>
          </>
        )}
      </footer>
    </section>
  );
}
