import type { ReactNode } from "react";
import { cn } from "cn";

/** Đầu khung của một tab: tên tab và các nút của nó (Xuất PDF, Xóa lịch sử…). */
export function PanelHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex h-12 shrink-0 items-center justify-between gap-2 pr-2 pl-4">
      <h2 className="truncate text-sm font-semibold">{title}</h2>
      {children && <div className="flex shrink-0 items-center gap-1">{children}</div>}
    </div>
  );
}

/** Phần cuộn của tab. */
export function PanelBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("min-h-0 flex-1 overflow-y-auto px-3 pb-4", className)}>{children}</div>;
}

/** Câu giải thích nhỏ (trạng thái trống, gợi ý). */
export function PanelNote({ className, children }: { className?: string; children: ReactNode }) {
  return <p className={cn("px-1 pt-1 text-sm text-muted-foreground", className)}>{children}</p>;
}
