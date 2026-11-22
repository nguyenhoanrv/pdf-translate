import type { PassName, PassUsage, TranslateResult } from "../translate/client";

const PASS_LABELS: Record<PassName, string> = { glossary: "Thuật ngữ", draft: "Nháp", review: "Soát" };
const PASS_ORDER: PassName[] = ["glossary", "draft", "review"];
const UNKNOWN_PRICE = "chưa rõ giá";

const number = new Intl.NumberFormat("vi-VN");
const money = new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

export interface CostRow {
  label: string;
  value: string;
}

/** Tiền dạng "0,042 USD"; dưới 0,001 USD thì "< 0,001 USD". */
export function formatUsd(usd: number): string {
  return usd < 0.0005 ? "< 0,001 USD" : `${money.format(usd)} USD`;
}

/** Thời gian dạng "6 phút 12 giây"; dưới một phút chỉ ghi giây, từ một giờ trở lên ghi giờ và phút. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return m > 0 ? `${h} giờ ${m} phút` : `${h} giờ`;
  if (m > 0) return s > 0 ? `${m} phút ${s} giây` : `${m} phút`;
  return `${s} giây`;
}

const passes = (result: TranslateResult): [PassName, PassUsage][] =>
  PASS_ORDER.flatMap((name) => {
    const usage = result.usage?.[name];
    return usage ? [[name, usage] as [PassName, PassUsage]] : [];
  });

/** Giá của cả lần dịch, hoặc `null` khi chưa rõ (không ghi, hoặc có lượt không biết giá). */
const totalCost = (result: TranslateResult): number | null => (typeof result.cost_usd === "number" ? result.cost_usd : null);

/**
 * Tóm tắt một dòng cho thanh thông tin, ví dụ "≈ 0,042 USD · 182.345 token vào / 61.020 ra · 6 phút 12 giây".
 * Chuỗi rỗng khi result.json không có `usage` (bản dịch quá cũ), để thanh thông tin giữ như trước.
 */
export function summarizeCost(result: TranslateResult): string {
  const used = passes(result);
  if (used.length === 0) return "";
  const tokensIn = used.reduce((n, [, u]) => n + u.prompt_tokens, 0);
  const tokensOut = used.reduce((n, [, u]) => n + u.completion_tokens, 0);
  const cost = totalCost(result);
  const parts = [
    cost === null ? UNKNOWN_PRICE : `≈ ${formatUsd(cost)}`,
    `${number.format(tokensIn)} token vào / ${number.format(tokensOut)} ra`,
  ];
  if (typeof result.elapsed_s === "number") parts.push(formatDuration(result.elapsed_s));
  return parts.join(" · ");
}

/**
 * Đoạn lấy từ đâu ở lần chạy này (`proxy_stats` của lõi): sửa tay, bộ nhớ dịch hay gọi LLM, ví dụ
 * "2 sửa tay · 61 bộ nhớ dịch · 0 gọi LLM". Chuỗi rỗng với result.json cũ chưa có các bộ đếm này.
 */
export function paragraphSources(result: TranslateResult): string {
  const s = result.proxy_stats;
  if (!s || typeof s.llm_items !== "number") return "";
  const n = (v: number | undefined) => number.format(typeof v === "number" ? v : 0);
  return `${n(s.override)} sửa tay · ${n(s.memory)} bộ nhớ dịch · ${n(s.llm_items)} gọi LLM`;
}

/** Một hàng cho mỗi lượt có lời gọi, rồi các dòng thời gian. Lượt bị bỏ qua (dùng lại bảng thuật ngữ, không soát) không có hàng. */
export function costRows(result: TranslateResult): CostRow[] {
  const rows: CostRow[] = passes(result)
    .filter(([, u]) => u.calls > 0)
    .map(([name, u]) => ({
      label: PASS_LABELS[name],
      value: [
        `${number.format(u.prompt_tokens)} vào`,
        `${number.format(u.completion_tokens)} ra`,
        `${number.format(u.calls)} lần gọi`,
        typeof u.cost_usd === "number" ? formatUsd(u.cost_usd) : UNKNOWN_PRICE,
      ].join(" · "),
    }));
  const sources = paragraphSources(result);
  if (sources) rows.push({ label: "Nguồn của đoạn", value: sources });
  if (rows.length === 0) return [];
  const timing = result.timing ?? {};
  const timed: [string, number | undefined][] = [
    ["Thời gian OCR", timing.ocr_s],
    ["Thời gian lượt 0", timing.glossary_s],
    ["Thời gian dịch và soát", timing.translate_s],
    ["Tổng thời gian", result.elapsed_s],
  ];
  for (const [label, seconds] of timed) if (typeof seconds === "number") rows.push({ label, value: formatDuration(seconds) });
  return rows;
}
