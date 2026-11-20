import { useEffect, useRef } from "react";
import type { Settings } from "../state/store";
import type { CoreInfo } from "../translate/client";
import { baseName } from "../translate/client";

interface Props {
  open: boolean;
  settings: Settings;
  core: CoreInfo | undefined;
  hasTranslation: boolean;
  onChange(patch: Partial<Settings>): void;
  onPickEnv(): void;
  onPickCore(): void;
  onStart(): void;
  onClose(): void;
}

/** Hộp thoại tùy chọn trước khi dịch. Không có màn hình nhập key: key và model nằm trong file cấu hình người dùng chọn. */
export function TranslateOptions({ open, settings, core, hasTranslation, onChange, onPickEnv, onPickCore, onStart, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} onClose={onClose} className="options">
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          onStart();
        }}
      >
        <h2>{hasTranslation ? "Dịch lại tài liệu" : "Dịch tài liệu"}</h2>

        <label className="field">
          <span>Trang cần dịch</span>
          <input value={settings.pages} placeholder="Để trống để dịch cả tài liệu, ví dụ 1-3,7" onChange={(e) => onChange({ pages: e.target.value })} />
        </label>

        <label className="check">
          <input type="checkbox" checked={!settings.noReview} onChange={(e) => onChange({ noReview: !e.target.checked })} />
          Soát lại bản dịch bằng lượt biên tập (chậm và tốn hơn, chính xác hơn)
        </label>
        <label className="check">
          <input type="checkbox" checked={settings.ignoreCache} onChange={(e) => onChange({ ignoreCache: e.target.checked })} />
          Dịch lại từ đầu, bỏ qua bản dịch đã lưu tạm
        </label>

        <div className="field">
          <span>File cấu hình chứa key và model</span>
          <div className="row">
            <code className="path" title={settings.envFile ?? undefined}>
              {settings.envFile ? baseName(settings.envFile) : "Chưa chọn (dùng file .env trong thư mục dự án nếu chạy từ mã nguồn)"}
            </code>
            <button type="button" onClick={onPickEnv}>
              Chọn file…
            </button>
          </div>
        </div>

        <details>
          <summary>Nâng cao</summary>
          <div className="field">
            <span>Lõi dịch đang dùng</span>
            <code className="path">{core ? `${core.command.display} — ${core.version}` : "Chưa tìm thấy"}</code>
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
          <button type="button" onClick={onClose}>
            Hủy
          </button>
          <button type="submit" className="primary">
            Bắt đầu dịch
          </button>
        </div>
      </form>
    </dialog>
  );
}
