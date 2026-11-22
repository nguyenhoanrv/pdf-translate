import { useEffect, useRef } from "react";
import { modelSource, settingsNotices } from "../state/settings";
import type { AppState, Settings } from "../state/store";
import type { CoreSource, EnvCheck } from "../translate/client";

interface Props {
  open: boolean;
  settings: Settings;
  envCheck: EnvCheck | null;
  core: AppState["core"];
  onChange(patch: Partial<Settings>): void;
  onPickEnv(): void;
  onPickCore(): void;
  onRecheckEnv(): void;
  onClose(): void;
}

const SOURCE_LABELS: Record<CoreSource, string> = {
  custom: "đường dẫn bạn đặt",
  repo: "mã nguồn trong repo (uv run)",
  installed: "bản cài trên máy",
};

/**
 * Cài đặt (Cmd+, hoặc nút trên thanh công cụ): file env chứa key, model dùng cho cả dịch lẫn soát, công tắc soát, lõi dịch.
 * App không đọc giá trị key: Rust chỉ báo file có key cho model hay không, cùng tên các model đặt trong file.
 */
export function SettingsDialog({ open, settings, envCheck, core, onChange, onPickEnv, onPickCore, onRecheckEnv, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Mở lại Cài đặt thì kiểm lại file: người dùng có thể vừa sửa nó ngoài app.
  useEffect(() => {
    if (open) onRecheckEnv();
    // chỉ chạy khi hộp thoại vừa mở
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const notices = settingsNotices(settings, envCheck);
  const fromFile = settings.envFile && envCheck ? envCheck : null;

  return (
    <dialog ref={ref} onClose={onClose} className="options" aria-label="Cài đặt">
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          onClose();
        }}
      >
        <h2>Cài đặt</h2>

        <div className="field">
          <span>File cấu hình chứa key</span>
          <div className="row">
            <code className="path" title={settings.envFile ?? undefined}>
              {settings.envFile ?? "Chưa chọn"}
            </code>
            <button type="button" onClick={onPickEnv}>
              Chọn file…
            </button>
          </div>
          <span className="small muted">Cùng định dạng .env.example. Lõi chỉ đọc file này; mọi file .env khác (cạnh PDF, trong repo) bị bỏ qua.</span>
        </div>

        <label className="field">
          <span>Model</span>
          <input
            value={settings.model}
            placeholder={fromFile?.fileModel ?? envCheck?.model ?? "openrouter/deepseek/deepseek-chat"}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            onChange={(e) => onChange({ model: e.target.value })}
          />
          <span className="small muted">{modelSource(settings, envCheck)}</span>
        </label>

        {fromFile && (fromFile.reviewModel || fromFile.glossaryModel || fromFile.customApiBase) && (
          <div className="field">
            <span>Đặt sẵn trong file cấu hình (chỉ đọc, sửa trong file)</span>
            {fromFile.reviewModel && (
              <code className="small">PDF_TRANSLATE_REVIEW_MODEL = {fromFile.reviewModel} (lượt soát dùng model này)</code>
            )}
            {fromFile.glossaryModel && (
              <code className="small">PDF_TRANSLATE_GLOSSARY_MODEL = {fromFile.glossaryModel} (lượt 0 rút thuật ngữ dùng model này)</code>
            )}
            {fromFile.customApiBase && <code className="small">PDF_TRANSLATE_API_BASE đã đặt: request đi tới máy chủ tự chọn</code>}
          </div>
        )}

        <label className="check">
          <input type="checkbox" checked={!settings.noReview} onChange={(e) => onChange({ noReview: !e.target.checked })} />
          Soát lại bản dịch bằng lượt biên tập (chậm và tốn hơn, chính xác hơn)
        </label>

        {notices.length > 0 && (
          <div className="field" role="status">
            {notices.map((n) => (
              <span key={n.text} className={n.level === "error" ? "warn" : "small muted"}>
                {n.text}
              </span>
            ))}
          </div>
        )}
        {notices.length === 0 && envCheck?.status === "ok" && settings.envFile && <p className="small muted">File cấu hình có key cho model {envCheck.model}.</p>}

        <details>
          <summary>Lõi dịch</summary>
          <div className="field">
            <span>Đang dùng</span>
            {core.info ? (
              <>
                <code className="path" title={core.info.command.display}>
                  {core.info.command.display}
                </code>
                <span className="small muted">
                  {SOURCE_LABELS[core.info.command.source]}, {core.info.version}
                </span>
                {core.info.skipped.length > 0 && <span className="small muted">Đã bỏ qua: {core.info.skipped.join("; ")}</span>}
              </>
            ) : (
              <span className="warn">{core.status === "checking" ? "Đang tìm…" : "Chưa tìm thấy"}</span>
            )}
            <div className="row">
              <code className="path">{settings.corePath ?? "Tự tìm"}</code>
              <button type="button" onClick={onPickCore}>
                Đặt đường dẫn…
              </button>
              {settings.corePath && (
                <button type="button" onClick={() => onChange({ corePath: null })}>
                  Về tự tìm
                </button>
              )}
            </div>
          </div>
        </details>

        <div className="actions">
          <button type="submit" className="primary">
            Xong
          </button>
        </div>
      </form>
    </dialog>
  );
}
