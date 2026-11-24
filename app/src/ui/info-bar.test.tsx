// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { initialState, StateContext, type AppState } from "../state/store";
import type { TranslateResult } from "../translate/client";
import { InfoBar } from "./Notices";

afterEach(cleanup);

const show = (result: TranslateResult) => {
  const state: AppState = { ...initialState, translation: { mono: "/a/b.mono.pdf", dual: null, result, date: "2026-11-20T10:00:00+07:00" } };
  render(
    <StateContext.Provider value={state}>
      <InfoBar />
    </StateContext.Provider>,
  );
};
const base: TranslateResult = { status: "ok", finished_at: "2026-11-24T10:00:00+07:00", run_id: "r1", run_ids: ["r1"], title: null, title_vi: null, input: "/a/b.pdf", out_dir: "/a/b-vi", outputs: [], model: "m" };

describe("InfoBar cost", () => {
  it("shows the summary and one row per pass", async () => {
    show({ ...base, elapsed_s: 60, cost_usd: 0.02, usage: { draft: { prompt_tokens: 10, completion_tokens: 5, calls: 2, cost_usd: 0.02 } } });
    const toggle = screen.getByRole("button", { name: /≈ 0,020 USD/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(await screen.findByText("Nháp")).toBeTruthy();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  it("shows tokens and an unknown price when the provider gives no price", () => {
    show({ ...base, cost_usd: null, usage: { draft: { prompt_tokens: 10, completion_tokens: 5, calls: 2, cost_usd: null } } });
    expect(screen.getByRole("button", { name: /chưa rõ giá/ })).toBeTruthy();
  });

  it("keeps the bar unchanged when the result has no usage", () => {
    show(base);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Đã dịch");
  });
});
