// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { INSTALL_COMMAND } from "../shell/use-notice-toasts";
import type { AppState, Settings } from "../state/store";
import type { CoreInfo, EnvCheck } from "../translate/client";
import { SettingsDialog, type SettingsServices } from "./settings-dialog";

afterEach(cleanup);

const settings: Settings = { envFile: "/x/main.env", model: "", corePath: null, pages: "", noReview: false, ignoreCache: false, theme: "system", provider: null, apiBase: null };
const ok: EnvCheck = { status: "ok", message: null, model: "openai/stub", fileModel: "openai/stub", reviewModel: null, glossaryModel: null, customApiBase: false, missing: [], keyVarsPresent: [], unverified: [] };
const info: CoreInfo = { command: { source: "installed", program: "pdf-translate", prefix: [], cwd: null, display: "pdf-translate" }, version: "0.9.0", skipped: [] };

function fakeServices(over: Partial<SettingsServices> = {}): SettingsServices {
  return {
    pickFile: vi.fn(async () => null),
    checkEnv: vi.fn(async () => ok),
    checkCore: vi.fn(async () => info),
    copyText: vi.fn(async () => undefined),
    ...over,
  };
}

function setup(over: { settings?: Partial<Settings>; envCheck?: EnvCheck | null; core?: AppState["core"]; services?: SettingsServices; onboarding?: boolean } = {}) {
  const props = { onSave: vi.fn(), onPreviewTheme: vi.fn(), onClose: vi.fn(), onOnboarding: over.onboarding ? vi.fn() : undefined };
  const services = over.services ?? fakeServices();
  const all = { ...settings, ...over.settings };
  const utils = render(
    <SettingsDialog open settings={all} envCheck={over.envCheck === undefined ? ok : over.envCheck} core={over.core ?? { status: "ok", info }} services={services} {...props} />,
  );
  return { ...props, services, ...utils };
}

const save = () => screen.getByRole("button", { name: "Lưu cài đặt" }) as HTMLButtonElement;
const model = () => screen.getByLabelText("Model dịch") as HTMLInputElement;

describe("Cài đặt", () => {
  it("là hộp thoại mang pt-ui; nhóm Kết nối, Model, Giao diện; file cấu hình có key", async () => {
    const { services } = setup();
    const dialog = await screen.findByRole("dialog", { name: "Cài đặt" });
    expect(dialog.classList.contains("pt-ui")).toBe(true);
    for (const name of ["Kết nối", "Model", "Giao diện"]) expect(screen.getByRole("region", { name })).toBeTruthy();
    expect(screen.getByText("/x/main.env")).toBeTruthy();
    expect(screen.getByText("Đã có key")).toBeTruthy();
    expect(screen.getByText("Sẵn sàng")).toBeTruthy();
    expect(screen.getByText(/bản cài trên máy · 0\.9\.0/)).toBeTruthy();
    // re-check the file on open (the user may have just edited the file outside the app)
    await waitFor(() => expect(services.checkEnv).toHaveBeenCalledWith("/x/main.env", null));
  });

  it("chỉ áp khi bấm Lưu cài đặt: đổi model, lượt soát và chủ đề rồi Lưu", () => {
    const { onSave, onClose, onPreviewTheme } = setup();
    fireEvent.change(model(), { target: { value: "anthropic/claude-sonnet-4-5" } });
    fireEvent.click(screen.getByRole("switch", { name: "Soát lại bản dịch" }));
    fireEvent.click(screen.getByRole("button", { name: "Tối" }));
    expect(onPreviewTheme).toHaveBeenLastCalledWith("dark");
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(save());
    expect(onSave).toHaveBeenCalledWith({ envFile: "/x/main.env", model: "anthropic/claude-sonnet-4-5", corePath: null, noReview: true, theme: "dark" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onPreviewTheme).toHaveBeenCalledTimes(1);
  });

  it("đóng mà không Lưu thì không đổi gì, chủ đề xem trước quay lại như cũ", async () => {
    const { onSave, onClose, onPreviewTheme } = setup({ settings: { theme: "light" } });
    fireEvent.change(model(), { target: { value: "openai/gpt-4o" } });
    fireEvent.click(screen.getByRole("button", { name: "Tối" }));
    expect(onPreviewTheme).toHaveBeenLastCalledWith("dark");
    fireEvent.keyDown(await screen.findByRole("dialog", { name: "Cài đặt" }), { key: "Escape" });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onPreviewTheme).toHaveBeenLastCalledWith("light");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("mở lại sau khi đóng không Lưu: bản nháp lấy lại từ Cài đặt", () => {
    const props = { onSave: vi.fn(), onPreviewTheme: vi.fn(), onClose: vi.fn() };
    const services = fakeServices();
    const { rerender } = render(<SettingsDialog open settings={settings} envCheck={ok} core={{ status: "ok", info }} services={services} {...props} />);
    fireEvent.change(model(), { target: { value: "openai/gpt-4o" } });
    rerender(<SettingsDialog open={false} settings={settings} envCheck={ok} core={{ status: "ok", info }} services={services} {...props} />);
    rerender(<SettingsDialog open settings={settings} envCheck={ok} core={{ status: "ok", info }} services={services} {...props} />);
    expect(model().value).toBe("");
  });

  it("chọn file cấu hình khác: kiểm file mới, thiếu key thì báo lỗi hiện có; Lưu ghi đường dẫn mới", async () => {
    const missing: EnvCheck = { ...ok, status: "missing_key", message: "File cấu hình chưa có OPENROUTER_API_KEY cho model openai/stub.", missing: [{ model: "openai/stub", keyVar: "OPENROUTER_API_KEY" }] };
    const services = fakeServices({ pickFile: vi.fn(async () => "/y/other.env"), checkEnv: vi.fn(async (file: string | null) => (file === "/y/other.env" ? missing : ok)) });
    const { onSave } = setup({ services });
    fireEvent.click(screen.getAllByRole("button", { name: "Chọn…" })[0]);
    expect(await screen.findByText("/y/other.env")).toBeTruthy();
    expect(await screen.findByText("Thiếu key")).toBeTruthy();
    expect(screen.getByText(/chưa có OPENROUTER_API_KEY/)).toBeTruthy();
    fireEvent.click(save());
    expect(onSave.mock.calls[0][0]).toMatchObject({ envFile: "/y/other.env" });
  });

  it("giá trị đặt sẵn trong file cấu hình hiện chỉ đọc", async () => {
    const withFile: EnvCheck = { ...ok, reviewModel: "openai/gpt-4o-mini", customApiBase: true };
    setup({ envCheck: withFile, services: fakeServices({ checkEnv: vi.fn(async () => withFile) }) });
    expect(await screen.findByText(/PDF_TRANSLATE_REVIEW_MODEL = openai\/gpt-4o-mini/)).toBeTruthy();
    expect(screen.getByText(/PDF_TRANSLATE_API_BASE đã đặt/)).toBeTruthy();
  });

  it("model sai cú pháp LiteLLM: báo lỗi và khóa Lưu", () => {
    setup();
    fireEvent.change(model(), { target: { value: "-bad model" } });
    expect(screen.getByText(/không hợp lệ\. Viết theo cú pháp LiteLLM/)).toBeTruthy();
    expect(save().disabled).toBe(true);
  });

  it("thiếu lõi: lệnh cài kèm Sao chép lệnh; Kiểm tra lại tìm thấy lõi; Chọn… và Về tự tìm đổi đường dẫn khi Lưu", async () => {
    const services = fakeServices({ pickFile: vi.fn(async () => "/opt/pdf-translate") });
    const { onSave } = setup({ core: { status: "missing", error: "không có trên PATH" }, services });
    expect(screen.getByText("Chưa tìm thấy")).toBeTruthy();
    expect(screen.getByText(INSTALL_COMMAND)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sao chép lệnh" }));
    expect(services.copyText).toHaveBeenCalledWith(INSTALL_COMMAND);
    expect(await screen.findByText("Đã sao chép.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Kiểm tra lại" }));
    expect(await screen.findByText("Sẵn sàng")).toBeTruthy();
    expect(services.checkCore).toHaveBeenLastCalledWith(null);
    fireEvent.click(screen.getAllByRole("button", { name: "Chọn…" })[1]);
    await waitFor(() => expect(services.checkCore).toHaveBeenLastCalledWith("/opt/pdf-translate"));
    fireEvent.click(screen.getByRole("button", { name: "Về tự tìm" }));
    expect(services.checkCore).toHaveBeenLastCalledWith(null);
    fireEvent.click(save());
    expect(onSave.mock.calls[0][0]).toMatchObject({ corePath: null });
  });

  it("chân hộp: Phím tắt mở bảng phím tắt; Hướng dẫn cài đặt mở Màn chào; thân cuộn, chân cố định", async () => {
    const { onOnboarding, onClose } = setup({ onboarding: true });
    expect(screen.getByTestId("settings-body").className).toContain("overflow-y-auto");
    expect(screen.getByTestId("settings-body").contains(save())).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Phím tắt" }));
    expect(await screen.findByRole("dialog", { name: "Phím tắt" })).toBeTruthy();
    cleanup();
    const second = setup({ onboarding: true });
    fireEvent.click(screen.getByRole("button", { name: "Hướng dẫn cài đặt" }));
    expect(second.onClose).toHaveBeenCalled();
    expect(second.onOnboarding).toHaveBeenCalledTimes(1);
    expect(onOnboarding).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
