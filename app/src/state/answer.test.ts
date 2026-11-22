import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeAssist, settle } from "../test/fake-assist";
import { answerReducer, initialAnswer, isActive, pump, type AnswerAction, type AnswerState } from "./answer";

const run = (...actions: AnswerAction[]): AnswerState => actions.reduce(answerReducer, initialAnswer);
const usage = { prompt_tokens: 1, completion_tokens: 2, cost_usd: null };

describe("answerReducer", () => {
  it("waits, streams, then finishes", () => {
    expect(run().status).toBe("waiting");
    const s = run({ type: "delta", text: "Xin " }, { type: "delta", text: "chào" });
    expect(s).toMatchObject({ status: "streaming", text: "Xin chào" });
    expect(answerReducer(s, { type: "done", usage })).toMatchObject({ status: "done", usage });
  });

  it("ignores empty deltas (still waiting: keep the dots)", () => {
    expect(run({ type: "delta", text: "" }).status).toBe("waiting");
  });

  it("stops: keeps the partial text and ignores the late events", () => {
    const s = run({ type: "delta", text: "một phần" }, { type: "stop" });
    expect(s.status).toBe("stopping");
    const stopped = answerReducer(s, { type: "cancelled" });
    expect(stopped).toMatchObject({ status: "stopped", text: "một phần" });
    expect(answerReducer(stopped, { type: "delta", text: "muộn" })).toBe(stopped);
    expect(answerReducer(stopped, { type: "error", message: "x" })).toBe(stopped);
  });

  it("treats an error after Stop as stopped (the user meant to stop)", () => {
    expect(run({ type: "stop" }, { type: "error", message: "đã hủy" }).status).toBe("stopped");
  });

  it("reports errors, including the assistant dying mid-answer", () => {
    expect(run({ type: "delta", text: "a" }, { type: "error", message: "tiến trình trợ lý đã thoát" })).toMatchObject({ status: "error", error: "tiến trình trợ lý đã thoát", text: "a" });
    expect(run({ type: "error", message: "" }).error).toBe("Trợ lý báo lỗi.");
    expect(run({ type: "fail", message: "Chưa chọn model" }).status).toBe("error");
  });

  it("ignores events after done", () => {
    const done = run({ type: "done", usage });
    expect(answerReducer(done, { type: "cancelled" })).toBe(done);
    expect(isActive(done.status)).toBe(false);
  });
});

describe("pump", () => {
  afterEach(() => vi.useRealTimers());

  it("feeds events until the end and releases the listener", async () => {
    const a = fakeAssist();
    const h = a.askFn({ mode: "explain", model: "m", outDir: "/d", selection: "x" });
    const seen: AnswerAction[] = [];
    const done = pump(h, (e) => seen.push(e), () => true);
    await settle();
    a.emit({ type: "delta", text: "a" });
    a.emit({ type: "done", usage });
    await done;
    expect(seen.map((e) => e.type)).toEqual(["delta", "done"]);
    expect(a.listeners()).toBe(0);
  });

  it("stops delivering once the owner is gone", async () => {
    const a = fakeAssist();
    const h = a.askFn({ mode: "explain", model: "m", outDir: "/d", selection: "x" });
    let alive = true;
    const seen: AnswerAction[] = [];
    const done = pump(h, (e) => seen.push(e), () => alive);
    await settle();
    alive = false;
    a.emit({ type: "delta", text: "late" });
    h.cancel();
    await done;
    await settle();
    expect(seen).toEqual([]);
    expect(a.listeners()).toBe(0);
  });

  it("turns a failed start into an error", async () => {
    const a = fakeAssist();
    a.failNextAsk("command assist_ask not found");
    const seen: AnswerAction[] = [];
    await pump(a.askFn({ mode: "explain", model: "m", outDir: "/d", selection: "x" }), (e) => seen.push(e), () => true);
    expect(seen).toEqual([{ type: "error", message: "command assist_ask not found" }]);
  });

  it("gives up with an error when the assistant stays silent", async () => {
    const a = fakeAssist({ ackCancel: false });
    const h = a.askFn({ mode: "explain", model: "m", outDir: "/d", selection: "x" });
    const seen: AnswerAction[] = [];
    await pump(h, (e) => seen.push(e), () => true, 20);
    expect(seen[0]).toMatchObject({ type: "fail" });
    await settle();
    expect(a.cancels).toEqual([a.requests[0].id]);
  });
});
