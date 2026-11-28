import { describe, expect, it } from "vitest";
import { ask, type AskTransport, type AssistEvent, type RawAssistEvent } from "./assist";
import { settle } from "../test/fake-assist";

/** Transport mà `assist_ask` chỉ trả về khi test gọi `release()` (như Rust chờ lõi khởi động). */
function slowTransport() {
  const subs = new Set<(e: RawAssistEvent) => void>();
  const cancels: string[] = [];
  let release = () => {};
  const transport: AskTransport = {
    listen: async (fn) => {
      subs.add(fn);
      return () => void subs.delete(fn);
    },
    ask: () => new Promise<void>((r) => (release = r)),
    cancel: async (id) => {
      cancels.push(id);
      // Như Rust: câu đang chờ khởi động được báo `cancelled` ngay.
      [...subs].forEach((fn) => fn({ id, type: "cancelled" }));
    },
  };
  return { transport, cancels, release: () => release() };
}

describe("ask: dừng trong lúc trợ lý đang khởi động", () => {
  it("gửi lệnh dừng ngay, không chờ assist_ask trả về", async () => {
    const t = slowTransport();
    const handle = ask({ mode: "explain", model: "", outDir: "/x", selection: "a" }, t.transport);
    const seen: AssistEvent[] = [];
    const done = (async () => {
      for await (const e of handle.events) seen.push(e);
    })();
    await settle();
    handle.cancel();
    await settle();
    expect(t.cancels).toEqual([handle.id]);
    await done;
    expect(seen.map((e) => e.type)).toEqual(["cancelled"]);
    // assist_ask trả về sau: không gửi lệnh dừng lần hai vì câu hỏi đã kết thúc.
    t.release();
    await settle();
    expect(t.cancels).toEqual([handle.id]);
  });
});
