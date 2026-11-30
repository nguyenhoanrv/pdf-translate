// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { useReducer } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderInfo } from "@pdf-translate/contracts/model-catalog";
import type { ModelServices } from "../dialogs/use-model-catalog";
import { onboardingNeeded } from "../state/controller";
import { translateBlocker } from "../state/settings";
import { initialState, reducer, type Action, type AppState, type Settings } from "../state/store";
import type { CatalogRequest, ConnectionCheck, CoreInfo, EnvCheck, TranslateResult } from "../translate/client";
import { OnboardingScreen } from "./onboarding-screen";
import type { OnboardingServices } from "./onboarding-services";
import { useOnboarding } from "./use-onboarding";
import { NO_DETECTION } from "../translate/source-lang";

const invoke = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => "/home/u/.config/pdf-translate/.env"));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

afterEach(cleanup);

const envOk: EnvCheck = { status: "ok", message: null, model: "openai/stub", fileModel: "openai/stub", reviewModel: null, glossaryModel: null, customApiBase: false, missing: [], keyVarsPresent: [], unverified: [] };
const envNoKey: EnvCheck = { ...envOk, status: "missing_key", message: "File cấu hình không có OPENAI_API_KEY cho model openai/stub.", missing: [{ model: "openai/stub", keyVar: "OPENAI_API_KEY" }] };
const envNoFile: EnvCheck = { ...envOk, status: "no_file", message: "Chưa chọn file cấu hình." };
const core: CoreInfo = { command: { source: "installed", program: "pdf-translate", prefix: [], cwd: null, display: "pdf-translate" }, version: "0.9.0", skipped: [] };
const connOk: ConnectionCheck = { ok: true, model: "openai/stub", latency_s: 1.4, price_known: true, error: null };

function fakeServices(over: Partial<OnboardingServices> = {}): OnboardingServices {
  return {
    pickFile: vi.fn(async () => "/home/u/.config/pdf-translate/.env"),
    pickPdf: vi.fn(async () => "/docs/paper.pdf"),
    saveFile: vi.fn(async (_title: string, defaultPath: string) => defaultPath),
    homeDir: vi.fn(async () => "/home/u/"),
    copyEnvTemplate: vi.fn(async (dest: string) => dest),
    checkEnv: vi.fn(async () => envOk),
    checkCore: vi.fn(async () => core),
    checkConnection: vi.fn(async () => connOk),
    probe: vi.fn(async () => null),
    countPdf: vi.fn(async () => ({ numPages: 3, chars: [3919, 4000, 4100], detected: NO_DETECTION })),
    ...over,
  };
}

const loaded = (over: Partial<AppState> = {}, settings: Partial<Settings> = {}): AppState => ({
  ...initialState,
  settingsLoaded: true,
  core: { status: "ok", info: core },
  envCheck: envOk,
  ...over,
  settings: { ...initialState.settings, envFile: "/home/u/.config/pdf-translate/.env", ...settings },
});

function setup(state: AppState = loaded(), services = fakeServices()) {
  const spies = { changeSettings: vi.fn(), openPdf: vi.fn(), cancelJob: vi.fn(async () => null), onClose: vi.fn() };
  const app: { state: AppState; dispatch: (a: Action) => void } = { state, dispatch: () => undefined };
  function Harness() {
    const [s, dispatch] = useReducer(reducer, state);
    app.state = s;
    app.dispatch = dispatch;
    const controller = {
      state: s,
      dispatch,
      changeSettings: (patch: Partial<Settings>) => {
        spies.changeSettings(patch);
        dispatch({ type: "settings_changed", settings: patch });
      },
      openPdf: spies.openPdf,
      cancelJob: spies.cancelJob,
    };
    return <OnboardingScreen controller={controller} services={services} onClose={spies.onClose} />;
  }
  render(<Harness />);
  return { ...spies, services, app };
}

const next = (name: string) => screen.getByRole("button", { name });
const row = (title: string) => screen.getByRole("listitem", { name: new RegExp(`^${title}:`) });

describe("Màn chào tự hiện", () => {
  const base: Parameters<typeof onboardingNeeded>[0] = { settingsLoaded: true, envCheck: envOk, core: { status: "ok" } };
  it("hiện khi không có file cấu hình, không có key hay không tìm thấy lõi; đủ cả thì không", () => {
    expect(onboardingNeeded({ ...base, envCheck: envNoFile })).toBe(true);
    expect(onboardingNeeded({ ...base, envCheck: { ...envOk, status: "not_found" } })).toBe(true);
    expect(onboardingNeeded({ ...base, envCheck: envNoKey })).toBe(true);
    expect(onboardingNeeded({ ...base, core: { status: "missing" } })).toBe(true);
    expect(onboardingNeeded(base)).toBe(false);
    // a malformed model is not missing configuration: Settings reports it
    expect(onboardingNeeded({ ...base, envCheck: { ...envOk, status: "invalid_model" } })).toBe(false);
  });

  it("chưa kiểm xong thì chưa quyết định", () => {
    expect(onboardingNeeded({ ...base, settingsLoaded: false })).toBeNull();
    expect(onboardingNeeded({ ...base, core: { status: "checking" } })).toBeNull();
    expect(onboardingNeeded({ ...base, envCheck: null })).toBeNull();
  });

  it("kiểm lại lõi không làm lõi thành thiếu trong lúc chờ", () => {
    const state = reducer(loaded(), { type: "core_checked" });
    expect(state.core.status).toBe("checking");
    expect(reducer(state, { type: "core_checked", error: "không thấy" }).core.status).toBe("missing");
  });

  it("tự hiện một lần lúc khởi động; Bỏ qua thì không hiện lại trong phiên; mở lại được", () => {
    const { result, rerender } = renderHook((s: Parameters<typeof useOnboarding>[0]) => useOnboarding(s), { initialProps: { ...base, settingsLoaded: false } });
    expect(result.current.open).toBe(false);
    rerender({ ...base, envCheck: envNoKey });
    expect(result.current.open).toBe(true);
    act(() => result.current.close());
    rerender({ ...base, envCheck: envNoFile });
    rerender({ ...base, core: { status: "missing" } });
    expect(result.current.open).toBe(false);
    act(() => result.current.show());
    expect(result.current.open).toBe(true);
  });

  it("đủ cấu hình thì không tự hiện, kể cả khi sau đó file đổi", () => {
    const { result, rerender } = renderHook((s: Parameters<typeof useOnboarding>[0]) => useOnboarding(s), { initialProps: base });
    rerender({ ...base, envCheck: envNoKey });
    expect(result.current.open).toBe(false);
  });
});

describe("Màn chào: các bước", () => {
  it("thanh bước có nhãn; Bỏ qua ở mọi bước; Quay lại; nhãn Tiếp tục theo bước", async () => {
    const { onClose } = setup();
    expect(screen.getByRole("progressbar", { name: "1. Chọn file cấu hình" })).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "3. Dịch thử một trang" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Các bước cài đặt" })).getAllByRole("listitem")[0].getAttribute("aria-current")).toBe("step");
    expect(screen.queryByRole("button", { name: "Quay lại" })).toBeNull();
    fireEvent.click(next("Bỏ qua, cấu hình sau"));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(next("Sang bước kiểm tra"));
    await waitFor(() => expect((next("Sang bước dịch thử") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(next("Bỏ qua, cấu hình sau"));
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(next("Sang bước dịch thử"));
    expect(screen.getByRole("heading", { name: "Dịch thử một trang" })).toBeTruthy();
    fireEvent.click(next("Bỏ qua, cấu hình sau"));
    expect(onClose).toHaveBeenCalledTimes(3);
    fireEvent.click(next("Quay lại"));
    expect(screen.getByRole("heading", { name: "Kiểm tra cấu hình và kết nối" })).toBeTruthy();
    fireEvent.click(next("Quay lại"));
    expect(screen.getByRole("heading", { name: "Chọn file cấu hình" })).toBeTruthy();
  });

  it("bước 1: chưa có file thì khóa Tiếp tục; chọn file thì ghi Cài đặt; không nhận .env.example", async () => {
    const services = fakeServices({ pickFile: vi.fn(async () => "/repo/pdf-translate/.env.example") });
    const { changeSettings } = setup(loaded({ envCheck: envNoFile }, { envFile: null }), services);
    expect((next("Sang bước kiểm tra") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(next("Chọn file .env…"));
    expect(await screen.findByText(/file mẫu .env.example nằm trong git/)).toBeTruthy();
    expect(changeSettings).not.toHaveBeenCalled();
    vi.mocked(services.pickFile).mockResolvedValueOnce("/home/u/keys.env");
    fireEvent.click(next("Chọn file .env…"));
    await waitFor(() => expect(changeSettings).toHaveBeenCalledWith({ envFile: "/home/u/keys.env" }));
    expect(screen.getByText("/home/u/keys.env")).toBeTruthy();
    expect((next("Sang bước kiểm tra") as HTMLButtonElement).disabled).toBe(false);
  });

  it("Tạo từ file mẫu: hộp lưu mở ở ~/.config/pdf-translate/.env, chỉ gửi chỗ lưu cho Rust, không đổi file đang chọn", async () => {
    const services = fakeServices();
    const { changeSettings } = setup(loaded({ envCheck: envNoFile }, { envFile: null }), services);
    fireEvent.click(next("Tạo từ file mẫu"));
    expect(await screen.findByText(/Đã tạo \/home\/u\/.config\/pdf-translate\/.env/)).toBeTruthy();
    expect(services.saveFile).toHaveBeenCalledWith(expect.any(String), "/home/u/.config/pdf-translate/.env");
    expect(services.copyEnvTemplate).toHaveBeenCalledWith("/home/u/.config/pdf-translate/.env");
    expect(vi.mocked(services.copyEnvTemplate).mock.calls.flat().some((a) => String(a).includes(".env.example"))).toBe(false);
    expect(changeSettings).not.toHaveBeenCalled();
    // the Tauri command only carries the save location: Rust finds the template file path itself
    const { copyEnvTemplate } = await import("../translate/client");
    await copyEnvTemplate("/home/u/.config/pdf-translate/.env");
    expect(invoke).toHaveBeenCalledWith("copy_env_template", { dest: "/home/u/.config/pdf-translate/.env" });
  });

  it("Tạo từ file mẫu: Rust từ chối thì báo lỗi; đóng hộp lưu thì không tạo gì", async () => {
    const services = fakeServices({ copyEnvTemplate: vi.fn(async () => Promise.reject(new Error("/home/u/.config/pdf-translate/.env đã có."))) });
    setup(loaded({ envCheck: envNoFile }, { envFile: null }), services);
    fireEvent.click(next("Tạo từ file mẫu"));
    expect(await screen.findByText(/đã có\./)).toBeTruthy();
    vi.mocked(services.saveFile).mockResolvedValueOnce(null);
    vi.mocked(services.copyEnvTemplate).mockClear();
    fireEvent.click(next("Tạo từ file mẫu"));
    await waitFor(() => expect(services.saveFile).toHaveBeenCalledTimes(2));
    expect(services.copyEnvTemplate).not.toHaveBeenCalled();
  });

  it("bước 2: bốn dòng đạt thì mở Tiếp tục; kết quả cập nhật trạng thái của app", async () => {
    const services = fakeServices();
    const { app } = setup(loaded({ envCheck: null, core: { status: "checking" } }), services);
    fireEvent.click(next("Sang bước kiểm tra"));
    expect((next("Sang bước dịch thử") as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(row("Model").getAttribute("data-state")).toBe("ok"));
    for (const title of ["File cấu hình", "Key", "Lõi dịch"]) expect(row(title).getAttribute("data-state")).toBe("ok");
    expect(row("Model").textContent).toContain("openai/stub phản hồi sau 1,4 giây");
    expect(services.checkConnection).toHaveBeenCalledWith("/home/u/.config/pdf-translate/.env", null, null);
    expect((next("Sang bước dịch thử") as HTMLButtonElement).disabled).toBe(false);
    expect(app.state.envCheck).toEqual(envOk);
    expect(app.state.core.status).toBe("ok");
  });

  it("bước 2: thiếu key thì dòng Key lỗi kèm cách sửa, không gọi model, Tiếp tục khóa; Kiểm tra lại sau khi sửa thì đạt", async () => {
    const services = fakeServices({ checkEnv: vi.fn(async () => envNoKey) });
    setup(loaded(), services);
    fireEvent.click(next("Sang bước kiểm tra"));
    await waitFor(() => expect(row("Key").getAttribute("data-state")).toBe("error"));
    expect(row("Key").textContent).toContain("Thêm OPENAI_API_KEY vào file");
    expect(row("Model").getAttribute("data-state")).toBe("waiting");
    expect(services.checkConnection).not.toHaveBeenCalled();
    expect((next("Sang bước dịch thử") as HTMLButtonElement).disabled).toBe(true);
    vi.mocked(services.checkEnv).mockResolvedValue(envOk);
    fireEvent.click(next("Kiểm tra lại"));
    await waitFor(() => expect(row("Model").getAttribute("data-state")).toBe("ok"));
    expect((next("Sang bước dịch thử") as HTMLButtonElement).disabled).toBe(false);
  });

  it("bước 2: không có file cấu hình thì dòng File lỗi và Key chờ", async () => {
    setup(loaded({}, { envFile: null }), fakeServices({ checkEnv: vi.fn(async () => envNoFile) }));
    // step 1 locks Continue without a file: reach step 2 by picking a file that then disappears
    fireEvent.click(next("Chọn file .env…"));
    await waitFor(() => expect((next("Sang bước kiểm tra") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(next("Sang bước kiểm tra"));
    await waitFor(() => expect(row("File cấu hình").getAttribute("data-state")).toBe("error"));
    expect(row("File cấu hình").textContent).toContain("Quay lại bước 1");
    expect(row("Key").getAttribute("data-state")).toBe("waiting");
  });

  it("bước 2: thiếu lõi thì có nút chọn đường dẫn lõi; chọn xong thì kiểm lại với lõi mới", async () => {
    const services = fakeServices({ checkCore: vi.fn(async () => Promise.reject("Không tìm thấy lõi.")), pickFile: vi.fn(async () => "/opt/bin/pdf-translate") });
    const { changeSettings, app } = setup(loaded(), services);
    fireEvent.click(next("Sang bước kiểm tra"));
    await waitFor(() => expect(row("Lõi dịch").getAttribute("data-state")).toBe("error"));
    expect(app.state.core.status).toBe("missing");
    expect(row("Lõi dịch").textContent).toContain("uv tool install");
    expect(services.checkConnection).not.toHaveBeenCalled();
    vi.mocked(services.checkCore).mockResolvedValue(core);
    fireEvent.click(within(row("Lõi dịch")).getByRole("button", { name: "Chọn đường dẫn lõi…" }));
    await waitFor(() => expect(changeSettings).toHaveBeenCalledWith({ corePath: "/opt/bin/pdf-translate" }));
    await waitFor(() => expect(row("Model").getAttribute("data-state")).toBe("ok"));
    expect(services.checkCore).toHaveBeenLastCalledWith("/opt/bin/pdf-translate");
  });

  it("bước 2: model không phản hồi thì lỗi (đã che key) và Tiếp tục khóa", async () => {
    const services = fakeServices({ checkConnection: vi.fn(async () => ({ ok: false, model: "openai/stub", latency_s: null, price_known: null, error: "AuthenticationError: key sk-…**** bị từ chối" })) });
    setup(loaded(), services);
    fireEvent.click(next("Sang bước kiểm tra"));
    await waitFor(() => expect(row("Model").getAttribute("data-state")).toBe("error"));
    expect(row("Model").textContent).toContain("bị từ chối");
    expect((next("Sang bước dịch thử") as HTMLButtonElement).disabled).toBe(true);
  });
});

const doneResult: TranslateResult = {
  status: "ok",
  input: "/docs/paper.pdf",
  out_dir: "/docs/paper-vi",
  pages: "1",
  outputs: ["/docs/paper-vi/paper.vi.mono.pdf"],
  finished_at: "2026-11-24T10:00:00Z",
  run_id: "r1",
  run_ids: ["r1"],
  title: null,
  title_vi: null,
};

async function toTrial(services: OnboardingServices, state = loaded()) {
  const s = setup(state, services);
  fireEvent.click(next("Sang bước kiểm tra"));
  await waitFor(() => expect((next("Sang bước dịch thử") as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(next("Sang bước dịch thử"));
  return s;
}

describe("Màn chào: dịch thử", () => {
  it("chọn PDF thì hiện model và ước tính thô của trang 1; chưa bấm Dịch thử thì không xếp gì vào hàng đợi", async () => {
    const services = fakeServices();
    const { app } = await toTrial(services);
    fireEvent.click(next("Chọn PDF…"));
    expect(await screen.findByText("paper.pdf")).toBeTruthy();
    expect(within(await screen.findByLabelText("Ước tính của trang 1")).getByText("openai/stub")).toBeTruthy();
    expect(screen.getByTestId("trial-cost").textContent).toMatch(/USD \(ước tính thô\)$/);
    expect(app.state.queue.jobs).toHaveLength(0);
    expect(services.countPdf).toHaveBeenCalledWith("/docs/paper.pdf");
  });

  it("lõi báo không biết giá model thì ghi rõ", async () => {
    await toTrial(fakeServices({ checkConnection: vi.fn(async () => ({ ...connOk, price_known: false })) }));
    fireEvent.click(next("Chọn PDF…"));
    expect((await screen.findByTestId("trial-cost")).textContent).toBe("không biết giá model này");
  });

  it("Dịch thử xếp trang 1 vào hàng đợi thật kèm ước tính; xong thì mở bài và rời Màn chào", async () => {
    const services = fakeServices();
    const { app, openPdf, onClose } = await toTrial(services);
    fireEvent.click(next("Chọn PDF…"));
    fireEvent.click(await screen.findByRole("button", { name: "Dịch thử" }));
    expect(app.state.queue.jobs).toHaveLength(1);
    const job = app.state.queue.jobs[0];
    expect(job).toMatchObject({ pdf: "/docs/paper.pdf", outDir: "/docs/paper-vi", pages: "1", kind: "translate", phase: "waiting" });
    expect(job.estimate).toMatchObject({ pages: 1, rough: true });
    expect(screen.getByRole("progressbar", { name: "Đang chờ tới lượt trong hàng đợi" })).toBeTruthy();
    expect((next("Vào Thư viện") as HTMLButtonElement).disabled).toBe(true);
    act(() => {
      app.dispatch({ type: "queue", action: { type: "starting", id: job.id } });
      app.dispatch({ type: "queue", action: { type: "started", id: job.id } });
      app.dispatch({ type: "queue", action: { type: "event", id: job.id, event: { type: "done", result: doneResult } } });
      app.dispatch({ type: "queue", action: { type: "exit", id: job.id, code: 0, cancelled: false } });
    });
    await waitFor(() => expect(openPdf).toHaveBeenCalledWith("/docs/paper.pdf"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("lần dịch thử lỗi thì nêu nguyên nhân và cho dịch thử lại; Dừng gửi hủy đúng job", async () => {
    const { app, cancelJob } = await toTrial(fakeServices());
    fireEvent.click(next("Chọn PDF…"));
    fireEvent.click(await screen.findByRole("button", { name: "Dịch thử" }));
    const id = app.state.queue.jobs[0].id;
    fireEvent.click(next("Dừng"));
    expect(cancelJob).toHaveBeenCalledWith(id);
    act(() => {
      app.dispatch({ type: "queue", action: { type: "starting", id } });
      app.dispatch({ type: "queue", action: { type: "start_failed", id, message: "RateLimitError: 429 Too Many Requests" } });
    });
    expect(await screen.findByText("Nhà cung cấp đang giới hạn số lần gọi")).toBeTruthy();
    expect((next("Vào Thư viện") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(next("Dịch thử lại"));
    expect(app.state.queue.jobs.filter((j) => j.phase === "waiting")).toHaveLength(1);
  });

  it("PDF đã có bản dịch thì không dịch thử, chỉ mở bài", async () => {
    const services = fakeServices({ probe: vi.fn(async () => ({ result: doneResult, out_dir: "/docs/paper-vi", mono: null, dual: null })) });
    const { app, openPdf, onClose } = await toTrial(services);
    fireEvent.click(next("Chọn PDF…"));
    fireEvent.click(await screen.findByRole("button", { name: "Mở bài" }));
    expect(screen.queryByRole("button", { name: "Dịch thử" })).toBeNull();
    expect(services.countPdf).not.toHaveBeenCalled();
    expect(app.state.queue.jobs).toHaveLength(0);
    expect(openPdf).toHaveBeenCalledWith("/docs/paper.pdf");
    expect(onClose).toHaveBeenCalled();
  });

  it("Vào Thư viện rời Màn chào mà không dịch gì", async () => {
    const { app, onClose } = await toTrial(fakeServices());
    fireEvent.click(next("Vào Thư viện"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(app.state.queue.jobs).toHaveLength(0);
  });
});

describe("Màn chào: cấu hình model trong ứng dụng", () => {
  const MANAGED = "/home/u/.config/vn.pdf-translate/secrets/model.env";
  const anthropic: ProviderInfo = {
    id: "anthropic",
    label: "Anthropic",
    prefix: "anthropic",
    key_var: "ANTHROPIC_API_KEY",
    requires_key: true,
    needs_base_url: false,
    default_model: "anthropic/claude-haiku-4-5",
    models_base: null,
    live_only: false,
  };
  const envSaved: EnvCheck = { ...envOk, model: "anthropic/claude-haiku-4-5", keyVarsPresent: ["ANTHROPIC_API_KEY"] };
  const catalog = async (req: CatalogRequest) => ({ providers: [anthropic], provider: req.provider ?? null, models: req.provider ? [] : null, source: req.provider ? ("registry" as const) : null });

  function fakeModelServices(over: Partial<ModelServices> = {}): ModelServices {
    return {
      fetchCatalog: vi.fn(catalog),
      save: vi.fn(async () => ({ path: MANAGED })),
      clearKey: vi.fn(async () => ({ path: MANAGED })),
      checkEnv: vi.fn(async (file: string | null) => (file === MANAGED ? envSaved : envNoFile)),
      checkConnection: vi.fn(async () => connOk),
      ...over,
    };
  }

  /** A new user: no settings yet, Rust knows where the managed file goes. */
  const newUser = (over: Partial<AppState> = {}) => loaded({ envCheck: envNoFile, modelConfig: { path: MANAGED, exists: false }, ...over }, { envFile: null });

  function setupApp(state: AppState, modelServices: ModelServices, services = fakeServices(), catalogTimeoutMs?: number) {
    const spies = { changeSettings: vi.fn(), onClose: vi.fn() };
    const app: { state: AppState } = { state };
    function Harness() {
      const [s, dispatch] = useReducer(reducer, state);
      app.state = s;
      const controller = {
        state: s,
        dispatch,
        changeSettings: (patch: Partial<Settings>) => {
          spies.changeSettings(patch);
          dispatch({ type: "settings_changed", settings: patch });
        },
        openPdf: vi.fn(),
        cancelJob: vi.fn(async () => null),
      };
      return <OnboardingScreen controller={controller} services={services} modelServices={modelServices} catalogTimeoutMs={catalogTimeoutMs} onClose={spies.onClose} />;
    }
    render(<Harness />);
    return { ...spies, app, services, modelServices };
  }

  async function chooseAnthropic() {
    fireEvent.click(await screen.findByRole("combobox", { name: "Nhà cung cấp" }));
    const option = await screen.findByRole("option", { name: "Anthropic" });
    fireEvent.pointerDown(option, { pointerType: "mouse" });
    fireEvent.pointerUp(option, { pointerType: "mouse" });
    fireEvent.click(option);
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  }

  it("người mới đi hết bước ở chế độ ứng dụng: lưu cấu hình, kiểm kết nối bằng file được quản lý", async () => {
    const { app, services, modelServices, changeSettings } = setupApp(newUser(), fakeModelServices());
    expect(screen.getByRole("progressbar", { name: "1. Cấu hình model" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Cấu hình model" })).toBeTruthy();
    expect((next("Sang bước kiểm tra") as HTMLButtonElement).disabled).toBe(true);
    await chooseAnthropic();
    fireEvent.change(screen.getByLabelText("Key"), { target: { value: "sk-ant-0123456789" } });
    fireEvent.click(next("Lưu và kiểm tra"));
    await waitFor(() => expect((next("Sang bước kiểm tra") as HTMLButtonElement).disabled).toBe(false));
    expect(modelServices.save).toHaveBeenCalledWith({ keyVar: "ANTHROPIC_API_KEY", key: "sk-ant-0123456789" });
    expect(changeSettings).toHaveBeenCalledWith({ envFile: MANAGED, provider: "anthropic", model: "anthropic/claude-haiku-4-5", apiBase: null });
    expect(app.state.modelConfig).toEqual({ path: MANAGED, exists: true });
    expect(app.state.envCheck).toEqual(envSaved);
    expect(JSON.stringify(app.state)).not.toContain("sk-ant-0123456789");
    fireEvent.click(next("Sang bước kiểm tra"));
    await waitFor(() => expect(row("Model").getAttribute("data-state")).toBe("ok"));
    expect(services.checkConnection).toHaveBeenCalledWith(MANAGED, "anthropic/claude-haiku-4-5", null);
    expect(services.checkEnv).toHaveBeenCalledWith(MANAGED, "anthropic/claude-haiku-4-5");
  });

  it("bước 2 ở chế độ ứng dụng: thiếu key thì chỉ cách sửa ở bước 1, không bảo sửa file", async () => {
    const services = fakeServices({ checkEnv: vi.fn(async () => ({ ...envNoKey, model: "anthropic/x", missing: [{ model: "anthropic/x", keyVar: "ANTHROPIC_API_KEY" }] })) });
    const state = loaded({ envCheck: envSaved, modelConfig: { path: MANAGED, exists: true } }, { envFile: MANAGED, provider: "anthropic", model: "anthropic/x" });
    setupApp(state, fakeModelServices(), services);
    await waitFor(() => expect((next("Sang bước kiểm tra") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(next("Sang bước kiểm tra"));
    await waitFor(() => expect(row("Key").getAttribute("data-state")).toBe("error"));
    expect(row("Key").textContent).toContain("Quay lại bước 1, nhập key");
    expect(row("Key").textContent).not.toContain("vào file");
  });

  it("lõi thiếu: lỗi của lõi (cùng chữ bước kiểm lõi), Tiếp tục khóa; Thử lại hoạt động", async () => {
    const modelServices = fakeModelServices({ fetchCatalog: vi.fn(async () => Promise.reject("không có trên PATH")) });
    setupApp(newUser({ core: { status: "missing", error: "không có trên PATH" } }), modelServices);
    expect(await screen.findByText("Không tìm thấy lõi dịch pdf-translate. không có trên PATH")).toBeTruthy();
    expect(screen.getByText(/uv tool install/)).toBeTruthy();
    expect((next("Sang bước kiểm tra") as HTMLButtonElement).disabled).toBe(true);
    vi.mocked(modelServices.fetchCatalog).mockImplementation(catalog);
    fireEvent.click(next("Thử lại"));
    expect(await screen.findByRole("combobox", { name: "Nhà cung cấp" })).toBeTruthy();
    expect((next("Sang bước kiểm tra") as HTMLButtonElement).disabled).toBe(true);
  });

  it("catalog quá thời gian: báo lỗi, Tiếp tục khóa, Thử lại hoạt động; dùng đường lõi đã chọn", async () => {
    const modelServices = fakeModelServices({ fetchCatalog: vi.fn(() => new Promise<never>(() => undefined)) });
    setupApp(loaded({ envCheck: envNoFile, modelConfig: { path: MANAGED, exists: false } }, { envFile: null, corePath: "/opt/pdf-translate" }), modelServices, fakeServices(), 30);
    expect(await screen.findByText(/sau thời gian chờ/)).toBeTruthy();
    expect(modelServices.fetchCatalog).toHaveBeenCalledWith({ corePath: "/opt/pdf-translate" });
    expect((next("Sang bước kiểm tra") as HTMLButtonElement).disabled).toBe(true);
    vi.mocked(modelServices.fetchCatalog).mockImplementation(catalog);
    fireEvent.click(next("Thử lại"));
    expect(await screen.findByRole("combobox", { name: "Nhà cung cấp" })).toBeTruthy();
  });

  it("người mới chọn Dùng file .env: giao diện chọn file như cũ, chọn xong thì đi tiếp được", async () => {
    const { changeSettings, modelServices } = setupApp(newUser(), fakeModelServices(), fakeServices({ pickFile: vi.fn(async () => "/home/u/keys.env") }));
    fireEvent.pointerDown(screen.getByRole("radio", { name: "Dùng file .env" }), { pointerType: "mouse" });
    fireEvent.click(screen.getByRole("radio", { name: "Dùng file .env" }));
    expect(await screen.findByRole("heading", { name: "Chọn file cấu hình" })).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "1. Chọn file cấu hình" })).toBeTruthy();
    expect((next("Sang bước kiểm tra") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(next("Chọn file .env…"));
    await waitFor(() => expect(changeSettings).toHaveBeenCalledWith({ envFile: "/home/u/keys.env" }));
    expect((next("Sang bước kiểm tra") as HTMLButtonElement).disabled).toBe(false);
    expect(modelServices.save).not.toHaveBeenCalled();
  });

  it("người dùng có file .env cũ: ở chế độ file, không tự hiện Màn chào, không đọc hay chuyển key; translateBlocker như trước", async () => {
    const state = loaded({ modelConfig: { path: MANAGED, exists: false } });
    const modelServices = fakeModelServices();
    setupApp(state, modelServices);
    expect(screen.getByRole("heading", { name: "Chọn file cấu hình" })).toBeTruthy();
    expect(screen.getByText("/home/u/.config/pdf-translate/.env")).toBeTruthy();
    expect((next("Sang bước kiểm tra") as HTMLButtonElement).disabled).toBe(false);
    expect(onboardingNeeded(state)).toBe(false);
    for (const check of [envOk, envNoKey, envNoFile, null]) {
      expect(translateBlocker(state.settings, check, { managedPath: MANAGED })).toBe(translateBlocker(state.settings, check));
    }
    await act(async () => undefined);
    expect(modelServices.fetchCatalog).not.toHaveBeenCalled();
    expect(modelServices.checkEnv).not.toHaveBeenCalled();
    expect(modelServices.save).not.toHaveBeenCalled();
  });
});
