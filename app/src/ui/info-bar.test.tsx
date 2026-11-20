import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { initialState, StateContext, type AppState } from "../state/store";
import type { TranslateResult } from "../translate/client";
import { InfoBar } from "./Notices";

const render = (result: TranslateResult) => {
  const state: AppState = { ...initialState, translation: { mono: "/a/b.mono.pdf", dual: null, result, date: "2026-11-20T10:00:00+07:00" } };
  return renderToStaticMarkup(<StateContext.Provider value={state}><InfoBar /></StateContext.Provider>);
};
const base: TranslateResult = { input: "/a/b.pdf", out_dir: "/a/b-vi", outputs: [], model: "m" };

describe("InfoBar cost", () => {
  it("shows the summary and one row per pass", () => {
    const html = render({ ...base, elapsed_s: 60, cost_usd: 0.02, usage: { draft: { prompt_tokens: 10, completion_tokens: 5, calls: 2, cost_usd: 0.02 } } });
    expect(html).toContain("<details");
    expect(html).toContain("≈ 0,020 USD");
    expect(html).toContain("<dt>Nháp</dt>");
  });

  it("shows tokens and an unknown price for an older result", () => {
    const html = render({ ...base, usage: { draft: { prompt_tokens: 10, completion_tokens: 5, calls: 2 } } });
    expect(html).toContain("chưa rõ giá");
  });

  it("keeps the bar unchanged when the result has no usage", () => {
    expect(render(base)).not.toContain("<details");
  });
});
