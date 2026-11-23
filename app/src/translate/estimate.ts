// Ước tính tiền và thời gian của một lần dịch thêm, từ số chữ của các trang được chọn và các phần đã dịch của cuốn sách.
// Hàm thuần: số chữ do người gọi đếm bằng MỘT bộ đếm duy nhất (pdf.js `getTextContent` trên bản gốc, ở khung trái) cho cả trang được chọn
// lẫn trang của các phần đã dịch, nên hệ số học từ `segments` và số chữ cần ước tính cùng một đơn vị.
import { count, type PageSet } from "../pdf/page-set";
import type { Segment } from "./client";

/**
 * Hệ số mặc định khi cuốn sách chưa có phần nào cùng model: lần dịch BERT (16 trang) cuối cùng sau khi tối ưu chi phí, 0,2734 USD và
 * 5,1 phút (plans/reports/eval-261120-toi-uu-chi-phi.md), trên 62 710 chữ do chính bộ đếm pdf.js này đếm trên samples/bert/bert.pdf.
 */
export const DEFAULT_CHARS = 62710;
export const DEFAULT_USD = 0.2734;
export const DEFAULT_SECONDS = 5.1 * 60;
export const DEFAULT_USD_PER_CHAR = DEFAULT_USD / DEFAULT_CHARS;
export const DEFAULT_SECONDS_PER_CHAR = DEFAULT_SECONDS / DEFAULT_CHARS;
/** Trang ảnh không có lớp chữ để đếm: tính như một trang chữ trung bình của BERT (3 919 chữ), và ước tính được ghi là thô. */
export const IMAGE_PAGE_CHARS = Math.round(DEFAULT_CHARS / 16);
/** Dưới ngần này chữ thì trang được coi là trang ảnh. */
export const IMAGE_PAGE_MAX_CHARS = 40;

export interface Estimate {
  /** Số trang sẽ dịch. */
  pages: number;
  /** null khi không phần nào có giá (nhà cung cấp không báo): hiện "chưa biết giá". */
  usd: number | null;
  seconds: number;
  /** Có trang ảnh (đếm theo số trang) nên ước tính chỉ là ước lượng thô. */
  rough: boolean;
  /** Hệ số lấy từ các phần đã dịch của cuốn sách (true) hay mặc định (false). */
  learned: boolean;
}

export interface EstimateInput {
  pages: PageSet;
  /** Số chữ của một trang (từ 1); null khi chưa đếm xong. */
  chars(page: number): number | null;
  /** Các phần đã dịch kèm số chữ của các trang của từng phần (cùng bộ đếm); phần chưa đếm xong thì `chars` là null. */
  segments: { segment: Segment; chars: number | null }[];
  /** Model sẽ dùng; phần cùng model mới được dùng làm hệ số (model khác giá khác). Rỗng thì mọi phần đều dùng được. */
  model: string | null;
}

/** Tổng số chữ cần dịch, đếm trang ảnh như `IMAGE_PAGE_CHARS`; null khi còn trang chưa đếm. `rough` báo có trang ảnh. */
export function wordsOf(pages: PageSet, chars: (page: number) => number | null): { chars: number; rough: boolean } | null {
  let total = 0;
  let rough = false;
  for (const [a, b] of pages)
    for (let p = a; p <= b; p++) {
      const n = chars(p);
      if (n === null) return null;
      if (n < IMAGE_PAGE_MAX_CHARS) {
        rough = true;
        total += IMAGE_PAGE_CHARS;
      } else total += n;
    }
  return { chars: total, rough };
}

const mean = (xs: number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;

/** Ước tính; null khi còn đang đếm chữ (giao diện hiện "đang ước tính…"). */
export function estimate(input: EstimateInput): Estimate | null {
  const words = wordsOf(input.pages, input.chars);
  if (!words) return null;
  const same = input.segments.filter((s) => s.chars !== null && s.chars > 0 && (!input.model || !s.segment.model || s.segment.model === input.model));
  if (same.length === 0) {
    return { pages: count(input.pages), usd: words.chars * DEFAULT_USD_PER_CHAR, seconds: words.chars * DEFAULT_SECONDS_PER_CHAR, rough: words.rough, learned: false };
  }
  const chars = same.reduce((s, x) => s + (x.chars as number), 0);
  const priced = same.filter((s) => s.segment.translate_usd !== null);
  const glossary = same.map((s) => s.segment.glossary_usd).filter((x): x is number => x !== null);
  let usd: number | null = null;
  if (priced.length) {
    const perChar = priced.reduce((s, x) => s + (x.segment.translate_usd as number), 0) / priced.reduce((s, x) => s + (x.chars as number), 0);
    usd = words.chars * perChar + (glossary.length ? mean(glossary) : 0);
  }
  const seconds = mean(same.map((s) => s.segment.setup_s)) + (words.chars * same.reduce((s, x) => s + x.segment.translate_s, 0)) / chars;
  return { pages: count(input.pages), usd, seconds, rough: words.rough, learned: true };
}

/** "34 trang · khoảng 0,45 USD · khoảng 6 phút" (hay "chưa biết giá"; "ước lượng thô" khi có trang ảnh). */
export function formatEstimate(e: Estimate): string {
  const price = e.usd === null ? "chưa biết giá" : `khoảng ${e.usd < 0.01 ? "dưới 0,01" : e.usd.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`;
  const minutes = e.seconds < 90 ? "dưới 2 phút" : `khoảng ${Math.round(e.seconds / 60)} phút`;
  return `${e.pages} trang · ${price} · ${minutes}${e.rough ? " (ước lượng thô, có trang ảnh)" : ""}`;
}
