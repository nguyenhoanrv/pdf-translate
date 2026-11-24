import { zodResolver } from "@hookform/resolvers/zod";
import { Download, ExternalLink, Pencil, Trash2 } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import type { Reader } from "../pdf/reader";
import { MAX_NOTE, sortHighlights, type NotesStore } from "../state/notes";
import { useAppState } from "../state/store";
import type { ExportReport } from "../translate/client";
import type { Highlight } from "../translate/sidecar";
import { SafeMarkdown } from "../reader/safe-markdown";

const EMPTY = { status: "loading" as const, items: [] as Highlight[], error: null };
const none = () => () => undefined;

export const useNotes = (store: NotesStore | null) => useSyncExternalStore(store?.subscribe ?? none, store?.getSnapshot ?? (() => EMPTY));

interface NotesTabProps {
  store: NotesStore | null;
  reader: Reader | null;
  onExport?(side: "src" | "dst"): Promise<ExportReport | null>;
  onOpenExported?(path: string): Promise<void>;
}

/** Tab Ghi chú: các highlight xếp theo trang; bấm để nhảy tới; sửa ghi chú ngay tại chỗ; xóa; xuất ra PDF có annotation. */
export function NotesTab({ store, reader, onExport, onOpenExported }: NotesTabProps) {
  const snap = useNotes(store);
  const list = useMemo(() => sortHighlights(snap.items), [snap.items]);
  const [editing, setEditing] = useState<string | null>(null);

  if (!store) return <p className="p-3 text-sm text-muted-foreground">Dịch tài liệu để highlight và ghi chú.</p>;
  if (snap.status === "loading") return <p className="p-3 text-sm text-muted-foreground">Đang đọc…</p>;
  if (snap.status === "broken") return <p className="p-3 text-sm">{snap.error}</p>;
  if (!list.length) return <p className="p-3 text-sm text-muted-foreground">Chưa có highlight. Bôi đen chữ ở bản gốc hoặc bản dịch rồi bấm Highlight.</p>;

  return (
    <>
    {onExport && <ExportNotes onExport={onExport} onOpenExported={onOpenExported} />}
    <ul className="flex flex-col divide-y" aria-label="Highlight và ghi chú">
      {list.map((h) => (
        <NoteItem
          key={h.id}
          h={h}
          editing={editing === h.id}
          onGo={() => {
            if (!reader?.overlay.revealHighlight(h)) reader?.goToPage(h.page);
          }}
          onEdit={() => setEditing(h.id)}
          onSave={(note) => {
            store.setNote(h.id, note);
            setEditing(null);
          }}
          onCancel={() => setEditing(null)}
          onDelete={() => {
            if (editing === h.id) setEditing(null);
            store.remove(h.id);
          }}
        />
      ))}
    </ul>
    </>
  );
}

type ExportState = { kind: "idle" } | { kind: "busy" } | { kind: "done"; report: ExportReport } | { kind: "error"; message: string };

const exportSchema = z.object({ side: z.enum(["src", "dst"]) });

/**
 * "Xuất ghi chú…": chọn bên (bản gốc hay bản dịch), rồi nơi lưu bằng hộp thoại của macOS; lõi ghi PDF có highlight và
 * ghi chú dạng annotation. Hiện số annotation, các highlight bị bỏ qua kèm lý do, và nút mở file bằng Preview.
 */
export function ExportNotes({ onExport, onOpenExported }: { onExport(side: "src" | "dst"): Promise<ExportReport | null>; onOpenExported?(path: string): Promise<void> }) {
  const { translation } = useAppState();
  const [open, setOpen] = useState(false);
  const [st, setSt] = useState<ExportState>({ kind: "idle" });
  const { control, handleSubmit } = useForm({ resolver: zodResolver(exportSchema), defaultValues: { side: "src" as const } });
  const hasMono = !!translation?.mono;
  const run = handleSubmit(async ({ side }) => {
    setSt({ kind: "busy" });
    try {
      const report = await onExport(side);
      setSt(report ? { kind: "done", report } : { kind: "idle" });
    } catch (error) {
      setSt({ kind: "error", message: error instanceof Error ? error.message : String(error) });
    }
  });
  if (!open)
    return (
      <div className="flex p-3">
        <Button variant="outline" size="sm" onClick={() => setOpen(true)} title="Lưu highlight và ghi chú vào một PDF để mở bằng Preview">
          <Download />
          Xuất ghi chú…
        </Button>
      </div>
    );
  return (
    <form className="flex flex-col gap-2 border-b p-3" role="group" aria-label="Xuất ghi chú" onSubmit={run}>
      <Controller
        name="side"
        control={control}
        render={({ field }) => (
          <Field>
            <RadioGroup className="flex w-auto gap-4" aria-label="Xuất lên bản nào" value={field.value} onValueChange={field.onChange}>
              <div className="flex items-center gap-1.5">
                <RadioGroupItem id="export-side-src" value="src" />
                <Label htmlFor="export-side-src">Bản gốc</Label>
              </div>
              <div className="flex items-center gap-1.5" title={hasMono ? undefined : "Bản dịch này không có PDF chỉ tiếng Việt"}>
                <RadioGroupItem id="export-side-dst" value="dst" disabled={!hasMono} />
                <Label htmlFor="export-side-dst">Bản dịch</Label>
              </div>
            </RadioGroup>
            <FieldDescription>Highlight làm ở bên kia được xuất thành highlight cả đoạn tương ứng.</FieldDescription>
          </Field>
        )}
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={st.kind === "busy"}>
          {st.kind === "busy" ? "Đang xuất…" : "Chọn nơi lưu…"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setOpen(false);
            setSt({ kind: "idle" });
          }}
        >
          Đóng
        </Button>
      </div>
      {st.kind === "error" && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{st.message}</AlertDescription>
        </Alert>
      )}
      {st.kind === "done" && (
        <Alert role="status">
          <AlertDescription className="flex flex-col gap-1">
            <p>
              Đã xuất {st.report.annotations} annotation
              {st.report.skipped.length > 0 ? `, bỏ qua ${st.report.skipped.length}` : ""}.
            </p>
            {st.report.skipped.length > 0 && (
              <ul className="list-disc pl-4 text-xs">
                {st.report.skipped.slice(0, 10).map((s) => (
                  <li key={s.id}>{s.reason}</li>
                ))}
              </ul>
            )}
            {onOpenExported && (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    void onOpenExported(st.report.out_path).catch((error) => setSt({ kind: "error", message: error instanceof Error ? error.message : String(error) }))
                  }
                >
                  <ExternalLink />
                  Mở trong Preview
                </Button>
              </div>
            )}
          </AlertDescription>
        </Alert>
      )}
    </form>
  );
}

interface ItemProps {
  h: Highlight;
  editing: boolean;
  onGo(): void;
  onEdit(): void;
  onSave(note: string): void;
  onCancel(): void;
  onDelete(): void;
}

/** Ghi chú của một highlight: tối đa MAX_NOTE ký tự; rỗng nghĩa là bỏ ghi chú. */
const noteSchema = z.object({ note: z.string().max(MAX_NOTE, `Ghi chú dài tối đa ${MAX_NOTE} ký tự`) });

/** Sửa ghi chú tại chỗ: Cmd+Enter hoặc nút Lưu để lưu, Esc hoặc nút Hủy để bỏ. */
function NoteEditor({ h, onSave, onCancel }: { h: Highlight; onSave(note: string): void; onCancel(): void }) {
  const { control, handleSubmit } = useForm({ resolver: zodResolver(noteSchema), defaultValues: { note: h.note ?? "" } });
  const save = handleSubmit((v) => onSave(v.note));
  return (
    <form className="flex flex-col gap-2" onSubmit={save}>
      <Controller
        name="note"
        control={control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <Textarea
              autoFocus
              aria-label="Ghi chú"
              placeholder="Ghi chú"
              aria-invalid={fieldState.invalid}
              {...field}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save();
                if (e.key === "Escape") {
                  e.stopPropagation();
                  onCancel();
                }
              }}
            />
            <FieldError errors={[fieldState.error]} />
          </Field>
        )}
      />
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm">
          Lưu
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          Hủy
        </Button>
        <span className="text-xs text-muted-foreground">Cmd+Enter để lưu</span>
      </div>
    </form>
  );
}

function NoteItem({ h, editing, onGo, onEdit, onSave, onCancel, onDelete }: ItemProps) {
  return (
    <li className="flex flex-col gap-2 p-3">
      <Button variant="ghost" className="h-auto flex-col items-start gap-0.5 p-1 text-left whitespace-normal" onClick={onGo} title="Nhảy tới chỗ này">
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          Tr. {h.page} · {h.side === "src" ? "Bản gốc" : "Bản dịch"}
          {h.needs_review && (
            <Badge variant="secondary" title="Bản dịch đã đổi và không còn tìm thấy chữ này; highlight đã chuyển thành cả đoạn.">
              Cần xem lại
            </Badge>
          )}
        </span>
        <span className="line-clamp-3 text-sm">{h.text || "(không có chữ)"}</span>
      </Button>
      {editing ? (
        <NoteEditor h={h} onSave={onSave} onCancel={onCancel} />
      ) : (
        <>
          {h.note && (
            <div className="text-sm" onDoubleClick={onEdit}>
              <SafeMarkdown text={h.note} />
            </div>
          )}
          <div className="flex gap-2">
            <Button variant="outline" size="xs" onClick={onEdit}>
              <Pencil />
              {h.note ? "Sửa ghi chú" : "Thêm ghi chú"}
            </Button>
            <Button variant="ghost" size="icon-xs" onClick={onDelete} aria-label={`Xóa highlight trang ${h.page}`}>
              <Trash2 />
            </Button>
          </div>
        </>
      )}
    </li>
  );
}
