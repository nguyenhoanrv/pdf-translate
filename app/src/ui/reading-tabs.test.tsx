// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PaneSelection } from "../pdf/overlay";
import type { Reader } from "../pdf/reader";
import { ChatStore } from "../state/chat";
import { NotesStore } from "../state/notes";
import { DispatchContext, initialState, StateContext, type Action, type AppState } from "../state/store";
import { fakeAssist, settle } from "../test/fake-assist";
import type { ChatFile, Highlight, NotesFile } from "../translate/sidecar";
import { ChatTab } from "./ChatTab";
import { NotesTab } from "./NotesTab";
import { ClickToolbar } from "./ClickToolbar";
import { SelectionToolbar, toolbarPosition } from "./SelectionToolbar";

afterEach(cleanup);

const anchor = { top: 300, bottom: 320, left: 100, right: 300 };
const sel: PaneSelection = { side: "src", text: "BERT", parts: [], paragraph: null, anchor };

function withState(node: ReactNode, state: Partial<AppState> = {}, dispatch: (a: Action) => void = () => undefined) {
  return (
    <StateContext.Provider value={{ ...initialState, ...state }}>
      <DispatchContext.Provider value={dispatch}>{node}</DispatchContext.Provider>
    </StateContext.Provider>
  );
}

const fakeReader = () =>
  ({
    goToPage: vi.fn(),
    overlay: { revealHighlight: vi.fn(() => true), revealParagraph: vi.fn(() => true), getMap: () => null },
  }) as unknown as Reader & { goToPage: ReturnType<typeof vi.fn>; overlay: { revealHighlight: ReturnType<typeof vi.fn>; revealParagraph: ReturnType<typeof vi.fn> } };

describe("SelectionToolbar", () => {
  it("has four labelled buttons with tooltips; Highlight can be blocked with a reason", () => {
    const on = { onHighlight: vi.fn(), onNote: vi.fn(), onAsk: vi.fn(), onExplain: vi.fn() };
    render(<SelectionToolbar selection={sel} highlightBlocked="Highlight dùng ở chế độ hai khung" {...on} />);
    const hl = screen.getByRole("button", { name: "Highlight" });
    expect(hl.hasAttribute("disabled")).toBe(true);
    expect(hl.getAttribute("title")).toContain("hai khung");
    const note = screen.getByRole("button", { name: "Ghi chú" });
    expect(note.hasAttribute("disabled")).toBe(true);
    expect(note.getAttribute("title")).toContain("hai khung");
    fireEvent.click(screen.getByRole("button", { name: "Hỏi" }));
    fireEvent.click(screen.getByRole("button", { name: "Explain" }));
    expect(on.onAsk).toHaveBeenCalled();
    expect(on.onExplain).toHaveBeenCalled();
    for (const b of screen.getAllByRole("button")) expect(b.getAttribute("title")).toBeTruthy();
  });

  it("nút Sửa chỉ có khi được cấp; bị khóa thì nêu lý do và không gọi", () => {
    const on = { onHighlight: vi.fn(), onNote: vi.fn(), onAsk: vi.fn(), onExplain: vi.fn() };
    const { rerender } = render(<SelectionToolbar selection={sel} highlightBlocked={null} {...on} />);
    expect(screen.queryByRole("button", { name: "Sửa đoạn" })).toBeNull();
    const onEdit = vi.fn();
    rerender(<SelectionToolbar selection={sel} highlightBlocked={null} {...on} edit={{ blocked: null, onEdit }} />);
    fireEvent.click(screen.getByRole("button", { name: "Sửa đoạn" }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    rerender(<SelectionToolbar selection={sel} highlightBlocked={null} {...on} edit={{ blocked: "Lõi đang dịch", onEdit }} />);
    const b = screen.getByRole("button", { name: "Sửa đoạn" });
    expect(b.hasAttribute("disabled")).toBe(true);
    expect(b.getAttribute("title")).toBe("Lõi đang dịch");
  });

  it("nút Ghi chú gọi onNote khi được bật", () => {
    const on = { onHighlight: vi.fn(), onNote: vi.fn(), onAsk: vi.fn(), onExplain: vi.fn() };
    render(<SelectionToolbar selection={sel} highlightBlocked={null} {...on} />);
    fireEvent.click(screen.getByRole("button", { name: "Ghi chú" }));
    expect(on.onNote).toHaveBeenCalledTimes(1);
    expect(on.onHighlight).not.toHaveBeenCalled();
  });

  it("keeps the page selection when pressed (mousedown is cancelled)", () => {
    render(<SelectionToolbar selection={sel} highlightBlocked={null} onHighlight={vi.fn()} onNote={vi.fn()} onAsk={vi.fn()} onExplain={vi.fn()} />);
    const ev = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    screen.getByRole("button", { name: "Highlight" }).dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });

  it("sits above the selection, or below it near the top edge", () => {
    const vp = { width: 1000, height: 800 };
    expect(toolbarPosition(anchor, vp)).toEqual({ top: 256, left: 200, below: false });
    expect(toolbarPosition({ top: 60, bottom: 80, left: 100, right: 300 }, vp)).toMatchObject({ top: 88, below: true });
    expect(toolbarPosition({ top: 300, bottom: 320, left: 990, right: 1000 }, vp).left).toBe(910);
  });
});

describe("ClickToolbar", () => {
  const h = (note?: string): Highlight => ({ id: "h", paragraph_id: "p", side: "dst", page: 1, rects: [], text: "t", offset: 0, created_at: "", ...(note ? { note } : {}) });

  it("mọi nút nằm chung một thanh công cụ (một tooltip)", () => {
    const { container } = render(<ClickToolbar x={400} y={400} edit={{ blocked: null, onEdit: vi.fn() }} highlight={h()} onRemove={vi.fn()} onNote={vi.fn()} onList={vi.fn()} />);
    expect(container.querySelectorAll("[role=toolbar]")).toHaveLength(1);
    expect(container.querySelectorAll("[role=toolbar] > button")).toHaveLength(4);
  });

  it("mọi nút nằm chung một thanh công cụ (một tooltip)", () => {
    const { container } = render(<ClickToolbar x={400} y={400} edit={{ blocked: null, onEdit: vi.fn() }} highlight={h()} onRemove={vi.fn()} onNote={vi.fn()} onList={vi.fn()} />);
    expect(container.querySelectorAll("[role=toolbar]")).toHaveLength(1);
    expect(container.querySelectorAll("[role=toolbar] > button")).toHaveLength(4);
  });

  it("không vẽ gì khi không có việc để làm", () => {
    const { container } = render(<ClickToolbar x={10} y={10} edit={null} highlight={null} onRemove={vi.fn()} onNote={vi.fn()} onList={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it("highlight không ghi chú: bấm một lần là bỏ; Danh sách mở tab ghi chú", () => {
    const onRemove = vi.fn();
    const onList = vi.fn();
    render(<ClickToolbar x={10} y={10} edit={null} highlight={h()} onRemove={onRemove} onNote={vi.fn()} onList={onList} />);
    fireEvent.click(screen.getByText("Bỏ highlight"));
    expect(onRemove).toHaveBeenCalledWith("h");
    fireEvent.click(screen.getByText("Danh sách"));
    expect(onList).toHaveBeenCalled();
  });

  it("highlight có ghi chú: phải bấm hai lần, và đổi sang highlight khác thì xác nhận lại", () => {
    const onRemove = vi.fn();
    const props = { x: 10, y: 10, edit: null, onRemove, onNote: vi.fn(), onList: vi.fn() };
    const { rerender } = render(<ClickToolbar {...props} highlight={h("quan trọng")} />);
    fireEvent.click(screen.getByText("Bỏ highlight"));
    expect(onRemove).not.toHaveBeenCalled();
    rerender(<ClickToolbar {...props} highlight={{ ...h("khác"), id: "h2" }} />);
    expect(screen.getByText("Bỏ highlight")).toBeTruthy(); // đã reset
    fireEvent.click(screen.getByText("Bỏ highlight"));
    fireEvent.click(screen.getByText("Bỏ cả ghi chú?"));
    expect(onRemove).toHaveBeenCalledWith("h2");
  });

  it("nút Ghi chú mở ô ghi chú cho highlight; đã có ghi chú thì ghi là Sửa ghi chú", () => {
    const onNote = vi.fn();
    const props = { x: 10, y: 10, edit: null, onRemove: vi.fn(), onNote, onList: vi.fn() };
    const { rerender } = render(<ClickToolbar {...props} highlight={h()} />);
    fireEvent.click(screen.getByText("Ghi chú"));
    expect(onNote).toHaveBeenCalledWith("h");
    rerender(<ClickToolbar {...props} highlight={h("đã có")} />);
    expect(screen.getByText("Sửa ghi chú")).toBeTruthy();
  });

  it("ghi chú chỉ có khoảng trắng coi như không có ghi chú", () => {
    const onRemove = vi.fn();
    render(<ClickToolbar x={10} y={10} edit={null} highlight={{ ...h(), note: "  " }} onRemove={onRemove} onNote={vi.fn()} onList={vi.fn()} />);
    fireEvent.click(screen.getByText("Bỏ highlight"));
    expect(onRemove).toHaveBeenCalled();
  });

  it("Sửa đoạn bị khóa nêu lý do; không nằm ngoài cửa sổ; giữ vùng chọn khi bấm", () => {
    const onEdit = vi.fn();
    const { container } = render(<ClickToolbar x={5000} y={5000} edit={{ blocked: "Lõi đang dịch", onEdit }} highlight={null} onRemove={vi.fn()} onNote={vi.fn()} onList={vi.fn()} />);
    const b = screen.getByRole("button", { name: /Sửa đoạn/ });
    expect(b.hasAttribute("disabled")).toBe(true);
    expect(b.getAttribute("title")).toBe("Lõi đang dịch");
    const box = container.firstChild as HTMLElement;
    expect(box.getAttribute("role")).toBe("toolbar");
    expect(parseFloat(box.style.left)).toBeLessThanOrEqual(window.innerWidth - 170);
    expect(parseFloat(box.style.top)).toBeLessThanOrEqual(window.innerHeight);
    const ev = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    b.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });
});

const hl = (id: string, page: number, over: Partial<Highlight> = {}): Highlight => ({ id, paragraph_id: "p", side: "dst", page, rects: [[0.1, 0.1, 0.2, 0.2]], text: `chữ ${id}`, offset: 0, created_at: "2026-11-21", ...over });

async function notesStore(highlights: Highlight[]) {
  const files: Record<string, NotesFile> = { "/d": { version: 1, highlights } };
  const store = new NotesStore("/d", () => undefined, {
    load: async (d) => files[d],
    save: async (d, n) => void (files[d] = n),
  });
  await store.load();
  return { store, files };
}

describe("NotesTab", () => {
  it("lists highlights by page, jumps on click, edits and deletes in place", async () => {
    const { store, files } = await notesStore([hl("b", 3), hl("a", 1, { note: "ghi chú cũ", needs_review: true })]);
    const reader = fakeReader();
    render(<NotesTab store={store} reader={reader} />);
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.querySelector(".note-text")?.textContent)).toEqual(["chữ a", "chữ b"]);
    expect(screen.getByText("Cần xem lại")).toBeTruthy();
    fireEvent.click(screen.getByText("chữ b"));
    expect(reader.overlay.revealHighlight).toHaveBeenCalledWith(expect.objectContaining({ id: "b" }));

    fireEvent.click(screen.getByText("Sửa ghi chú"));
    const box = screen.getByRole("textbox", { name: "Ghi chú" }) as HTMLTextAreaElement;
    expect(box.value).toBe("ghi chú cũ");
    fireEvent.change(box, { target: { value: "ghi chú mới" } });
    fireEvent.click(screen.getByText("Lưu"));
    await act(() => store.flush());
    expect(files["/d"].highlights.find((h) => h.id === "a")?.note).toBe("ghi chú mới");

    fireEvent.click(screen.getByRole("button", { name: "Xóa highlight trang 3" }));
    await act(() => store.flush());
    expect(files["/d"].highlights.map((h) => h.id)).toEqual(["a"]);
  });

  it("Escape cancels an edit without saving", async () => {
    const { store, files } = await notesStore([hl("a", 1)]);
    render(<NotesTab store={store} reader={null} />);
    fireEvent.click(screen.getByText("Thêm ghi chú"));
    const box = screen.getByRole("textbox", { name: "Ghi chú" });
    fireEvent.change(box, { target: { value: "bỏ" } });
    fireEvent.keyDown(box, { key: "Escape" });
    await act(() => settle());
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(files["/d"].highlights[0].note).toBeUndefined();
  });

  it("deleting the highlight being edited closes the editor", async () => {
    const { store } = await notesStore([hl("a", 1)]);
    render(<NotesTab store={store} reader={null} />);
    fireEvent.click(screen.getByText("Thêm ghi chú"));
    act(() => store.remove("a"));
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText(/Chưa có highlight/)).toBeTruthy();
  });

  it("explains what to do without a translation", () => {
    render(<NotesTab store={null} reader={null} />);
    expect(screen.getByText(/Dịch tài liệu/)).toBeTruthy();
  });
});

async function chatStore(messages: ChatFile["messages"] = []) {
  const a = fakeAssist();
  const files: Record<string, ChatFile> = { "/d": { version: 1, messages } };
  const store = new ChatStore("/d", () => undefined, { load: async (d) => files[d], save: async (d, c) => void (files[d] = c) }, a.askFn);
  await store.load();
  return { store, a, files };
}

describe("ChatTab", () => {
  const usage = { prompt_tokens: 1, completion_tokens: 1, cost_usd: null };

  it("sends with the quote card, streams, offers Stop and Copy per answer", async () => {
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
    expect(document.querySelector(".chat-msg.assistant strong")?.textContent).toBe("chú ý");
    fireEvent.click(screen.getByRole("button", { name: "Bỏ trích dẫn" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "set_chat_context", context: null });
  });

  it("does not send on Enter while the Vietnamese IME is composing", async () => {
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

  it("a quote in the history jumps to its paragraph", async () => {
    const { store } = await chatStore([
      { id: "1", role: "user", content: "hỏi", quote: "BERT", paragraph_id: "p1-01", created_at: "" },
      { id: "2", role: "assistant", content: "<img src=x onerror=alert(1)>", created_at: "" },
    ]);
    const reader = fakeReader();
    render(withState(<ChatTab store={store} reader={reader} />));
    fireEvent.click(screen.getByRole("button", { name: "BERT" }));
    expect(reader.overlay.revealParagraph).toHaveBeenCalledWith("p1-01");
    expect(document.querySelector(".chat-list img")).toBeNull();
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
  });

  it("clears the history only after confirmation", async () => {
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
