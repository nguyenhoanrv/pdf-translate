// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { initialState, type Action, type AppState } from "../state/store";
import type { Toasts, ToastOptions } from "../state/toasts";
import { bookRevMismatch, useNoticeToasts } from "./use-notice-toasts";

afterEach(cleanup);

function fakeToasts() {
  return { show: vi.fn((_m: string, _o?: ToastOptions) => 1), error: vi.fn((_m: string, _o?: ToastOptions) => 2), deleted: vi.fn(() => 3), closeScope: vi.fn(), setDocument: vi.fn() } satisfies Toasts;
}

function setup(state: AppState) {
  const toasts = fakeToasts();
  const dispatch = vi.fn<(a: Action) => void>();
  const handlers = { onShowLog: vi.fn(), onOpenSettings: vi.fn(), onRebuild: vi.fn() };
  const hook = renderHook((s: AppState) => useNoticeToasts(s, dispatch, handlers, toasts), { initialProps: state });
  return { toasts, dispatch, handlers, hook };
}

describe("thông báo thành toast", () => {
  it("lỗi có nhật ký: toast lỗi kèm Xem nhật ký, rồi xóa lỗi khỏi state", () => {
    const { toasts, dispatch, handlers } = setup({ ...initialState, error: { message: "Lõi dừng giữa chừng", logPath: "/d/a-vi/run.log", tail: ["dòng 1", "dòng 2"] } });
    expect(toasts.error).toHaveBeenCalledTimes(1);
    const [message, options] = toasts.error.mock.calls[0];
    expect(message).toBe("Lõi dừng giữa chừng");
    expect(options?.action?.label).toBe("Xem nhật ký");
    act(() => options?.action?.onClick());
    expect(handlers.onShowLog).toHaveBeenCalledWith({ tail: ["dòng 1", "dòng 2"], logPath: "/d/a-vi/run.log" });
    expect(dispatch).toHaveBeenCalledWith({ type: "dismiss_error" });
  });

  it("lỗi không có nhật ký: không có nút; thông báo thường thành toast thường", () => {
    const { toasts, dispatch } = setup({ ...initialState, error: { message: "Không mở được file", logPath: null, tail: [] }, notice: "Đã thêm vào hàng đợi" });
    expect(toasts.error.mock.calls[0][1]?.action).toBeUndefined();
    expect(toasts.show).toHaveBeenCalledWith("Đã thêm vào hàng đợi");
    expect(dispatch).toHaveBeenCalledWith({ type: "dismiss_notice" });
  });

  it("thiếu lõi: toast lỗi có Mở Cài đặt; tìm thấy lõi thì đóng nó", () => {
    const { toasts, handlers, hook } = setup({ ...initialState, core: { status: "missing", error: "không chạy được" } });
    const [message, options] = toasts.error.mock.calls[0];
    expect(message).toContain("Chưa tìm thấy lõi dịch");
    expect(options?.description).toContain("uv tool install");
    expect(options?.action?.label).toBe("Mở Cài đặt");
    act(() => options?.action?.onClick());
    expect(handlers.onOpenSettings).toHaveBeenCalled();
    toasts.closeScope.mockClear();
    hook.rerender({ ...initialState, core: { status: "ok" } });
    expect(toasts.closeScope).toHaveBeenCalledWith(options?.scope);
  });

  it("so lần ghi của cuốn sách", () => {
    expect(bookRevMismatch({ book_rev: 2 }, { book_rev: 2 })).toBe(false);
    expect(bookRevMismatch({ book_rev: 2 }, {})).toBe(true);
    expect(bookRevMismatch(undefined, { book_rev: 1 })).toBe(false);
  });
});
