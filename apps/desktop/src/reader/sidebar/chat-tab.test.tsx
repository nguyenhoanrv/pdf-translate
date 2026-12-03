// @vitest-environment happy-dom
import { EventType } from "@ag-ui/client";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Reader } from "../../pdf/reader";
import { ChatStore } from "../../state/chat";
import { initialState, type Action, type AppState } from "../../state/store";
import { memoryIO } from "../../test/memory-chat-io";
import { delta, fakeAssist, finished, runStarted, settle, textEnd, textStart, type FakeAssist } from "../../test/fake-assist";
import type { ChatFile } from "../../translate/sidecar";
import { ChatRuntimeHost, type ChatThread } from "./chat-runtime";
import { ChatTab, SUGGESTIONS } from "./chat-tab";
import { fakeReader, withState } from "./test-utils";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const usage = { prompt_tokens: 1, completion_tokens: 1, cost_usd: null };

/** The tab as the app mounts it: the runtime host outside, the tab given the thread it publishes. */
function Harness({ store, a, reader }: { store: ChatStore; a: FakeAssist; reader: Reader | null }) {
  const [thread, setThread] = useState<ChatThread | null>(null);
  return (
    <>
      <ChatRuntimeHost store={store} assistDown={null} onThread={setThread} askFn={a.askFn} />
      <ChatTab chat={thread} reader={reader} />
    </>
  );
}

async function mount(opts: { messages?: ChatFile["messages"]; reader?: Reader | null; state?: Partial<AppState>; dispatch?: (a: Action) => void } = {}) {
  const a = fakeAssist();
  const disk = memoryIO({ "/d": { version: 2, messages: opts.messages ?? [] } });
  const store = new ChatStore("/d", () => undefined, disk.io);
  render(withState(<Harness store={store} a={a} reader={opts.reader ?? null} />, { settings: { ...initialState.settings, model: "m" }, ...opts.state }, opts.dispatch));
  await act(async () => {
    await store.load();
    await settle();
  });
  return { a, disk, store };
}

const step = (fn: () => void) =>
  act(async () => {
    fn();
    await settle();
  });

const ask = (text: string) =>
  step(() => {
    const input = screen.getByRole("textbox", { name: "Câu hỏi" });
    fireEvent.change(input, { target: { value: text } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi" }));
  });

/** The core answers the newest question with these text deltas (message id `<request id>.answer`, as the core does). */
const emitAnswer = (a: FakeAssist, parts: string[], end = true) => {
  const id = `${a.requests[a.requests.length - 1].id}.answer`;
  return step(() => {
    a.emit(runStarted());
    a.emit(textStart(id));
    for (const p of parts) a.emit(delta(p, id));
    if (end) {
      a.emit(textEnd(id));
      a.emit(finished(usage));
    }
  });
};

describe("tab Hỏi AI", () => {
  it("chưa mở bản dịch: chỉ có lời nhắc", () => {
    render(withState(<ChatTab chat={null} reader={null} />));
    expect(screen.getByText(/Dịch tài liệu để hỏi về nó/)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("gửi kèm chip ngữ cảnh, stream, có Stop rồi Sao chép; trả lời chữ serif 16px; chip bỏ được", async () => {
    const dispatch = vi.fn();
    const context = { quote: "self-attention", paragraphId: "p1-04", side: "src" as const };
    const { a } = await mount({ reader: fakeReader(), state: { chatContext: context }, dispatch });
    expect(screen.getByTitle("self-attention")).toBeTruthy();
    await ask("Nghĩa là gì?");
    expect(a.requests[0].request).toMatchObject({ mode: "chat", model: "m", paragraphId: "p1-04", selection: "self-attention", side: "src" });
    expect(screen.getByRole("status", { name: "Đang chờ trả lời" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Gửi" }).hasAttribute("disabled")).toBe(true);
    expect((screen.getByRole("textbox", { name: "Câu hỏi" }) as HTMLTextAreaElement).value).toBe("");
    await emitAnswer(a, ["Là cơ chế **chú ý**."], false);
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    expect(screen.queryByText("Sao chép")).toBeNull();
    const id = `${a.requests[0].id}.answer`;
    await step(() => {
      a.emit(textEnd(id));
      a.emit(finished(usage));
    });
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(screen.getAllByText("Sao chép")).toHaveLength(1);
    const strong = screen.getByText("chú ý");
    expect(strong.tagName).toBe("STRONG");
    expect(strong.closest(".font-serif")?.className).toContain("text-base");
    fireEvent.click(screen.getByRole("button", { name: "Bỏ trích dẫn" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "set_chat_context", context: null });
  });

  it("Stop hủy câu đang trả lời, phần đã nhận vẫn hiện", async () => {
    const { a } = await mount();
    await ask("hỏi");
    await emitAnswer(a, ["đang"], false);
    await step(() => fireEvent.click(screen.getByRole("button", { name: "Stop" })));
    expect(a.cancels).toEqual([a.requests[0].id]);
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(screen.getByText("đang")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Enter gửi; Enter khi đang soạn chữ Telex thì không; Shift+Enter không gửi", async () => {
    const { a } = await mount();
    const input = screen.getByRole("textbox", { name: "Câu hỏi" });
    fireEvent.change(input, { target: { value: "Vie" } });
    await step(() => fireEvent.keyDown(input, { key: "Enter", isComposing: true }));
    await step(() => fireEvent.keyDown(input, { key: "Enter", shiftKey: true }));
    expect(a.requests).toHaveLength(0);
    await step(() => fireEvent.keyDown(input, { key: "Enter" }));
    expect(a.requests).toHaveLength(1);
    expect(a.requests[0].request).toMatchObject({ model: "m", messages: [{ role: "user", content: "Vie" }] });
  });

  it("chưa hỏi gì: gợi ý câu hỏi chung, bấm là gửi", async () => {
    const { a } = await mount();
    await step(() => fireEvent.click(screen.getByRole("button", { name: SUGGESTIONS[0] })));
    expect(a.requests).toHaveLength(1);
    expect(a.requests[0].request.messages).toEqual([{ role: "user", content: SUGGESTIONS[0] }]);
    expect(screen.queryByRole("button", { name: SUGGESTIONS[1] })).toBeNull();
  });

  it("câu trả lời dài hiện đủ, không có Xem thêm và không bị cắt dòng", async () => {
    const paragraphs = Array.from({ length: 30 }, (_, i) => `Đoạn ${i + 1}: ${"nội dung ".repeat(40)}`);
    await mount({
      messages: [
        { id: "1", role: "user", content: "hỏi", created_at: "2026-12-01T00:00:00Z" },
        { id: "2", role: "assistant", content: paragraphs.join("\n\n"), created_at: "2026-12-01T00:00:01Z" },
      ],
    });
    expect(screen.queryByRole("button", { name: "Xem thêm" })).toBeNull();
    expect(screen.getByText(/^Đoạn 30:/)).toBeTruthy();
    expect(document.querySelector("[class*='line-clamp']")).toBeNull();
  });

  it("trích dẫn trong lịch sử nhảy tới đoạn; trả lời được dựng an toàn", async () => {
    const reader = fakeReader();
    await mount({
      reader,
      messages: [
        { id: "1", role: "user", content: "hỏi", quote: "BERT", paragraph_id: "p1-01", created_at: "2026-12-01T00:00:00Z" },
        { id: "2", role: "assistant", content: "<img src=x onerror=alert(1)>", created_at: "2026-12-01T00:00:01Z" },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "BERT" }));
    expect(reader.overlay.revealParagraph).toHaveBeenCalledWith("p1-01");
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
  });

  it("tool call và phần dữ liệu lạ không bao giờ hiện thô thành JSON", async () => {
    const { a } = await mount();
    await ask("hỏi");
    const id = `${a.requests[0].id}.answer`;
    await step(() => {
      a.emit(runStarted());
      a.emit({ type: EventType.TOOL_CALL_START, toolCallId: "c1", toolCallName: "search_book", parentMessageId: id });
      a.emit({ type: EventType.TOOL_CALL_ARGS, toolCallId: "c1", delta: '{"query":"BÍ MẬT-ARGS"}' });
      a.emit({ type: EventType.TOOL_CALL_END, toolCallId: "c1" });
      a.emit({ type: EventType.TOOL_CALL_RESULT, messageId: "r1", toolCallId: "c1", content: '{"hits":"BÍ MẬT-RESULT"}' });
      a.emit({ type: EventType.CUSTOM, name: "x", value: { raw: "BÍ MẬT-CUSTOM" } });
      a.emit(textStart(id));
      a.emit(delta("Trả lời.", id));
      a.emit(textEnd(id));
      a.emit(finished(usage));
    });
    expect(screen.getByText("Trả lời.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/BÍ MẬT|search_book|"query"|hits/);
  });

  it("xóa lịch sử phải xác nhận", async () => {
    const { disk, store } = await mount({ messages: [{ id: "1", role: "user", content: "hỏi", created_at: "2026-12-01T00:00:00Z" }] });
    fireEvent.click(screen.getByText("Xóa lịch sử"));
    fireEvent.click(screen.getByText("Không"));
    expect(store.items).toHaveLength(1);
    fireEvent.click(screen.getByText("Xóa lịch sử"));
    await step(() => fireEvent.click(screen.getByRole("button", { name: "Xóa" })));
    await act(() => store.flush());
    expect(disk.files["/d"].messages).toEqual([]);
    expect(screen.queryByText("hỏi")).toBeNull();
    expect(screen.getByRole("button", { name: SUGGESTIONS[0] })).toBeTruthy();
  });

  it("file chat.json hỏng: báo lỗi, khóa ô nhập, không có gợi ý", async () => {
    const a = fakeAssist();
    const disk = memoryIO();
    disk.breakLoads("chat.json không đọc được");
    const store = new ChatStore("/d", () => undefined, disk.io);
    render(withState(<Harness store={store} a={a} reader={null} />));
    await act(async () => {
      await store.load();
      await settle();
    });
    expect(screen.getByText(/chat.json không đọc được/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: SUGGESTIONS[0] })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Câu hỏi" }).hasAttribute("disabled")).toBe(true);
  });

  it("cả một lượt hỏi đáp không gọi mạng (không có assistant-cloud hay telemetry)", async () => {
    const net = {
      fetch: vi.fn(),
      XMLHttpRequest: vi.fn(),
      WebSocket: vi.fn(),
      EventSource: vi.fn(),
      sendBeacon: vi.fn(),
    };
    vi.stubGlobal("fetch", net.fetch);
    vi.stubGlobal("XMLHttpRequest", net.XMLHttpRequest);
    vi.stubGlobal("WebSocket", net.WebSocket);
    vi.stubGlobal("EventSource", net.EventSource);
    vi.spyOn(navigator, "sendBeacon").mockImplementation(net.sendBeacon);
    const { a, store } = await mount({ messages: [{ id: "1", role: "user", content: "cũ", created_at: "2026-12-01T00:00:00Z" }] });
    await ask("hỏi");
    await emitAnswer(a, ["đáp ", "án"]);
    await act(() => store.flush());
    fireEvent.click(screen.getByText("Sao chép"));
    for (const [name, fn] of Object.entries(net)) expect(fn, name).not.toHaveBeenCalled();
  });
});
