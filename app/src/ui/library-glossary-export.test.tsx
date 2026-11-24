// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-fs", () => ({ readTextFile: vi.fn(async () => "source,target,tgt_lng\r\nencoder,bộ mã hóa,vi\r\nself-attention,tự chú ý,vi\r\n") }));
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: vi.fn() }));

import { UserGlossaryStore } from "../state/edits";
import { emptyQueue, queueReducer, type QueueAction, type QueueState } from "../state/queue";
import { initialState, StateContext, type AppState } from "../state/store";
import { settle } from "../test/fake-assist";
import type { TranslateResult } from "../translate/client";
import type { UserTerm } from "../translate/sidecar";
import { ExportNotes } from "./NotesTab";
import { GlossaryTab } from "./Sidebar";

afterEach(cleanup);

const withState = (node: ReactNode, state: Partial<AppState>) => <StateContext.Provider value={{ ...initialState, ...state }}>{node}</StateContext.Provider>;
const queueOf = (actions: QueueAction[]): QueueState => actions.reduce(queueReducer, emptyQueue);
const translation = (over: Partial<TranslateResult> = {}) => ({
  mono: "/a/b-vi/b.vi.mono.pdf",
  dual: null,
  date: "t",
  result: { status: "ok" as const, finished_at: "2026-11-24T10:00:00+07:00", run_id: "r1", run_ids: ["r1"], title: null, title_vi: null, input: "/a/b.pdf", out_dir: "/a/b-vi", outputs: [], glossary: "/a/b-vi/b.glossary.csv", ...over },
});

describe("GlossaryTab", () => {
  async function setup(initial: UserTerm[] = [], state: Partial<AppState> = {}) {
    const saved: UserTerm[][] = [];
    const store = new UserGlossaryStore("/a/b-vi", () => undefined, { load: async () => initial, save: async (_d, t) => void saved.push([...t]) });
    await store.load();
    render(withState(<GlossaryTab store={store} />, { translation: translation(), ...state }));
    await act(async () => settle());
    return { store, saved };
  }
  const cell = (source: string) => screen.getByRole("row", { name: new RegExp(source) });

  it("bảng gộp: dòng người dùng sửa đè lên lượt 0, có dấu đã sửa và nút quay về", async () => {
    await setup([{ source: "encoder", target: "khối mã hóa" }, { source: "token", target: "từ tố" }]);
    expect(within(cell("encoder")).getByRole("button", { name: "khối mã hóa" })).toBeTruthy();
    expect(within(cell("encoder")).getByText("đã sửa").getAttribute("title")).toContain("bộ mã hóa");
    expect(within(cell("token")).getByText("đã thêm")).toBeTruthy();
    expect(within(cell("self-attention")).queryByText("đã sửa")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("3 thuật ngữ · 2 đã sửa");
  });

  it("sửa tại chỗ: Enter lưu vào glossary-user.csv; trùng lượt 0 thì bỏ dòng; Esc hủy; ↺ quay về", async () => {
    const { saved, store } = await setup();
    fireEvent.click(within(cell("self-attention")).getByRole("button", { name: "tự chú ý" }));
    const input = screen.getByRole("textbox", { name: "Bản dịch của self-attention" });
    fireEvent.change(input, { target: { value: "cơ chế tự chú ý" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await act(async () => store.flush());
    expect(saved.slice(-1)[0]).toEqual([{ source: "self-attention", target: "cơ chế tự chú ý" }]);
    // Esc không lưu
    fireEvent.click(within(cell("encoder")).getByRole("button", { name: "bộ mã hóa" }));
    const enc = screen.getByRole("textbox", { name: "Bản dịch của encoder" });
    fireEvent.change(enc, { target: { value: "thử" } });
    fireEvent.keyDown(enc, { key: "Escape" });
    await act(async () => store.flush());
    expect(saved).toHaveLength(1);
    // ↺ quay về bản của lượt 0
    fireEvent.click(screen.getByRole("button", { name: "Bỏ chỗ sửa của self-attention" }));
    await act(async () => store.flush());
    expect(saved.slice(-1)[0]).toEqual([]);
    expect(within(cell("self-attention")).getByRole("button", { name: "tự chú ý" })).toBeTruthy();
  });

  it("thêm thuật ngữ mới", async () => {
    const { saved, store } = await setup();
    fireEvent.change(screen.getByRole("textbox", { name: "Thuật ngữ gốc mới" }), { target: { value: "token" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Bản dịch của thuật ngữ mới" }), { target: { value: "từ tố" } });
    fireEvent.click(screen.getByRole("button", { name: "Thêm" }));
    await act(async () => store.flush());
    expect(saved.slice(-1)[0]).toEqual([{ source: "token", target: "từ tố" }]);
  });

  it("đang dựng lại: chỉ xem, không sửa được", async () => {
    const queue = queueOf([{ type: "rebuild", id: "r", pdf: "/a/b.pdf", outDir: "/a/b-vi", options: { model: null, noReview: false, ignoreCache: false } }, { type: "starting", id: "r" }]);
    await setup([], { doc: { path: "/a/b.pdf" }, queue });
    expect((within(cell("encoder")).getByRole("button", { name: "bộ mã hóa" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Thêm" })).toBeNull();
    expect(screen.getByText(/chờ xong rồi sửa thuật ngữ/)).toBeTruthy();
  });
});

describe("Xuất ghi chú", () => {
  it("chọn bên, xuất, hiện số annotation và lý do bỏ qua, mở trong Preview", async () => {
    const onExport = vi.fn(async () => ({ annotations: 3, skipped: [{ id: "h9", reason: "trang 99 ngoài tài liệu" }], out_path: "/x/ra.pdf" }));
    const onOpen = vi.fn(async () => undefined);
    render(withState(<ExportNotes onExport={onExport} onOpenExported={onOpen} />, { translation: translation() }));
    fireEvent.click(screen.getByRole("button", { name: "Xuất ghi chú…" }));
    fireEvent.click(screen.getByRole("radio", { name: "Bản dịch" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Chọn nơi lưu…" })));
    expect(onExport).toHaveBeenCalledWith("dst");
    expect(screen.getByRole("status").textContent).toContain("Đã xuất 3 annotation, bỏ qua 1");
    expect(screen.getByRole("status").textContent).toContain("trang 99 ngoài tài liệu");
    fireEvent.click(screen.getByRole("button", { name: "Mở trong Preview" }));
    expect(onOpen).toHaveBeenCalledWith("/x/ra.pdf");
  });

  it("lỗi hiện rõ; đóng hộp thoại lưu thì không báo gì; không có bản mono thì không chọn được bản dịch", async () => {
    const onExport = vi.fn().mockRejectedValueOnce("Không xuất được ghi chú: lỗi lõi").mockResolvedValueOnce(null);
    render(withState(<ExportNotes onExport={onExport} />, { translation: { ...translation(), mono: null } }));
    fireEvent.click(screen.getByRole("button", { name: "Xuất ghi chú…" }));
    expect(screen.getByRole("radio", { name: "Bản dịch" }).getAttribute("aria-disabled")).toBe("true");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Chọn nơi lưu…" })));
    expect(onExport).toHaveBeenCalledWith("src");
    expect(screen.getByRole("alert").textContent).toContain("lỗi lõi");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Chọn nơi lưu…" })));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
