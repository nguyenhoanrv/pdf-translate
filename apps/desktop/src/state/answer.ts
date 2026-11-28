// Máy trạng thái của một câu trả lời đang chạy ra dần (thẻ Explain và từng lượt Chat), và vòng đọc sự kiện của `ask()`.
import type { AskHandle, AssistEvent, Usage } from "../translate/assist";

/**
 * waiting: đã gửi, chưa có chữ (hiện ba chấm); streaming: đang chạy ra; stopping: đã bấm Stop, chờ lõi xác nhận;
 * stopped: đã dừng (giữ phần đã có); done: xong; error: lỗi (kể cả tiến trình trợ lý chết giữa chừng).
 */
export type AnswerStatus = "waiting" | "streaming" | "stopping" | "stopped" | "done" | "error";

export interface AnswerState {
  status: AnswerStatus;
  text: string;
  error: string | null;
  usage: Usage | null;
}

export type AnswerAction = AssistEvent | { type: "stop" } | { type: "fail"; message: string };

export const initialAnswer: AnswerState = { status: "waiting", text: "", error: null, usage: null };

export const isActive = (s: AnswerStatus): boolean => s === "waiting" || s === "streaming" || s === "stopping";

/** Câu trả lời dài nhất giữ trong bộ nhớ (ký tự); phía lõi còn giới hạn số token trả về. */
export const MAX_ANSWER = 100_000;

export function answerReducer(state: AnswerState, action: AnswerAction): AnswerState {
  // Đã kết thúc thì bỏ mọi sự kiện đến muộn (ví dụ `cancelled` sau `done`, hay lỗi của tiến trình sau khi đã dừng).
  if (!isActive(state.status)) return state;
  switch (action.type) {
    case "delta":
      if (!action.text) return state;
      return { ...state, status: state.status === "stopping" ? "stopping" : "streaming", text: (state.text + action.text).slice(0, MAX_ANSWER) };
    case "done":
      return { ...state, status: "done", usage: action.usage ?? null };
    case "cancelled":
      return { ...state, status: "stopped" };
    case "error":
      // Lỗi sau khi người dùng đã bấm Stop vẫn là "đã dừng": họ chủ ý dừng.
      return state.status === "stopping" ? { ...state, status: "stopped" } : { ...state, status: "error", error: action.message || "Trợ lý báo lỗi." };
    case "stop":
      return { ...state, status: "stopping" };
    case "fail":
      return { ...state, status: "error", error: action.message };
  }
}

/** Không có sự kiện nào trong chừng này thì coi như trợ lý treo: báo lỗi thay vì ba chấm mãi. */
export const SILENCE_TIMEOUT_MS = 90_000;

/**
 * Đọc sự kiện của `handle` và chuyển cho `onAction` tới khi kết thúc. `alive()` trả false (thẻ đã đóng, đổi tài liệu)
 * thì ngừng đọc và thôi gọi `onAction`. Im lặng quá `SILENCE_TIMEOUT_MS` thì hủy request và báo lỗi.
 */
export async function pump(handle: AskHandle, onAction: (a: AnswerAction) => void, alive: () => boolean, silenceMs = SILENCE_TIMEOUT_MS): Promise<void> {
  const it = handle.events[Symbol.asyncIterator]();
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const silence = new Promise<"silence">((resolve) => (timer = setTimeout(() => resolve("silence"), silenceMs)));
    let next: IteratorResult<AssistEvent> | "silence";
    try {
      next = await Promise.race([it.next(), silence]);
    } catch (error) {
      clearTimeout(timer);
      if (alive()) onAction({ type: "fail", message: String(error) });
      return;
    }
    clearTimeout(timer);
    if (!alive()) {
      void it.return?.();
      return;
    }
    if (next === "silence") {
      handle.cancel();
      void it.return?.();
      onAction({ type: "fail", message: "Trợ lý không phản hồi. Hãy thử lại; nếu vẫn vậy, kiểm tra lõi trong Cài đặt." });
      return;
    }
    if (next.done) return;
    onAction(next.value);
    if (next.value.type !== "delta") {
      // đóng iterator để `ask()` gỡ người nghe `assist://event` (khối finally của nó)
      void it.return?.();
      return;
    }
  }
}
