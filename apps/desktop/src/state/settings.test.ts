import { describe, expect, it, vi } from "vitest";

// No Tauri in vitest: the store plugin is only called when loading or saving, and the pure functions here never touch it.
vi.mock("@tauri-apps/plugin-store", () => ({ load: vi.fn() }));

import type { EnvCheck } from "../translate/client";
import { shortcutFor } from "../shell/shortcuts";
import type { ProviderInfo } from "@pdf-translate/contracts/model-catalog";
import { isAppMode, modelArg, modelError, modelSource, normalizePath, sanitizeSettings, settingsNotices, translateBlocker } from "./settings";
import { initialState, reducer } from "./store";

const okCheck: EnvCheck = {
  status: "ok",
  message: null,
  model: "openrouter/deepseek/deepseek-chat",
  fileModel: null,
  reviewModel: null,
  glossaryModel: null,
  customApiBase: false,
  missing: [],
  keyVarsPresent: [],
  unverified: [],
};
const withFile = { envFile: "/Users/a/khóa.settings", model: "" };

describe("model", () => {
  it("is null when empty so the core falls back to the env file", () => {
    expect(modelArg("")).toBeNull();
    expect(modelArg("   ")).toBeNull();
    expect(modelArg("  anthropic/claude-sonnet-4-5 ")).toBe("anthropic/claude-sonnet-4-5");
  });

  it("accepts LiteLLM names and rejects spaces, flags and overlong text", () => {
    for (const m of ["", "openrouter/deepseek/deepseek-chat", "openai/gpt-4o", "ollama/llama3:8b", "bedrock/anthropic.claude-v2"]) expect(modelError(m)).toBeNull();
    for (const m of ["open router/x", "--api-base", "-x", "a;b", "a".repeat(201)]) expect(modelError(m)).toContain("không hợp lệ");
  });

  it("explains where the model comes from", () => {
    expect(modelSource({ model: "openai/x" }, okCheck)).toContain("đè PDF_TRANSLATE_MODEL");
    expect(modelSource({ model: "" }, { ...okCheck, fileModel: "gemini/gemini-2.5-pro" })).toContain("gemini/gemini-2.5-pro");
    expect(modelSource({ model: "" }, okCheck)).toContain("mặc định");
    expect(modelSource({ model: "" }, null)).toContain("mặc định");
  });
});

describe("settings notices", () => {
  it("blocks translating when no env file is chosen, even before the check arrives", () => {
    expect(settingsNotices({ envFile: null, model: "" }, null)).toEqual([{ level: "error", text: expect.stringContaining("Chưa chọn file") }]);
    expect(translateBlocker({ envFile: null, model: "" }, null)).toContain("Cmd+,");
  });

  it("reports a missing key from the Rust check", () => {
    const check: EnvCheck = { ...okCheck, status: "missing_key", message: "File cấu hình thiếu key: ANTHROPIC_API_KEY cho model anthropic/x.", missing: [{ model: "anthropic/x", keyVar: "ANTHROPIC_API_KEY" }] };
    expect(translateBlocker(withFile, check)).toContain("ANTHROPIC_API_KEY");
  });

  it("reports a file that disappeared", () => {
    expect(translateBlocker(withFile, { ...okCheck, status: "not_found", message: "File cấu hình /x không còn tồn tại." })).toContain("không còn tồn tại");
  });

  it("lets an ok file through and only warns about an unknown provider", () => {
    expect(settingsNotices(withFile, okCheck)).toEqual([]);
    expect(translateBlocker(withFile, okCheck)).toBeNull();
    const unknown = { ...okCheck, unverified: ["bedrock/x"] };
    expect(settingsNotices(withFile, unknown)).toEqual([{ level: "warning", text: expect.stringContaining("bedrock/x") }]);
    expect(translateBlocker(withFile, unknown)).toBeNull();
  });

  it("puts a model syntax error first", () => {
    expect(translateBlocker({ envFile: "/a", model: "a b" }, okCheck)).toContain("không hợp lệ");
  });

  it("waits for the check when a file is chosen", () => {
    expect(translateBlocker(withFile, null)).toBeNull();
  });
});

describe("saved settings", () => {
  it("keeps known keys of the right type and drops the rest", () => {
    expect(sanitizeSettings({ envFile: "/e", model: "openai/x", noReview: true, pages: "1-2", corePath: null, ignoreCache: "yes", other: 1 })).toEqual({ envFile: "/e", model: "openai/x", noReview: true, pages: "1-2" });
    expect(sanitizeSettings({ model: 42, envFile: false })).toEqual({});
  });

  it("keeps a valid theme and falls back to system for anything else", () => {
    for (const theme of ["system", "light", "dark"] as const) expect(sanitizeSettings({ theme })).toEqual({ theme });
    expect(initialState.settings.theme).toBe("system");
    for (const theme of ["blue", "Dark", 1, true, ""]) {
      expect(sanitizeSettings({ theme })).toEqual({});
      expect(reducer(initialState, { type: "settings_loaded", settings: sanitizeSettings({ theme }) }).settings.theme).toBe("system");
    }
  });

  it("defaults the model to empty and stores env checks", () => {
    expect(initialState.settings.model).toBe("");
    expect(initialState.envCheck).toBeNull();
    const s = reducer(initialState, { type: "settings_loaded", settings: { model: "openai/x" } });
    expect(s.settings).toMatchObject({ model: "openai/x", envFile: null, noReview: false });
    expect(reducer(s, { type: "env_checked", check: okCheck }).envCheck).toBe(okCheck);
  });
});

describe("shortcut", () => {
  it("opens Settings with Cmd+,", () => {
    expect(shortcutFor({ key: ",", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false })).toBe("settings");
    expect(shortcutFor({ key: ",", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false })).toBeNull();
    expect(shortcutFor({ key: ",", metaKey: true, ctrlKey: false, shiftKey: false, altKey: true })).toBeNull();
  });
});

describe("the app's own model configuration", () => {
  const managedPath = "/Users/a/Library/Application Support/vn.pdf-translate/secrets/model.env";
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
  const other: ProviderInfo = { ...anthropic, id: "other", label: "Khác", prefix: "openai", key_var: "PDF_TRANSLATE_CUSTOM_API_KEY", requires_key: false, needs_base_url: true, default_model: null };
  const context = { managedPath, providers: [anthropic, other] };
  const app = { envFile: managedPath, model: "anthropic/claude-haiku-4-5", provider: "anthropic", apiBase: null };
  const withKey: EnvCheck = { ...okCheck, keyVarsPresent: ["ANTHROPIC_API_KEY"] };

  it("is the mode when the env file is the managed file, compared as paths", () => {
    expect(isAppMode(managedPath, managedPath)).toBe(true);
    expect(isAppMode(`${managedPath}/`, managedPath.replace("/secrets/", "//secrets/"))).toBe(true);
    expect(isAppMode("C:\\Users\\A\\AppData\\secrets\\model.env", "c:/users/a/appdata/secrets/model.env")).toBe(true);
    expect(isAppMode("/Users/a/keys.env", managedPath)).toBe(false);
    expect(isAppMode(null, managedPath)).toBe(false);
    expect(isAppMode(managedPath, null)).toBe(false);
    expect(normalizePath("/")).toBe("/");
  });

  it("asks for a provider, then a model", () => {
    expect(translateBlocker({ ...app, provider: null }, withKey, context)).toContain("Chưa chọn nhà cung cấp");
    expect(translateBlocker({ ...app, model: "  " }, withKey, context)).toContain("Chưa chọn model dịch");
    expect(translateBlocker({ ...app, model: "a b" }, withKey, context)).toContain("không hợp lệ");
  });

  it("reports a missing key by the provider's key variable from the catalog", () => {
    expect(settingsNotices(app, okCheck, context)).toEqual([{ level: "error", text: "Chưa lưu key ANTHROPIC_API_KEY cho Anthropic." }]);
    expect(settingsNotices(app, withKey, context)).toEqual([]);
    expect(translateBlocker(app, withKey, context)).toBeNull();
  });

  it("falls back to Rust's key check when the catalog is not loaded", () => {
    const missing: EnvCheck = { ...okCheck, status: "missing_key", message: "File cấu hình thiếu key (DIEN-KEY)", missing: [{ model: app.model, keyVar: "ANTHROPIC_API_KEY" }] };
    expect(translateBlocker(app, missing, { managedPath })).toContain("Chưa lưu key ANTHROPIC_API_KEY cho model anthropic/claude-haiku-4-5");
    expect(translateBlocker(app, withKey, { managedPath })).toBeNull();
  });

  it("needs a base URL for a self-chosen endpoint, but no key", () => {
    const custom = { ...app, provider: "other", model: "openai/llama3.2", apiBase: null };
    expect(translateBlocker(custom, okCheck, context)).toContain("Chưa nhập base URL cho Khác");
    expect(translateBlocker({ ...custom, apiBase: "http://localhost:11434/v1" }, okCheck, context)).toBeNull();
  });

  it("says the managed file is missing in its own words, not the env file's", () => {
    const gone: EnvCheck = { ...okCheck, status: "not_found", message: `File cấu hình ${managedPath} không còn tồn tại. Hãy chọn lại.` };
    const text = translateBlocker(app, gone, context) ?? "";
    expect(text).toContain("chưa được lưu");
    expect(text).not.toContain("Hãy chọn lại");
  });

  it("leaves the env file mode exactly as before, even with a context", () => {
    const user = { envFile: "/Users/a/khóa.settings", model: "" };
    for (const check of [okCheck, { ...okCheck, status: "not_found" as const, message: "File cấu hình /x không còn tồn tại." }, null]) {
      expect(settingsNotices(user, check, context)).toEqual(settingsNotices(user, check));
    }
    expect(settingsNotices({ envFile: null, model: "" }, null, context)).toEqual(settingsNotices({ envFile: null, model: "" }, null));
  });

  it("keeps provider and base URL in settings.json, never anything else", () => {
    expect(sanitizeSettings({ provider: "other", apiBase: "http://localhost:11434/v1", key: "sk-secret-value" })).toEqual({ provider: "other", apiBase: "http://localhost:11434/v1" });
    expect(sanitizeSettings({ provider: 3, apiBase: true })).toEqual({});
    expect(initialState.settings).toMatchObject({ provider: null, apiBase: null });
    expect(initialState.modelConfig).toBeNull();
    expect(reducer(initialState, { type: "model_config_loaded", config: { path: managedPath, exists: true } }).modelConfig).toEqual({ path: managedPath, exists: true });
  });
});
