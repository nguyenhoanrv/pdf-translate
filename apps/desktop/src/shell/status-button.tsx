import { CircleAlert, Hourglass, RefreshCw, Unlink } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import type { ParagraphMap } from "../pdf/parmap";
import type { QueueJob } from "../state/queue";
import { formatDuration, formatUsd } from "../state/run-cost";
import type { AppState } from "../state/store";
import { STAGE_LABELS } from "../translate/client";

/** Dạng của nút trạng thái trên thanh tiêu đề, theo thứ tự ưu tiên giảm dần. */
export type StatusView =
  | { kind: "busy"; job: QueueJob }
  | { kind: "queued"; job: QueueJob }
  | { kind: "rejected"; count: number; firstId: string }
  | { kind: "rebuild"; count: number }
  | { kind: "nolink"; reason: string }
  | null;

export interface StatusInput {
  /** Job đang chạy trên tài liệu đang mở (dịch, dịch thêm hay dựng lại). */
  job: QueueJob | null;
  /** Job đang chờ trong hàng đợi cho tài liệu đang mở. */
  waiting: QueueJob | null;
  /** Chỗ sửa bị lõi từ chối ở lần chạy gần nhất (mã đoạn → lý do). */
  rejected: ReadonlyMap<string, string>;
  map: ParagraphMap | null;
  /** Số chỗ sửa chưa dựng lại. */
  pending: number;
  /** Bản đồ đoạn mới đang nạp sau khi dựng lại: số đếm theo bản đồ cũ có thể sai, nên chưa hiện "Dựng lại". */
  mapLoading: boolean;
  /** Lý do làm sáng chéo đang tắt (bản dịch không có bản đồ đoạn hay file hỏng); null khi bật. */
  linkOff?: string | null;
}

/** Bản dịch đang mở ở hai khung mà không có bản đồ đoạn (`paragraph_map_error` của lõi, hay file hỏng): lý do để nút trạng thái nêu. */
export function linkOffReason(state: Pick<AppState, "translation" | "parmap" | "view">): string | null {
  const { translation, parmap, view } = state;
  if (!translation?.mono || view !== "split" || (parmap.status !== "missing" && parmap.status !== "error")) return null;
  if (parmap.status === "error") return `Không đọc được bản đồ đoạn (paragraphs.json)${parmap.error ? `: ${parmap.error}` : "."}`;
  return translation.result.paragraph_map_error ? `Lõi không dựng được bản đồ đoạn: ${translation.result.paragraph_map_error}` : "Bản dịch này không có bản đồ đoạn (paragraphs.json).";
}

/** Đoạn bị từ chối đứng đầu tài liệu (theo trang, rồi theo thứ tự trong bản đồ). */
function firstRejected(rejected: ReadonlyMap<string, string>, map: ParagraphMap | null): string {
  const ids = [...rejected.keys()];
  const page = (id: string) => map?.byId(id)?.page ?? Number.POSITIVE_INFINITY;
  return ids.reduce((best, id) => (page(id) < page(best) ? id : best), ids[0]);
}

/** Đang dịch hay dựng lại bài này > dựng lại đã xếp hàng > chỗ sửa bị từ chối > "Dựng lại · N" > làm sáng chéo đang tắt. */
export function statusOf({ job, waiting, rejected, map, pending, mapLoading, linkOff = null }: StatusInput): StatusView {
  if (job) return { kind: "busy", job };
  if (waiting) return { kind: "queued", job: waiting };
  if (rejected.size) return { kind: "rejected", count: rejected.size, firstId: firstRejected(rejected, map) };
  if (pending > 0 && !mapLoading) return { kind: "rebuild", count: pending };
  if (linkOff) return { kind: "nolink", reason: linkOff };
  return null;
}

const VERB: Record<QueueJob["kind"], string> = { translate: "Đang dịch", append: "Đang dịch thêm", rebuild: "Đang dựng lại" };

/** Tên bước và phần trăm; null khi lõi chưa báo bước nào. */
function stageOf(job: QueueJob): { label: string; percent: number | null } {
  if (job.phase === "cancelling") return { label: "Đang dừng…", percent: null };
  if (job.phase !== "running" || !job.stage) return { label: "Đang khởi động lõi dịch…", percent: null };
  return { label: STAGE_LABELS[job.stage], percent: Math.round(job.percent) };
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

interface Props {
  view: StatusView;
  onStop(): void;
  onUnqueue(id: string): void;
  onShowRejected(id: string): void;
  onRebuild(): void;
  onShowLog(): void;
}

/** Nhãn dài (ẩn ở cửa sổ ≤760px) và số ngắn (chỉ hiện ở cửa sổ ≤760px). */
function Label({ long, short }: { long: string; short?: string | number }) {
  return (
    <>
      <span className="max-[760px]:hidden">{long}</span>
      {short !== undefined && <span className="hidden tabular-nums max-[760px]:inline">{short}</span>}
    </>
  );
}

function BusyStatus({ job, onStop, onShowLog }: { job: QueueJob; onStop(): void; onShowLog(): void }) {
  const now = useNow(true);
  const { label, percent } = stageOf(job);
  const verb = VERB[job.kind];
  const summary = percent === null ? `${verb}: ${label}` : `${verb}: ${label} ${percent}%`;
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="secondary" aria-label={`${summary}. Bấm để xem chi tiết`} />}>
        <span className="max-[760px]:hidden">{verb}</span>
        <Progress value={percent} className="w-16 max-[760px]:w-10" aria-hidden />
        <span className="font-mono text-xs tabular-nums">{percent === null ? "…" : `${percent}%`}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <PopoverHeader>
          <PopoverTitle>{verb}</PopoverTitle>
          <PopoverDescription>
            {label}
            {percent !== null && ` · ${percent}%`}
          </PopoverDescription>
        </PopoverHeader>
        <Progress value={percent} aria-label={summary} />
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
          {job.startedAt !== null && (
            <>
              <dt className="text-muted-foreground">Đã chạy</dt>
              <dd className="font-mono tabular-nums">{formatDuration(Math.max(0, (now - job.startedAt) / 1000))}</dd>
            </>
          )}
          {job.costUsd !== null && (
            <>
              <dt className="text-muted-foreground">Đã tốn</dt>
              <dd className="font-mono tabular-nums">≈ {formatUsd(job.costUsd)}</dd>
            </>
          )}
        </dl>
        {job.message && <p className="text-[13px] text-muted-foreground">{job.message}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onShowLog}>
            Xem nhật ký
          </Button>
          <Button variant="destructive" size="sm" onClick={onStop} disabled={job.phase === "cancelling"}>
            {job.phase === "cancelling" ? "Đang dừng…" : "Dừng"}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function QueuedStatus({ job, onUnqueue }: { job: QueueJob; onUnqueue(id: string): void }) {
  const text = job.kind === "rebuild" ? "Dựng lại đã xếp hàng" : job.kind === "append" ? "Dịch thêm đã xếp hàng" : "Đã xếp hàng dịch";
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="secondary" aria-label={`${text}. Bấm để xem chi tiết`} />}>
        <Hourglass />
        <Label long={text} />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <PopoverHeader>
          <PopoverTitle>{text}</PopoverTitle>
          <PopoverDescription>Việc này chạy khi file đang dịch xong. Xem cả hàng đợi trong Thư viện.</PopoverDescription>
        </PopoverHeader>
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={() => onUnqueue(job.id)}>
            Bỏ khỏi hàng đợi
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Nút trạng thái của tài liệu đang mở; không hiện gì khi không có việc gì cần báo. */
export function StatusButton({ view, onStop, onUnqueue, onShowRejected, onRebuild, onShowLog }: Props) {
  if (!view) return null;
  switch (view.kind) {
    case "busy":
      return <BusyStatus job={view.job} onStop={onStop} onShowLog={onShowLog} />;
    case "queued":
      return <QueuedStatus job={view.job} onUnqueue={onUnqueue} />;
    case "rejected": {
      const text = `${view.count} chỗ sửa bị từ chối`;
      return (
        <Button variant="ghost" className="text-destructive" onClick={() => onShowRejected(view.firstId)} aria-label={`${text}. Bấm để tới đoạn đầu tiên`} title="Lõi dịch không nhận chỗ sửa này. Bấm để tới đoạn đó.">
          <CircleAlert />
          <Label long={text} short={view.count} />
        </Button>
      );
    }
    case "nolink":
      return (
        <Popover>
          <PopoverTrigger render={<Button variant="ghost" className="text-muted-foreground" aria-label="Làm sáng chéo đang tắt. Bấm để xem lý do" />}>
            <Unlink />
            <Label long="Làm sáng chéo đang tắt" />
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80">
            <PopoverHeader>
              <PopoverTitle>Làm sáng chéo đang tắt</PopoverTitle>
              <PopoverDescription>{view.reason}</PopoverDescription>
            </PopoverHeader>
            <p className="text-[13px] text-muted-foreground">Bản dịch vẫn đọc được. Highlight, Giải thích và Chat vẫn dùng được; dịch lại để bật làm sáng chéo.</p>
          </PopoverContent>
        </Popover>
      );
    case "rebuild": {
      const text = `Dựng lại · ${view.count}`;
      return (
        <Button variant="secondary" onClick={onRebuild} aria-label={`${text} chỗ sửa chưa áp vào PDF`} title="Xem lại các chỗ sửa rồi dựng lại PDF dịch; chỉ đoạn chứa thuật ngữ đã sửa mới gọi LLM">
          <RefreshCw />
          <Label long={text} short={view.count} />
        </Button>
      );
    }
  }
}
