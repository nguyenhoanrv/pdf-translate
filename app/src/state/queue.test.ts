import { describe, expect, it } from "vitest";
import type { TranslateEvent, TranslateResult } from "../translate/client";
import { activeJob, emptyQueue, MAX_FINISHED, newJobId, nextJob, pendingFor, queueReducer, waitingCount, type QueueAction, type QueueState } from "./queue";

const run = (actions: QueueAction[], from: QueueState = emptyQueue) => actions.reduce(queueReducer, from);
const add = (id: string, pdf = `/d/${id}.pdf`): QueueAction => ({ type: "add", id, pdf, outDir: pdf.replace(/\.pdf$/, "-vi") });
const rebuild = (id: string, pdf: string): QueueAction => ({ type: "rebuild", id, pdf, outDir: pdf.replace(/\.pdf$/, "-vi") });
const result = (pdf: string): TranslateResult => ({ input: pdf, out_dir: pdf.replace(/\.pdf$/, "-vi"), outputs: [pdf.replace(/\.pdf$/, "-vi/x.vi.mono.pdf")] });
const ev = (id: string, event: TranslateEvent): QueueAction => ({ type: "event", id, event });
const startAll = (id: string): QueueAction[] => [{ type: "starting", id, now: 1 }, { type: "started", id }];
const finishOk = (id: string, pdf: string): QueueAction[] => [ev(id, { type: "done", result: result(pdf) }), { type: "exit", id, code: 0, cancelled: false }];
const ids = (q: QueueState) => q.jobs.map((j) => j.id);
const phases = (q: QueueState) => Object.fromEntries(q.jobs.map((j) => [j.id, j.phase]));

describe("hàng đợi: thêm và trùng file", () => {
  it("thêm theo thứ tự, job đầu là job kế", () => {
    const q = run([add("a"), add("b"), add("c")]);
    expect(ids(q)).toEqual(["a", "b", "c"]);
    expect(nextJob(q)?.id).toBe("a");
    expect(activeJob(q)).toBeNull();
    expect(waitingCount(q)).toBe(3);
  });

  it("file đã chờ hoặc đang dịch thì không thêm lần nữa; trùng mã job cũng không", () => {
    const q = run([add("a", "/d/x.pdf"), add("b", "/d/x.pdf")]);
    expect(ids(q)).toEqual(["a"]);
    const running = run([...startAll("a"), add("c", "/d/x.pdf")], q);
    expect(ids(running)).toEqual(["a"]);
    expect(pendingFor(running, "/d/x.pdf")?.id).toBe("a");
    expect(run([add("a", "/d/y.pdf")], q)).toBe(q);
  });

  it("thêm lại file đã dịch xong hay lỗi: lần cũ được thay bằng lần mới", () => {
    const q = run([add("a", "/d/x.pdf"), ...startAll("a"), ...finishOk("a", "/d/x.pdf"), add("b", "/d/x.pdf")]);
    expect(ids(q)).toEqual(["b"]);
    expect(q.jobs[0].phase).toBe("waiting");
  });
});

describe("hàng đợi: chạy lần lượt", () => {
  it("chỉ một job hoạt động; job sau không bắt đầu được khi job trước chưa thoát", () => {
    let q = run([add("a"), add("b"), ...startAll("a")]);
    expect(activeJob(q)?.id).toBe("a");
    expect(nextJob(q)).toBeNull();
    expect(run([{ type: "starting", id: "b" }], q)).toBe(q);
    q = run(finishOk("a", "/d/a.pdf"), q);
    expect(phases(q)).toEqual({ a: "done", b: "waiting" });
    expect(nextJob(q)?.id).toBe("b");
    expect(q.jobs[0].result?.input).toBe("/d/a.pdf");
  });

  it("theo dõi giai đoạn, phần trăm và nhật ký của job đang chạy", () => {
    const lines: QueueAction[] = Array.from({ length: 250 }, (_, i) => ({ type: "stderr", id: "a", line: `dòng ${i}` }));
    const q = run([
      add("a"),
      ...startAll("a"),
      ev("a", { type: "stage", stage: "glossary", message: "Rút thuật ngữ" }),
      ev("a", { type: "progress", stage: "glossary", percent: 40, current: 4, total: 10, message: "" }),
      ...lines,
    ]);
    expect(q.jobs[0]).toMatchObject({ phase: "running", stage: "glossary", percent: 40, message: "Rút thuật ngữ", startedAt: 1 });
    expect(q.jobs[0].stderr).toHaveLength(200);
    expect(q.jobs[0].stderr.slice(-1)[0]).toBe("dòng 249");
  });

  it("job chỉ xong khi tiến trình đã thoát sạch; done mà thoát mã khác 0 là lỗi", () => {
    let q = run([add("a"), ...startAll("a"), ev("a", { type: "done", result: result("/d/a.pdf") })]);
    expect(q.jobs[0].phase).toBe("running");
    q = run([{ type: "exit", id: "a", code: 1, cancelled: false }], q);
    expect(q.jobs[0].phase).toBe("error");
    expect(q.jobs[0].error?.message).toContain("mã 1");
  });
});

describe("hàng đợi: lỗi", () => {
  it("job lỗi giữ lỗi và 20 dòng nhật ký cuối để xem, job kế chạy tiếp", () => {
    const lines: QueueAction[] = Array.from({ length: 30 }, (_, i) => ({ type: "stderr", id: "a", line: `dòng ${i}` }));
    const q = run([add("a"), add("b"), ...startAll("a"), ...lines, ev("a", { type: "error", message: "thiếu key", log_path: "/d/a-vi/run.log" }), { type: "exit", id: "a", code: 1, cancelled: false }]);
    expect(q.jobs[0]).toMatchObject({ phase: "error", error: { message: "thiếu key", logPath: "/d/a-vi/run.log" } });
    expect(q.jobs[0].error?.tail).toHaveLength(20);
    expect(q.jobs[0].error?.tail.slice(-1)[0]).toBe("dòng 29");
    expect(nextJob(q)?.id).toBe("b");
  });

  it("thoát không kèm sự kiện cuối, hoặc bị tín hiệu: báo rõ", () => {
    expect(run([add("a"), ...startAll("a"), { type: "exit", id: "a", code: null, cancelled: false }]).jobs[0].error?.message).toContain("tín hiệu");
  });

  it("không spawn được lõi: lỗi, chuyển sang job kế", () => {
    const q = run([add("a"), add("b"), { type: "starting", id: "a" }, { type: "start_failed", id: "a", message: "Không tìm thấy lõi dịch" }]);
    expect(q.jobs[0]).toMatchObject({ phase: "error", error: { message: "Không tìm thấy lõi dịch" } });
    expect(nextJob(q)?.id).toBe("b");
  });
});

describe("hàng đợi: bỏ và hủy", () => {
  it("bỏ file đang chờ hay đã kết thúc; không bỏ được file đang dịch", () => {
    let q = run([add("a"), add("b"), add("c"), ...startAll("a")]);
    q = run([{ type: "remove", id: "b" }], q);
    expect(ids(q)).toEqual(["a", "c"]);
    expect(run([{ type: "remove", id: "a" }], q)).toBe(q);
    q = run([...finishOk("a", "/d/a.pdf"), { type: "remove", id: "a" }], q);
    expect(ids(q)).toEqual(["c"]);
    expect(run([{ type: "remove", id: "khong-co" }], q)).toBe(q);
  });

  it("hủy file đang dịch: chờ tiến trình thoát rồi mới sang file kế", () => {
    let q = run([add("a"), add("b"), ...startAll("a"), { type: "cancel", id: "a" }]);
    expect(phases(q)).toEqual({ a: "cancelling", b: "waiting" });
    expect(nextJob(q)).toBeNull();
    q = run([ev("a", { type: "error", message: "Đã hủy", log_path: null, cancelled: true }), { type: "exit", id: "a", code: 130, cancelled: true }], q);
    expect(phases(q)).toEqual({ a: "cancelled", b: "waiting" });
    expect(q.jobs[0].error).toBeNull();
    expect(nextJob(q)?.id).toBe("b");
  });

  it("hủy file đang chờ thì bỏ nó; hủy lúc lõi chưa kịp chạy thì là đã hủy, không phải lỗi", () => {
    expect(ids(run([add("a"), add("b"), { type: "cancel", id: "b" }]))).toEqual(["a"]);
    const q = run([add("a"), { type: "starting", id: "a" }, { type: "cancel", id: "a" }, { type: "start_failed", id: "a", message: "Đã hủy" }]);
    expect(q.jobs[0].phase).toBe("cancelled");
    expect(run([{ type: "cancel", id: "a" }], q)).toBe(q);
  });
});

describe("hàng đợi: dựng lại", () => {
  it("chen lên đầu: chạy ngay sau file đang dịch, trước các file chờ", () => {
    const q = run([add("a"), add("b"), add("c"), ...startAll("a"), rebuild("r", "/d/doc.pdf")]);
    expect(ids(q)).toEqual(["a", "r", "b", "c"]);
    expect(q.jobs[1].kind).toBe("rebuild");
    expect(nextJob(run(finishOk("a", "/d/a.pdf"), q))?.id).toBe("r");
  });

  it("hai lần dựng lại của hai tài liệu: theo thứ tự bấm, cả hai trước các file chờ", () => {
    const q = run([add("a"), add("b"), ...startAll("a"), rebuild("r1", "/d/x.pdf"), rebuild("r2", "/d/y.pdf")]);
    expect(ids(q)).toEqual(["a", "r1", "r2", "b"]);
  });

  it("không có gì đang chạy: dựng lại chạy ngay", () => {
    const q = run([rebuild("r", "/d/x.pdf")]);
    expect(nextJob(q)?.id).toBe("r");
    const withWaiting = run([add("a"), rebuild("r", "/d/x.pdf")]);
    expect(nextJob(withWaiting)?.id).toBe("r");
  });

  it("nhiều lần dựng lại cùng tài liệu được gộp, kể cả khi đang dựng lại hay đã có lần dịch chờ", () => {
    let q = run([add("a"), ...startAll("a"), rebuild("r1", "/d/x.pdf"), rebuild("r2", "/d/x.pdf")]);
    expect(ids(q)).toEqual(["a", "r1"]);
    q = run([...finishOk("a", "/d/a.pdf"), ...startAll("r1"), rebuild("r3", "/d/x.pdf")], q);
    expect(ids(q)).toEqual(["a", "r1"]);
    const translating = run([add("t", "/d/x.pdf"), rebuild("r", "/d/x.pdf")]);
    expect(ids(translating)).toEqual(["t"]);
  });

  it("dựng lại xong rồi bấm lần nữa: lần mới thay lần cũ", () => {
    const q = run([rebuild("r1", "/d/x.pdf"), ...startAll("r1"), ...finishOk("r1", "/d/x.pdf"), rebuild("r2", "/d/x.pdf")]);
    expect(ids(q)).toEqual(["r2"]);
  });
});

describe("hàng đợi: sự kiện lạc", () => {
  it("sự kiện, nhật ký và exit của job không hoạt động bị bỏ qua", () => {
    const q = run([add("a"), add("b"), ...startAll("a")]);
    for (const stray of [
      ev("b", { type: "stage", stage: "translate", message: "lạ" }),
      ev("khong-co", { type: "done", result: result("/d/z.pdf") }),
      { type: "stderr", id: "b", line: "lạ" } as QueueAction,
      { type: "exit", id: "b", code: 0, cancelled: false } as QueueAction,
      { type: "started", id: "b" } as QueueAction,
      { type: "start_failed", id: "b", message: "x" } as QueueAction,
    ]) {
      expect(queueReducer(q, stray)).toBe(q);
    }
  });

  it("sự kiện đến muộn của job đã kết thúc không đổi kết quả của nó", () => {
    const q = run([add("a"), ...startAll("a"), ...finishOk("a", "/d/a.pdf")]);
    expect(run([ev("a", { type: "error", message: "muộn", log_path: null }), { type: "exit", id: "a", code: 1, cancelled: false }], q)).toBe(q);
  });
});

describe("hàng đợi: giới hạn và mã job", () => {
  it(`giữ tối đa ${MAX_FINISHED} job đã kết thúc, bỏ cái cũ nhất`, () => {
    let q = emptyQueue;
    for (let i = 0; i < MAX_FINISHED + 5; i++) q = run([add(`a${i}`), ...startAll(`a${i}`), ...finishOk(`a${i}`, `/d/a${i}.pdf`)], q);
    q = run([add("moi")], q);
    expect(q.jobs.filter((j) => j.phase === "done")).toHaveLength(MAX_FINISHED);
    expect(q.jobs[0].id).toBe("a5");
    expect(q.jobs.slice(-1)[0]?.id).toBe("moi");
  });

  it("mã job khác nhau và hợp lệ với Rust", () => {
    const set = new Set(Array.from({ length: 200 }, newJobId));
    expect(set.size).toBe(200);
    for (const id of set) expect(id).toMatch(/^[A-Za-z0-9_-]{1,100}$/);
  });

  it("hàng đợi bắt đầu rỗng (không giữ lại sau khi tắt app)", () => {
    expect(emptyQueue.jobs).toEqual([]);
  });
});
