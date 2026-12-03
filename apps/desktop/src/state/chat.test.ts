import { describe, expect, it, vi } from "vitest";
import { delta, fakeAssist, finished, runError, runStarted, settle, textEnd, textStart } from "../test/fake-assist";
import type { ChatEntry, ChatFile } from "../translate/sidecar";
import { jsonBytes, keepNewestWithin, MAX_SAVE_BYTES } from "./sidecar-list";
import { ChatStore, EXPLAIN_QUESTION, llmMessages, MAX_SENT, sanitizeChat, showQuote, type ChatIO } from "./chat";

function memoryIO(initial: Record<string, ChatFile> = {}) {
  const files: Record<string, ChatFile> = { ...initial };
  const writes: string[] = [];
  let fail: string | null = null;
  const io: ChatIO = {
    load: async (dir) => files[dir] ?? { version: 1, messages: [] },
    save: async (dir, chat) => {
      if (fail) throw new Error(fail);
      files[dir] = JSON.parse(JSON.stringify(chat));
      writes.push(dir);
    },
  };
  return { io, files, writes, failSaves: (m: string | null) => (fail = m) };
}

const entry = (role: ChatEntry["role"], content: string, extra: Partial<ChatEntry> = {}): ChatEntry => ({ id: `${role}-${content}`, role, content, created_at: "2026-11-21", ...extra });
const usage = { prompt_tokens: 1, completion_tokens: 1, cost_usd: null };

async function ready(dir = "/d", disk = memoryIO()) {
  const a = fakeAssist();
  const errors: string[] = [];
  const store = new ChatStore(dir, (m) => errors.push(m), disk.io, a.askFn);
  await store.load();
  return { store, a, disk, errors };
}

describe("llmMessages", () => {
  it("sends only the last 20 messages, starting with a user turn", () => {
    const list: ChatEntry[] = [];
    for (let i = 0; i < 15; i++) list.push(entry("user", `q${i}`), entry("assistant", `a${i}`));
    const sent = llmMessages(list);
    expect(sent.length).toBeLessThanOrEqual(MAX_SENT);
    expect(sent[0].role).toBe("user");
    expect(sent[sent.length - 1]).toEqual({ role: "assistant", content: "a14" });
    // when the cut falls on an answer, the orphan answer at the start is dropped
    expect(llmMessages(list.slice(0, -1), 4).map((m) => m.content)).toEqual(["q13", "a13", "q14"]);
  });

  it("inlines the quote of user turns and drops empty messages", () => {
    const sent = llmMessages([entry("user", "nghĩa là gì?", { quote: "attention" }), entry("assistant", "  "), entry("user", "còn gì nữa")]);
    expect(sent).toEqual([
      { role: "user", content: 'Trích đoạn: "attention"\n\nnghĩa là gì?' },
      { role: "user", content: "còn gì nữa" },
    ]);
  });

  it("caps the length of each message", () => {
    expect(llmMessages([entry("user", "x".repeat(20000))])[0].content.length).toBe(8000);
  });
});

describe("showQuote", () => {
  it("shows a quote only when it changes", () => {
    const list = [entry("user", "a", { quote: "Q", paragraph_id: "p" }), entry("assistant", "b"), entry("user", "c", { quote: "Q", paragraph_id: "p" }), entry("user", "d", { quote: "R" })];
    expect(list.map((_, i) => showQuote(list, i))).toEqual([true, false, false, true]);
  });
});

describe("sanitizeChat", () => {
  it("drops malformed messages", () => {
    const list = sanitizeChat({ version: 1, messages: [{ role: "system", content: "x" }, { role: "user", content: 5 }, { role: "assistant", content: "ok", paragraph_id: 3 }, null] });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ role: "assistant", content: "ok" });
    expect(list[0].paragraph_id).toBeUndefined();
  });
});

describe("ChatStore", () => {
  it("sends with context, streams the answer and saves both turns", async () => {
    const { store, a, disk } = await ready();
    expect(store.send("Giải thích giúp", { quote: "self-attention", paragraphId: "p1-04", side: "src" }, " openai/gpt ")).toBeNull();
    await settle();
    const { request } = a.requests[0];
    expect(request).toMatchObject({ mode: "chat", model: "openai/gpt", outDir: "/d", selection: "self-attention", paragraphId: "p1-04", side: "src" });
    expect(request.messages).toEqual([{ role: "user", content: 'Trích đoạn: "self-attention"\n\nGiải thích giúp' }]);
    a.emit(delta("Cơ chế "));
    await settle();
    expect(store.getSnapshot().live).toMatchObject({ status: "streaming", text: "Cơ chế " });
    expect(store.answering).toBe(true);
    a.emit(delta("chú ý."));
    a.emit(finished(usage));
    await settle();
    await store.flush();
    expect(store.getSnapshot().live).toBeNull();
    expect(a.listeners()).toBe(0);
    expect(disk.files["/d"].messages.map((m) => [m.role, m.content, m.paragraph_id])).toEqual([
      ["user", "Giải thích giúp", "p1-04"],
      ["assistant", "Cơ chế chú ý.", undefined],
    ]);
  });

  it("model trống vẫn gửi đi để lõi tự lấy TWINLEX_MODEL của file env", async () => {
    const { store, a } = await ready();
    expect(store.send("hỏi", null, "  ")).toBeNull();
    await settle();
    expect(a.requests[0].request.model).toBe("");
  });

  it("refuses to send empty text or while answering", async () => {
    const { store, a } = await ready();
    expect(store.send("   ", null, "m")).toContain("nhập câu hỏi");
    expect(a.requests).toHaveLength(0);
    store.send("một", null, "m");
    expect(store.send("hai", null, "m")).toContain("Đợi câu trả lời");
  });

  it("keeps the partial answer when stopped", async () => {
    const { store, a, disk } = await ready();
    store.send("hỏi", null, "m");
    await settle();
    a.emit(delta("một nửa"));
    await settle();
    store.stop();
    expect(store.getSnapshot().live?.status).toBe("stopping");
    await settle();
    await store.flush();
    expect(a.cancels).toHaveLength(1);
    expect(disk.files["/d"].messages.map((m) => m.content)).toEqual(["hỏi", "một nửa"]);
  });

  it("saves an answer streamed as a full AG-UI run, and drops a partial answer cut by the process stopping", async () => {
    const { store, a, disk } = await ready();
    const contents = () => disk.files["/d"].messages.map((m) => m.content);
    store.send("hỏi", null, "m");
    await settle();
    for (const e of [runStarted(), textStart(), delta("trọn "), delta("vẹn")]) a.emit(e);
    await settle();
    expect(store.getSnapshot().live).toMatchObject({ status: "streaming", text: "trọn vẹn" });
    a.emit(textEnd());
    a.emit(finished(usage));
    await settle();
    await store.flush();
    expect(contents()).toEqual(["hỏi", "trọn vẹn"]);
    store.send("hỏi tiếp", null, "m");
    await settle();
    for (const e of [runStarted(), textStart(), delta("dở dang"), runError("Trợ lý dừng bất ngờ", "interrupted")]) a.emit(e);
    await settle();
    await store.flush();
    expect(store.getSnapshot()).toMatchObject({ live: null, lastError: "Trợ lý dừng bất ngờ" });
    expect(contents()).toEqual(["hỏi", "trọn vẹn", "hỏi tiếp"]);
  });

  it("shows an error and keeps the question when the assistant fails", async () => {
    const { store, a, disk } = await ready();
    store.send("hỏi", null, "m");
    await settle();
    a.emit(runError("tiến trình trợ lý đã thoát", "interrupted"));
    await settle();
    await store.flush();
    expect(store.getSnapshot()).toMatchObject({ live: null, lastError: "tiến trình trợ lý đã thoát" });
    expect(disk.files["/d"].messages.map((m) => m.role)).toEqual(["user"]);
    // the next turn can still be sent, together with the question that has no answer yet
    expect(store.send("thử lại", null, "m")).toBeNull();
    await settle();
    expect(a.requests[1].request.messages?.map((m) => m.content)).toEqual(["hỏi", "thử lại"]);
    expect(store.getSnapshot().lastError).toBeNull();
  });

  it("failLive ends a hanging answer when the assistant process is gone", async () => {
    const { store } = await ready();
    store.send("hỏi", null, "m");
    await settle();
    store.failLive("Trợ lý đã dừng.");
    expect(store.getSnapshot()).toMatchObject({ live: null, lastError: "Trợ lý đã dừng." });
  });

  it("switching documents mid-answer cancels it and never writes into the other document", async () => {
    const disk = memoryIO();
    const { store: first, a } = await ready("/a", disk);
    first.send("hỏi tài liệu A", null, "m");
    await settle();
    a.emit(delta("đang trả lời A"));
    await settle();
    first.dispose();
    const second = new ChatStore("/b", () => undefined, disk.io, a.askFn);
    await second.load();
    a.emit(delta(" tiếp"), 0);
    a.emit(finished(usage), 0);
    await settle();
    await first.flush();
    expect(a.cancels).toEqual([a.requests[0].id]);
    expect(disk.files["/a"].messages.map((m) => m.content)).toEqual(["hỏi tài liệu A"]);
    expect(disk.files["/b"]).toBeUndefined();
    expect(second.items).toEqual([]);
  });

  it("seeds the first turn from Explain without calling the model", async () => {
    const { store, a, disk } = await ready();
    expect(store.seedFromExplain({ quote: "BERT", paragraphId: "p1-01" }, "BERT là mô hình…")).toBe(true);
    await store.flush();
    expect(a.requests).toHaveLength(0);
    expect(disk.files["/d"].messages.map((m) => [m.role, m.content, m.quote, m.paragraph_id])).toEqual([
      ["user", EXPLAIN_QUESTION, "BERT", "p1-01"],
      ["assistant", "BERT là mô hình…", undefined, undefined],
    ]);
    store.send("Còn GPT?", { quote: "BERT", paragraphId: "p1-01" }, "m");
    await settle();
    expect(a.requests[0].request.messages).toHaveLength(3);
  });

  it("clears the history and cancels a running answer", async () => {
    const { store, a, disk } = await ready();
    store.seedFromExplain({ quote: "x" }, "y");
    store.send("hỏi", null, "m");
    await settle();
    expect(store.clear()).toBe(true);
    a.emit(finished(usage));
    await settle();
    await store.flush();
    expect(disk.files["/d"].messages).toEqual([]);
    expect(store.getSnapshot().live).toBeNull();
  });

  it("history survives reopening the document", async () => {
    const disk = memoryIO();
    const { store, a } = await ready("/d", disk);
    store.send("hỏi 1", null, "m");
    await settle();
    a.emit(finished(usage));
    await settle();
    store.dispose();
    await store.flush();
    const again = new ChatStore("/d", () => undefined, disk.io, a.askFn);
    await again.load();
    expect(again.items.map((m) => m.content)).toEqual(["hỏi 1"]);
  });

  it("does not send before the history is loaded or when it is broken", async () => {
    const a = fakeAssist();
    const store = new ChatStore("/d", () => undefined, { load: () => Promise.reject(new Error("hỏng")), save: async () => undefined }, a.askFn);
    expect(store.send("hỏi", null, "m")).toContain("Đang nạp");
    await store.load();
    expect(store.getSnapshot().status).toBe("broken");
    expect(store.send("hỏi", null, "m")).toContain("hỏng");
    expect(store.seedFromExplain({ quote: "q" }, "a")).toBe(false);
  });

  it("keeps only the newest messages that fit the size Rust accepts", async () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ i, text: "x".repeat(100) }));
    const one = jsonBytes(items[0]) + 1;
    expect(keepNewestWithin(items, 2 + one * 3).map((x) => x.i)).toEqual([7, 8, 9]);
    expect(keepNewestWithin(items)).toBe(items); // fits: the array is not copied
    expect(keepNewestWithin([{ text: "ữ".repeat(100) }], 50)).toEqual([]);
    // Long answers (no limit): the chat.json written stays under the limit, and the newest message is kept.
    const huge = "ữ".repeat(1_000_000); // 3 MB of UTF-8 per answer
    const messages: ChatEntry[] = Array.from({ length: 4 }, (_, i) => ({ id: `m${i}`, role: "assistant", content: huge, created_at: "t" }));
    const disk = memoryIO({ "/d": { version: 1, messages } });
    const { store } = await ready("/d", disk);
    store.seedFromExplain({ quote: "q" }, "mới");
    await store.flush();
    const saved = disk.files["/d"].messages;
    expect(jsonBytes(saved)).toBeLessThanOrEqual(MAX_SAVE_BYTES);
    expect(saved[saved.length - 1]?.content).toBe("mới");
    expect(saved.length).toBeLessThan(messages.length + 2);
  });

  it("reports write failures", async () => {
    const disk = memoryIO();
    disk.failSaves("disk full");
    const { store, errors } = await ready("/d", disk);
    vi.useFakeTimers();
    try {
      store.seedFromExplain({ quote: "q" }, "a");
      const done = store.flush();
      await vi.runAllTimersAsync(); // the retries are spaced out
      await done;
    } finally {
      vi.useRealTimers();
    }
    expect(errors.filter((e) => e.includes("chat.json") && e.includes("disk full"))).toHaveLength(1);
  });
});
