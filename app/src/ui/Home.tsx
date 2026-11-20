import { useAppState } from "../state/store";
import { baseName, type RecentView } from "../translate/client";

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("vi-VN", { dateStyle: "medium", timeStyle: "short" });
}

/** Mô tả bản dịch đã dùng: model và các trang đã dịch. */
export function describeRecent(r: Pick<RecentView, "model" | "pages" | "total_pages">): string {
  const parts: string[] = [];
  if (r.pages) parts.push(`đã dịch trang ${r.pages}${r.total_pages ? ` trên ${r.total_pages}` : ""}`);
  else if (r.total_pages) parts.push(`${r.total_pages} trang`);
  if (r.model) parts.push(r.model);
  return parts.join(" · ");
}

interface Props {
  onPick(): void;
  onOpen(pdf: string): void;
  onForget(pdf: string): void;
}

/** Màn hình đầu khi chưa mở tài liệu: nút mở, vùng kéo thả và các bản dịch gần đây. */
export function Home({ onPick, onOpen, onForget }: Props) {
  const { recents } = useAppState();
  return (
    <div className="home">
      <h1>PDF Translate</h1>
      <p>Mở một PDF tiếng Anh hoặc kéo thả vào cửa sổ này.</p>
      <button className="primary" onClick={onPick}>
        Mở PDF…
      </button>
      {recents.length > 0 && (
        <section className="recents" aria-label="Bản dịch gần đây">
          <h2>Gần đây</h2>
          <ul>
            {recents.map((r) => (
              <li key={r.pdf} className={r.pdf_exists ? "" : "gone"}>
                <div className="recent-main">
                  <strong title={r.pdf}>{baseName(r.pdf)}</strong>
                  <span className="muted small">{[formatDate(r.date), describeRecent(r)].filter(Boolean).join(" · ")}</span>
                  {!r.pdf_exists && <span className="warn small">Không tìm thấy file gốc. Có thể bạn đã dời hoặc xóa nó.</span>}
                  {r.pdf_exists && !r.outputs_exist && <span className="warn small">Thiếu file kết quả. Mở lại để dịch lại.</span>}
                </div>
                <div className="row">
                  <button onClick={() => onOpen(r.pdf)} disabled={!r.pdf_exists}>
                    {r.outputs_exist ? "Mở" : "Mở để dịch lại"}
                  </button>
                  <button onClick={() => onForget(r.pdf)} aria-label={`Xóa ${baseName(r.pdf)} khỏi danh sách`}>
                    Xóa khỏi danh sách
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
