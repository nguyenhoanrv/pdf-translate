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
import type { RecentView, TranslateResult } from "../translate/client";
import type { UserTerm } from "../translate/sidecar";
import { Library } from "./Library";
import { ExportNotes } from "./NotesTab";
import { GlossaryTab } from "./Sidebar";

afterEach(cleanup);

const withState = (node: ReactNode, state: Partial<AppState>) => <StateContext.Provider value={{ ...initialState, ...state }}>{node}</StateContext.Provider>;
const recent = (pdf: string, opened_at: string, over: Partial<RecentView> = {}): RecentView => ({
  pdf,
  out_dir: pdf.replace(/\.pdf$/, "-vi"),
  date: "2026-11-20T10:00:00+07:00",
  total_pages: 16,
  model: "openai/stub",
  pages: null,
  status: "ok",
  opened_at,
  last_page: null,
  last_read_at: null,
  title: null,
  title_vi: null,
  pdf_exists: true,
  outputs_exist: true,
  ...over,
});
const queueOf = (actions: QueueAction[]): QueueState => actions.reduce(queueReducer, emptyQueue);
const translation = (over: Partial<TranslateResult> = {}) => ({
  mono: "/a/b-vi/b.vi.mono.pdf",
  dual: null,
  date: "t",
  result: { status: "ok" as const, finished_at: "2026-11-24T10:00:00+07:00", run_id: "r1", run_ids: ["r1"], title: null, title_vi: null, input: "/a/b.pdf", out_dir: "/a/b-vi", outputs: [], glossary: "/a/b-vi/b.glossary.csv", ...over },
});

describe("Library", () => {
  const props = () => ({ onPick: vi.fn(), onOpen: vi.fn(), onForget: vi.fn(), onCancelJob: vi.fn(), onRemoveJob: vi.fn() });
  const recents = [
    recent("/a/Bài báo BERT.pdf", "2026-11-20T10:00:00+07:00"),
    recent("/a/Đường đi.pdf", "2026-11-21T10:00:00+07:00", { pages: "1-3" }),
    recent("/a/mat.pdf", "2026-11-19T10:00:00+07:00", { pdf_exists: false, outputs_exist: false }),
  ];

  it("liệt kê tên, ngày dịch, số trang, model, xếp theo lần mở gần nhất; mục mất file mờ và có nút Quên", () => {
    const p = props();
    render(withState(<Library {...p} />, { recents }));
    const items = within(screen.getByRole("region", { name: "Thư viện" })).getAllByRole("listitem");
    expect(items.map((li) => li.querySelector("strong")!.textContent)).toEqual(["Đường đi.pdf", "Bài báo BERT.pdf", "mat.pdf"]);
    expect(items[0].textContent).toContain("3/16 trang đã dịch");
    expect(items[1].textContent).toContain("16 trang · openai/stub");
    expect(items[2].getAttribute("data-missing")).toBe("true");
    expect(items[2].textContent).toContain("Không tìm thấy file gốc");
    expect((within(items[2]).getByRole("button", { name: "Mở để dịch lại" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Quên mat.pdf" }));
    expect(p.onForget).toHaveBeenCalledWith("/a/mat.pdf");
    fireEvent.click(within(items[1]).getByRole("button", { name: "Mở" }));
    expect(p.onOpen).toHaveBeenCalledWith("/a/Bài báo BERT.pdf");
  });

  it("ô tìm lọc ngay khi gõ, không phân biệt dấu và hoa thường", () => {
    render(withState(<Library {...props()} />, { recents }));
    const search = screen.getByRole("searchbox", { name: "Tìm theo tên file" });
    const names = () => within(screen.getByRole("region", { name: "Thư viện" })).queryAllByRole("listitem").map((li) => li.querySelector("strong")!.textContent);
    fireEvent.change(search, { target: { value: "BAI BAO" } });
    expect(names()).toEqual(["Bài báo BERT.pdf"]);
    fireEvent.change(search, { target: { value: "duong" } });
    expect(names()).toEqual(["Đường đi.pdf"]);
    fireEvent.change(search, { target: { value: "không có" } });
    expect(names()).toEqual([]);
    expect(screen.getByText(/Không có tài liệu nào/)).toBeTruthy();
    fireEvent.change(search, { target: { value: "" } });
    expect(names()).toHaveLength(3);
  });

  it("hàng đợi: đang chờ, đang dịch có thanh tiến độ, xong, lỗi; bỏ và hủy đúng job", () => {
    const queue = queueOf([
      { type: "add", id: "done", pdf: "/q/xong.pdf", outDir: "/q/xong-vi", options: { model: null, noReview: false, ignoreCache: false } },
      { type: "starting", id: "done" },
      { type: "started", id: "done" },
      { type: "event", id: "done", event: { type: "done", result: { status: "ok" as const, finished_at: "2026-11-24T10:00:00+07:00", run_id: "r1", run_ids: ["r1"], title: null, title_vi: null, input: "/q/xong.pdf", out_dir: "/q/xong-vi", outputs: [] } } },
      { type: "exit", id: "done", code: 0, cancelled: false },
      { type: "add", id: "err", pdf: "/q/loi.pdf", outDir: "/q/loi-vi", options: { model: null, noReview: false, ignoreCache: false } },
      { type: "starting", id: "err" },
      { type: "start_failed", id: "err", message: "Không tìm thấy lõi" },
      { type: "add", id: "run", pdf: "/q/dang.pdf", outDir: "/q/dang-vi", options: { model: null, noReview: false, ignoreCache: false } },
      { type: "add", id: "wait", pdf: "/q/cho.pdf", outDir: "/q/cho-vi", options: { model: null, noReview: false, ignoreCache: false } },
      { type: "starting", id: "run" },
      { type: "started", id: "run" },
      { type: "event", id: "run", event: { type: "progress", stage: "translate", percent: 42.4, current: null, total: null, message: "", cost_usd: 0 } },
      { type: "rebuild", id: "rb", pdf: "/q/sua.pdf", outDir: "/q/sua-vi", options: { model: null, noReview: false, ignoreCache: false } },
    ]);
    const p = props();
    render(withState(<Library {...p} />, { queue }));
    const items = within(screen.getByRole("region", { name: "Hàng đợi dịch" })).getAllByRole("listitem");
    const text = items.map((li) => li.textContent);
    expect(text[0]).toContain("Đã dịch xong");
    expect(text[1]).toContain("Lỗi: Không tìm thấy lõi");
    expect(text[2]).toContain("Đang dịch: Dịch và dựng lại PDF 42%");
    expect(text[3]).toContain("Đang chờ dựng lại");
    expect(text[3]).toContain("Dựng lại");
    expect(text[4]).toContain("Đang chờ dịch");
    expect(within(items[2]).getByRole("progressbar")).toBeTruthy();
    fireEvent.click(within(items[2]).getByRole("button", { name: "Hủy" }));
    expect(p.onCancelJob).toHaveBeenCalledWith("run");
    fireEvent.click(within(items[4]).getByRole("button", { name: "Bỏ khỏi hàng đợi" }));
    expect(p.onCancelJob).toHaveBeenCalledWith("wait");
    fireEvent.click(within(items[1]).getByRole("button", { name: /Bỏ loi.pdf/ }));
    expect(p.onRemoveJob).toHaveBeenCalledWith("err");
    fireEvent.click(within(items[0]).getByRole("button", { name: "Mở" }));
    expect(p.onOpen).toHaveBeenCalledWith("/q/xong.pdf");
    expect(within(items[2]).queryByRole("button", { name: /Bỏ/ })).toBeNull();
  });

  it("chưa có gì: chỉ nút Mở", () => {
    render(withState(<Library {...props()} />, {}));
    expect(screen.queryByRole("region", { name: "Hàng đợi dịch" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Thư viện" })).toBeNull();
    expect(screen.getByRole("button", { name: "Mở PDF…" })).toBeTruthy();
  });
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
