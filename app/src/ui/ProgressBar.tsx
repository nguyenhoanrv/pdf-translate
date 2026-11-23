import { useEffect, useState } from "react";
import { Progress } from "@/components/ui/progress";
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

  const verb = job.kind === "rebuild" ? "Dựng lại" : job.kind === "append" ? "Dịch thêm" : null;
  const label =
    job.phase === "cancelling"
      ? job.kind === "rebuild"
        ? "Đang dừng dựng lại…"
        : job.kind === "append"
          ? "Đang dừng dịch thêm…"
          : "Đang dừng việc dịch…"
      : job.phase === "starting" || !job.stage
        ? "Đang khởi động lõi dịch…"
        : verb
          ? `${verb}: ${STAGE_LABELS[job.stage]}`
          : STAGE_LABELS[job.stage];
  const percent = Math.round(job.percent);
  const known = job.stage !== null && job.phase === "running";
  return (
    <div className="flex flex-col gap-1 border-b px-3 py-2" role="status">
      <div className="flex items-baseline gap-2 text-sm">
        <strong>{label}</strong>
        {known && <span>{percent}%</span>}
        <span className="text-muted-foreground">{job.startedAt ? formatElapsed(now - job.startedAt) : ""}</span>
      </div>
      <Progress value={known ? job.percent : null} aria-label={label} />
      {known && job.message && <div className="text-xs text-muted-foreground">{job.message}</div>}
    </div>
  );
}
