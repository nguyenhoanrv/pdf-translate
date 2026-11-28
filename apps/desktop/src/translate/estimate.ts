// Ước tính tiền và thời gian của một lần dịch: nguồn ước tính duy nhất của app. Hàm thuần: số chữ của các trang sẽ dịch do người gọi
// đếm (pdf.js `getTextContent` trên bản gốc), hệ số học từ sổ lần chạy `runs.jsonl` của mọi bài trong Thư viện cùng model và cùng chế
// độ soát (Rust `list_run_stats`). Số chữ trong sổ do bộ đếm của lõi đếm trên lớp chữ của cùng các trang, nên hai đơn vị gần nhau
// nhưng không trùng tuyệt đối; ước tính là ước lượng.
import { count, type PageSet } from "../pdf/page-set";
import type { RunTiming } from "./client";
import type { RunRecord } from "./sidecar";
import { DEFAULT_SOURCE, type SourceLang } from "./source-lang";

/**
 * Hệ số khi chưa có lịch sử: lần dịch BERT (16 trang) sau khi tối ưu chi phí, 0,2734 USD và 5,1 phút với model mặc định
 * (plans/reports/eval-261120-toi-uu-chi-phi.md), trên 62 710 chữ do bộ đếm pdf.js đếm trên samples/bert/bert.pdf.
 */
export const DEFAULT_CHARS = 62710;
export const DEFAULT_USD = 0.2734;
export const DEFAULT_SECONDS = 5.1 * 60;
export const DEFAULT_USD_PER_CHAR = DEFAULT_USD / DEFAULT_CHARS;
export const DEFAULT_SECONDS_PER_CHAR = DEFAULT_SECONDS / DEFAULT_CHARS;
/** Trang ảnh không có lớp chữ để đếm: tính như một trang chữ trung bình của BERT (3 919 chữ). */
export const IMAGE_PAGE_CHARS = Math.round(DEFAULT_CHARS / 16);

/**
 * Hệ số khi chưa có lịch sử tiếng Nhật: đo thật bằng `pdf-translate translate` (lượt 0 tự rút, có lượt soát, model mặc định) trên hai bài JXIV
 * (plans/reports/kiem-261127-dich-nhat-sang-viet.md): 932 (4 trang, 12 889 ký tự) 0,0574 USD và 144 s, 936 (7 trang, 21 885 ký tự) 0,110 USD và
 * 169 s, tức 0,0045–0,0050 USD và 0,0077–0,011 giây cho mỗi ký tự nguồn (khoảng 0,015 USD/trang); không quy đổi theo token. Tiếng Nhật dày chữ
 * hơn tiếng Anh nên giá theo ký tự cao hơn.
 */
export const JA_DEFAULTS = { usdPerChar: 0.0048 / 1000, secondsPerChar: 0.009, imagePageChars: 3200 };
const DEFAULTS: Record<SourceLang, { usdPerChar: number; secondsPerChar: number; imagePageChars: number }> = {
  en: { usdPerChar: DEFAULT_USD_PER_CHAR, secondsPerChar: DEFAULT_SECONDS_PER_CHAR, imagePageChars: IMAGE_PAGE_CHARS },
  ja: JA_DEFAULTS,
};
/** Dưới ngần này chữ thì trang được coi là trang ảnh. */
export const IMAGE_PAGE_MAX_CHARS = 40;
/** Lời ghi cạnh ước tính khi chưa có lịch sử. */
export const ROUGH_NOTE = "ước tính thô, đo từ một bài với model mặc định";

export type EstimateStep = "ocr" | "glossary" | "translate" | "map";
export const ESTIMATE_STEPS: readonly EstimateStep[] = ["ocr", "glossary", "translate", "map"];
const STEP_KEY: Record<EstimateStep, keyof RunTiming> = { ocr: "ocr_s", glossary: "glossary_s", translate: "translate_s", map: "map_s" };

export interface Estimate {
  /** Số trang sẽ dịch. */
  pages: number;
  /** Số chữ sẽ dịch (trang ảnh tính như `IMAGE_PAGE_CHARS`). */
  chars: number;
  /** null khi có lịch sử mà không lần nào có giá (nhà cung cấp không báo): hiện "chưa biết giá". */
  usd: number | null;
  seconds: number;
  /**
   * Giây của từng bước, học từ `timing` của các lần chạy; bước chưa từng đo được thì null. OCR chỉ có khi có trang ảnh (tài liệu
   * có lớp chữ không chạy OCR). null cả nhóm khi chưa có lịch sử.
   */
  steps: Record<EstimateStep, number | null> | null;
  /** Chưa có lần chạy nào cùng model và cùng chế độ soát: dùng hệ số mặc định (`ROUGH_NOTE`). */
  rough: boolean;
  /** Số trang ảnh trong các trang sẽ dịch. */
  imagePages: number;
  /** Số lần chạy làm hệ số. */
  runs: number;
}

export interface EstimateInput {
  pages: PageSet;
  /** Số chữ của một trang (từ 1); null khi chưa đếm xong. */
  chars(page: number): number | null;
  /** Sổ lần chạy của mọi bài trong Thư viện. */
  history: readonly RunRecord[];
  /** Model sẽ dùng (Cài đặt, rồi file env, rồi mặc định của lõi); null thì mọi model đều dùng được làm hệ số. */
  model: string | null;
  /** Có lượt soát không. */
  review: boolean;
  /** Ngôn ngữ nguồn của tài liệu (đoán hay người dùng chọn); thiếu là tiếng Anh. Chỉ lần chạy cùng ngôn ngữ làm hệ số. */
  sourceLang?: SourceLang;
}

/** Tổng số chữ cần dịch, đếm trang ảnh như `IMAGE_PAGE_CHARS`; null khi còn trang chưa đếm. */
export function wordsOf(pages: PageSet, chars: (page: number) => number | null, sourceLang: SourceLang = DEFAULT_SOURCE): { chars: number; imagePages: number } | null {
  let total = 0;
  let imagePages = 0;
  for (const [a, b] of pages)
    for (let p = a; p <= b; p++) {
      const n = chars(p);
      if (n === null) return null;
      if (n < IMAGE_PAGE_MAX_CHARS) {
        imagePages++;
        total += DEFAULTS[sourceLang].imagePageChars;
      } else total += n;
    }
  return { chars: total, imagePages };
}

/**
 * Lần chạy dùng được làm hệ số: dịch thường hay dịch thêm đã xong (dựng lại lấy bản dịch từ bộ nhớ nên rẻ hơn hẳn; lần lỗi hay bị hủy
 * dừng giữa chừng), có chữ, cùng model, cùng chế độ soát (`review_model` null là tắt soát).
 */
export function learnable(run: RunRecord, model: string | null, review: boolean, sourceLang: SourceLang = DEFAULT_SOURCE): boolean {
  return run.status === "ok" && run.kind !== "rebuild" && run.chars > 0 && (!model || run.model === model) && (run.review_model !== null) === review && (run.source_lang ?? DEFAULT_SOURCE) === sourceLang;
}

const sum = (xs: number[]): number => xs.reduce((s, x) => s + x, 0);

/** Thời gian thật của lần chạy (giây), từ `started_at` tới `finished_at`; null khi mốc hỏng. */
function wallSeconds(run: RunRecord): number | null {
  const s = (Date.parse(run.finished_at) - Date.parse(run.started_at)) / 1000;
  return Number.isFinite(s) && s > 0 ? s : null;
}

/** Hệ số tổng(giá trị) / tổng(đơn vị) trên các lần chạy có giá trị; null khi không có lần nào. */
function rate(runs: readonly RunRecord[], value: (r: RunRecord) => number | null | undefined, unit: (r: RunRecord) => number): number | null {
  const pairs = runs.flatMap((r) => {
    const v = value(r);
    return typeof v === "number" && Number.isFinite(v) && unit(r) > 0 ? [[v, unit(r)]] : [];
  });
  return pairs.length ? sum(pairs.map(([v]) => v)) / sum(pairs.map(([, u]) => u)) : null;
}

/** Ước tính; null khi còn đang đếm chữ (giao diện hiện "đang ước tính…"). */
export function estimate(input: EstimateInput): Estimate | null {
  const words = wordsOf(input.pages, input.chars, input.sourceLang);
  if (!words) return null;
  return estimateWords(count(input.pages), words, input);
}

/**
 * Ước tính cho một lượng chữ đã đếm sẵn (ví dụ các đoạn sẽ gọi lại LLM khi dựng lại), cùng hệ số với `estimate`. `pages` là số trang
 * chứa số chữ đó, chỉ để hiện.
 */
export function estimateWords(pages: number, words: { chars: number; imagePages: number }, input: Pick<EstimateInput, "history" | "model" | "review" | "sourceLang">): Estimate {
  const lang = input.sourceLang ?? DEFAULT_SOURCE;
  const runs = input.history.filter((r) => learnable(r, input.model, input.review, lang));
  const wallRate = rate(runs, wallSeconds, (r) => r.chars);
  if (!runs.length || wallRate === null) {
    return {
      pages,
      chars: words.chars,
      usd: words.chars * DEFAULTS[lang].usdPerChar,
      seconds: words.chars * DEFAULTS[lang].secondsPerChar,
      steps: null,
      rough: true,
      imagePages: words.imagePages,
      runs: 0,
    };
  }
  const usdRate = rate(runs, (r) => r.cost_usd, (r) => r.chars);
  const steps = Object.fromEntries(
    ESTIMATE_STEPS.map((step) => {
      const key = STEP_KEY[step];
      if (step === "ocr") {
        // OCR tỷ lệ với số trang ảnh, không với số chữ
        const perPage = rate(runs, (r) => r.timing[key], (r) => r.page_count);
        return [step, words.imagePages && perPage !== null ? perPage * words.imagePages : null];
      }
      const perChar = rate(runs, (r) => r.timing[key], (r) => r.chars);
      return [step, perChar === null ? null : perChar * words.chars];
    }),
  ) as Record<EstimateStep, number | null>;
  return {
    pages,
    chars: words.chars,
    usd: usdRate === null ? null : usdRate * words.chars,
    seconds: wallRate * words.chars,
    steps,
    rough: false,
    imagePages: words.imagePages,
    runs: runs.length,
  };
}

/** "34 trang · khoảng 0,45 USD · khoảng 6 phút" (hay "chưa biết giá"), kèm lời ghi khi ước tính thô hoặc có trang ảnh. */
export function formatEstimate(e: Pick<Estimate, "pages" | "usd" | "seconds" | "rough" | "imagePages">): string {
  const price = e.usd === null ? "chưa biết giá" : `khoảng ${e.usd < 0.01 ? "dưới 0,01" : e.usd.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`;
  const minutes = e.seconds < 90 ? "dưới 2 phút" : `khoảng ${Math.round(e.seconds / 60)} phút`;
  const notes = [e.rough ? ROUGH_NOTE : null, e.imagePages ? "có trang ảnh, tính thô" : null].filter(Boolean);
  return `${e.pages} trang · ${price} · ${minutes}${notes.length ? ` (${notes.join("; ")})` : ""}`;
}
