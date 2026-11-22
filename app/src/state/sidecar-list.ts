import { WriteQueue } from "./write-queue";

/**
 * Cỡ tối đa (byte UTF-8 của JSON gọn) app gửi cho một file cạnh bản dịch. Rust từ chối dữ liệu trên 8 MB
 * (`sidecar_files::MAX_FILE_BYTES`, ghi JSON gọn); chừa 1 MB cho khác biệt nhỏ giữa JSON của JS và của serde
 * (ví dụ `0` và `0.0`) và cho phần vỏ của file.
 */
export const MAX_SAVE_BYTES = 7 * 1024 * 1024;

const encoder = new TextEncoder();

/** Số byte UTF-8 của `JSON.stringify(value)`. */
export function jsonBytes(value: unknown): number {
  return encoder.encode(JSON.stringify(value) ?? "").length;
}

/** Bỏ các mục cũ nhất (đầu mảng) tới khi JSON của cả mảng không quá `limit` byte. */
export function keepNewestWithin<T>(items: readonly T[], limit = MAX_SAVE_BYTES): T[] {
  const sizes = items.map((item) => jsonBytes(item) + 1); // + dấu phẩy
  let total = 2 + sizes.reduce((a, b) => a + b, 0);
  let start = 0;
  while (start < items.length && total > limit) total -= sizes[start++];
  return start ? items.slice(start) : (items as T[]);
}

export interface ListSnapshot<T> {
  /** loading: đang đọc; ready: dùng được; broken: file có mà đọc không được, không ghi để khỏi đè lên file của người dùng. */
  status: "loading" | "ready" | "broken";
  items: T[];
  error: string | null;
}

export interface SidecarListOptions<T> {
  outDir: string;
  /** Tên hiển thị trong thông báo lỗi, ví dụ "ghi chú (notes.json)". */
  label: string;
  load(outDir: string): Promise<unknown>;
  save(outDir: string, items: T[]): Promise<void>;
  /** Kiểm dữ liệu đọc từ đĩa (file có thể cũ hoặc bị sửa tay). */
  sanitize(raw: unknown): T[];
  onError(message: string): void;
  /**
   * Từ chối thay đổi làm danh sách lớn hơn `MAX_SAVE_BYTES` (báo `onError`, không áp), thay vì để mọi lần lưu sau bị
   * Rust từ chối. Thay đổi làm danh sách nhỏ đi (xóa, rút ngắn) luôn được nhận.
   */
  rejectOverBudget?: boolean;
}

/**
 * Một danh sách lưu ở file cạnh bản dịch (notes.json, chat.json), gắn chặt với MỘT `outDir`.
 * - Thay đổi trước khi nạp xong được xếp chờ rồi áp lên dữ liệu đã đọc, không mất và không đè file.
 * - File hỏng: không ghi gì (báo lỗi một lần), để người dùng còn cứu được file.
 * - Ghi qua `WriteQueue` (tuần tự, gộp lần ghi); lỗi ghi báo qua `onError`.
 * - `dispose()` khi đổi tài liệu: không nhận thay đổi mới; lần ghi đã xếp vẫn chạy nốt vào đúng `outDir` này.
 */
export class SidecarList<T, S extends ListSnapshot<T> = ListSnapshot<T>> {
  readonly outDir: string;
  protected snap: S;
  protected disposed = false;
  private listeners = new Set<() => void>();
  private pending: ((items: T[]) => T[])[] = [];
  private queue: WriteQueue<T[]>;

  constructor(
    protected readonly opts: SidecarListOptions<T>,
    initial: S,
  ) {
    this.outDir = opts.outDir;
    this.snap = initial;
    this.queue = new WriteQueue<T[]>(
      (items) => opts.save(opts.outDir, items),
      () => this.snap.items,
      (error) => opts.onError(`Không lưu được ${opts.label}: ${String(error)}`),
    );
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): S => this.snap;

  protected set(patch: Partial<S>): void {
    if (this.disposed) return;
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  get items(): T[] {
    return this.snap.items;
  }

  async load(): Promise<void> {
    let raw: unknown;
    try {
      raw = await this.opts.load(this.outDir);
    } catch (error) {
      if (this.disposed) return;
      const message = `Không đọc được ${this.opts.label}: ${String(error)}. Thay đổi mới sẽ không được lưu để khỏi ghi đè file cũ.`;
      this.pending = [];
      this.set({ status: "broken", error: message } as Partial<S>);
      this.opts.onError(message);
      return;
    }
    if (this.disposed) return;
    let items = this.opts.sanitize(raw);
    const ops = this.pending;
    this.pending = [];
    for (const op of ops) items = op(items);
    this.set({ status: "ready", items, error: null } as Partial<S>);
    if (ops.length) void this.queue.request();
  }

  /**
   * Áp một thay đổi lên danh sách rồi ghi. `op` trả lại đúng mảng cũ nghĩa là không đổi gì (không ghi).
   * Trả false nếu không áp được (đã đóng hoặc file hỏng).
   */
  protected apply(op: (items: T[]) => T[]): boolean {
    if (this.disposed) return false;
    if (this.snap.status === "broken") {
      this.opts.onError(this.snap.error ?? `Không lưu được ${this.opts.label}.`);
      return false;
    }
    if (this.snap.status === "loading") {
      this.pending.push(op);
      this.set({ items: op(this.snap.items) } as Partial<S>);
      return true;
    }
    const next = op(this.snap.items);
    if (next === this.snap.items) return true;
    if (this.opts.rejectOverBudget && this.overBudget(next)) {
      this.opts.onError(`${this.opts.label} đã gần 8 MB nên thay đổi này không được lưu. Hãy xóa bớt hoặc rút ngắn trước.`);
      return false;
    }
    this.set({ items: next } as Partial<S>);
    void this.queue.request();
    return true;
  }

  /** `next` quá cỡ và lớn hơn bản hiện tại. Mỗi đơn vị UTF-16 tối đa 3 byte UTF-8, nên danh sách nhỏ không phải mã hóa. */
  private overBudget(next: T[]): boolean {
    const text = JSON.stringify(next);
    if (text.length * 3 <= MAX_SAVE_BYTES) return false;
    const size = encoder.encode(text).length;
    return size > MAX_SAVE_BYTES && size > jsonBytes(this.snap.items);
  }

  /** Đợi mọi lần ghi xong. */
  flush(): Promise<void> {
    return this.queue.flush();
  }

  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
  }
}
