// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatStore } from "../../state/chat";
import { initialState } from "../../state/store";
import { fakeAssist, settle } from "../../test/fake-assist";
import type { ChatFile } from "../../translate/sidecar";
import { ChatTab, LongAnswer, SUGGESTIONS } from "./chat-tab";
import { fakeReader, withState } from "./test-utils";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function chatStore(messages: ChatFile["messages"] = []) {
  const a = fakeAssist();
  const files: Record<string, ChatFile> = { "/d": { version: 1, messages } };
  const store = new ChatStore("/d", () => undefined, { load: async (d) => files[d], save: async (d, c) => void (files[d] = c) }, a.askFn);
  await store.load();
  return { store, a, files };
}

describe("tab Hỏi AI", () => {
  const usage = { prompt_tokens: 1, completion_tokens: 1, cost_usd: null };

  it("gửi kèm chip ngữ cảnh, stream, có Stop và Sao chép; trả lời dùng chữ serif 16px; chip xóa được", async () => {
    const { store, a } = await chatStore();
    const dispatch = vi.fn();
    const context = { quote: "self-attention", paragraphId: "p1-04", side: "src" as const };
    render(withState(<ChatTab store={store} reader={fakeReader()} />, { chatContext: context, settings: { ...initialState.settings, model: "m" } }, dispatch));
    expect(screen.getByTitle("self-attention")).toBeTruthy();
    const input = screen.getByRole("textbox", { name: "Câu hỏi" });
    fireEvent.change(input, { target: { value: "Nghĩa là gì?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await act(() => settle());
    expect(a.requests[0].request).toMatchObject({ mode: "chat", paragraphId: "p1-04", selection: "self-attention" });
    expect(screen.getByRole("status", { name: "Đang chờ trả lời" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Gửi" }).hasAttribute("disabled")).toBe(true);
    await act(async () => {
      a.emit({ type: "delta", text: "Là cơ chế **chú ý**." });
      await settle();
    });
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    await act(async () => {
      a.emit({ type: "done", usage });
      await settle();
    });
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(screen.getAllByText("Sao chép")).toHaveLength(1);
    const strong = screen.getByText("chú ý");
    expect(strong.tagName).toBe("STRONG");
    expect(strong.closest(".font-serif")?.className).toContain("text-base");
    fireEvent.click(screen.getByRole("button", { name: "Bỏ trích dẫn" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "set_chat_context", context: null });
  });

  it("Stop hủy câu trả lời đang chạy", async () => {
    const { store, a } = await chatStore();
    render(withState(<ChatTab store={store} reader={null} />));
    fireEvent.change(screen.getByRole("textbox", { name: "Câu hỏi" }), { target: { value: "hỏi" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi" }));
    await act(() => settle());
    await act(async () => {
      a.emit({ type: "delta", text: "đang" });
      await settle();
    });
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await act(() => settle());
    expect(a.cancels).toEqual([a.requests[0].id]);
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(screen.getByText("đang")).toBeTruthy();
  });

  it("Enter khi đang soạn chữ Telex không gửi", async () => {
    const { store, a } = await chatStore();
    render(withState(<ChatTab store={store} reader={null} />, { settings: { ...initialState.settings, model: "m" } }));
    const input = screen.getByRole("textbox", { name: "Câu hỏi" });
    fireEvent.change(input, { target: { value: "Vie" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    await act(() => settle());
    expect(a.requests).toHaveLength(0);
  });

  it("với model trống vẫn gửi câu hỏi (lõi lấy model của file env)", async () => {
    const { store, a } = await chatStore();
    render(withState(<ChatTab store={store} reader={null} />));
    fireEvent.change(screen.getByRole("textbox", { name: "Câu hỏi" }), { target: { value: "hỏi" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi" }));
    await act(() => settle());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(a.requests).toHaveLength(1);
  });

  it("chưa hỏi gì: gợi ý câu hỏi chung, bấm là gửi", async () => {
    const { store, a } = await chatStore();
    render(withState(<ChatTab store={store} reader={null} />));
    fireEvent.click(screen.getByRole("button", { name: SUGGESTIONS[0] }));
    await act(() => settle());
    expect(a.requests).toHaveLength(1);
    expect(screen.queryByRole("button", { name: SUGGESTIONS[1] })).toBeNull();
  });

  it("trích dẫn trong lịch sử nhảy tới đoạn; trả lời được dựng an toàn", async () => {
    const { store } = await chatStore([
      { id: "1", role: "user", content: "hỏi", quote: "BERT", paragraph_id: "p1-01", created_at: "" },
      { id: "2", role: "assistant", content: "<img src=x onerror=alert(1)>", created_at: "" },
    ]);
    const reader = fakeReader();
    render(withState(<ChatTab store={store} reader={reader} />));
    fireEvent.click(screen.getByRole("button", { name: "BERT" }));
    expect(reader.overlay.revealParagraph).toHaveBeenCalledWith("p1-01");
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
  });

  it("trả lời dài quá hai dòng: rút gọn, Xem thêm mở ra, Thu gọn đóng lại; trả lời vừa hai dòng thì không có nút", () => {
    // happy-dom does no layout: fake the height to decide whether the text overflows the two-line box
    const tall = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(48);
    const { unmount } = render(<LongAnswer text={"Đoạn một.\n\nĐoạn hai."} />);
    const more = screen.getByRole("button", { name: "Xem thêm" });
    expect(more.getAttribute("type")).toBe("button");
    expect(more.getAttribute("aria-expanded")).toBe("false");
    const body = document.getElementById(more.getAttribute("aria-controls") ?? "");
    expect(body?.className).toContain("line-clamp-2");
    expect(body?.textContent).toContain("Đoạn hai.");
    fireEvent.click(more);
    const less = screen.getByRole("button", { name: "Thu gọn" });
    expect(less.getAttribute("aria-expanded")).toBe("true");
    expect(body?.className).not.toContain("line-clamp-2");
    expect(less.className).toContain("motion-reduce:transition-none");
    fireEvent.click(less);
    expect(screen.getByRole("button", { name: "Xem thêm" }).getAttribute("aria-expanded")).toBe("false");
    expect(body?.className).toContain("line-clamp-2");
    unmount();
    tall.mockReturnValue(48);
    render(<LongAnswer text="Ngắn." />);
    expect(screen.queryByRole("button", { name: "Xem thêm" })).toBeNull();
  });

  it("xóa lịch sử phải xác nhận", async () => {
    const { store, files } = await chatStore([{ id: "1", role: "user", content: "hỏi", created_at: "" }]);
    render(withState(<ChatTab store={store} reader={null} />));
    fireEvent.click(screen.getByText("Xóa lịch sử"));
    fireEvent.click(screen.getByText("Không"));
    expect(store.items).toHaveLength(1);
    fireEvent.click(screen.getByText("Xóa lịch sử"));
    fireEvent.click(screen.getByRole("button", { name: "Xóa" }));
    await act(() => store.flush());
    expect(files["/d"].messages).toEqual([]);
  });
});
