import { useEffect, useRef, type Dispatch } from "react";
import { toasts as appToasts, type Toasts } from "../state/toasts";
import { docJob, type Action, type AppState } from "../state/store";
import type { LogSnapshot } from "./log-dialog";

export const INSTALL_COMMAND = "uv tool install --from /đường/dẫn/tới/pdf-translate pdf-translate";
/** Phạm vi của toast "chưa tìm thấy lõi": đóng khi lõi được tìm thấy. */
const CORE_SCOPE = "core-missing";

/** Hai file của cuốn sách dịch dần không cùng một lần ghi (app hay máy bị tắt đột ngột lúc lõi đang đổi chỗ file): bản đồ đoạn có thể lệch với PDF. */
export function bookRevMismatch(result: { book_rev?: number } | undefined, file: { book_rev?: number } | undefined): boolean {
  return !!result && !!file && (result.book_rev ?? 0) !== (file.book_rev ?? 0);
}

interface Handlers {
  onShowLog(snapshot: LogSnapshot): void;
  onOpenSettings(): void;
  /** Mở hộp thoại Dịch (không chạy thẳng). */
  onTranslate(): void;
}

/**
 * Thông báo của app thành toast (không còn dải banner đẩy vùng đọc): lỗi (kèm "Xem nhật ký" khi có nhật ký lõi, không tự tắt),
 * thông báo thường, lõi chưa cài ("Mở Cài đặt"), bản đồ đoạn lệch với PDF ("Dịch lại…" mở hộp thoại Dịch). Bản dịch không có bản đồ đoạn
 * không thành toast: nút trạng thái nêu "Làm sáng chéo đang tắt" kèm lý do.
 * Lỗi và thông báo đã hiện thì được xóa khỏi state, để lần sau cùng nội dung vẫn hiện lại.
 */
export function useNoticeToasts(state: AppState, dispatch: Dispatch<Action>, handlers: Handlers, toasts: Toasts = appToasts): void {
  const latest = useRef(handlers);
  latest.current = handlers;

  const { error, notice, core, translation, parmap } = state;
  useEffect(() => {
    if (!error) return;
    const snapshot: LogSnapshot = { tail: error.tail, logPath: error.logPath };
    toasts.error(error.message, error.tail.length ? { action: { label: "Xem nhật ký", onClick: () => latest.current.onShowLog(snapshot) } } : {});
    dispatch({ type: "dismiss_error" });
  }, [error, dispatch, toasts]);

  useEffect(() => {
    if (!notice) return;
    toasts.show(notice);
    dispatch({ type: "dismiss_notice" });
  }, [notice, dispatch, toasts]);

  useEffect(() => {
    if (core.status !== "missing") {
      toasts.closeScope(CORE_SCOPE);
      return;
    }
    toasts.closeScope(CORE_SCOPE);
    toasts.error("Chưa tìm thấy lõi dịch pdf-translate", {
      scope: CORE_SCOPE,
      description: `Bạn vẫn đọc được PDF, nhưng chưa dịch được. Cài lõi bằng lệnh ${INSTALL_COMMAND}, hoặc chọn lõi trong Cài đặt.${core.error ? ` Chi tiết: ${core.error}` : ""}`,
      action: { label: "Mở Cài đặt", onClick: () => latest.current.onOpenSettings() },
    });
  }, [core.status, core.error, toasts]);

  // Mỗi cảnh báo một lần cho mỗi bản dịch (thư mục và lần ghi); toast gắn với thư mục nên đổi tài liệu thì nó đóng.
  const running = docJob(state) !== null;
  const outDir = translation?.result.out_dir ?? null;
  const shownRev = useRef<string | null>(null);
  const mismatch = !!translation && !running && parmap.status === "ready" && bookRevMismatch(translation.result, parmap.map?.file);
  useEffect(() => {
    if (!mismatch || !outDir || !translation) return;
    const key = `${outDir}#${translation.date}`;
    if (shownRev.current === key) return;
    shownRev.current = key;
    toasts.error("Bản dịch và bản đồ đoạn không cùng một lần ghi", {
      scope: outDir,
      description: "Có thể app bị tắt đột ngột lúc đang dịch thêm, nên làm sáng chéo có thể lệch. Hãy dịch lại để đồng bộ; trước đó chưa dịch thêm được.",
      action: { label: "Dịch lại…", onClick: () => latest.current.onTranslate() },
    });
  }, [mismatch, outDir, translation, toasts]);
}
