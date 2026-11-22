// Thư viện: các tài liệu đã dịch hoặc đã mở trong app (`recents.json`), lọc theo tên file khi gõ.
import { baseName, type RecentView } from "../translate/client";

/**
 * Chuẩn hóa để so khớp không phân biệt dấu tiếng Việt và hoa thường: tách dấu (NFD), bỏ mọi dấu kết hợp, đ/Đ thành d,
 * chữ thường, gộp khoảng trắng. "Bài Báo Đầu" và "bai bao dau" cho cùng một chuỗi.
 */
export function foldText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Thời điểm (ms) của chuỗi ISO; chuỗi hỏng thì 0 (xếp cuối). */
const time = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

/** Lọc theo tên file (không phân biệt dấu, hoa thường; mỗi từ của ô tìm phải có trong tên) rồi xếp theo lần mở gần nhất. */
export function filterLibrary(entries: readonly RecentView[], query: string): RecentView[] {
  const words = foldText(query).split(" ").filter(Boolean);
  const hits = words.length ? entries.filter((e) => words.every((w) => foldText(baseName(e.pdf)).includes(w))) : [...entries];
  return hits.sort((a, b) => time(b.opened_at) - time(a.opened_at));
}
