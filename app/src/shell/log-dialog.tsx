import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { docJob, useAppState } from "../state/store";
import { defaultOutDir, joinPath } from "../translate/client";

/** Đuôi nhật ký chụp lúc lỗi (`AppError`), để xem lại sau khi job đã kết thúc. */
export interface LogSnapshot {
  tail: string[];
  logPath: string | null;
}

/** Mở thư mục chứa nhật ký trong Finder (chọn sẵn file run.log nếu có). */
export async function revealLog(logPath: string | null, pdfPath: string | null): Promise<void> {
  const target = logPath ?? (pdfPath ? joinPath(defaultOutDir(pdfPath), "run.log") : null);
  if (target) await revealItemInDir(target);
}

/**
 * Nhật ký của lõi: đang có job chạy trên tài liệu đang mở thì hiện stderr của nó và cập nhật trực tiếp; không thì hiện đuôi
 * nhật ký đã chụp lúc lỗi (`snapshot`).
 */
export function LogDialog({ open, snapshot, onClose }: { open: boolean; snapshot: LogSnapshot | null; onClose(): void }) {
  const state = useAppState();
  const job = docJob(state);
  const live = job !== null && job.stderr.length > 0;
  const lines = live ? job.stderr : (snapshot?.tail ?? []);
  const end = useRef<HTMLDivElement>(null);
  // không trả kết quả của scrollIntoView: Chrome mới trả về Promise, React coi đó là hàm dọn và sập
  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: "end" });
  }, [open, lines.length]);
  const reveal = () => {
    revealLog(live ? null : (snapshot?.logPath ?? null), state.doc?.path ?? null).catch((error) => console.warn("Không mở được thư mục nhật ký:", error));
  };
  return (
    <Dialog open={open} onOpenChange={(next) => next || onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Nhật ký lõi dịch</DialogTitle>
          <DialogDescription>{live ? "Đang chạy, nhật ký cập nhật trực tiếp." : lines.length ? `${lines.length} dòng cuối của lần chạy.` : "Chưa có dòng nhật ký nào."}</DialogDescription>
        </DialogHeader>
        <ScrollArea className="h-72 rounded-md bg-muted">
          <pre className="p-3 font-mono text-xs whitespace-pre-wrap" aria-live={live ? "polite" : undefined}>
            {lines.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
            <div ref={end} />
          </pre>
        </ScrollArea>
        <DialogFooter>
          <Button variant="outline" onClick={reveal} disabled={!snapshot?.logPath && !state.doc}>
            Mở trong Finder
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
