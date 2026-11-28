// Toast của app, bọc `sonner` (giới hạn số toast hiện cùng lúc là `visibleToasts` của <Toaster>, không tự xếp hàng ở đây).
//
// - Mỗi toast mang `scope`: thư mục bản dịch (`outDir`) hay mã job. Đổi tài liệu (`setDocument`) thì toast của tài liệu cũ bị đóng:
//   nút Hoàn tác của nó giữ closure tới store của tài liệu cũ, không được bấm được nữa.
// - Hoàn tác trả `boolean` (hay Promise): `false`, ném lỗi hay bị từ chối thì hiện toast lỗi. Toast lỗi không tự tắt.
// - Xóa nhiều lần liên tiếp (cùng loại, cùng scope, toast trước còn hiện) gộp thành một toast "Đã xóa N … · Hoàn tác"; Hoàn tác trả lại
//   tất cả, mới nhất trước.
import type { ReactNode } from "react";
import { toast as sonner } from "sonner";

export type ToastId = string | number;

/** Phần của `sonner` mà app dùng (test thay bằng bản giả). */
export interface ToastData {
  id: ToastId;
  description?: ReactNode;
  duration?: number;
  action?: { label: ReactNode; onClick: (event: React.MouseEvent<HTMLButtonElement, MouseEvent>) => void };
  onDismiss?: () => void;
  onAutoClose?: () => void;
}

export interface ToastApi {
  show(message: string, data: ToastData): ToastId;
  error(message: string, data: ToastData): ToastId;
  dismiss(id: ToastId): void;
}

const sonnerApi: ToastApi = {
  show: (message, data) => sonner(message, data),
  error: (message, data) => sonner.error(message, data),
  dismiss: (id) => void sonner.dismiss(id),
};

/** Hoàn tác một thao tác: true nếu đã trả lại được. */
export type Undo = () => boolean | Promise<boolean>;

export interface ToastOptions {
  /** `outDir` của tài liệu hay mã job; không có thì toast không thuộc tài liệu nào (đổi tài liệu không đóng nó). */
  scope?: string | null;
  description?: string;
  /** Thêm nút Hoàn tác. */
  undo?: Undo;
  /** Nút hành động khác (ví dụ "Mở Cài đặt"); bị bỏ khi có `undo`. */
  action?: { label: string; onClick: () => void };
}

export const UNDO_LABEL = "Hoàn tác";

export interface Toasts {
  show(message: string, options?: ToastOptions): ToastId;
  /** Toast lỗi: không tự tắt. */
  error(message: string, options?: ToastOptions): ToastId;
  /** "Đã xóa N {noun}" có Hoàn tác; các lần xóa liên tiếp cùng `noun` và `scope` gộp vào một toast. */
  deleted(noun: string, undo: Undo, scope?: string | null): ToastId;
  /** Đóng mọi toast của `scope`. */
  closeScope(scope: string): void;
  /** Tài liệu đang mở đổi (`outDir`, null khi về Thư viện): đóng toast của tài liệu trước. */
  setDocument(scope: string | null): void;
}

export function createToasts(api: ToastApi = sonnerApi): Toasts {
  const scopes = new Map<ToastId, string>();
  let current: string | null = null;
  let seq = 0;
  let deleting: { id: ToastId; noun: string; scope: string | null; undos: Undo[] } | null = null;

  const forget = (id: ToastId) => {
    scopes.delete(id);
    if (deleting?.id === id) deleting = null;
  };
  const register = (id: ToastId, scope: string | null | undefined) => {
    if (scope) scopes.set(id, scope);
  };
  const lifecycle = (id: ToastId) => ({ id, onDismiss: () => forget(id), onAutoClose: () => forget(id) });

  async function attempt(undo: Undo): Promise<boolean> {
    try {
      return (await undo()) === true;
    } catch (e) {
      console.warn("Hoàn tác lỗi:", e);
      return false;
    }
  }

  function error(message: string, options: ToastOptions = {}): ToastId {
    const id = `toast-${seq++}`;
    register(id, options.scope);
    return api.error(message, { ...lifecycle(id), description: options.description, duration: Number.POSITIVE_INFINITY, action: actionOf(message, options) });
  }

  function actionOf(message: string, options: ToastOptions): ToastData["action"] {
    const { undo } = options;
    if (undo)
      return {
        label: UNDO_LABEL,
        onClick: () => {
          void attempt(undo).then((ok) => ok || error(`Không hoàn tác được: ${message}`, { scope: options.scope }));
        },
      };
    return options.action ? { label: options.action.label, onClick: () => options.action!.onClick() } : undefined;
  }

  function show(message: string, options: ToastOptions = {}): ToastId {
    const id = `toast-${seq++}`;
    register(id, options.scope);
    return api.show(message, { ...lifecycle(id), description: options.description, action: actionOf(message, options) });
  }

  function deleted(noun: string, undo: Undo, scope: string | null = null): ToastId {
    if (!deleting || deleting.noun !== noun || deleting.scope !== scope) {
      deleting = { id: `toast-${seq++}`, noun, scope, undos: [] };
      register(deleting.id, scope);
    }
    const group = deleting;
    group.undos.push(undo);
    const message = `Đã xóa ${group.undos.length} ${noun}`;
    const undoAll: Undo = async () => {
      deleting = deleting === group ? null : deleting;
      const results: boolean[] = [];
      for (const u of [...group.undos].reverse()) results.push(await attempt(u));
      return results.every(Boolean);
    };
    return api.show(message, { ...lifecycle(group.id), action: actionOf(message, { scope, undo: undoAll }) });
  }

  function closeScope(scope: string): void {
    for (const [id, s] of [...scopes]) {
      if (s !== scope) continue;
      api.dismiss(id);
      forget(id);
    }
  }

  function setDocument(scope: string | null): void {
    if (current && current !== scope) closeScope(current);
    current = scope;
  }

  return { show, error, deleted, closeScope, setDocument };
}

/** Toast dùng chung của app. */
export const toasts = createToasts();
