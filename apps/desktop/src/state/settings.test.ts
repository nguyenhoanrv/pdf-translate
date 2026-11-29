import { describe, expect, it, vi } from "vitest";

// No Tauri in vitest: the store plugin is only called when loading or saving, and the pure functions here never touch it.
vi.mock("@tauri-apps/plugin-store", () => ({ load: vi.fn() }));

import type { EnvCheck } from "../translate/client";
import { shortcutFor } from "../shell/shortcuts";
import { modelArg, modelError, modelSource, sanitizeSettings, settingsNotices, translateBlocker } from "./settings";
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
