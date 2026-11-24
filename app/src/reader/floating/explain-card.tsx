import { Check, Copy, MessageSquarePlus, NotebookPen, Sparkles, Square } from "lucide-react";
import { useEffect, useReducer, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { ParagraphRecord } from "../../translate/sidecar";
import { answerReducer, initialAnswer, isActive, pump } from "../../state/answer";
import { MAX_SELECTION } from "../../state/chat";
import { formatUsd } from "../../state/run-cost";
import { ask as realAsk, type AskHandle, type AskRequest, type Side } from "../../translate/assist";
import { SafeMarkdown } from "../safe-markdown";
import type { AnchorRect } from "./anchor";
import { FloatingCard } from "./floating";

export type AskFn = (request: AskRequest) => AskHandle;

/** Phần được giải thích: chữ, bên và đoạn chứa nó (nếu có bản đồ đoạn), chỗ neo trên màn hình. */
export interface ExplainTarget {
  text: string;
  side: Side | null;
  paragraph: ParagraphRecord | null;
  anchor: AnchorRect;
}

interface Props {
  target: ExplainTarget;
  outDir: string;
  model: string;
  /** Tiến trình trợ lý đã chết hẳn (Rust báo `failed`): câu trả lời đang chờ chuyển thành lỗi. */
  assistDown: string | null;
  onClose(): void;
  /** Lưu lời giải thích thành ghi chú; trả false nếu không lưu được. */
  onSaveNote(explanation: string): Promise<boolean>;
  onFollowUp(explanation: string): void;
  ask?: AskFn;
}

/** Phần trích dài hơn chừng này ký tự thì rút gọn và có "Xem thêm". */
const LONG_QUOTE = 160;

/** Phần đã chọn khi mở hết: chỉ phần được gửi cho trợ lý (lõi cũng cắt ở cùng độ dài). */
export const clipQuote = (text: string): string => (text.length > MAX_SELECTION ? `${text.slice(0, MAX_SELECTION)} […]` : text);

/** Tên model hiển thị: model rỗng thì lõi dùng model của file cấu hình. */
const modelLabel = (model: string): string => model.trim() || "model trong file cấu hình";

/**
 * Thẻ Giải thích: giải thích phần đã chọn theo ngữ cảnh, câu trả lời chạy ra dần. Gắn `key` mới cho mỗi lần mở: thẻ cũ unmount
 * thì request cũ bị hủy (mỗi lúc chỉ một thẻ). Đóng bằng ✕ hoặc Esc; bấm ra ngoài không đóng để không mất câu trả lời đang chạy.
 */
export function ExplainCard({ target, outDir, model, assistDown, onClose, onSaveNote, onFollowUp, ask = realAsk }: Props) {
  const [answer, dispatch] = useReducer(answerReducer, initialAnswer);
  const [expanded, setExpanded] = useState(false);
  const [saved, setSaved] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [copied, setCopied] = useState(false);
  const handle = useRef<AskHandle | null>(null);
  const saveButton = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    // Model rỗng thì lõi dùng PDF_TRANSLATE_MODEL của file env; không có cả hai thì lõi báo lỗi rõ ràng.
    const h = ask({
      mode: "explain",
      model: model.trim(),
      outDir,
      selection: target.text.slice(0, MAX_SELECTION),
      ...(target.paragraph ? { paragraphId: target.paragraph.id } : {}),
      ...(target.side ? { side: target.side } : {}),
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

  const finished = answer.status === "done" || (answer.status === "stopped" && answer.text.trim() !== "");

  // Trả lời xong: đưa focus tới nút lưu mà không cuộn (focus thường làm thẻ tự cuộn, mất phần đầu câu trả lời);
  // vị trí được tính lại theo cỡ mới của thẻ qua `layoutKey`.
  useEffect(() => {
    if (finished) saveButton.current?.focus({ preventScroll: true });
  }, [finished]);

  const stop = () => {
    handle.current?.cancel();
    dispatch({ type: "stop" });
  };

  const save = () => {
    setSaved("saving");
    void onSaveNote(answer.text).then(
      (ok) => setSaved(ok ? "saved" : "failed"),
      () => setSaved("failed"),
    );
  };

  const copy = () =>
    void navigator.clipboard.writeText(answer.text).then(
      () => setCopied(true),
      () => setCopied(false),
    );

  const long = target.text.length > LONG_QUOTE;
  const usage = answer.usage;
  const meta = isActive(answer.status)
    ? `Đang hỏi ${modelLabel(model)}…`
    : answer.status === "done"
      ? `${modelLabel(model)} · ${usage?.cost_usd != null ? formatUsd(usage.cost_usd) : "chưa rõ giá"}`
      : modelLabel(model);

  return (
    <FloatingCard
      anchor={target.anchor}
      label="Giải thích"
      title={
        <>
          <Sparkles className="size-4" />
          Giải thích
        </>
      }
      layoutKey={finished}
      onClose={onClose}
      estimatedHeight={360}
      data-status={answer.status}
    >
      <div className="rounded-md bg-muted/60 px-2 py-1.5 text-xs text-muted-foreground">
        <p className={expanded ? "whitespace-pre-wrap" : "line-clamp-2"}>“{expanded ? clipQuote(target.text) : target.text.slice(0, 400)}”</p>
        {long && (
          <Button variant="link" size="xs" className="h-auto px-0" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
            {expanded ? "Thu gọn" : "Xem thêm"}
          </Button>
        )}
      </div>
      <div className="min-h-0 text-sm" aria-live="polite">
        {answer.status === "waiting" && !answer.text && <Spinner aria-label="Đang chờ trả lời" />}
        {answer.text && <SafeMarkdown text={answer.text} />}
        {answer.status === "error" && (
          <p className="text-destructive" role="alert">
            {answer.error}
          </p>
        )}
        {answer.status === "stopped" && <p className="text-xs text-muted-foreground">Đã dừng.</p>}
      </div>
      <p className="text-xs text-muted-foreground">{meta}</p>
      <footer className="flex flex-wrap justify-end gap-2">
        {isActive(answer.status) && (
          <Button variant="outline" size="xs" onClick={stop} disabled={answer.status === "stopping"}>
            <Square />
            {answer.status === "stopping" ? "Đang dừng…" : "Stop"}
          </Button>
        )}
        {finished && (
          <>
            <Button variant="outline" size="xs" onClick={copy}>
              {copied ? <Check /> : <Copy />}
              {copied ? "Đã chép" : "Sao chép"}
            </Button>
            <Button variant="outline" size="xs" onClick={() => onFollowUp(answer.text)} title="Mở tab Hỏi AI với phần đã chọn và lời giải thích này">
              <MessageSquarePlus />
              Hỏi tiếp
            </Button>
            <Button ref={saveButton} size="xs" onClick={save} disabled={saved === "saving" || saved === "saved"} title="Highlight phần đã chọn và lưu lời giải thích làm ghi chú">
              <NotebookPen />
              {saved === "saved" ? "Đã lưu" : saved === "failed" ? "Thử lưu lại" : "Lưu thành ghi chú"}
            </Button>
          </>
        )}
      </footer>
    </FloatingCard>
  );
}
