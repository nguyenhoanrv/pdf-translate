import { useState } from "react";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ParagraphMap } from "../pdf/parmap";
import type { PendingChanges } from "../state/edits";

interface Props {
  pending: PendingChanges;
  /** Lõi đang chạy trên tài liệu này (thanh tiến độ đang hiện): thanh này ẩn. */
  running: boolean;
  /** Đã có lần dịch hay dựng lại chờ trong hàng đợi cho tài liệu này. */
  queued: boolean;
  onRebuild(): void;
}

/** Mô tả các thay đổi, ví dụ "2 đoạn sửa tay, 1 thuật ngữ". */
export function describePending(p: PendingChanges): string {
  const parts: string[] = [];
  if (p.edited.length) parts.push(`${p.edited.length} đoạn sửa tay`);
  if (p.restored.length) parts.push(`${p.restored.length} đoạn khôi phục bản máy dịch`);
  if (p.terms.length) parts.push(`${p.terms.length} thuật ngữ`);
  return parts.join(", ");
}

/** Thanh trên: "Có N thay đổi chưa dựng lại" kèm nút Dựng lại. */
export function ChangesBar({ pending, running, queued, onRebuild }: Props) {
  if (running || (pending.total === 0 && !queued)) return null;
  return (
    <Alert role="status" className="border-amber-500">
      <AlertDescription className="pr-24">
        {queued ? (
          "Đã xếp dựng lại vào hàng đợi; nó chạy ngay khi file đang dịch xong."
        ) : (
          <>
            <strong>Có {pending.total} thay đổi chưa dựng lại</strong> <span>({describePending(pending)})</span>
          </>
        )}
      </AlertDescription>
      <AlertAction>
        <Button size="xs" onClick={onRebuild} disabled={queued} title="Dựng lại PDF dịch với chỗ sửa; chỉ đoạn chứa thuật ngữ đã sửa mới gọi LLM">
          Dựng lại
        </Button>
      </AlertAction>
    </Alert>
  );
}

interface RejectedProps {
  rejected: ReadonlyMap<string, string>;
  map: ParagraphMap | null;
  onShow(id: string): void;
  onEdit(id: string): void;
}

/** Bản sửa bị chốt chặn của lõi từ chối ở lần chạy gần nhất: đoạn đó đang dùng bản máy dịch. */
export function RejectedBanner({ rejected, map, onShow, onEdit }: RejectedProps) {
  const [hidden, setHidden] = useState<string>("");
  const key = [...rejected].map(([id, r]) => `${id}:${r}`).join("|");
  if (!rejected.size || hidden === key) return null;
  return (
    <Alert variant="destructive" role="alert">
      <AlertTitle>{rejected.size} bản sửa bị lõi từ chối, các đoạn đó đang dùng bản máy dịch</AlertTitle>
      <AlertAction>
        <Button variant="ghost" size="xs" onClick={() => setHidden(key)} aria-label="Đóng thông báo">
          Đóng
        </Button>
      </AlertAction>
      <AlertDescription>
        <ul className="flex flex-col gap-1">
          {[...rejected].slice(0, 8).map(([id, reason]) => {
            const p = map?.byId(id);
            return (
              <li key={id} className="flex items-center gap-2">
                <span>
                  {p ? `Trang ${p.page}` : `Đoạn ${id}`}: {reason}
                </span>
                {p && (
                  <>
                    <Button variant="outline" size="xs" onClick={() => onShow(id)}>
                      Xem
                    </Button>
                    <Button variant="outline" size="xs" onClick={() => onEdit(id)}>
                      Sửa
                    </Button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {rejected.size > 8 && <p className="text-xs">và {rejected.size - 8} đoạn khác.</p>}
      </AlertDescription>
    </Alert>
  );
}
