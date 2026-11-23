import { zodResolver } from "@hookform/resolvers/zod";
import { FolderOpen, Languages, Library, NotebookPen, PanelLeft, Settings, Square, ZoomIn, ZoomOut } from "lucide-react";
import { useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Reader } from "../pdf/reader";
import { docJob, docWaiting, useAppState, useDispatch } from "../state/store";
import { activeJob, waitingCount } from "../state/queue";
import { baseName } from "../translate/client";
import { useReaderSnapshot } from "./use-reader";

interface Props {
  reader: Reader | null;
  onOpen(): void;
  onTranslate(): void;
  onCancel(): void;
  onSettings(): void;
  onLibrary(): void;
  onUnqueue(id: string): void;
}

/** Ô "Trang": số nguyên từ 1 đến tổng số trang của khung trái. */
const pageSchema = (pages: number) =>
  z.object({
    page: z.string().superRefine((value, ctx) => {
      const n = Number(value.trim());
      if (!value.trim() || !Number.isInteger(n) || n < 1 || n > pages) ctx.addIssue({ code: "custom", message: `Nhập số từ 1 đến ${pages}` });
    }),
  });

/** Nhảy tới trang: đồng bộ với trang đang đọc (`values`), Enter để nhảy, rời ô thì trả về trang hiện tại. */
function PageJump({ reader, page, pages }: { reader: Reader | null; page: number; pages: number }) {
  const schema = useMemo(() => pageSchema(pages), [pages]);
  const current = String(page);
  const { control, handleSubmit, reset } = useForm<{ page: string }>({
    resolver: zodResolver(schema),
    values: { page: current },
    resetOptions: { keepDirtyValues: true },
  });
  return (
    <form className="flex items-center gap-1.5" onSubmit={handleSubmit((v) => reader?.goToPage(Number(v.page)), () => reset({ page: current }))}>
      <Controller
        name="page"
        control={control}
        render={({ field, fieldState }) => (
          <Field orientation="horizontal" data-invalid={fieldState.invalid} className="w-auto">
            <Label htmlFor="page-jump">Trang</Label>
            <Input
              id="page-jump"
              inputMode="numeric"
              className="h-7 w-14 text-center tabular-nums"
              aria-label="Số trang"
              aria-invalid={fieldState.invalid}
              {...field}
              onBlur={() => {
                field.onBlur();
                reset({ page: current });
              }}
            />
          </Field>
        )}
      />
      <span className="text-sm text-muted-foreground tabular-nums">/ {pages}</span>
    </form>
  );
}

export function Toolbar({ reader, onOpen, onTranslate, onCancel, onSettings, onLibrary, onUnqueue }: Props) {
  const state = useAppState();
  const { doc, translation, view, core, sidebar, queue } = state;
  const dispatch = useDispatch();
  const snap = useReaderSnapshot(reader);
  const job = docJob(state);
  const waiting = docWaiting(state);
  const inQueue = waitingCount(queue) + (activeJob(queue) ? 1 : 0);
  const hasPair = translation?.mono != null;

  return (
    <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
      <Button
        variant={sidebar.open ? "secondary" : "ghost"}
        size="sm"
        onClick={() => dispatch({ type: "set_sidebar", open: !sidebar.open })}
        aria-pressed={sidebar.open}
        disabled={!doc}
        title="Mục lục, tìm kiếm, thuật ngữ, ghi chú, chat"
      >
        <PanelLeft />
        Thanh bên
      </Button>
      {translation && (
        <Button
          variant={sidebar.open && sidebar.tab === "notes" ? "secondary" : "ghost"}
          size="sm"
          onClick={() => dispatch({ type: "set_sidebar", open: sidebar.open && sidebar.tab === "notes" ? false : true, tab: "notes" })}
          aria-pressed={sidebar.open && sidebar.tab === "notes"}
          title="Danh sách highlight và ghi chú"
        >
          <NotebookPen />
          Ghi chú
        </Button>
      )}
      {doc && (
        <Button variant="ghost" size="sm" onClick={onLibrary} title="Thư viện và hàng đợi dịch">
          <Library />
          Thư viện{inQueue > 0 ? ` · ${inQueue}` : ""}
        </Button>
      )}
      <Button variant="outline" size="sm" onClick={onOpen} title="Chọn nhiều file để dịch lần lượt">
        <FolderOpen />
        Mở PDF…
      </Button>
      {job ? (
        <Button variant="destructive" size="sm" onClick={onCancel} disabled={job.phase === "cancelling"}>
          <Square />
          {job.phase === "cancelling" ? "Đang dừng…" : "Dừng"}
        </Button>
      ) : waiting ? (
        <Button variant="outline" size="sm" onClick={() => onUnqueue(waiting.id)} title="Tài liệu này đang chờ trong hàng đợi">
          Đang chờ · Bỏ khỏi hàng đợi
        </Button>
      ) : (
        <Button size="sm" onClick={onTranslate} disabled={!doc || core.status !== "ok"} title={core.status === "ok" ? undefined : "Chưa tìm thấy lõi dịch"}>
          <Languages />
          {translation ? "Dịch lại…" : "Dịch…"}
        </Button>
      )}
      <span className="max-w-[28ch] truncate text-sm text-muted-foreground" title={doc?.path}>
        {doc ? baseName(doc.path) : "Chưa mở tài liệu"}
      </span>

      <span className="flex-1" />

      {translation?.dual && (
        <Button variant="outline" size="sm" onClick={() => dispatch({ type: "set_view", view: view === "dual" ? "split" : "dual", page: snap.page || null })}>
          {view === "dual" ? "Xem gốc và bản dịch" : "Mở bản song ngữ"}
        </Button>
      )}
      {hasPair && view === "split" && (
        <div className="flex items-center gap-1.5">
          <Checkbox id="sync-scroll" checked={snap.syncOn} onCheckedChange={(checked) => reader?.setSync(checked)} />
          <Label htmlFor="sync-scroll">Cuộn đồng bộ</Label>
        </div>
      )}
      {snap.pages > 0 && (
        <>
          <PageJump reader={reader} page={snap.page} pages={snap.pages} />
          <Button variant="ghost" size="icon-sm" onClick={() => reader?.zoomBy(-1)} aria-label="Thu nhỏ">
            <ZoomOut />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => reader?.setZoom("page-width")} title="Vừa chiều rộng">
            {Math.round(snap.scale * 100)}%
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={() => reader?.zoomBy(1)} aria-label="Phóng to">
            <ZoomIn />
          </Button>
        </>
      )}
      <Button variant="ghost" size="sm" onClick={onSettings} title="Cài đặt (Cmd+,)">
        <Settings />
        Cài đặt
      </Button>
    </header>
  );
}
