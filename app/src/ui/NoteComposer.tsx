import { useState } from "react";

interface Props {
  /** Vùng (px, theo viewport) mà ô ghi chú bám vào: vùng chọn hoặc chỗ vừa bấm. */
  anchor: { top: number; bottom: number; left: number; right: number };
  /** Chữ được highlight, hiện ngắn gọn ở đầu ô để biết ghi chú cho chỗ nào. */
  quote: string;
  /** Ghi chú đang có (sửa ghi chú của highlight cũ); rỗng khi thêm mới. */
  initial?: string;
  /** Lưu; trả lý do nếu không lưu được (ô vẫn mở để không mất chữ). */
  onSave(note: string): Promise<string | null> | string | null;
  onClose(): void;
}

const WIDTH = 320;
/** Chiều cao ước lượng của ô, để đặt ô lên trên vùng chọn khi phía dưới không đủ chỗ. */
const HEIGHT = 190;
const GAP = 8;

/** Vị trí (fixed, px) của ô: dưới vùng bám, hoặc trên nếu phía dưới không đủ chỗ; luôn nằm trong cửa sổ. */
export function composerPosition(anchor: Props["anchor"], viewport: { width: number; height: number }): { top: number; left: number } {
  const below = anchor.bottom + GAP + HEIGHT <= viewport.height;
  const top = below ? anchor.bottom + GAP : Math.max(GAP, anchor.top - GAP - HEIGHT);
  const center = (anchor.left + anchor.right) / 2;
  const left = Math.min(Math.max(center - WIDTH / 2, GAP), Math.max(viewport.width - WIDTH - GAP, GAP));
  return { top, left };
}

/**
 * Ô ghi chú nổi ngay trên trang: thêm ghi chú cho chỗ vừa bôi đen (tạo highlight kèm ghi chú) hoặc sửa ghi chú của một
 * highlight, khỏi phải mở tab Ghi chú. Cmd+Enter lưu, Esc đóng không lưu.
 */
export function NoteComposer({ anchor, quote, initial = "", onSave, onClose }: Props) {
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pos = composerPosition(anchor, { width: window.innerWidth, height: window.innerHeight });
  const isNew = !initial;
  // Highlight mới thì được lưu khi chưa gõ gì (chỉ highlight); sửa ghi chú cũ thì phải có thay đổi.
  const canSave = !saving && (isNew || text.trim() !== initial.trim());

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    const reason = await onSave(text);
    setSaving(false);
    if (reason) setError(reason);
    else onClose();
  };

  return (
    <div
      className="note-composer pt-ui"
      role="dialog"
      aria-label={isNew ? "Thêm ghi chú" : "Sửa ghi chú"}
      style={{ top: pos.top, left: pos.left, width: WIDTH }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void save();
        }
      }}
    >
      <p className="note-composer-quote muted small" title={quote}>
        {quote || "(không có chữ)"}
      </p>
      <textarea
        autoFocus
        value={text}
        placeholder="Ghi chú (có thể để trống)"
        aria-label="Ghi chú"
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
      />
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className="row note-composer-actions">
        <span className="muted small">Cmd+Enter để lưu</span>
        <span className="spacer" />
        <button onClick={onClose}>Hủy</button>
        <button className="primary" onClick={() => void save()} disabled={!canSave}>
          Lưu
        </button>
      </div>
    </div>
  );
}
