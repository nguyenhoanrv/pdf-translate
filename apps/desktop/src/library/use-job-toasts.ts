import { useEffect, useRef } from "react";
import type { Controller } from "../state/controller";
import { isFinishedPhase, type QueueJob } from "../state/queue";
import { toasts as appToasts, type Toasts } from "../state/toasts";
import { explainError } from "./job-view";
import { docTitle, formatUsd } from "./library-model";
import { paragraphSources } from "../state/run-cost";
import { baseName } from "../translate/client";

const DONE: Record<QueueJob["kind"], string> = { translate: "Đã dịch xong", rebuild: "Đã dựng lại xong", append: "Đã dịch thêm xong" };

/**
 * Việc trong hàng đợi kết thúc, mỗi việc một lần (kể cả khi đang ở trình đọc): xong thì toast "Đã dịch xong · X USD" có nút Mở và việc rời
 * hàng đợi; lỗi hay bị dừng thì thẻ lỗi ở lại Thư viện, kèm toast lỗi không tự tắt. Việc của tài liệu đang mở đã được store báo
 * (toast lỗi, "Đã dừng…") nên ở đây chỉ báo việc của tài liệu khác.
 */
export function useJobToasts(controller: Pick<Controller, "state" | "openPdf" | "removeJob">, toasts: Toasts = appToasts): void {
  const { state, openPdf, removeJob } = controller;
  const seen = useRef(new Set<string>());
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => {
    const { recents, doc } = latest.current;
    const titleOf = (pdf: string) => {
      const r = recents.find((x) => x.pdf === pdf);
      return r ? docTitle(r) : baseName(pdf);
    };
    for (const job of state.queue.jobs) {
      if (!isFinishedPhase(job.phase) || seen.current.has(job.id)) continue;
      seen.current.add(job.id);
      const title = titleOf(job.pdf);
      if (job.phase === "done") {
        // dựng lại: tóm tắt nguồn của đoạn (sửa tay, bộ nhớ dịch, gọi LLM) từ `proxy_stats`
        const sources = job.kind === "rebuild" && job.result ? paragraphSources(job.result) : "";
        toasts.show(`${DONE[job.kind]} · ${formatUsd(job.costUsd)}`, { description: sources ? `${title} · ${sources}` : title, action: { label: "Mở", onClick: () => openPdf(job.pdf) } });
        removeJob(job.id);
        continue;
      }
      if (doc?.path === job.pdf) continue;
      const why = explainError(job);
      if (job.phase === "cancelled") toasts.show(`Đã dừng dịch “${title}”`, { description: why.hint });
      else toasts.error(`Dịch “${title}” không thành công`, { description: `${why.title}. ${why.hint}` });
    }
  }, [state.queue.jobs, openPdf, removeJob, toasts]);
}
