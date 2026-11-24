import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { NarrowPane } from "../shell/title-bar";

interface Props {
  side: NarrowPane;
  /** Một khung (cửa sổ ≤760px có bản dịch): thay chữ bên phải bằng gợi ý vuốt và hai chấm chỉ khung đang xem. */
  single: boolean;
  /** Chữ bên phải: tên file (bản gốc) hay "model · ngày dịch" (bản dịch). */
  detail: string | null;
  /** Chế độ Tập trung: đầu khung mờ đi, rê chuột vào khung thì hiện lại. */
  focus?: boolean;
}

const LABEL: Record<NarrowPane, { tag: string; name: string; hint: string }> = {
  src: { tag: "EN", name: "Bản gốc", hint: "Vuốt sang trái để xem bản dịch" },
  dst: { tag: "VI", name: "Bản dịch", hint: "Vuốt sang phải để xem bản gốc" },
};

/** Đầu khung đọc: nhãn ngôn ngữ và tên khung, bên phải là tên file hay model và ngày dịch. */
export function PaneHead({ side, single, detail, focus = false }: Props) {
  const { tag, name, hint } = LABEL[side];
  return (
    <div
      className={cn(
        "flex h-9 shrink-0 items-center justify-between gap-2 px-4 text-xs text-muted-foreground",
        focus && "opacity-0 transition-opacity group-hover/pane:opacity-100 motion-reduce:transition-none",
      )}
    >
      <span className="inline-flex shrink-0 items-center gap-2 font-semibold text-foreground/80">
        <Badge variant={side === "dst" ? "default" : "secondary"} className="font-mono">
          {tag}
        </Badge>
        {name}
      </span>
      {single ? (
        <span className="inline-flex items-center gap-2 whitespace-nowrap" aria-hidden="true">
          {hint}
          <span className="inline-flex gap-1">
            {(["src", "dst"] as const).map((s) => (
              <i key={s} data-on={s === side || undefined} className="block size-1.5 rounded-full bg-muted-foreground/30 data-on:w-4 data-on:rounded-[3px] data-on:bg-primary" />
            ))}
          </span>
        </span>
      ) : (
        detail && (
          <span className="min-w-0 truncate" title={detail}>
            {detail}
          </span>
        )
      )}
    </div>
  );
}

/** "model · ngày dịch" của bản dịch; thiếu model thì chỉ ngày. */
export function translationDetail(model: string | null | undefined, date: string | null | undefined): string | null {
  const d = date ? new Date(date) : null;
  const day = d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("vi-VN", { dateStyle: "medium" }) : null;
  const parts = [model?.trim() || null, day].filter((p): p is string => !!p);
  return parts.length ? parts.join(" · ") : null;
}
