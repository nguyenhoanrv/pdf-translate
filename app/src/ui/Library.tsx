import { Search } from "lucide-react";
import { useMemo } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Progress } from "@/components/ui/progress";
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
  // ô lọc: không có gì để gửi, chỉ lọc ngay khi gõ
  const { control } = useForm({ defaultValues: { query: "" } });
  const query = useWatch({ control, name: "query" });
  const shown = useMemo(() => filterLibrary(recents, query), [recents, query]);

  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center gap-6 overflow-auto bg-background p-8">
      <Empty className="flex-none">
        <EmptyHeader>
          <EmptyTitle>PDF Translate</EmptyTitle>
          <EmptyDescription>Mở một PDF tiếng Anh hoặc kéo thả vào cửa sổ này. Chọn hay thả nhiều file thì chúng được dịch lần lượt.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={onPick}>Mở PDF…</Button>
        </EmptyContent>
      </Empty>

      {queue.jobs.length > 0 && (
        <section className="flex w-full max-w-3xl flex-col gap-2" aria-label="Hàng đợi dịch">
          <h2 className="text-base font-medium">Hàng đợi dịch</h2>
          <ul className="flex flex-col divide-y rounded-lg border">
            {queue.jobs.map((job) => (
              <QueueItem key={job.id} job={job} onOpen={onOpen} onCancel={onCancelJob} onRemove={onRemoveJob} />
            ))}
          </ul>
        </section>
      )}

      {recents.length > 0 && (
        <section className="flex w-full max-w-3xl flex-col gap-2" aria-label="Thư viện">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-medium">Thư viện</h2>
            <Controller
              name="query"
              control={control}
              render={({ field }) => (
                <InputGroup className="w-64">
                  <InputGroupInput type="search" placeholder="Tìm theo tên file" aria-label="Tìm theo tên file" {...field} />
                  <InputGroupAddon>
                    <Search />
                  </InputGroupAddon>
                </InputGroup>
              )}
            />
          </div>
          {shown.length === 0 && <p className="text-sm text-muted-foreground">Không có tài liệu nào có tên khớp "{query.trim()}".</p>}
          <ul className="flex flex-col divide-y rounded-lg border">
            {shown.map((r) => (
              <li key={r.pdf} data-missing={r.pdf_exists ? undefined : "true"} className={`flex items-center justify-between gap-4 px-3 py-2 ${r.pdf_exists ? "" : "opacity-60"}`}>
                <div className="flex min-w-0 flex-col">
                  <strong className="truncate" title={r.pdf}>
                    {baseName(r.pdf)}
                  </strong>
                  <span className="text-xs text-muted-foreground">{[formatDate(r.date), describeRecent(r)].filter(Boolean).join(" · ")}</span>
                  {!r.pdf_exists && <span className="text-xs text-destructive">Không tìm thấy file gốc. Có thể bạn đã dời hoặc xóa nó.</span>}
                  {r.pdf_exists && !r.outputs_exist && <span className="text-xs text-destructive">Thiếu file kết quả. Mở lại để dịch lại.</span>}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button variant="outline" size="sm" onClick={() => onOpen(r.pdf)} disabled={!r.pdf_exists}>
                    {r.outputs_exist ? "Mở" : "Mở để dịch lại"}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => onForget(r.pdf)} aria-label={`Quên ${baseName(r.pdf)}`} title="Bỏ khỏi thư viện (không xóa file)">
                    Quên
                  </Button>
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
    <li className="flex items-center justify-between gap-4 px-3 py-2">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <strong className="flex items-center gap-2 truncate" title={job.pdf}>
          {baseName(job.pdf)}
          {job.kind === "rebuild" && <Badge variant="secondary">Dựng lại</Badge>}
          {job.kind === "append" && <Badge variant="secondary">Dịch thêm</Badge>}
        </strong>
        <span className={job.phase === "error" ? "text-xs text-destructive" : "text-xs text-muted-foreground"} role="status">
          {jobStatus(job)}
        </span>
        {active && <Progress value={known ? job.percent : null} aria-label={`Tiến độ ${baseName(job.pdf)}`} />}
      </div>
      <div className="flex shrink-0 gap-2">
        {job.phase === "done" && (
          <Button variant="outline" size="sm" onClick={() => onOpen(job.pdf)}>
            Mở
          </Button>
        )}
        {(job.phase === "starting" || job.phase === "running") && (
          <Button variant="destructive" size="sm" onClick={() => onCancel(job.id)}>
            Hủy
          </Button>
        )}
        {job.phase === "waiting" && (
          <Button variant="outline" size="sm" onClick={() => onCancel(job.id)}>
            Bỏ khỏi hàng đợi
          </Button>
        )}
        {!active && job.phase !== "waiting" && (
          <Button variant="ghost" size="sm" onClick={() => onRemove(job.id)} aria-label={`Bỏ ${baseName(job.pdf)} khỏi danh sách hàng đợi`}>
            Bỏ khỏi danh sách
          </Button>
        )}
      </div>
    </li>
  );
}
