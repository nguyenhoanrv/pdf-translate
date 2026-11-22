// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeAssist, settle } from "../test/fake-assist";
import type { ParagraphRecord } from "../translate/sidecar";
import { cardPosition, clipQuote, ExplainCard } from "./ExplainCard";

afterEach(cleanup);

const paragraph = { id: "p1-04", page: 1 } as ParagraphRecord;
const selection = { text: "We introduce a new language representation model called BERT", side: "src" as const, paragraph, anchor: { top: 300, bottom: 320, left: 100, right: 400 } };
const usage = { prompt_tokens: 1, completion_tokens: 1, cost_usd: null };

function setup(over: Partial<Parameters<typeof ExplainCard>[0]> = {}) {
  const a = fakeAssist();
  const props = {
    selection,
    outDir: "/d",
    model: "openai/gpt",
    assistDown: null,
    onClose: vi.fn(),
    onSaveNote: vi.fn(async () => true),
    onFollowUp: vi.fn(),
    ask: a.askFn,
    ...over,
  };
  const view = render(<ExplainCard key="k1" {...props} />);
  return { a, props, view };
}

const flush = () => act(() => settle());

describe("ExplainCard", () => {
  it("sends one explain request with the selection, paragraph and side", async () => {
    const { a } = setup();
    await flush();
    expect(a.requests).toHaveLength(1);
    expect(a.requests[0].request).toEqual({ mode: "explain", model: "openai/gpt", outDir: "/d", selection: selection.text, paragraphId: "p1-04", side: "src" });
    expect(screen.getByText("Explain this")).toBeTruthy();
  });

  it("works without a paragraph map (no paragraphId)", async () => {
    const { a } = setup({ selection: { ...selection, paragraph: null, side: null } });
    await flush();
    expect(a.requests[0].request).toEqual({ mode: "explain", model: "openai/gpt", outDir: "/d", selection: selection.text });
  });

  it("shows the dots, then streams, then offers the three actions", async () => {
    const { a, props } = setup();
    await flush();
    expect(screen.getByRole("status", { name: "Đang chờ trả lời" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    await act(async () => {
      a.emit({ type: "delta", text: "BERT là " });
      await settle();
    });
    expect(screen.queryByRole("status", { name: "Đang chờ trả lời" })).toBeNull();
    expect(screen.getByText("BERT là")).toBeTruthy();
    expect(screen.queryByText("Lưu ghi chú")).toBeNull();
    await act(async () => {
      a.emit({ type: "delta", text: "mô hình." });
      a.emit({ type: "done", usage });
      await settle();
    });
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    fireEvent.click(screen.getByText("Lưu ghi chú"));
    await flush();
    expect(props.onSaveNote).toHaveBeenCalledWith("BERT là mô hình.");
    expect(screen.getByText("Đã lưu")).toBeTruthy();
    fireEvent.click(screen.getByText("Hỏi tiếp"));
    expect(props.onFollowUp).toHaveBeenCalledWith("BERT là mô hình.");
    expect(screen.getByText("Sao chép")).toBeTruthy();
  });

  it("Stop sends cancel and keeps the partial answer", async () => {
    const { a } = setup();
    await flush();
    await act(async () => {
      a.emit({ type: "delta", text: "một phần" });
      await settle();
    });
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await flush();
    expect(a.cancels).toEqual([a.requests[0].id]);
    expect(screen.getByText("Đã dừng.")).toBeTruthy();
    expect(screen.getByText("một phần")).toBeTruthy();
    expect(screen.getByText("Lưu ghi chú")).toBeTruthy();
  });

  it("shows an error instead of hanging when the assistant dies mid-answer", async () => {
    const { a } = setup();
    await flush();
    await act(async () => {
      a.emit({ type: "error", message: "tiến trình trợ lý đã thoát" });
      await settle();
    });
    expect(screen.getByRole("alert").textContent).toBe("tiến trình trợ lý đã thoát");
    expect(screen.queryByRole("status", { name: "Đang chờ trả lời" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("turns into an error when the assistant process is reported failed", async () => {
    const { a, view, props } = setup();
    await flush();
    view.rerender(<ExplainCard key="k1" {...props} assistDown="Trợ lý đã dừng." />);
    await flush();
    expect(screen.getByRole("alert").textContent).toBe("Trợ lý đã dừng.");
    expect(a.cancels).toHaveLength(1);
  });

  it("với model trống vẫn gửi (model rỗng để lõi dùng PDF_TRANSLATE_MODEL của file env)", async () => {
    const { a } = setup({ model: "  " });
    await flush();
    expect(a.requests).toHaveLength(1);
    expect(a.requests[0].request.model).toBe("");
  });

  it("opening a new card cancels the old request; closing cancels too", async () => {
    const { a, props, view } = setup();
    await flush();
    view.rerender(<ExplainCard key="k2" {...props} />);
    await flush();
    expect(a.requests).toHaveLength(2);
    expect(a.cancels).toEqual([a.requests[0].id]);
    // sự kiện muộn của request cũ không lọt vào thẻ mới
    await act(async () => {
      a.emit({ type: "delta", text: "của thẻ cũ" }, 0);
      await settle();
    });
    expect(screen.queryByText("của thẻ cũ")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    expect(props.onClose).toHaveBeenCalled();
    view.unmount();
    await flush();
    expect(a.cancels).toEqual([a.requests[0].id, a.requests[1].id]);
    expect(a.listeners()).toBe(0);
  });

  it("several Explain clicks in a row leave only the last request alive", async () => {
    const { a, props, view } = setup();
    for (const k of ["k2", "k3", "k4"]) view.rerender(<ExplainCard key={k} {...props} />);
    await flush();
    expect(a.requests).toHaveLength(4);
    expect(new Set(a.cancels)).toEqual(new Set(a.requests.slice(0, 3).map((r) => r.id)));
  });

  it("does not close on Escape or an outside click while streaming", async () => {
    const { props } = setup();
    await flush();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.mouseDown(document.body);
    expect(props.onClose).not.toHaveBeenCalled();
    expect(screen.getByText("Explain this")).toBeTruthy();
  });

  it("shows the selection on one line and expands it with ⌄", () => {
    setup();
    const toggle = screen.getByRole("button", { name: "Xem hết phần đã chọn" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Thu gọn" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("renders LLM output safely", async () => {
    const { a, view } = setup();
    await flush();
    await act(async () => {
      a.emit({ type: "delta", text: '<img src=x onerror="window.__pwned=1"> ![](http://x/y.png) [x](javascript:alert(1)) <script>window.__pwned=2</script>' });
      a.emit({ type: "done", usage });
      await settle();
    });
    const body = view.container.querySelector(".explain-body")!;
    expect(body.querySelector("img, script, a, iframe")).toBeNull();
    expect(body.textContent).toContain("<img src=x onerror=");
    expect(body.textContent).toContain("<script>");
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it("clips a very long selection to what is sent", () => {
    expect(clipQuote("x".repeat(5000)).length).toBe(4000 + " […]".length);
    expect(clipQuote("ngắn")).toBe("ngắn");
  });
});

describe("cardPosition", () => {
  const vp = { width: 1200, height: 800 };
  it("opens below the selection when there is room", () => {
    expect(cardPosition({ top: 100, bottom: 120, left: 50, right: 200 }, vp)).toEqual({ left: 50, top: 128 });
  });
  it("opens above near the bottom edge", () => {
    expect(cardPosition({ top: 700, bottom: 720, left: 50, right: 200 }, vp)).toEqual({ left: 50, bottom: 108 });
  });
  it("stays inside the window horizontally", () => {
    expect(cardPosition({ top: 100, bottom: 120, left: 1150, right: 1190 }, vp).left).toBe(1200 - 380 - 8);
    expect(cardPosition({ top: 100, bottom: 120, left: -40, right: 10 }, vp).left).toBe(8);
  });
});
