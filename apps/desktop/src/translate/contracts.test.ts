// Các bên đọc của giao diện trên corpus của packages/contracts: kiểu đã chuyển sang kiểu sinh ra, còn cách xử lý dữ liệu hỏng
// (sửa từng trường, bỏ từng mục, không bao giờ ném lỗi) phải giữ đúng như trước. Mỗi file của corpus-invalid được chốt kết quả
// hiện nay; đổi một luật cứu dữ liệu mà làm khác đi một file nào là test này đỏ.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, expectTypeOf, it } from "vitest";
import { NotesFileJsonSchema } from "@pdf-translate/contracts/notes";
import { parseParagraphMap } from "../pdf/parmap";
import { sanitizeChat } from "../state/chat";
import { overridesFile, sanitizeOverrides, type OverrideEntry } from "../state/edits";
import { sanitizeNotes } from "../state/notes";
import { emptyQueue, queueReducer, type JobOptions, type QueueAction, type QueueJob } from "../state/queue";
import { settle } from "../test/fake-assist";
import { ask, type AskTransport, type AssistEvent, type RawAssistEvent } from "./assist";
import type { PassUsage, ProxyStats, RecentEntry, TranslateEvent, TranslateResult } from "./client";
import { HIGHLIGHT_COLORS, type ChatFile, type NotesFile, type OverridesFile, type ParagraphMapFile, type RunRecord } from "./sidecar";

const contracts = new URL("../../../../packages/contracts/", import.meta.url);
const text = (path: string) => readFileSync(new URL(path, contracts), "utf8");
const json = (path: string): unknown => JSON.parse(text(path));
const lines = (path: string): Record<string, unknown>[] =>
  text(path)
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Record<string, unknown>);
const files = (dir: string) => readdirSync(new URL(dir, contracts)).filter((f) => /\.jsonl?$/.test(f));

describe("kiểu sinh ra dưới tên cũ", () => {
  it("HIGHLIGHT_COLORS trùng enum HighlightColor của schema", () => {
    const definitions = NotesFileJsonSchema.definitions as Record<string, { enum?: unknown[] }>;
    expect([...HIGHLIGHT_COLORS]).toEqual(definitions.HighlightColor.enum);
  });

  it("các khóa app đã dựa vào vẫn có kiểu như trước", () => {
    expectTypeOf<TranslateResult["run_ids"]>().toEqualTypeOf<string[]>();
    expectTypeOf<TranslateResult["outputs"]>().toEqualTypeOf<string[]>();
    expectTypeOf<TranslateResult["title"]>().toEqualTypeOf<string | null>();
    expectTypeOf<TranslateResult["model"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<PassUsage["cost_usd"]>().toEqualTypeOf<number | null>();
    expectTypeOf<ProxyStats["requests"]>().toEqualTypeOf<number>();
    expectTypeOf<RecentEntry["total_pages"]>().toEqualTypeOf<number | null>();
    expectTypeOf<RecentEntry["last_page"]>().toEqualTypeOf<number | null>();
    expectTypeOf<RunRecord["model"]>().toEqualTypeOf<string | null>();
    expectTypeOf<RunRecord["pdf"]>().toEqualTypeOf<string>();
    expectTypeOf<NotesFile["version"]>().toEqualTypeOf<2>();
    expectTypeOf<ChatFile["version"]>().toEqualTypeOf<1>();
    expectTypeOf<OverridesFile["version"]>().toEqualTypeOf<1>();
    expectTypeOf<ParagraphMapFile["version"]>().toEqualTypeOf<1>();
    expectTypeOf<Extract<TranslateEvent, { type: "stage" }>["cost_usd"]>().toEqualTypeOf<number | null>();
    expectTypeOf<Extract<TranslateEvent, { type: "done" }>["result"]>().toEqualTypeOf<TranslateResult>();
    expectTypeOf<Extract<AssistEvent, { type: "delta" }>>().toEqualTypeOf<{ type: "delta"; text: string }>();
  });
});

/** Ba file do app ghi: dựng lại đúng object app gửi Rust để ghi (`NotesStore`, `ChatStore`, `OverridesStore`). */
const written = {
  notes: (raw: unknown): NotesFile => ({ version: 2, highlights: sanitizeNotes(raw) }),
  chat: (raw: unknown): ChatFile => ({ version: 1, messages: sanitizeChat(raw) }),
  overrides: (raw: unknown): OverridesFile => overridesFile(sanitizeOverrides(raw)),
};

describe("corpus đúng: đọc rồi ghi lại không đổi gì", () => {
  for (const kind of ["notes", "chat", "overrides"] as const) {
    for (const f of files(`corpus/${kind}`)) {
      it(`${kind}/${f}: cùng khóa, cùng thứ tự khóa, cùng giá trị`, () => {
        const raw = text(`corpus/${kind}/${f}`);
        expect(JSON.stringify(written[kind](JSON.parse(raw)))).toBe(JSON.stringify(JSON.parse(raw)));
      });
    }
  }

  // Byte của file: Rust ghi JSON gọn cộng xuống dòng. Chỉ khác ở dạng số thực: serde_json ghi `0.0`, JSON.stringify ghi `0`
  // (notes/current.json có hộp [0.0, 0.0, 1.0, 1.0]); giá trị vẫn như nhau.
  it.each(["chat/current.json", "chat/empty.json", "overrides/current.json", "overrides/empty.json", "notes/empty.json"])("%s: JSON.stringify của app ra đúng từng byte của file", (f) => {
    const raw = text(`corpus/${f}`);
    const kind = f.split("/")[0] as keyof typeof written;
    expect(JSON.stringify(written[kind](JSON.parse(raw))) + "\n").toBe(raw);
  });

  it.each(files("corpus/paragraphs"))("paragraphs/%s: giữ mọi đoạn, chỉ điền mặc định (book_rev 0, layout_label null, dst_boxes rỗng là src_box)", (f) => {
    const raw = json(`corpus/paragraphs/${f}`) as Record<string, unknown> & { paragraphs: Record<string, unknown>[] };
    const { generator: _generator, ...rest } = raw;
    expect(parseParagraphMap(raw)).toEqual({
      ...rest,
      book_rev: raw.book_rev ?? 0,
      paragraphs: raw.paragraphs.map((p) => ({
        ...p,
        layout_label: p.layout_label ?? null,
        dst_boxes: (p.dst_boxes as unknown[]).length ? p.dst_boxes : [p.src_box],
      })),
    });
  });
});

const base = {
  notes: () => (json("corpus/notes/current.json") as NotesFile).highlights,
  chat: () => (json("corpus/chat/current.json") as ChatFile).messages,
  overrides: () => sanitizeOverrides(json("corpus/overrides/current.json")),
  paragraphs: () => parseParagraphMap(json("corpus/paragraphs/current.json"))!.paragraphs,
};
const without = <T extends { id: string }>(list: T[], id: string) => list.filter((x) => x.id !== id);
const patch = <T extends { id: string }>(list: T[], id: string, change: Partial<T>) => list.map((x) => (x.id === id ? { ...x, ...change } : x));

/**
 * Kết quả hiện nay của từng file `readable/` và `corpus-invalid/` qua bên đọc của giao diện. Mỗi file là bản `current.json` với một
 * chỗ hỏng ở mục đầu (`h1`, `c1`, `p1-02-3f9a1c`, `p1-01-01b808`).
 */
const expected: Record<string, () => unknown> = {
  // notes: id, side, page, color hỏng thì bỏ highlight; trường khác hỏng thì sửa; khóa lạ bị bỏ qua; `version` và `offset < -1` không kiểm.
  "corpus/notes/readable/one-broken-item.json": () => patch(base.notes(), "h1", { text: "" }),
  "corpus/notes/readable/v1.json": () => [],
  "corpus-invalid/notes/fractional-page.json": () => without(base.notes(), "h1"),
  "corpus-invalid/notes/missing-created-at.json": () => patch(base.notes(), "h1", { created_at: new Date(0).toISOString() }),
  "corpus-invalid/notes/negative-page.json": () => without(base.notes(), "h1"),
  "corpus-invalid/notes/offset-below-minus-one.json": () => patch(base.notes(), "h1", { offset: -2 }),
  "corpus-invalid/notes/three-number-box.json": () => patch(base.notes(), "h1", { rects: [] }),
  "corpus-invalid/notes/unknown-color.json": () => without(base.notes(), "h1"),
  "corpus-invalid/notes/unknown-key.json": () => base.notes(),
  "corpus-invalid/notes/unknown-side.json": () => without(base.notes(), "h1"),
  "corpus-invalid/notes/unknown-top-key.json": () => base.notes(),
  "corpus-invalid/notes/version-string.json": () => base.notes(),
  // chat: role hay content hỏng thì bỏ tin; khóa lạ và `version` không kiểm.
  "corpus/chat/readable/one-broken-item.json": () => without(base.chat(), "c1"),
  "corpus-invalid/chat/missing-content.json": () => without(base.chat(), "c1"),
  "corpus-invalid/chat/negative-version.json": () => base.chat(),
  "corpus-invalid/chat/unknown-key.json": () => base.chat(),
  "corpus-invalid/chat/unknown-role.json": () => without(base.chat(), "c1"),
  // overrides: thiếu `translation` thì bỏ mục, thiếu `src_text` thì là ""; `items` là mảng thì không có mục nào; `version` không kiểm.
  "corpus/overrides/readable/one-broken-item.json": () => without(base.overrides(), "p1-02-3f9a1c"),
  "corpus-invalid/overrides/items-array.json": () => [],
  "corpus-invalid/overrides/missing-src-text.json": () => patch<OverrideEntry>(base.overrides(), "p1-02-3f9a1c", { src_text: "" }),
  "corpus-invalid/overrides/unknown-key.json": () => base.overrides(),
  "corpus-invalid/overrides/version-string.json": () => base.overrides(),
  // paragraphs: đoạn có page hay hộp sai thì bỏ, `kind` lạ đọc là body; `version` khác 1 hay `paragraphs` không phải mảng thì cả file là null.
  "corpus/paragraphs/readable/one-broken-record.json": () => without(base.paragraphs(), "p1-01-01b808"),
  "corpus-invalid/paragraphs/page-zero.json": () => without(base.paragraphs(), "p1-01-01b808"),
  "corpus-invalid/paragraphs/paragraphs-object.json": () => null,
  "corpus-invalid/paragraphs/unknown-kind.json": () => base.paragraphs(),
  "corpus-invalid/paragraphs/version-string.json": () => null,
};

const readers: Record<string, (raw: unknown) => unknown> = {
  notes: sanitizeNotes,
  chat: sanitizeChat,
  overrides: sanitizeOverrides,
  paragraphs: (raw) => parseParagraphMap(raw)?.paragraphs ?? null,
};

describe("corpus readable/ và corpus-invalid/: xử lý đúng như hiện nay, không ném lỗi", () => {
  const all = Object.keys(readers).flatMap((kind) => [`corpus/${kind}/readable`, `corpus-invalid/${kind}`].flatMap((dir) => files(dir).map((f) => [kind, `${dir}/${f}`] as const)));

  it("mọi file đều có kết quả được chốt", () => {
    expect(all.map(([, path]) => path).sort()).toEqual(Object.keys(expected).sort());
  });

  it.each(all)("%s: %s", (kind, path) => {
    expect(readers[kind](json(path))).toEqual(expected[path]());
  });

  it("highlight có `text` sai kiểu được sửa thành \"\", các highlight khác giữ nguyên từng byte", () => {
    const repaired = sanitizeNotes(json("corpus/notes/readable/one-broken-item.json"));
    const good = base.notes();
    expect(repaired[0]).toEqual({ ...good[0], text: "" });
    expect(JSON.stringify(repaired.slice(1))).toBe(JSON.stringify(good.slice(1)));
  });

  it("một override hỏng không làm mất các override khác", () => {
    const kept = sanitizeOverrides(json("corpus/overrides/readable/one-broken-item.json"));
    expect(kept.map((o) => o.id)).toEqual(["p2-01-77ab02"]);
    expect(JSON.stringify(overridesFile(kept).items)).toBe(JSON.stringify({ "p2-01-77ab02": (json("corpus/overrides/current.json") as OverridesFile).items["p2-01-77ab02"] }));
  });
});

// ---------- Luồng --progress-json ----------

const options: JobOptions = { model: null, noReview: false, ignoreCache: false };
const startJob: QueueAction[] = [{ type: "add", id: "j", pdf: "/data/papers/sparse-routing.pdf", outDir: "/data/papers/sparse-routing-vi", options }, { type: "starting", id: "j", now: 1 }, { type: "started", id: "j" }];
const runEvents = (events: unknown[]): QueueJob => {
  const actions = events.map((event, i): QueueAction => ({ type: "event", id: "j", event: event as TranslateEvent, now: 10 + i }));
  return [...startJob, ...actions].reduce(queueReducer, emptyQueue).jobs[0];
};
const withUnknownKeys = (e: Record<string, unknown>) => ({ ...e, extra: { nested: [1, 2] }, schema_version: 9 });

describe("luồng --progress-json: khóa lạ không làm phiên dịch sập", () => {
  it.each(files("corpus/progress-event"))("progress-event/%s: cùng trạng thái job có hay không có khóa lạ", (f) => {
    const events = lines(`corpus/progress-event/${f}`);
    const plain = runEvents(events);
    const extra = runEvents(events.map(withUnknownKeys));
    expect(extra).toEqual(plain);
    expect(plain.outcome).not.toBeNull();
  });

  it("khóa lạ trong result của `done` được giữ nguyên trong kết quả của job", () => {
    const done = lines("corpus/progress-event/current.jsonl").find((e) => e.type === "done")!;
    const job = runEvents([{ ...done, result: { ...(done.result as object), future_key: [1] } }]);
    expect(job.outcome).toEqual({ kind: "done", result: { ...(done.result as object), future_key: [1] } });
  });

  it("corpus-invalid/progress-event: xử lý như hiện nay", () => {
    const one = (f: string) => runEvents(lines(`corpus-invalid/progress-event/${f}`));
    const idle = runEvents([]);
    // loại sự kiện lạ bị bỏ qua
    expect(one("unknown-type.jsonl")).toEqual(idle);
    // bước lạ và thiếu `percent` không bị kiểm: lấy đúng giá trị đã nhận
    expect(one("unknown-stage.jsonl")).toMatchObject({ stage: "render", percent: 0, costUsd: 0 });
    expect(one("missing-percent.jsonl")).toMatchObject({ stage: "glossary", percent: undefined, costUsd: 0.00045 });
    // `done` thiếu `status` vẫn được nhận làm kết quả
    expect(one("done-without-status.jsonl").outcome).toMatchObject({ kind: "done", result: { input: "/data/papers/sparse-routing.pdf" } });
  });
});

// ---------- Giao thức assist ----------

/** Transport giả: phát lại các dòng stdout đã cho, đổi `id` của chúng thành id của câu hỏi. */
function replay(events: Record<string, unknown>[]): AskTransport {
  let emit: (e: RawAssistEvent) => void = () => {};
  return {
    listen: async (fn) => {
      emit = fn;
      return () => (emit = () => {});
    },
    ask: async (id) => {
      // Dòng thô của corpus, có thể sai dạng: đúng là thứ Rust chuyển tiếp nguyên văn.
      for (const e of events) emit(("id" in e ? { ...e, id } : e) as unknown as RawAssistEvent);
    },
    cancel: async () => {},
  };
}

async function collect(events: Record<string, unknown>[]): Promise<AssistEvent[]> {
  const handle = ask({ mode: "explain", model: "", outDir: "/data/papers/sparse-routing-vi", selection: "sparse routing" }, replay(events));
  const seen: AssistEvent[] = [];
  for await (const e of handle.events) seen.push(e);
  await settle();
  return seen;
}

describe("giao thức assist: tin nhắn có khóa lạ không làm phiên assist sập", () => {
  const answer = lines("corpus/assist-event/current.jsonl").slice(0, 4); // ready, delta, delta, done

  it("phiên nhận đủ delta và done khi mọi sự kiện có khóa lạ", async () => {
    const plain = await collect(answer);
    const extra = await collect(answer.map(withUnknownKeys));
    expect(plain.map((e) => e.type)).toEqual(["delta", "delta", "done"]);
    expect(extra.map((e) => e.type)).toEqual(["delta", "delta", "done"]);
    expect(extra.map((e) => ("text" in e ? e.text : null))).toEqual(plain.map((e) => ("text" in e ? e.text : null)));
  });

  it("mọi dòng của corpus đọc được: error chung (không id) bị bỏ qua, error và cancelled của câu hỏi kết thúc phiên", async () => {
    const all = lines("corpus/assist-event/current.jsonl");
    const general = all.filter((e) => e.type === "error" && !("id" in e));
    expect(await collect([...general, { id: "x", type: "cancelled" }])).toEqual([{ id: expect.any(String), type: "cancelled" }]);
    expect((await collect(all.filter((e) => e.type === "error" && "id" in e))).map((e) => e.type)).toEqual(["error"]);
  });

  it("corpus-invalid/assist-event: xử lý như hiện nay", async () => {
    const one = (f: string) => lines(`corpus-invalid/assist-event/${f}`);
    // delta không id không thuộc câu hỏi nào: bị bỏ, phiên chạy tiếp tới done
    expect((await collect([...one("delta-without-id.jsonl"), { id: "x", type: "done", usage: { prompt_tokens: 1, completion_tokens: 1, cost_usd: null } }])).map((e) => e.type)).toEqual(["done"]);
    // loại lạ có id: được chuyển tiếp và kết thúc phiên (mọi loại khác `delta` đều là sự kiện cuối)
    expect((await collect([...one("unknown-type.jsonl"), { id: "x", type: "delta", text: "muộn" }])).map((e) => e.type)).toEqual(["partial"]);
    // done thiếu `cost_usd`: được nhận nguyên như vậy
    expect(await collect(one("usage-without-cost.jsonl"))).toEqual([{ id: expect.any(String), type: "done", usage: { prompt_tokens: 1, completion_tokens: 1 } }]);
  });
});
