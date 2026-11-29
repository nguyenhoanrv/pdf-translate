/**
 * Sequential, coalesced writes for one file next to the translation (notes.json, chat.json).
 *
 * - Only one write runs at a time, so two writes never overwrite each other in the wrong order.
 * - A write request arriving during a write only marks "a newer version exists"; when the previous write finishes, write ONE more time with
 *   the latest version (taken via `snapshot()` at write time). Rapid consecutive actions do not create dozens of writes, nor lose the last version.
 * - Failed write (e.g. an external drive just waking up): retry after `retryDelays` (each time taking the latest version). Only when the attempts run out is it reported
 *   via `onError`; the error flag is then kept and the next change rewrites the whole state.
 */
export const RETRY_DELAYS_MS: readonly number[] = [500, 2000, 5000];

export class WriteQueue<T> {
  private running: Promise<void> | null = null;
  private dirty = false;
  private failed = false;

  constructor(
    private readonly write: (value: T) => Promise<void>,
    private readonly snapshot: () => T,
    private readonly onError: (error: unknown) => void,
    private readonly retryDelays: readonly number[] = RETRY_DELAYS_MS,
  ) {}

  /** Request a write of the current state. Returns a promise that settles once every change up to this moment is written (or has failed). */
  request(): Promise<void> {
    this.dirty = true;
    if (!this.running) this.running = this.loop();
    return this.running;
  }

  /** Wait for the running write (including its retries and the coalesced write after it) to finish. */
  flush(): Promise<void> {
    return this.running ?? Promise.resolve();
  }

  /** Whether the most recent write failed (the UI can show "unsaved"). */
  get hasError(): boolean {
    return this.failed;
  }

  private async loop(): Promise<void> {
    try {
      while (this.dirty) {
        this.dirty = false;
        for (let attempt = 0; ; attempt++) {
          try {
            await this.write(this.snapshot());
            this.failed = false;
            break;
          } catch (error) {
            if (attempt >= this.retryDelays.length) {
              this.failed = true;
              this.onError(error);
              // Do not keep retrying (avoids a loop when the disk is full or the folder lost permissions); the next change will rewrite.
              return;
            }
            await new Promise((r) => setTimeout(r, this.retryDelays[attempt]));
            // The retry writes the latest version, including changes that arrived while waiting.
            this.dirty = false;
          }
        }
      }
    } finally {
      this.running = null;
    }
  }
}
