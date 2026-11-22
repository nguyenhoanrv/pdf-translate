import { useEffect, useState } from "react";
import { docJob, useAppState } from "../state/store";
import { STAGE_LABELS } from "../translate/client";

function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Tiến độ của lõi đang chạy trên tài liệu đang mở (dịch hoặc dựng lại). Job của tài liệu khác hiện trong Thư viện. */
export function ProgressBar() {
  const job = docJob(useAppState());
  const [now, setNow] = useState(Date.now());
  const active = job !== null;
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [active]);
  if (!job) return null;

  const rebuild = job.kind === "rebuild";
  const label =
    job.phase === "cancelling"
      ? rebuild
        ? "Đang dừng dựng lại…"
        : "Đang dừng việc dịch…"
      : job.phase === "starting" || !job.stage
        ? "Đang khởi động lõi dịch…"
        : rebuild
          ? `Dựng lại: ${STAGE_LABELS[job.stage]}`
          : STAGE_LABELS[job.stage];
  const percent = Math.round(job.percent);
  const known = job.stage !== null && job.phase === "running";
  return (
    <div className="progress" role="status">
      <div className="progress-line">
        <strong>{label}</strong>
        {known && <span>{percent}%</span>}
        <span className="muted">{job.startedAt ? formatElapsed(now - job.startedAt) : ""}</span>
      </div>
      <progress max={100} value={known ? job.percent : undefined} />
      {known && job.message && <div className="muted small">{job.message}</div>}
    </div>
  );
}
