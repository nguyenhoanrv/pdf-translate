import { useEffect, useRef } from "react";
import { translateBlocker } from "../state/settings";
import type { Settings } from "../state/store";
import type { EnvCheck } from "../translate/client";
import { baseName } from "../translate/client";

interface Props {
  open: boolean;
  settings: Settings;
  envCheck: EnvCheck | null;
  hasTranslation: boolean;
  /** Đang dịch file khác: bấm dịch thì tài liệu này được xếp vào hàng đợi. */
  queueBusy?: boolean;
  onChange(patch: Partial<Settings>): void;
  onOpenSettings(): void;
  onStart(): void;
  onClose(): void;
}

/** Hộp thoại tùy chọn trước khi dịch. File cấu hình, model và lượt soát nằm trong Cài đặt; ở đây chỉ tóm tắt. */
export function TranslateOptions({ open, settings, envCheck, hasTranslation, queueBusy = false, onChange, onOpenSettings, onStart, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const blocker = translateBlocker(settings, envCheck);
  const model = settings.model.trim() || envCheck?.model || "theo file cấu hình";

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
          <input type="checkbox" checked={settings.ignoreCache} onChange={(e) => onChange({ ignoreCache: e.target.checked })} />
          Dịch lại từ đầu, bỏ qua bản dịch đã lưu tạm
        </label>

        <div className="field">
          <span>Theo Cài đặt</span>
          <span className="small">
            Model {model}, lượt soát {settings.noReview ? "tắt" : "bật"}, file cấu hình {settings.envFile ? baseName(settings.envFile) : "chưa chọn"}.
          </span>
          {blocker && <span className="warn">{blocker}</span>}
          <div className="row">
            <button type="button" onClick={onOpenSettings}>
              Mở Cài đặt…
            </button>
          </div>
        </div>

        {hasTranslation && <p className="muted small">Chỗ bạn sửa (đoạn và thuật ngữ) vẫn được áp khi dịch lại, kể cả với model khác.</p>}
        {queueBusy && <p className="muted small">Đang dịch file khác: tài liệu này được xếp vào hàng đợi.</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>
            Hủy
          </button>
          <button type="submit" className="primary" disabled={blocker !== null}>
            {queueBusy ? "Thêm vào hàng đợi" : "Bắt đầu dịch"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
