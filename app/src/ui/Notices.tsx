import { docJob, useAppState, useDispatch } from "../state/store";
import { describeRecent, formatDate } from "./Library";
import { revealLog } from "./LogPanel";
import { costRows, summarizeCost } from "./run-cost";

export const INSTALL_COMMAND = "uv tool install --from /đường/dẫn/tới/pdf-translate pdf-translate";

/** Báo lỗi cuối cùng của lần dịch (hoặc lỗi mở file) kèm 20 dòng nhật ký cuối và nút mở nhật ký. */
export function ErrorBanner() {
  const { error, doc } = useAppState();
  const dispatch = useDispatch();
  if (!error) return null;
  return (
    <div className="banner error" role="alert">
      <div className="banner-head">
        <strong>Không thực hiện được</strong>
        <button onClick={() => dispatch({ type: "dismiss_error" })} aria-label="Đóng thông báo">
          Đóng
        </button>
      </div>
      <p>{error.message}</p>
      {error.tail.length > 0 && (
        <details>
          <summary>{error.tail.length} dòng nhật ký cuối</summary>
          <pre>{error.tail.join("\n")}</pre>
        </details>
      )}
      {(error.logPath || doc) && error.tail.length > 0 && <button onClick={() => void revealLog(error.logPath, doc?.path ?? null)}>Mở nhật ký trong Finder</button>}
    </div>
  );
}

export function NoticeBanner() {
  const { notice } = useAppState();
  const dispatch = useDispatch();
  return notice ? (
    <div className="banner banner-inline" role="status">
      <span>{notice}</span>
      <button onClick={() => dispatch({ type: "dismiss_notice" })} aria-label="Đóng thông báo">
        Đóng
      </button>
    </div>
  ) : null;
}

/** Bản dịch cũ chưa có bản đồ đoạn: làm sáng chéo tắt; gợi ý dịch lại để bật. */
export function ParmapHint() {
  const state = useAppState();
  const { parmap, translation, view } = state;
  const dispatch = useDispatch();
  if (!translation?.mono || view !== "split" || docJob(state) || parmap.hintHidden) return null;
  if (parmap.status !== "missing" && parmap.status !== "error") return null;
  return (
    <div className="banner banner-inline" role="status">
      <span>
        {parmap.status === "missing" ? "Bản dịch này làm từ phiên bản cũ, chưa có bản đồ đoạn nên chưa làm sáng chéo được giữa hai bên." : "Không đọc được bản đồ đoạn (paragraphs.json), nên làm sáng chéo đang tắt."} Dịch lại để
        bật. Highlight, Explain và Chat vẫn dùng được.
      </span>
      <button onClick={() => dispatch({ type: "parmap_hint_hidden" })} aria-label="Đóng gợi ý">
        Đóng
      </button>
    </div>
  );
}

/** Hiện khi không tìm thấy lõi dịch: giải thích và lệnh cài để sao chép. */
export function CoreMissing({ onRecheck }: { onRecheck(): void }) {
  const { core } = useAppState();
  if (core.status !== "missing") return null;
  return (
    <div className="banner error" role="alert">
      <div className="banner-head">
        <strong>Chưa tìm thấy lõi dịch pdf-translate</strong>
      </div>
      <p>Bạn vẫn đọc được PDF, nhưng chưa dịch được. Cài lõi bằng lệnh sau rồi bấm Kiểm tra lại:</p>
      <code className="copy">{INSTALL_COMMAND}</code>
      <div className="row">
        <button onClick={() => void navigator.clipboard.writeText(INSTALL_COMMAND)}>Sao chép lệnh</button>
        <button onClick={onRecheck}>Kiểm tra lại</button>
      </div>
      {core.error && (
        <details>
          <summary>Chi tiết</summary>
          <pre>{core.error}</pre>
        </details>
      )}
    </div>
  );
}

/** Hai file của cuốn sách dịch dần không cùng một lần ghi (app hay máy bị tắt đột ngột lúc lõi đang đổi chỗ file): bản đồ đoạn có thể lệch với PDF. */
export function bookRevMismatch(result: { book_rev?: number } | undefined, file: { book_rev?: number } | undefined): boolean {
  return !!result && !!file && (result.book_rev ?? 0) !== (file.book_rev ?? 0);
}

export function BookRevWarning() {
  const state = useAppState();
  const { translation, parmap } = state;
  if (!translation || docJob(state) || parmap.status !== "ready" || !bookRevMismatch(translation.result, parmap.map?.file)) return null;
  return (
    <div className="banner banner-inline" role="alert">
      <span>Bản dịch và bản đồ đoạn không cùng một lần ghi (có thể app bị tắt đột ngột lúc đang dịch thêm), nên làm sáng chéo có thể lệch. Hãy bấm Dựng lại để đồng bộ lại; trước đó chưa dịch thêm được.</span>
    </div>
  );
}

/** Thanh thông tin về bản dịch đang mở: ngày dịch, model, các trang đã dịch, tiền và token (bấm để xem từng lượt). */
export function InfoBar() {
  const state = useAppState();
  const { translation } = state;
  if (!translation || docJob(state)) return null;
  const { result, date } = translation;
  const detail = describeRecent({ model: result.model ?? null, pages: result.pages ?? null, total_pages: result.total_pages ?? null });
  const cost = summarizeCost(result);
  const rows = costRows(result);
  return (
    <div className="infobar" role="status">
      Đã dịch {formatDate(date)}
      {detail && ` · ${detail}`}
      {cost && (
        <details className="infobar-cost">
          <summary>{cost}</summary>
          <dl>
            {rows.map((row) => (
              <div key={row.label}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
          <p>Số tiền do nhà cung cấp báo, là ước tính.</p>
        </details>
      )}
    </div>
  );
}
