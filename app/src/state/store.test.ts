import { describe, expect, it } from "vitest";
import { initialState, reducer, type Action, type AppState } from "./store";

const run = (actions: Action[], from: AppState = initialState) => actions.reduce(reducer, from);
const result = { input: "/a/b.pdf", out_dir: "/a/b-vi", outputs: ["/a/b-vi/b.vi.dual.pdf", "/a/b-vi/b.vi.mono.pdf"] };
const started: Action[] = [{ type: "open_doc", path: "/a/b.pdf" }, { type: "job_starting" }, { type: "job_started" }];

describe("reducer", () => {
  it("tracks stage and percent", () => {
    const s = run([...started, { type: "event", event: { type: "stage", stage: "glossary", message: "" } }, { type: "event", event: { type: "progress", stage: "glossary", percent: 40, current: 4, total: 10, message: "" } }]);
    expect(s.job).toMatchObject({ phase: "running", stage: "glossary", percent: 40 });
  });

  it("opens the translation only once the process has exited cleanly", () => {
    const afterDone = run([...started, { type: "event", event: { type: "done", result } }]);
    expect(afterDone.translation).toBeNull();
    expect(afterDone.job.phase).toBe("running");
    const s = reducer(afterDone, { type: "exit", code: 0, cancelled: false });
    expect(s.job.phase).toBe("idle");
    expect(s.translation).toMatchObject({ mono: "/a/b-vi/b.vi.mono.pdf", dual: "/a/b-vi/b.vi.dual.pdf" });
  });

  it("reports the core error with the last 20 stderr lines", () => {
    const lines: Action[] = Array.from({ length: 30 }, (_, i) => ({ type: "stderr", line: `dòng ${i}` }));
    const s = run([...started, ...lines, { type: "event", event: { type: "error", message: "thiếu key", log_path: "/a/b-vi/run.log" } }, { type: "exit", code: 1, cancelled: false }]);
    expect(s.error).toMatchObject({ message: "thiếu key", logPath: "/a/b-vi/run.log" });
    expect(s.error?.tail).toHaveLength(20);
    expect(s.error?.tail[19]).toBe("dòng 29");
    expect(s.job.phase).toBe("idle");
  });

  it("returns to ready with a notice, not an error, when the user cancels", () => {
    const s = run([...started, { type: "cancel_requested" }, { type: "event", event: { type: "error", message: "Đã hủy", log_path: null, cancelled: true } }, { type: "exit", code: 130, cancelled: true }]);
    expect(s.job.phase).toBe("idle");
    expect(s.error).toBeNull();
    expect(s.notice).toContain("dừng");
  });

  it("explains an exit without any final event", () => {
    const s = run([...started, { type: "exit", code: 1, cancelled: false }]);
    expect(s.error?.message).toContain("thoát bất ngờ");
  });

  it("does not treat a stray exit as an error when idle", () => {
    expect(reducer(initialState, { type: "exit", code: 0, cancelled: false })).toBe(initialState);
  });

  it("clears the previous translation when another PDF is opened", () => {
    const s = run([...started, { type: "event", event: { type: "done", result } }, { type: "exit", code: 0, cancelled: false }, { type: "open_doc", path: "/c/d.pdf" }]);
    expect(s.translation).toBeNull();
    expect(s.doc?.path).toBe("/c/d.pdf");
  });
});
