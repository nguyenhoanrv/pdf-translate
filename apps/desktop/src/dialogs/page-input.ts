// Ô trang của hộp thoại Dịch: đọc chuỗi người dùng gõ ("1-3, 7", gạch ngang thường hay gạch nối dài) thành tập trang, và nói rõ chỗ sai
// cùng cách sửa. Để trống là không chọn trang nào bằng tay (hộp thoại hiểu là cả tài liệu, hay mọi trang chưa dịch).
import { emptySet, fromRanges, type PageRange, type PageSet } from "../pdf/page-set";

export const SYNTAX_HINT = "Dùng dấu phẩy hoặc gạch ngang, ví dụ 1-3, 7.";

export type PageInput = { set: PageSet; error: null } | { set: PageSet; error: string };

const PART = /^(\d+)(?:-(\d+))?$/;

/** Đọc ô trang với tài liệu `numPages` trang. Không bao giờ ném lỗi: chỗ sai nằm ở `error` (câu nói lý do và cách sửa). */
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
