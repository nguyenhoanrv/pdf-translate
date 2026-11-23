import { useMemo, useRef, useState } from "react";
import { editProblem, REASON_EMPTY, REASON_NUMBERS, REASON_TOKENS, splitTokens, tokenDiff, tokensOf, type OverrideEntry } from "../state/edits";
import type { ParagraphRecord } from "../translate/sidecar";

interface Props {
  paragraph: ParagraphRecord;
  /** Bản sửa đang có của đoạn (overrides.json), null nếu đoạn đang dùng bản máy dịch. */
  current: OverrideEntry | null;
  /** Lý do lõi từ chối bản sửa này ở lần chạy gần nhất. */
  rejected: string | null;
  /** Lý do đang khóa việc sửa (lõi đang chạy trên tài liệu này), hoặc null. */
  locked: string | null;
  /** Số đoạn khác cùng chữ nguồn (`sameSourceCount`): chỗ sửa khóa theo chữ nguồn nên chúng đổi theo. */
  sameSource?: number;
  /** Lưu; trả lý do nếu không lưu được. */
  onSave(translation: string): string | null;
  onRestore(): void;
  onClose(): void;
  /** Có thì hiện nút "Lưu và dựng lại": lưu xong gọi hàm này để dựng lại PDF ngay. */
  onRebuild?: () => void;
}

/** Chữ có placeholder/thẻ tô thành ô riêng, để người dùng thấy rõ chỗ không được xóa. */
export function TokenText({ text }: { text: string }) {
  return (
    <>
      {splitTokens(text).map((part, i) =>
        part.token ? (
          <code key={i} className="ph" title={part.text.startsWith("<") ? "Thẻ kiểu chữ: giữ nguyên" : "Placeholder công thức hay ký hiệu: giữ nguyên"}>
            {part.text}
          </code>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

/** Lời giải thích người đọc được cho lý do của chốt chặn. */
export function explainProblem(problem: string, missing: string[], extra: string[]): string {
  if (problem === REASON_EMPTY) return "Bản dịch không được để trống.";
  if (problem === REASON_TOKENS) {
    const parts: string[] = [];
    if (missing.length) parts.push(`đang thiếu ${missing.join(", ")}`);
    if (extra.length) parts.push(`có thêm ${extra.join(", ")} không có trong chữ gốc`);
    return `Placeholder và thẻ phải giữ đúng như chữ gốc: ${parts.join("; ") || "đã bị đổi"}. BabelDOC dùng chúng để dựng lại công thức và kiểu chữ, nên chưa lưu được.`;
  }
  if (problem === REASON_NUMBERS) return "Các chữ số phải giữ nguyên như chữ gốc (đổi dấu thập phân hay dấu hàng nghìn, như 3.5 thành 3,5, thì được).";
  return problem;
}

/** Sửa chữ dịch của một đoạn: chữ gốc chỉ đọc, ô sửa chữ dịch thô (còn placeholder và thẻ), Lưu, Hủy, Khôi phục bản máy dịch. */
export function EditParagraph({ paragraph, current, rejected, locked, sameSource = 0, onSave, onRestore, onClose, onRebuild }: Props) {
  const initial = current?.translation ?? paragraph.dst_raw;
  const [text, setText] = useState(initial);
  const [saveError, setSaveError] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const problem = editProblem(paragraph.src_raw, text);
  const { missing, extra } = useMemo(() => tokenDiff(paragraph.src_raw, text), [paragraph.src_raw, text]);
  const required = useMemo(() => [...new Set(tokensOf(paragraph.src_raw))], [paragraph.src_raw]);
  const unchanged = text === initial;
  const canSave = !locked && !problem && !unchanged && !!paragraph.source_key;

  const insert = (token: string) => {
    const el = area.current;
    const at = el ? el.selectionStart : text.length;
    const end = el ? el.selectionEnd : text.length;
    const next = text.slice(0, at) + token + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  };

  const save = (rebuild = false) => {
    if (!canSave) return;
    const error = onSave(text);
    if (error) {
      setSaveError(error);
      return;
    }
    onClose();
    if (rebuild) onRebuild?.();
  };

  return (
    <div className="edit-backdrop pt-ui" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="edit-paragraph"
        role="dialog"
        aria-modal="true"
        aria-label="Sửa bản dịch của đoạn"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            save(!!onRebuild);
          }
        }}
      >
        <header className="edit-head">
          <strong>Sửa bản dịch · trang {paragraph.page}</strong>
          {current && <span className="badge">Đã sửa tay</span>}
          <button onClick={onClose} aria-label="Đóng" title="Đóng (Esc)">
            ✕
          </button>
        </header>

        <section>
          <h3>Chữ gốc</h3>
          <p className="edit-src" aria-label="Chữ gốc (chỉ đọc)">
            {paragraph.src_text || "(không có chữ gốc)"}
          </p>
        </section>

        {rejected && (
          <p className="warn" role="alert">
            Lần chạy gần nhất, lõi từ chối bản sửa này ({rejected}), nên đoạn đang dùng bản máy dịch. Sửa lại cho đúng rồi lưu.
          </p>
        )}
        {locked && (
          <p className="warn" role="status">
            {locked}
          </p>
        )}
        {sameSource > 0 && !!paragraph.source_key && (
          <p className="warn" role="note">
            Có {sameSource} đoạn khác cùng chữ nguồn sẽ đổi theo.
          </p>
        )}
        {!paragraph.source_key && <p className="warn">Bản dịch này làm từ phiên bản cũ, đoạn chưa có khóa nối với lõi. Dịch lại để sửa được.</p>}

        <section>
          <h3>
            <label htmlFor="edit-dst">Bản dịch (thô)</label>
          </h3>
          {required.length > 0 && (
            <div className="ph-list" aria-label="Placeholder và thẻ phải giữ">
              <span className="muted small">Giữ nguyên:</span>
              {required.map((t) =>
                missing.includes(t) ? (
                  <button key={t} className="ph ph-missing" onClick={() => insert(t)} disabled={!!locked} title={`Đã bị xóa. Bấm để chèn lại ${t} vào chỗ con trỏ.`}>
                    {t} +
                  </button>
                ) : (
                  <code key={t} className="ph ph-ok" title="Còn đủ">
                    {t}
                  </code>
                ),
              )}
            </div>
          )}
          {/* lý do nằm trên ô sửa để luôn thấy, kể cả khi đoạn dài */}
          {problem && (
            <p className="error-text" role="alert">
              {explainProblem(problem, missing, extra)}
            </p>
          )}
          {saveError && !problem && (
            <p className="error-text" role="alert">
              {saveError}
            </p>
          )}
          <textarea
            id="edit-dst"
            ref={area}
            autoFocus
            value={text}
            spellCheck={false}
            rows={Math.min(14, Math.max(4, Math.ceil(text.length / 70)))}
            onChange={(e) => {
              setText(e.target.value);
              setSaveError(null);
            }}
          />
          <div className="edit-preview" aria-label="Xem trước">
            <TokenText text={text} />
          </div>
        </section>

        <footer className="edit-actions">
          {current && (
            <button
              onClick={() => {
                onRestore();
                onClose();
              }}
              disabled={!!locked} title="Bỏ bản sửa tay, dùng lại bản dịch của máy ở lần dựng lại sau">
              Khôi phục bản máy dịch
            </button>
          )}
          <span className="spacer" />
          <button onClick={onClose}>Hủy</button>
          {onRebuild ? (
            <>
              <button onClick={() => save()} disabled={!canSave} title={unchanged ? "Chưa có thay đổi" : "Chỉ lưu, để sửa thêm đoạn khác rồi dựng lại một lần"}>
                Chỉ lưu
              </button>
              <button className="primary" onClick={() => save(true)} disabled={!canSave} title={unchanged ? "Chưa có thay đổi" : "Lưu rồi dựng lại PDF ngay (Cmd+Enter)"}>
                Lưu và dựng lại
              </button>
            </>
          ) : (
            <button className="primary" onClick={() => save()} disabled={!canSave} title={unchanged ? "Chưa có thay đổi" : "Lưu (Cmd+Enter); bấm Dựng lại để áp vào PDF"}>
              Lưu
            </button>
          )}
        </footer>
        <p className="muted small">
          {onRebuild
            ? "Sửa nhiều đoạn thì bấm Chỉ lưu từng đoạn, rồi Dựng lại một lần ở thanh trên. Chỗ sửa còn nguyên cả khi dịch lại."
            : "Lưu xong, bấm Dựng lại ở thanh trên để áp chỗ sửa vào PDF. Chỗ sửa còn nguyên cả khi dịch lại."}
        </p>
      </div>
    </div>
  );
}
