import { useMemo, useState } from "react";
import { count, parseSpec } from "../pdf/page-set";
import { filterLibrary } from "../state/library";
import { isActivePhase, type QueueJob } from "../state/queue";
import { useAppState } from "../state/store";
import { baseName, STAGE_LABELS, type RecentView } from "../translate/client";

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

/** Trạng thái của một job trong hàng đợi, người đọc được. */
export function jobStatus(job: QueueJob): string {
  const what = job.kind === "rebuild" ? "dựng lại" : job.kind === "append" ? `dịch thêm trang ${job.pages ?? ""}`.trim() : "dịch";
  switch (job.phase) {
    case "waiting":
      return `Đang chờ ${what}`;
    case "starting":
      return "Đang khởi động lõi dịch…";
    case "running":
      return job.stage ? `${job.kind === "rebuild" ? "Đang dựng lại" : job.kind === "append" ? "Đang dịch thêm" : "Đang dịch"}: ${STAGE_LABELS[job.stage]} ${Math.round(job.percent)}%` : "Đang khởi động lõi dịch…";
    case "cancelling":
      return "Đang dừng…";
    case "done":
      return job.kind === "rebuild" ? "Đã dựng lại xong" : job.kind === "append" ? "Đã dịch thêm xong" : "Đã dịch xong";
    case "cancelled":
      return "Đã dừng";
    case "error":
      return `Lỗi: ${job.error?.message ?? "không rõ"}`;
  }
}

interface Props {
  onPick(): void;
  onOpen(pdf: string): void;
  onForget(pdf: string): void;
  onCancelJob(id: string): void;
  onRemoveJob(id: string): void;
}

/** Màn hình chính khi chưa mở tài liệu: hàng đợi dịch và thư viện các tài liệu đã dịch hoặc đã mở trong app. */
export function Library({ onPick, onOpen, onForget, onCancelJob, onRemoveJob }: Props) {
  const { recents, queue } = useAppState();
  const [query, setQuery] = useState("");
  const shown = useMemo(() => filterLibrary(recents, query), [recents, query]);

  return (
    <div className="home library">
      <h1>PDF Translate</h1>
      <p>Mở một PDF tiếng Anh hoặc kéo thả vào cửa sổ này. Chọn hay thả nhiều file thì chúng được dịch lần lượt.</p>
      <button className="primary" onClick={onPick}>
        Mở PDF…
      </button>

      {queue.jobs.length > 0 && (
        <section className="queue" aria-label="Hàng đợi dịch">
          <h2>Hàng đợi dịch</h2>
          <ul>
            {queue.jobs.map((job) => (
              <QueueItem key={job.id} job={job} onOpen={onOpen} onCancel={onCancelJob} onRemove={onRemoveJob} />
            ))}
          </ul>
        </section>
      )}

      {recents.length > 0 && (
        <section className="recents" aria-label="Thư viện">
          <div className="library-head">
            <h2>Thư viện</h2>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm theo tên file" aria-label="Tìm theo tên file" />
          </div>
          {shown.length === 0 && <p className="muted">Không có tài liệu nào có tên khớp "{query.trim()}".</p>}
          <ul>
            {shown.map((r) => (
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
                  <button onClick={() => onForget(r.pdf)} aria-label={`Quên ${baseName(r.pdf)}`} title="Bỏ khỏi thư viện (không xóa file)">
                    Quên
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

function QueueItem({ job, onOpen, onCancel, onRemove }: { job: QueueJob; onOpen(pdf: string): void; onCancel(id: string): void; onRemove(id: string): void }) {
  const active = isActivePhase(job.phase);
  const known = job.phase === "running" && job.stage !== null;
  return (
    <li className={`queue-item queue-${job.phase}`}>
      <div className="recent-main">
        <strong title={job.pdf}>
          {baseName(job.pdf)}
          {job.kind === "rebuild" && <span className="badge">Dựng lại</span>}
          {job.kind === "append" && <span className="badge">Dịch thêm</span>}
        </strong>
        <span className={job.phase === "error" ? "warn small" : "muted small"} role="status">
          {jobStatus(job)}
        </span>
        {active && <progress max={100} value={known ? job.percent : undefined} aria-label={`Tiến độ ${baseName(job.pdf)}`} />}
      </div>
      <div className="row">
        {job.phase === "done" && <button onClick={() => onOpen(job.pdf)}>Mở</button>}
        {(job.phase === "starting" || job.phase === "running") && (
          <button className="danger" onClick={() => onCancel(job.id)}>
            Hủy
          </button>
        )}
        {job.phase === "waiting" && <button onClick={() => onCancel(job.id)}>Bỏ khỏi hàng đợi</button>}
        {!active && job.phase !== "waiting" && (
          <button onClick={() => onRemove(job.id)} aria-label={`Bỏ ${baseName(job.pdf)} khỏi danh sách hàng đợi`}>
            Bỏ khỏi danh sách
          </button>
        )}
      </div>
    </li>
  );
}
