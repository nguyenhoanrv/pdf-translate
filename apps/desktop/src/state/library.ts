// Thư viện: các tài liệu đã dịch hoặc đã mở trong app (`recents.json`), lọc theo tên file khi gõ.
import { count, parseSpec } from "../pdf/page-set";
import { baseName, setLastPage, type RecentView } from "../translate/client";
import { RETRY_DELAYS_MS, WriteQueue } from "./write-queue";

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

/** Ngày giờ dạng "24 thg 11, 2026, 13:35"; chuỗi hỏng thì rỗng. */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("vi-VN", { dateStyle: "medium", timeStyle: "short" });
}

/** "N/634 trang đã dịch" cho bản dịch không phủ hết cuốn; chuỗi trang không đọc được thì giữ nguyên chuỗi. */
function translatedOf(pages: string, total: number | null): string {
  if (!total) return `đã dịch trang ${pages}`;
  try {
    return `${count(parseSpec(pages, total))}/${total} trang đã dịch`;
  } catch {
    return `đã dịch trang ${pages} trên ${total}`;
  }
}

/** Mô tả bản dịch đã dùng: model và các trang đã dịch. */
export function describeRecent(r: Pick<RecentView, "model" | "pages" | "total_pages">): string {
  const parts: string[] = [];
  if (r.pages) parts.push(translatedOf(r.pages, r.total_pages));
  else if (r.total_pages) parts.push(`${r.total_pages} trang`);
  if (r.model) parts.push(r.model);
  return parts.join(" · ");
}

/** Đổi trang xong bao lâu thì ghi trang đang đọc (ms): cuộn qua nhiều trang chỉ ghi một lần. */
export const LAST_PAGE_DELAY_MS = 1000;

/**
 * Nhớ trang đang đọc vào thư viện (`set_last_page` của Rust): ghi sau `delayMs` kể từ lần đổi trang cuối, tuần tự qua `WriteQueue`
 * (ghi lỗi thì thử lại, rồi mới báo). Đổi sang tài liệu khác thì trang của tài liệu trước được ghi ngay.
 */
export class LastPageSaver {
  private pending: { pdf: string; page: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly queue: WriteQueue<{ pdf: string; page: number } | null>;

  constructor(
    save: (pdf: string, page: number) => Promise<unknown> = setLastPage,
    private readonly delayMs = LAST_PAGE_DELAY_MS,
    onError: (error: unknown) => void = (error) => console.warn("Không ghi được trang đang đọc:", error),
    retryDelays: readonly number[] = RETRY_DELAYS_MS,
  ) {
    this.queue = new WriteQueue(
      async (value) => {
        if (value) await save(value.pdf, value.page);
      },
      () => this.pending,
      onError,
      retryDelays,
    );
  }

  report(pdf: string, page: number): void {
    if (!Number.isInteger(page) || page < 1) return;
    if (this.pending && this.pending.pdf !== pdf && this.timer) this.writeNow();
    if (this.pending?.pdf === pdf && this.pending.page === page) return;
    this.pending = { pdf, page };
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.writeNow(), this.delayMs);
  }

  /** Ghi ngay trang đang chờ (đóng tài liệu, thoát app) và đợi các lần ghi xong. */
  flush(): Promise<void> {
    if (this.timer) this.writeNow();
    return this.queue.flush();
  }

  private writeNow(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    void this.queue.request();
  }
}
