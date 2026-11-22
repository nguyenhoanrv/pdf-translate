// @vitest-environment happy-dom
// Luồng của controller với Tauri giả: hàng đợi chạy lần lượt, sự kiện có job_id lạc bị bỏ, dựng lại chen lên đầu, job xong
// cho tài liệu không mở vào thư viện, dựng lại hỏng giữ bản cũ, hủy rồi chạy job kế.
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TranslateEvent, TranslateResult } from "../translate/client";

const tauri = vi.hoisted(() => {
  type Handler = (e: { payload: unknown }) => void;
  const listeners = new Map<string, Set<Handler>>();
  const calls: { cmd: string; args: Record<string, unknown> }[] = [];
  const probes = new Map<string, unknown>();
  let startError: string | null = null;
  let saved: string | null = null;
  // Lần ghi notes.json đang treo (test đóng/mở lại tài liệu giữa lúc ghi).
  let notesGate: Promise<void> | null = null;
  const invoke = async (cmd: string, args: Record<string, unknown> = {}) => {
    calls.push({ cmd, args });
    switch (cmd) {
      case "check_env_file":
        return { status: "ok", message: null, model: "openai/stub", fileModel: null, reviewModel: null, glossaryModel: null, customApiBase: true, missing: [], unverified: [] };
      case "core_info":
        return { command: { source: "repo", program: "uv", prefix: [], cwd: null, display: "uv" }, version: "t", skipped: [] };
      case "probe_translation":
        return probes.get(String(args.pdfPath)) ?? null;
      case "list_recents":
        return [];
      case "load_paragraph_map":
        return null;
      case "load_notes":
        return { version: 1, highlights: [] };
      case "load_chat":
        return { version: 1, messages: [] };
      case "load_overrides":
        return { version: 1, items: {} };
      case "load_user_glossary":
        return [];
      case "load_rebuild_baseline":
        return { applied: [], memory: {} };
      case "start_translate":
        if (startError) {
          const e = startError;
          startError = null;
          throw e;
        }
        return undefined;
      case "save_notes":
        if (notesGate) await notesGate;
        return undefined;
      case "export_notes":
        return { annotations: 2, skipped: [], out_path: saved };
      default:
        return undefined;
    }
  };
  return {
    calls,
    probes,
    failNextStart: (m: string) => (startError = m),
    setSaved: (p: string | null) => (saved = p),
    holdNotesSave: (gate: Promise<void> | null) => (notesGate = gate),
    invoke: vi.fn(invoke),
    listen: vi.fn(async (name: string, fn: Handler) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(fn);
      return () => listeners.get(name)!.delete(fn);
    }),
    emit(name: string, payload: unknown) {
      listeners.get(name)?.forEach((fn) => fn({ payload }));
    },
    reset() {
      calls.length = 0;
      probes.clear();
      startError = null;
      notesGate = null;
    },
  };
});

vi.mock("@tauri-apps/api/core", () => ({ invoke: tauri.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: tauri.listen }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(async () => null), save: vi.fn(async () => tauri.setSaved("/x/ghi-chu.pdf") ?? "/x/ghi-chu.pdf") }));
vi.mock("@tauri-apps/plugin-store", () => ({
  load: async () => ({ get: async (k: string) => (k === "envFile" ? "/x/stub.settings" : undefined), set: async () => undefined }),
}));

import { useController } from "./controller";
import { activeJob } from "./queue";

const flush = async () => {
  for (let i = 0; i < 8; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
};
const result = (pdf: string, extra: Partial<TranslateResult> = {}): TranslateResult => {
  const dir = pdf.replace(/\.pdf$/, "-vi");
  const stem = pdf.split("/").pop()!.replace(/\.pdf$/, "");
  return { status: "ok", input: pdf, out_dir: dir, outputs: [`${dir}/${stem}.vi.mono.pdf`, `${dir}/${stem}.vi.dual.pdf`], finished_at: "lần 1", model: "openai/stub", total_pages: 3, ...extra };
};
const starts = () => tauri.calls.filter((c) => c.cmd === "start_translate").map((c) => c.args as { jobId: string; input: string; options: Record<string, unknown> });
const event = (jobId: string, e: TranslateEvent) => act(() => tauri.emit("translate://event", { job_id: jobId, event: e }));
const exit = (jobId: string, code: number | null = 0, cancelled = false) => act(() => tauri.emit("translate://exit", { job_id: jobId, code, cancelled }));
const finish = async (jobId: string, r: TranslateResult) => {
  await event(jobId, { type: "done", result: r });
  await exit(jobId, 0);
  await flush();
};

async function setup() {
  const hook = renderHook(() => useController());
  await flush();
  return hook;
}

beforeEach(() => tauri.reset());
afterEach(cleanup);

describe("controller: hàng đợi", () => {
  it("dịch tài liệu đang mở: start_translate mang job_id; sự kiện lạc bị bỏ; xong thì mở bản dịch và vào thư viện", async () => {
    const { result: h } = await setup();
    await act(async () => h.current.openPdf("/d/a.pdf"));
    await act(async () => h.current.translate());
    await flush();
    const [s] = starts();
    expect(s.input).toBe("/d/a.pdf");
    expect(s.jobId).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(s.options).toMatchObject({ envFile: "/x/stub.settings", rebuild: false, out: null });
    expect(activeJob(h.current.state.queue)?.phase).toBe("running");
    // sự kiện của job khác, hay payload không có job_id: bỏ qua
    await event("job-la", { type: "done", result: result("/d/lạ.pdf") });
    await act(() => tauri.emit("translate://event", { event: { type: "stage", stage: "ocr", message: "lạ" } }));
    await act(() => tauri.emit("translate://exit", { code: 0, cancelled: false }));
    await exit("job-la");
    expect(activeJob(h.current.state.queue)?.stage).toBeNull();
    await event(s.jobId, { type: "stage", stage: "translate", message: "Dịch" });
    await act(() => tauri.emit("translate://stderr", { job_id: s.jobId, line: "một dòng" }));
    expect(activeJob(h.current.state.queue)).toMatchObject({ stage: "translate", stderr: ["một dòng"] });
    await finish(s.jobId, result("/d/a.pdf"));
    expect(h.current.state.translation?.mono).toBe("/d/a-vi/a.vi.mono.pdf");
    const recents = tauri.calls.filter((c) => c.cmd === "add_recent").map((c) => (c.args.entry as { pdf: string }).pdf);
    expect(recents).toContain("/d/a.pdf");
    expect(h.current.overrides).not.toBeNull();
    expect(h.current.userGlossary).not.toBeNull();
  });

  it("nhiều file: chạy lần lượt; file dịch nền xong không thay bản đang đọc nhưng vào thư viện", async () => {
    tauri.probes.set("/d/doc.pdf", { result: result("/d/doc.pdf", { finished_at: "cũ" }), out_dir: "/d/doc-vi", mono: "/d/doc-vi/doc.vi.mono.pdf", dual: null, mtime_s: 1 });
    const { result: h } = await setup();
    await act(async () => h.current.openPdf("/d/doc.pdf"));
    await flush();
    expect(h.current.state.translation?.date).toBe("cũ");
    await act(async () => h.current.openOrQueue(["/d/b.pdf", "/d/c.pdf", "/d/b.pdf", "/d/khong.txt"]));
    await flush();
    expect(h.current.state.queue.jobs.map((j) => j.pdf)).toEqual(["/d/b.pdf", "/d/c.pdf"]);
    expect(h.current.state.notice).toContain("Đã thêm 2 file");
    expect(starts().map((s) => s.input)).toEqual(["/d/b.pdf"]);
    // đang dịch: thả thêm một file thì cũng vào hàng đợi, kể cả file đã có thì báo
    await act(async () => h.current.openOrQueue(["/d/c.pdf"]));
    await flush();
    expect(h.current.state.notice).toContain("đã có trong hàng đợi");
    await act(async () => h.current.openOrQueue(["/d/e.pdf"]));
    await flush();
    expect(h.current.state.queue.jobs.map((j) => j.pdf)).toEqual(["/d/b.pdf", "/d/c.pdf", "/d/e.pdf"]);
    expect(h.current.state.doc?.path).toBe("/d/doc.pdf");
    await finish(starts()[0].jobId, result("/d/b.pdf"));
    expect(h.current.state.translation?.date).toBe("cũ");
    expect(tauri.calls.some((c) => c.cmd === "add_recent" && (c.args.entry as { pdf: string }).pdf === "/d/b.pdf")).toBe(true);
    expect(starts().map((s) => s.input)).toEqual(["/d/b.pdf", "/d/c.pdf"]);
  });

  it("hủy file đang dịch: cancel_translate đúng job_id, rồi file kế chạy; bỏ file đang chờ không gọi Rust", async () => {
    const { result: h } = await setup();
    await act(async () => h.current.openOrQueue(["/d/a.pdf", "/d/b.pdf", "/d/c.pdf"]));
    await flush();
    const [a] = starts();
    const c = h.current.state.queue.jobs[2];
    await act(async () => h.current.cancelJob(c.id));
    expect(h.current.state.queue.jobs.map((j) => j.pdf)).toEqual(["/d/a.pdf", "/d/b.pdf"]);
    expect(tauri.calls.filter((x) => x.cmd === "cancel_translate")).toHaveLength(0);
    await act(async () => h.current.cancelJob(a.jobId));
    expect(tauri.calls.find((x) => x.cmd === "cancel_translate")?.args).toEqual({ jobId: a.jobId });
    expect(starts()).toHaveLength(1);
    await exit(a.jobId, 130, true);
    await flush();
    expect(h.current.state.queue.jobs[0].phase).toBe("cancelled");
    expect(starts().map((s) => s.input)).toEqual(["/d/a.pdf", "/d/b.pdf"]);
  });

  it("không spawn được lõi: job lỗi, giữ lỗi để xem, job kế vẫn chạy", async () => {
    const { result: h } = await setup();
    tauri.failNextStart("Không tìm thấy lõi dịch");
    await act(async () => h.current.openOrQueue(["/d/a.pdf", "/d/b.pdf"]));
    await flush();
    expect(h.current.state.queue.jobs[0]).toMatchObject({ phase: "error", error: { message: "Không tìm thấy lõi dịch" } });
    expect(activeJob(h.current.state.queue)?.pdf).toBe("/d/b.pdf");
  });
});

describe("controller: kéo thả", () => {
  it("đang dịch file khác: thả một file đã có bản dịch thì mở để đọc; chưa có thì vào hàng đợi", async () => {
    const { result: h } = await setup();
    await act(async () => h.current.openPdf("/d/a.pdf"));
    await act(async () => void h.current.translate());
    await flush();
    expect(starts()).toHaveLength(1);
    tauri.probes.set("/d/doneb.pdf", { result: result("/d/doneb.pdf"), out_dir: "/d/doneb-vi", mono: "/d/doneb-vi/doneb.vi.mono.pdf", dual: "/d/doneb-vi/doneb.vi.dual.pdf", mtime_s: 1 });
    await act(async () => h.current.openOrQueue(["/d/doneb.pdf"]));
    await flush();
    expect(h.current.state.doc?.path).toBe("/d/doneb.pdf");
    expect(h.current.state.translation).not.toBeNull();
    expect(starts()).toHaveLength(1); // không thêm job
    await act(async () => h.current.openOrQueue(["/d/chua.pdf"]));
    await flush();
    expect(h.current.state.queue.jobs.some((j) => j.pdf === "/d/chua.pdf")).toBe(true);
    expect(h.current.state.doc?.path).toBe("/d/doneb.pdf"); // vẫn đang đọc file trước
  });
});

describe("controller: dựng lại", () => {
  async function opened() {
    tauri.probes.set("/d/doc.pdf", { result: result("/d/doc.pdf"), out_dir: "/d/doc-vi", mono: "/d/doc-vi/doc.vi.mono.pdf", dual: "/d/doc-vi/doc.vi.dual.pdf", mtime_s: 1 });
    const hook = await setup();
    await act(async () => hook.result.current.openPdf("/d/doc.pdf"));
    await flush();
    return hook;
  }

  it("rebuild: true, out là thư mục bản dịch; xong thì bản dịch mới, nạp lại bản đồ và mốc", async () => {
    const { result: h } = await opened();
    const mapLoads = () => tauri.calls.filter((c) => c.cmd === "load_paragraph_map").length;
    const baseLoads = () => tauri.calls.filter((c) => c.cmd === "load_rebuild_baseline").length;
    const before = [mapLoads(), baseLoads()];
    await act(async () => h.current.rebuild());
    await flush();
    const [s] = starts();
    expect(s.options).toMatchObject({ rebuild: true, out: "/d/doc-vi" });
    expect(h.current.state.translation?.date).toBe("lần 1");
    await finish(s.jobId, result("/d/doc.pdf", { finished_at: "lần 2", rebuild: true, proxy_stats: { override: 1, memory: 60, llm_items: 0 } }));
    expect(h.current.state.translation?.date).toBe("lần 2");
    expect(mapLoads()).toBeGreaterThan(before[0]);
    expect(baseLoads()).toBeGreaterThan(before[1]);
    expect(h.current.state.error).toBeNull();
  });

  it("đang dịch file khác: dựng lại chen lên đầu hàng đợi, chạy ngay sau file đó", async () => {
    const { result: h } = await opened();
    await act(async () => h.current.openOrQueue(["/d/x.pdf", "/d/y.pdf"]));
    await flush();
    await act(async () => h.current.rebuild());
    await act(async () => h.current.rebuild());
    await flush();
    expect(h.current.state.queue.jobs.map((j) => `${j.kind}:${j.pdf}`)).toEqual(["translate:/d/x.pdf", "rebuild:/d/doc.pdf", "translate:/d/y.pdf"]);
    expect(h.current.state.notice).toContain("đầu hàng đợi");
    await finish(starts()[0].jobId, result("/d/x.pdf"));
    expect(starts().map((s) => [s.input, s.options.rebuild])).toEqual([
      ["/d/x.pdf", false],
      ["/d/doc.pdf", true],
    ]);
  });

  it("dựng lại hỏng hay bị hủy: bản cũ còn nguyên, báo rõ", async () => {
    const { result: h } = await opened();
    await act(async () => h.current.rebuild());
    await flush();
    const [s] = starts();
    await event(s.jobId, { type: "error", message: "2 request lỗi", log_path: null });
    await exit(s.jobId, 1);
    await flush();
    expect(h.current.state.translation?.date).toBe("lần 1");
    expect(h.current.state.error?.message).toContain("Dựng lại không thành công");
    await act(async () => h.current.rebuild());
    await flush();
    const s2 = starts()[1];
    await act(async () => h.current.cancel());
    await exit(s2.jobId, 130, true);
    await flush();
    expect(h.current.state.translation?.date).toBe("lần 1");
    expect(h.current.state.notice).toContain("Bản dịch cũ vẫn còn nguyên");
  });

  it("đóng rồi mở lại bản dịch giữa lúc đang ghi ghi chú: bộ mới chỉ đọc notes.json sau khi lần ghi cũ xong", async () => {
    const { result: h } = await opened();
    let release = () => {};
    tauri.holdNotesSave(new Promise<void>((r) => (release = r)));
    await act(async () => void h.current.notes!.add({ paragraph_id: "p1", side: "src", page: 1, rects: [[0.1, 0.1, 0.2, 0.2]], text: "x", offset: 0 }));
    await flush();
    expect(tauri.calls.filter((c) => c.cmd === "save_notes")).toHaveLength(1);
    const loads = () => tauri.calls.filter((c) => c.cmd === "load_notes").length;
    const before = loads();
    await act(async () => h.current.closeDoc());
    await act(async () => h.current.openPdf("/d/doc.pdf"));
    await flush();
    expect(h.current.notes).not.toBeNull();
    expect(loads()).toBe(before); // còn chờ lần ghi của bộ cũ
    release();
    await flush();
    expect(loads()).toBe(before + 1);
  });

  it("thoát app: đợi ghi nốt ghi chú đang dở rồi mới báo Rust thoát", async () => {
    const { result: h } = await opened();
    let release = () => {};
    tauri.holdNotesSave(new Promise<void>((r) => (release = r)));
    await act(async () => void h.current.notes!.add({ paragraph_id: "p1", side: "src", page: 1, rects: [[0.1, 0.1, 0.2, 0.2]], text: "x", offset: 0 }));
    await flush();
    const exits = () => tauri.calls.filter((c) => c.cmd === "exit_after_flush").length;
    act(() => tauri.emit("app://exit-requested", null));
    await flush();
    expect(exits()).toBe(0); // lần ghi còn treo
    release();
    await flush();
    expect(exits()).toBe(1);
  });

  it("thoát app khi không có gì đang ghi: báo Rust thoát ngay; không có tài liệu cũng được", async () => {
    const { result: h } = await setup();
    expect(h.current.notes).toBeNull();
    act(() => tauri.emit("app://exit-requested", null));
    await flush();
    expect(tauri.calls.filter((c) => c.cmd === "exit_after_flush")).toHaveLength(1);
  });

  it("xuất ghi chú: hộp thoại lưu rồi export_notes với bản gốc hoặc bản mono", async () => {
    const { result: h } = await opened();
    let report;
    await act(async () => {
      report = await h.current.exportNotes("dst");
    });
    expect(report).toMatchObject({ annotations: 2 });
    const call = tauri.calls.find((c) => c.cmd === "export_notes")!;
    expect(call.args).toMatchObject({ pdf: "/d/doc-vi/doc.vi.mono.pdf", outDir: "/d/doc-vi", side: "dst", outPath: "/x/ghi-chu.pdf" });
    await act(async () => {
      await h.current.exportNotes("src");
    });
    expect(tauri.calls.filter((c) => c.cmd === "export_notes")[1].args).toMatchObject({ pdf: "/d/doc.pdf", side: "src" });
  });
});
