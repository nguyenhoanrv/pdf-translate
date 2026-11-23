import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { chapterOf, chapterSet, chapterStatus, type Chapter } from "../pdf/chapters";
import { count, emptySet, isEmpty, minus, parseSpec, toSpec, union, wholeDoc, type PageSet } from "../pdf/page-set";
import { translateBlocker } from "../state/settings";
import type { Settings } from "../state/store";
import type { EnvCheck } from "../translate/client";
import { baseName } from "../translate/client";
import { estimate, formatEstimate, wordsOf } from "../translate/estimate";
import type { BookView } from "./use-book-plan";

interface Props {
  open: boolean;
  settings: Settings;
  envCheck: EnvCheck | null;
  hasTranslation: boolean;
  /** Đang dịch file khác: bấm dịch thì tài liệu này được xếp vào hàng đợi. */
  queueBusy?: boolean;
  /** Chương, tập trang đã dịch và số chữ của tài liệu đang mở. */
  book: BookView;
  /** Trang mở sẵn khi hộp mở từ băng "chưa dịch" của khung bản dịch: chương chứa trang đó được chọn sẵn (không có mục lục thì điền vào ô trang). */
  preselectPage?: number | null;
  onChange(patch: Partial<Settings>): void;
  onOpenSettings(): void;
  /** Dịch cả tài liệu, hay dịch lại bản đã có (đọc ô trang của Cài đặt). */
  onStart(): void;
  /** Dịch các trang đã chọn: thêm vào bản dịch đã có, hoặc là lần dịch đầu của cuốn sách. */
  onAppend(spec: string): void;
  onClose(): void;
}

/** Cây chương thành bảng tra theo id (cả cấp 1 lẫn cấp 2 trở xuống). */
const flatten = (chapters: Chapter[]): Chapter[] => chapters.flatMap((c) => [c, ...flatten(c.children)]);

const range = (c: Chapter) => (c.start === c.end ? `tr. ${c.start}` : `tr. ${c.start}–${c.end}`);

/** Hộp thoại dịch: chọn chương (từ mục mục lục của bản gốc) hoặc gõ khoảng trang, xem ước tính rồi dịch. File cấu hình, model và lượt soát nằm trong Cài đặt; ở đây chỉ tóm tắt. */
export function TranslateOptions({ open, settings, envCheck, hasTranslation, queueBusy = false, book, preselectPage = null, onChange, onOpenSettings, onStart, onAppend, onClose }: Props) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());

  const all = useMemo(() => flatten(book.chapters), [book.chapters]);
  // Mỗi lần hộp mở: bỏ lựa chọn cũ; mở từ băng "chưa dịch" thì chọn sẵn chương chứa trang đó.
  useEffect(() => {
    if (!open) return;
    if (preselectPage === null) {
      setChosen(new Set());
      return;
    }
    const chapter = chapterOf(book.chapters, preselectPage);
    if (chapter) setChosen(new Set([chapter.id]));
    else {
      setChosen(new Set());
      onChange({ pages: String(preselectPage) });
    }
    // chỉ chạy lúc mở hộp, không chạy lại khi mục lục vừa nạp xong làm đổi `book.chapters`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, preselectPage]);
  useEffect(() => {
    if (open && preselectPage !== null && book.chapters.length && chosen.size === 0) {
      const chapter = chapterOf(book.chapters, preselectPage);
      if (chapter) setChosen(new Set([chapter.id]));
    }
    // mục lục nạp muộn hơn lúc mở hộp
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.chapters]);

  const numPages = book.numPages;
  const typedText = settings.pages.trim();
  const typed = useMemo(() => {
    if (!typedText || !numPages) return { set: emptySet, error: false };
    try {
      return { set: parseSpec(typedText, numPages), error: false };
    } catch {
      return { set: emptySet, error: true };
    }
  }, [typedText, numPages]);
  // Ô trang và "bỏ qua bộ nhớ đệm" áp ngay vào store (bọc `field.onChange`); `values` kéo giá trị từ store về form.
  // Khoảng trang kiểm bằng đúng hàm phân tích của `page-set`, cùng điều kiện với `typed.error`.
  const schema = useMemo(
    () =>
      z.object({
        pages: z.string().superRefine((value, ctx) => {
          if (!value.trim() || !numPages) return;
          try {
            parseSpec(value.trim(), numPages);
          } catch {
            ctx.addIssue({ code: "custom", message: "Khoảng trang chưa đúng." });
          }
        }),
        chapters: z.array(z.string()),
        ignoreCache: z.boolean(),
      }),
    [numPages],
  );
  const { control, handleSubmit } = useForm({
    resolver: zodResolver(schema),
    mode: "onChange",
    values: { pages: settings.pages, chapters: [...chosen], ignoreCache: settings.ignoreCache },
  });

  const selection = useMemo(() => all.filter((c) => chosen.has(c.id)).reduce((acc, c) => union(acc, chapterSet(c)), typed.set), [all, chosen, typed.set]);
  const done = useMemo(() => union(book.translated, book.queued), [book.translated, book.queued]);
  const fresh = useMemo(() => minus(selection, done), [selection, done]);
  const nothingChosen = isEmpty(selection);
  const wholeBook = !hasTranslation && nothingChosen;

  // Các trang cần đếm chữ: trang sẽ dịch, và trang của các phần đã dịch (để học hệ số); lần dịch lại thì các trang đã dịch.
  const retranslate = useMemo<PageSet>(() => {
    if (!hasTranslation || !numPages) return emptySet;
    return (book.segments.length > 1 ? book.translated : typed.set.length ? typed.set : book.translated);
  }, [hasTranslation, numPages, book.segments.length, book.translated, typed.set]);
  const segmentPages = useMemo(
    () => book.segments.map((s) => (numPages ? parseSpec(s.pages, numPages) : emptySet)),
    [book.segments, numPages],
  );
  const toEstimate = wholeBook ? wholeDoc(numPages) : fresh;
  const { request } = book;
  useEffect(() => {
    if (!open || !numPages) return;
    request(toEstimate);
    request(retranslate);
    segmentPages.forEach(request);
  }, [open, numPages, toEstimate, retranslate, segmentPages, request]);

  const model = settings.model.trim() || envCheck?.model || null;
  const estimateFor = (pages: PageSet): string | null => {
    if (!numPages || isEmpty(pages)) return null;
    const segments = book.segments.map((segment, i) => ({ segment, chars: wordsOf(segmentPages[i], book.chars)?.chars ?? null }));
    const e = estimate({ pages, chars: book.chars, segments, model });
    return e ? formatEstimate(e) : "đang ước tính…";
  };
  // `book.version` đổi khi có thêm số đếm: tính lại
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const line = useMemo(() => estimateFor(toEstimate), [toEstimate, book.version, book.segments, numPages, model]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const retranslateLine = useMemo(() => estimateFor(retranslate), [retranslate, book.version, book.segments, numPages, model]);

  const blocker = translateBlocker(settings, envCheck);
  const n = count(fresh);
  const toggle = (c: Chapter) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(c.id)) next.delete(c.id);
      else next.add(c.id);
      return next;
    });

  const submit = () => {
    if (blocker || typed.error) return;
    if (wholeBook) onStart();
    else if (n > 0) onAppend(toSpec(fresh, numPages) ?? `1-${numPages}`);
  };

  const row = (c: Chapter) => {
    const status = chapterStatus(c, done);
    const id = `chapter-${c.id}`;
    return (
      <li key={c.id} data-status={status} className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Checkbox id={id} checked={chosen.has(c.id) || status === "done"} disabled={status === "done"} onCheckedChange={() => toggle(c)} />
          <Label htmlFor={id} className="flex flex-1 items-center gap-2">
            <span>{c.title}</span>
            <span className="text-xs text-muted-foreground">{range(c)}</span>
            {status === "done" && <Badge variant="secondary">đã dịch</Badge>}
            {status === "partial" && <Badge variant="secondary">dịch một phần</Badge>}
          </Label>
        </div>
        {c.children.length > 0 && (
          <Collapsible className="ml-6">
            <CollapsibleTrigger render={<Button variant="ghost" size="xs" />}>
              <ChevronDown />
              {c.children.length} mục con
            </CollapsibleTrigger>
            <CollapsibleContent keepMounted>
              <ul className="mt-1 flex flex-col gap-1">{c.children.map(row)}</ul>
            </CollapsibleContent>
          </Collapsible>
        )}
      </li>
    );
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-auto sm:max-w-xl" aria-label={hasTranslation ? "Dịch thêm hoặc dịch lại" : "Dịch tài liệu"} showCloseButton={false}>
        <form className="flex flex-col gap-4" onSubmit={handleSubmit(submit)}>
          <DialogHeader>
            <DialogTitle>{hasTranslation ? "Dịch thêm hoặc dịch lại" : "Dịch tài liệu"}</DialogTitle>
            <DialogDescription>Chọn chương hoặc nhập khoảng trang, xem ước tính rồi dịch.</DialogDescription>
          </DialogHeader>

          <FieldGroup>
            {book.chapters.length > 0 && (
              <Field>
                <FieldLabel>Chương</FieldLabel>
                <ul className="flex max-h-60 flex-col gap-1 overflow-auto rounded-md border p-2" aria-label="Chương của tài liệu">
                  {book.chapters.map(row)}
                </ul>
              </Field>
            )}

            <Controller
              name="pages"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={typed.error || fieldState.invalid}>
                  <FieldLabel htmlFor="translate-pages">{book.chapters.length ? "Trang gõ tay (hợp với các chương đã chọn)" : "Trang cần dịch"}</FieldLabel>
                  <Input
                    id="translate-pages"
                    placeholder="Để trống để dịch cả tài liệu, ví dụ 1-3,7"
                    aria-invalid={typed.error}
                    {...field}
                    onChange={(e) => {
                      field.onChange(e);
                      onChange({ pages: e.target.value });
                    }}
                  />
                  {typed.error && <FieldError>Khoảng trang chưa đúng. Hãy nhập số trang, khoảng trang hoặc nhiều mục cách nhau bằng dấu phẩy, ví dụ 1-3,7.</FieldError>}
                </Field>
              )}
            />
          </FieldGroup>

          <p className="text-sm" role="status">
            {typed.error
              ? ""
              : wholeBook
                ? `Chưa chọn chương hay trang: dịch cả tài liệu${line ? ` (${line})` : ""}.`
                : n > 0
                  ? (line ?? "")
                  : nothingChosen
                    ? "Chọn chương hoặc nhập trang cần dịch thêm."
                    : "Các trang đã chọn đã được dịch hoặc đang chờ dịch."}
          </p>

          <Field>
            <FieldLabel>Theo Cài đặt</FieldLabel>
            <span className="text-sm">
              Model {model ?? "theo file cấu hình"}, lượt soát {settings.noReview ? "tắt" : "bật"}, file cấu hình {settings.envFile ? baseName(settings.envFile) : "chưa chọn"}.
            </span>
            {blocker && <span className="text-sm text-destructive">{blocker}</span>}
            <div>
              <Button type="button" variant="outline" size="sm" onClick={onOpenSettings}>
                Mở Cài đặt…
              </Button>
            </div>
          </Field>

          {hasTranslation && (
            <Collapsible>
              <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>
                <ChevronDown />
                Dịch lại các trang đã dịch
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="mt-2 flex flex-col gap-2">
                  <Controller
                    name="ignoreCache"
                    control={control}
                    render={({ field }) => (
                      <Field orientation="horizontal">
                        <Checkbox
                          id="translate-ignore-cache"
                          checked={field.value}
                          onCheckedChange={(checked) => {
                            field.onChange(checked);
                            onChange({ ignoreCache: checked });
                          }}
                        />
                        <FieldContent>
                          <FieldLabel htmlFor="translate-ignore-cache">Dịch lại từ đầu, bỏ qua bản dịch đã lưu tạm</FieldLabel>
                        </FieldContent>
                      </Field>
                    )}
                  />
                  <FieldDescription>{retranslateLine ? `Dịch lại ${retranslateLine}. ` : ""}Chỗ bạn sửa (đoạn và thuật ngữ) vẫn được áp khi dịch lại, kể cả với model khác.</FieldDescription>
                  <div>
                    <Button type="button" variant="outline" size="sm" disabled={blocker !== null || typed.error} onClick={onStart}>
                      Dịch lại cả bản
                    </Button>
                  </div>
                </div>
              </CollapsibleContent>
            </Collapsible>
          )}
          {queueBusy && <p className="text-xs text-muted-foreground">Đang dịch file khác: tài liệu này được xếp vào hàng đợi.</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Hủy
            </Button>
            <Button type="submit" disabled={blocker !== null || typed.error || (!wholeBook && n === 0)}>
              {wholeBook ? (queueBusy ? "Thêm vào hàng đợi" : "Dịch cả tài liệu") : n > 0 ? `Dịch ${n} trang` : "Dịch 0 trang"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
