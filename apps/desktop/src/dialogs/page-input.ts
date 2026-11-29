// Page field of the Translate dialog: parse the string the user types ("1-3, 7", plain hyphen or long dash) into a page set, and state clearly what is wrong
// and how to fix it. Empty means no pages picked by hand (the dialog reads it as the whole document, or every untranslated page).
import { emptySet, fromRanges, type PageRange, type PageSet } from "../pdf/page-set";

export const SYNTAX_HINT = "Dùng dấu phẩy hoặc gạch ngang, ví dụ 1-3, 7.";

export type PageInput = { set: PageSet; error: null } | { set: PageSet; error: string };

const PART = /^(\d+)(?:-(\d+))?$/;

/** Parse the page field for a document with `numPages` pages. Never throws: problems go in `error` (a sentence giving the reason and the fix). */
export function readPageInput(text: string, numPages: number): PageInput {
  const clean = text.replace(/\s+/g, "").replace(/[–—]/g, "-").replace(/,+$/, "");
  if (!clean) return { set: emptySet, error: null };
  const ranges: PageRange[] = [];
  for (const part of clean.split(",")) {
    const m = PART.exec(part);
    if (!m) return { set: emptySet, error: `“${part || ","}” không phải số trang. ${SYNTAX_HINT}` };
    const first = Number(m[1]);
    const last = m[2] === undefined ? first : Number(m[2]);
    if (first < 1 || last < 1) return { set: emptySet, error: "Số trang bắt đầu từ 1." };
    if (last < first) return { set: emptySet, error: `Khoảng ${first}-${last} bị ngược. Viết số nhỏ trước, ví dụ ${last}-${first}.` };
    if (numPages > 0 && last > numPages) return { set: emptySet, error: `Trang ${last} vượt quá ${numPages} trang của tài liệu.` };
    ranges.push([first, last]);
  }
  return { set: fromRanges(ranges), error: null };
}
