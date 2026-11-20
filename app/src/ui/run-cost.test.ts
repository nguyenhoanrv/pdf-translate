import { describe, expect, it } from "vitest";
import type { TranslateResult } from "../translate/client";
import { costRows, formatDuration, formatUsd, summarizeCost } from "./run-cost";

const base: TranslateResult = { input: "/a/b.pdf", out_dir: "/a/b-vi", outputs: [] };
const full: TranslateResult = {
  ...base,
  elapsed_s: 372,
  cost_usd: 0.042,
  timing: { glossary_s: 40, translate_s: 330 },
  usage: {
    glossary: { prompt_tokens: 30000, completion_tokens: 2000, calls: 10, cost_usd: 0.009 },
    draft: { prompt_tokens: 80000, completion_tokens: 30000, calls: 100, cost_usd: 0.021 },
    review: { prompt_tokens: 72345, completion_tokens: 29020, calls: 100, cost_usd: 0.012 },
  },
};

describe("summarizeCost", () => {
  it("summarizes a full result with money, tokens and time", () => {
    expect(summarizeCost(full)).toBe("≈ 0,042 USD · 182.345 token vào / 61.020 ra · 6 phút 12 giây");
  });

  it("says the price is unknown when cost_usd is null but keeps the tokens", () => {
    const s = summarizeCost({ ...full, cost_usd: null, cost_note: "không biết giá" });
    expect(s).toContain("chưa rõ giá");
    expect(s).toContain("182.345 token vào");
  });

  it("treats a result with usage but no cost_usd as unknown price", () => {
    const { cost_usd: _drop, ...older } = full;
    expect(summarizeCost(older)).toMatch(/^chưa rõ giá · 182\.345 token/);
  });

  it("is empty when there is no usage", () => {
    expect(summarizeCost(base)).toBe("");
    expect(costRows(base)).toEqual([]);
  });
});

describe("costRows", () => {
  it("has one row per pass and the timing lines", () => {
    const rows = costRows(full);
    expect(rows.map((r) => r.label)).toEqual(["Thuật ngữ", "Nháp", "Soát", "Thời gian lượt 0", "Thời gian dịch và soát", "Tổng thời gian"]);
    expect(rows[1].value).toBe("80.000 vào · 30.000 ra · 100 lần gọi · 0,021 USD");
  });

  it("has no review row for --no-review", () => {
    const { review: _drop, ...usage } = full.usage!;
    expect(costRows({ ...full, usage }).map((r) => r.label)).not.toContain("Soát");
    const skipped = { ...full, usage: { ...full.usage!, review: { prompt_tokens: 0, completion_tokens: 0, calls: 0, cost_usd: 0 } } };
    expect(costRows(skipped).map((r) => r.label)).not.toContain("Soát");
  });

  it("marks a pass without a known price", () => {
    const rows = costRows({ ...full, usage: { draft: { prompt_tokens: 1, completion_tokens: 1, calls: 1, cost_usd: null } } });
    expect(rows[0].value).toContain("chưa rõ giá");
  });
});

describe("formatting", () => {
  it("formats small money and durations", () => {
    expect(formatUsd(0.0004)).toBe("< 0,001 USD");
    expect(formatUsd(0.0012)).toBe("0,001 USD");
    expect(formatUsd(1.2345)).toBe("1,235 USD");
    expect(formatDuration(45)).toBe("45 giây");
    expect(formatDuration(120)).toBe("2 phút");
    expect(formatDuration(3720)).toBe("1 giờ 2 phút");
  });
});
