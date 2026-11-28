/**
 * Ghi tuần tự và gộp lần ghi cho một file cạnh bản dịch (notes.json, chat.json).
 *
 * - Mỗi lúc chỉ một lần ghi đang chạy, nên hai lần ghi không bao giờ đè lên nhau theo thứ tự sai.
 * - Yêu cầu ghi đến trong lúc đang ghi chỉ đánh dấu "còn bản mới"; khi lần ghi trước xong thì ghi MỘT lần nữa với
 *   bản mới nhất (lấy qua `snapshot()` lúc ghi). Thao tác nhanh liên tiếp không tạo hàng chục lần ghi, cũng không mất bản cuối.
 * - Ghi lỗi (ví dụ ổ ngoài vừa ngủ dậy): thử lại sau `retryDelays` (mỗi lần lấy bản mới nhất). Hết số lần thử mới báo
 *   qua `onError`; khi đó giữ cờ lỗi và lần thay đổi sau sẽ ghi lại toàn bộ trạng thái.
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

  /** Xin ghi trạng thái hiện tại. Trả về promise xong khi mọi thay đổi tới thời điểm này đã ghi (hoặc đã lỗi). */
  request(): Promise<void> {
    this.dirty = true;
    if (!this.running) this.running = this.loop();
    return this.running;
  }

  /** Đợi lần ghi đang chạy (kể cả các lần thử lại và lần ghi gộp sau nó) xong. */
  flush(): Promise<void> {
    return this.running ?? Promise.resolve();
  }

  /** Lần ghi gần nhất có lỗi không (giao diện có thể hiện "chưa lưu"). */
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
              // Không thử tiếp (tránh vòng lặp khi đĩa đầy hay thư mục mất quyền); lần thay đổi sau sẽ ghi lại.
              return;
            }
            await new Promise((r) => setTimeout(r, this.retryDelays[attempt]));
            // Lần thử lại ghi bản mới nhất, gồm cả thay đổi đến trong lúc chờ.
            this.dirty = false;
          }
        }
      }
    } finally {
      this.running = null;
    }
  }
}
