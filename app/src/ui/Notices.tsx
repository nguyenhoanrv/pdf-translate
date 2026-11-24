import { ChevronDown } from "lucide-react";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ScrollArea } from "@/components/ui/scroll-area";
import { docJob, useAppState, useDispatch } from "../state/store";
import { describeRecent, formatDate } from "../state/library";
import { revealLog } from "./LogPanel";
import { costRows, summarizeCost } from "../state/run-cost";

export const INSTALL_COMMAND = "uv tool install --from /đường/dẫn/tới/pdf-translate pdf-translate";

/** Báo lỗi cuối cùng của lần dịch (hoặc lỗi mở file) kèm 20 dòng nhật ký cuối và nút mở nhật ký. */
/** Chi tiết thu gọn: nút mở rộng và nội dung dạng `pre` cuộn được. */
export function Details({ summary, children }: { summary: string; children: string }) {
  return (
    <Collapsible>
      <CollapsibleTrigger render={<Button variant="ghost" size="xs" />}>
        <ChevronDown />
        {summary}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ScrollArea className="mt-1 max-h-40 rounded-md border">
          <pre className="p-2 text-xs whitespace-pre-wrap">{children}</pre>
        </ScrollArea>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Báo lỗi cuối cùng của lần dịch (hoặc lỗi mở file) kèm 20 dòng nhật ký cuối và nút mở nhật ký. */
export function ErrorBanner() {
  const { error, doc } = useAppState();
  const dispatch = useDispatch();
  if (!error) return null;
  return (
    <Alert variant="destructive" role="alert">
      <AlertTitle>Không thực hiện được</AlertTitle>
      <AlertAction>
        <Button variant="ghost" size="xs" onClick={() => dispatch({ type: "dismiss_error" })} aria-label="Đóng thông báo">
          Đóng
        </Button>
      </AlertAction>
      <AlertDescription className="flex flex-col gap-2">
        <p>{error.message}</p>
        {error.tail.length > 0 && <Details summary={`${error.tail.length} dòng nhật ký cuối`}>{error.tail.join("\n")}</Details>}
        {(error.logPath || doc) && error.tail.length > 0 && (
          <div>
            <Button variant="outline" size="xs" onClick={() => void revealLog(error.logPath, doc?.path ?? null)}>
              Mở nhật ký trong Finder
            </Button>
          </div>
        )}
      </AlertDescription>
    </Alert>
  );
}

/** Thông báo bền có nút đóng (không tự mất). */
function InlineNotice({ role = "status", children, onClose, closeLabel }: { role?: "status" | "alert"; children: React.ReactNode; onClose?: () => void; closeLabel?: string }) {
  return (
    <Alert role={role}>
      <AlertDescription className={onClose ? "pr-14" : undefined}>{children}</AlertDescription>
      {onClose && (
        <AlertAction>
          <Button variant="ghost" size="xs" onClick={onClose} aria-label={closeLabel}>
            Đóng
          </Button>
        </AlertAction>
      )}
    </Alert>
  );
}

export function NoticeBanner() {
  const { notice } = useAppState();
  const dispatch = useDispatch();
  return notice ? (
    <InlineNotice onClose={() => dispatch({ type: "dismiss_notice" })} closeLabel="Đóng thông báo">
      {notice}
    </InlineNotice>
  ) : null;
}

/** Bản dịch cũ chưa có bản đồ đoạn: làm sáng chéo tắt; gợi ý dịch lại để bật. */
export function ParmapHint() {
  const state = useAppState();
  const { parmap, translation, view } = state;
  const dispatch = useDispatch();
  if (!translation?.mono || view !== "split" || docJob(state) || parmap.hintHidden) return null;
  if (parmap.status !== "missing" && parmap.status !== "error") return null;
  return (
    <InlineNotice onClose={() => dispatch({ type: "parmap_hint_hidden" })} closeLabel="Đóng gợi ý">
      {parmap.status === "missing" ? "Bản dịch này làm từ phiên bản cũ, chưa có bản đồ đoạn nên chưa làm sáng chéo được giữa hai bên." : "Không đọc được bản đồ đoạn (paragraphs.json), nên làm sáng chéo đang tắt."} Dịch lại để bật.
      Highlight, Explain và Chat vẫn dùng được.
    </InlineNotice>
  );
}

/** Hiện khi không tìm thấy lõi dịch: giải thích và lệnh cài để sao chép. */
export function CoreMissing({ onRecheck }: { onRecheck(): void }) {
  const { core } = useAppState();
  if (core.status !== "missing") return null;
  return (
    <Alert variant="destructive" role="alert">
      <AlertTitle>Chưa tìm thấy lõi dịch pdf-translate</AlertTitle>
      <AlertDescription className="flex flex-col gap-2">
        <p>Bạn vẫn đọc được PDF, nhưng chưa dịch được. Cài lõi bằng lệnh sau rồi bấm Kiểm tra lại:</p>
        <code className="rounded-md bg-muted px-2 py-1 text-xs break-all text-foreground">{INSTALL_COMMAND}</code>
        <div className="flex gap-2">
          <Button variant="outline" size="xs" onClick={() => void navigator.clipboard.writeText(INSTALL_COMMAND)}>
            Sao chép lệnh
          </Button>
          <Button variant="outline" size="xs" onClick={onRecheck}>
            Kiểm tra lại
          </Button>
        </div>
        {core.error && <Details summary="Chi tiết">{core.error}</Details>}
      </AlertDescription>
    </Alert>
  );
}

/** Hai file của cuốn sách dịch dần không cùng một lần ghi (app hay máy bị tắt đột ngột lúc lõi đang đổi chỗ file): bản đồ đoạn có thể lệch với PDF. */
export function bookRevMismatch(result: { book_rev?: number } | undefined, file: { book_rev?: number } | undefined): boolean {
  return !!result && !!file && (result.book_rev ?? 0) !== (file.book_rev ?? 0);
}

export function BookRevWarning() {
  const state = useAppState();
  const { translation, parmap } = state;
  if (!translation || docJob(state) || parmap.status !== "ready" || !bookRevMismatch(translation.result, parmap.map?.file)) return null;
  return (
    <InlineNotice role="alert">
      Bản dịch và bản đồ đoạn không cùng một lần ghi (có thể app bị tắt đột ngột lúc đang dịch thêm), nên làm sáng chéo có thể lệch. Hãy bấm Dựng lại để đồng bộ lại; trước đó chưa dịch thêm được.
    </InlineNotice>
  );
}

/** Thanh thông tin về bản dịch đang mở: ngày dịch, model, các trang đã dịch, tiền và token (bấm để xem từng lượt). */
export function InfoBar() {
  const state = useAppState();
  const { translation } = state;
  if (!translation || docJob(state)) return null;
  const { result, date } = translation;
  const detail = describeRecent({ model: result.model ?? null, pages: result.pages ?? null, total_pages: result.total_pages ?? null });
  const cost = summarizeCost(result);
  const rows = costRows(result);
  return (
    <div className="flex flex-wrap items-start gap-x-2 border-b px-3 py-1.5 text-sm text-muted-foreground" role="status">
      <span>
        Đã dịch {formatDate(date)}
        {detail && ` · ${detail}`}
      </span>
      {cost && (
        <Collapsible>
          <CollapsibleTrigger render={<Button variant="ghost" size="xs" />}>
            <ChevronDown />
            {cost}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-xs">
              {rows.map((row) => (
                <div key={row.label} className="col-span-2 grid grid-cols-subgrid">
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-1 text-xs">Số tiền do nhà cung cấp báo, là ước tính.</p>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
