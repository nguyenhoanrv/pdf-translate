// Ngôn ngữ nguồn của tài liệu (en, ja) trong app: cùng luật với `packages/core/src/pdf_translate/source_lang.py` của lõi, cùng chạy ca kiểm
// `fixtures/source-lang-cases.json`. App chỉ ĐOÁN từ chữ pdf.js đã đọc để hiện trong hộp thoại Dịch; lõi tự nhận lại lúc chạy và kết quả của
// lõi (`result.source_lang`) là cuối cùng.

export type SourceLang = "en" | "ja";
/** Lựa chọn của người dùng: tự nhận hay chọn tay. */
export type SourceChoice = "auto" | SourceLang;

export const SOURCE_CHOICES: readonly SourceChoice[] = ["auto", "en", "ja"];
export const SOURCE_NAMES: Record<SourceLang, string> = { en: "Tiếng Anh", ja: "Tiếng Nhật" };
/** Nhãn ngắn của ô bản gốc. */
export const SOURCE_LABELS: Record<SourceLang, string> = { en: "EN", ja: "JA" };
export const DEFAULT_SOURCE: SourceLang = "en";

export const MIN_LETTERS = 200;
export const SAMPLE_PAGES = 10;
export const MIN_CHARS_PER_PAGE = 50;
const KANA_SHARE = 0.05;
const CJK_SHARE = 0.2;

/** Số chữ theo hệ chữ: kana (cả ー), kanji, Latin. */
export interface ScriptCounts {
  kana: number;
  kanji: number;
  latin: number;
}

export const NO_COUNTS: ScriptCounts = { kana: 0, kanji: 0, latin: 0 };

export interface Detection {
  /** null: chưa đủ 200 chữ, hoặc nhiều chữ Hán mà không có kana (tiếng Trung hay ngôn ngữ khác). */
  lang: SourceLang | null;
  letters: number;
  ambiguousCjk: boolean;
}

const KANA_RE = /[\p{Script=Hiragana}\p{Script=Katakana}ー]/gu;
const HAN_RE = /\p{Script=Han}/gu;
const LATIN_RE = /\p{Script=Latin}/gu;
const count = (text: string, re: RegExp): number => text.match(re)?.length ?? 0;

/** Chưa có chữ nào để đoán. */
export const NO_DETECTION: Detection = { lang: null, letters: 0, ambiguousCjk: false };

export const isSourceChoice = (value: unknown): value is SourceChoice => value === "auto" || value === "en" || value === "ja";

export function scriptCounts(text: string): ScriptCounts {
  return { kana: count(text, KANA_RE), kanji: count(text, HAN_RE), latin: count(text, LATIN_RE) };
}

export const addCounts = (a: ScriptCounts, b: ScriptCounts): ScriptCounts => ({ kana: a.kana + b.kana, kanji: a.kanji + b.kanji, latin: a.latin + b.latin });

export const lettersOf = (c: ScriptCounts): number => c.kana + c.kanji + c.latin;

/** `ja` khi kana ≥ 5% và kana + kanji ≥ 20% số chữ; `en` khi còn lại mà chữ Hán ít; dưới 200 chữ thì chưa biết. */
export function detectCounts(c: ScriptCounts): Detection {
  const letters = lettersOf(c);
  if (letters < MIN_LETTERS) return { lang: null, letters, ambiguousCjk: false };
  if (c.kana >= KANA_SHARE * letters && c.kana + c.kanji >= CJK_SHARE * letters) return { lang: "ja", letters, ambiguousCjk: false };
  if (c.kana + c.kanji >= CJK_SHARE * letters) return { lang: null, letters, ambiguousCjk: true };
  return { lang: "en", letters, ambiguousCjk: false };
}

export const detect = (text: string): SourceLang | null => detectCounts(scriptCounts(text)).lang;

/**
 * Đoán từ số chữ của từng trang theo thứ tự trang: lấy các trang có chữ (≥ 50 ký tự) cho tới khi đủ 200 chữ hay hết 10 trang, như lõi.
 * `pages` là các trang đã đếm; trang chưa đếm bị bỏ qua.
 */
export function detectPages(pages: readonly { chars: number; script: ScriptCounts }[]): Detection {
  let sum = NO_COUNTS;
  let used = 0;
  for (const page of pages) {
    if (page.chars < MIN_CHARS_PER_PAGE) continue;
    sum = addCounts(sum, page.script);
    used++;
    if (lettersOf(sum) >= MIN_LETTERS || used >= SAMPLE_PAGES) break;
  }
  return detectCounts(sum);
}

/** Ngôn ngữ nguồn của một bản dịch theo `result.json`; thiếu khóa (bản cũ) là tiếng Anh. */
export const sourceLangOf = (result: { source_lang?: unknown } | null | undefined): SourceLang => (result?.source_lang === "ja" ? "ja" : DEFAULT_SOURCE);
