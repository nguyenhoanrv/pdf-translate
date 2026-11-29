import { WriteQueue } from "./write-queue";

/**
 * Maximum size (UTF-8 bytes of compact JSON) the app sends for one file next to the translation. Rust rejects data over 8 MB
 * (`sidecar_files::MAX_FILE_BYTES`, written as compact JSON); 1 MB is left for small differences between JS JSON and serde JSON
 * (e.g. `0` vs `0.0`) and for the file's wrapper.
 */
export const MAX_SAVE_BYTES = 7 * 1024 * 1024;

const encoder = new TextEncoder();

/** UTF-8 byte count of `JSON.stringify(value)`. */
export function jsonBytes(value: unknown): number {
  return encoder.encode(JSON.stringify(value) ?? "").length;
}

/** Drop the oldest items (start of the array) until the JSON of the whole array is no more than `limit` bytes. */
export function keepNewestWithin<T>(items: readonly T[], limit = MAX_SAVE_BYTES): T[] {
  const sizes = items.map((item) => jsonBytes(item) + 1); // + comma
  let total = 2 + sizes.reduce((a, b) => a + b, 0);
  let start = 0;
  while (start < items.length && total > limit) total -= sizes[start++];
  return start ? items.slice(start) : (items as T[]);
}

export interface ListSnapshot<T> {
  /** loading: reading; ready: usable; broken: the file exists but cannot be read; nothing is written so the user's file is not overwritten. */
  status: "loading" | "ready" | "broken";
  items: T[];
  error: string | null;
}

export interface SidecarListOptions<T> {
  outDir: string;
  /** Display name in error messages, e.g. "ghi chú (notes.json)". */
  label: string;
  load(outDir: string): Promise<unknown>;
  save(outDir: string, items: T[]): Promise<void>;
  /** Validate data read from disk (the file may be old or edited by hand). */
  sanitize(raw: unknown): T[];
  onError(message: string): void;
  /**
   * Refuse changes that make the list larger than `MAX_SAVE_BYTES` (reports `onError`, not applied), instead of letting every later save be
   * rejected by Rust. Changes that make the list smaller (delete, shorten) are always accepted.
   */
  rejectOverBudget?: boolean;
}

/**
 * A list stored in a file next to the translation (notes.json, chat.json), bound to ONE `outDir`.
 * - Changes before loading finishes are queued and then applied on top of the data read, not lost and without overwriting the file.
 * - Broken file: nothing is written (the error is reported once), so the user can still rescue the file.
 * - Writes go through `WriteQueue` (sequential, coalesced); write errors are reported via `onError`.
 * - `dispose()` on a document change: no new changes accepted; writes already queued still finish into this same `outDir`.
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
   * Apply a change to the list, then write. `op` returning the very same old array means nothing changed (no write).
   * Returns false if it cannot be applied (disposed or broken file).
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

  /** `next` is oversized and larger than the current version. Each UTF-16 unit is at most 3 UTF-8 bytes, so small lists need no encoding. */
  private overBudget(next: T[]): boolean {
    const text = JSON.stringify(next);
    if (text.length * 3 <= MAX_SAVE_BYTES) return false;
    const size = encoder.encode(text).length;
    return size > MAX_SAVE_BYTES && size > jsonBytes(this.snap.items);
  }

  /** Wait for every write to finish. */
  flush(): Promise<void> {
    return this.queue.flush();
  }

  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
  }
}
