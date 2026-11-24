import { Check, ChevronDown, ChevronUp, Copy, MessageSquarePlus, NotebookPen, Square, X } from "lucide-react";
import { useEffect, useReducer, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import type { PaneSelection } from "../pdf/overlay";
import { answerReducer, initialAnswer, isActive, pump } from "../state/answer";
import { MAX_SELECTION } from "../state/chat";
import { ask as realAsk, type AskHandle, type AskRequest } from "../translate/assist";
import { Floating } from "./floating";
import { SafeMarkdown } from "../reader/safe-markdown";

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

/** Chừng này chỗ trống dưới vùng chọn thì thẻ mở xuống dưới; không thì mở lên trên. */
const ROOM_BELOW = 280;

/** Phần đã chọn khi mở hết: chỉ phần được gửi cho trợ lý (lõi cũng cắt ở cùng độ dài). */
export const clipQuote = (text: string): string => (text.length > MAX_SELECTION ? `${text.slice(0, MAX_SELECTION)} […]` : text);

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
  // Hướng mở chốt một lần lúc mở theo khoảng trống: để mặc định (lật theo chỗ còn lại) thì thẻ nhảy trên dưới mỗi khi
  // câu trả lời dài thêm.
  const [side] = useState<"top" | "bottom">(() => {
    const below = window.innerHeight - selection.anchor.bottom;
    return below >= ROOM_BELOW || selection.anchor.top < below ? "bottom" : "top";
  });

  useEffect(() => {
    // Model rỗng thì lõi dùng PDF_TRANSLATE_MODEL của file env; không có cả hai thì lõi báo lỗi rõ ràng.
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

  return (
    <Floating
      anchor={selection.anchor}
      side={side}
      align="start"
      sideOffset={8}
      collisionAvoidance={{ side: "none", align: "shift" }}
      role="dialog"
      aria-label="Explain this"
      data-status={answer.status}
      className="max-h-[70vh] w-[380px]"
      // Hợp đồng đóng: chỉ đóng bằng nút ✕ hoặc khi mở thẻ mới; Esc, bấm ra ngoài hay mất focus đều không đóng
      // (người dùng vừa đọc vừa chọn chữ khác trên trang, đóng sẽ hủy request đang chạy).
      onOpenChange={(_open, _reason, cancel) => cancel()}
    >
      <header className="flex items-center justify-between">
        <strong>Explain this</strong>
        <Button variant="ghost" size="icon-xs" onClick={onClose} aria-label="Đóng" title="Đóng">
          <X />
        </Button>
      </header>
      <div className="flex items-start gap-1 rounded-md bg-muted/50 px-2 py-1 text-xs text-muted-foreground">
        <span className={expanded ? "flex-1 whitespace-pre-wrap" : "line-clamp-1 flex-1"}>{expanded ? clipQuote(selection.text) : selection.text.slice(0, 400)}</span>
        <Button variant="ghost" size="icon-xs" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-label={expanded ? "Thu gọn" : "Xem hết phần đã chọn"} title={expanded ? "Thu gọn" : "Xem hết"}>
          {expanded ? <ChevronUp /> : <ChevronDown />}
        </Button>
      </div>
      <ScrollArea className="max-h-60 min-h-0">
        <div className="pr-3" aria-live="polite">
          {answer.status === "waiting" && !answer.text && <Spinner aria-label="Đang chờ trả lời" />}
          {answer.text && <SafeMarkdown text={answer.text} />}
          {answer.status === "error" && (
            <p className="text-destructive" role="alert">
              {answer.error}
            </p>
          )}
          {answer.status === "stopped" && <p className="text-xs text-muted-foreground">Đã dừng.</p>}
        </div>
      </ScrollArea>
      <footer className="flex flex-wrap gap-2">
        {isActive(answer.status) && (
          <Button variant="outline" size="xs" onClick={stop} disabled={answer.status === "stopping"}>
            <Square />
            {answer.status === "stopping" ? "Đang dừng…" : "Stop"}
          </Button>
        )}
        {finished && (
          <>
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                setSaved("saving");
                void onSaveNote(answer.text).then((ok) => setSaved(ok ? "saved" : "failed"));
              }}
              disabled={saved === "saving" || saved === "saved"}
              title="Highlight phần đã chọn và lưu lời giải thích làm ghi chú"
            >
              <NotebookPen />
              {saved === "saved" ? "Đã lưu" : saved === "failed" ? "Thử lưu lại" : "Lưu ghi chú"}
            </Button>
            <Button variant="outline" size="xs" onClick={() => onFollowUp(answer.text)} title="Mở tab Chat với phần đã chọn và lời giải thích này">
              <MessageSquarePlus />
              Hỏi tiếp
            </Button>
            <Button
              variant="outline"
              size="xs"
              onClick={() =>
                void navigator.clipboard.writeText(answer.text).then(
                  () => setCopied(true),
                  () => setCopied(false),
                )
              }
            >
              {copied ? <Check /> : <Copy />}
              {copied ? "Đã chép" : "Sao chép"}
            </Button>
          </>
        )}
      </footer>
    </Floating>
  );
}
