import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { chapterOf, chapterSet, chapterStatus, type Chapter } from "../pdf/chapters";
import { count, isEmpty, minus, toSpec, union, wholeDoc, type PageSet } from "../pdf/page-set";
import type { AppState, Settings, Translation } from "../state/store";
import type { EnvCheck } from "../translate/client";
import { estimate as estimateOf, type Estimate } from "../translate/estimate";
import type { RunRecord } from "../translate/sidecar";
import { readPageInput } from "./page-input";
import { sourceLangOf } from "../translate/source-lang";
import { BlockerAlert, defaultChoice, effectiveSource, EstimateStats, modelInUse, QueueAlert, RunSwitches, SourceLangField, startBlocker, type RunChoice } from "./translate-parts";
import type { BookView } from "./use-book-plan";

/** Một lần dịch người dùng đã chọn trong hộp thoại. */
export interface TranslateRequest {
  /** Dải trang; null là cả tài liệu (hay mọi trang của bản dịch đang có, khi dịch lại cả bản). */
  pages: string | null;
  /** true: dịch các trang `pages` (thêm vào bản dịch đã có, hay lần dịch đầu chỉ các trang đó); false: dịch cả tài liệu hoặc dịch lại cả bản. */
  append: boolean;
  numPages: number;
  estimate: Estimate | null;
  choice: RunChoice;
}

interface Props {
  open: boolean;
  /** Tên file của tài liệu đang mở. */
  fileName: string;
  settings: Settings;
  envCheck: EnvCheck | null;
  core: AppState["core"];
  /** Sổ lần chạy của Thư viện (hệ số ước tính). */
  history: readonly RunRecord[];
  translation: Translation | null;
  /** Chương, tập trang đã dịch và đang chờ, số chữ của tài liệu đang mở. */
  book: BookView;
  /** Trang mở sẵn khi hộp mở từ băng "chưa dịch": chương chứa trang đó được chọn sẵn (không có mục lục thì điền vào ô trang). */
  preselectPage?: number | null;
  /** Đang dịch bài khác: lần dịch này vào hàng đợi. */
  queueBusy?: boolean;
  onOpenSettings(): void;
  onStart(request: TranslateRequest): void;
  onClose(): void;
}

type Mode = "append" | "redo";
type RowStatus = "done" | "queued" | "partial" | "none";

/** Cây chương thành danh sách phẳng (cả cấp 1 lẫn cấp con). */
const flatten = (chapters: Chapter[]): Chapter[] => chapters.flatMap((c) => [c, ...flatten(c.children)]);
const range = (c: Chapter) => (c.start === c.end ? `tr. ${c.start}` : `tr. ${c.start}–${c.end}`);

const ROW_BADGE: Record<Exclude<RowStatus, "none">, string> = { done: "Đã dịch", queued: "Trong hàng đợi", partial: "Dịch một phần" };

/** Không bắt Enter khi focus nằm trên một nút hay ô chọn (Enter của chúng là bấm); ô nhập tự gửi form. */
const OWNS_ENTER = "button, a, input, textarea, select, [role=switch], [role=checkbox], [role=radio], [contenteditable=true]";

/**
 * Hộp thoại Dịch của tài liệu đang mở: cửa duy nhất để bắt đầu một lần dịch tốn tiền (dịch, dịch thêm, dịch lại). Ba ô ước tính cập nhật
 * theo chương, trang gõ tay và lượt soát; ô trang kiểm khi rời ô. Lượt soát và "Dịch lại từ đầu" chỉ áp cho lần này, không ghi vào Cài đặt.
 * Trạng thái của hộp giữ nguyên khi đóng tạm để mở Cài đặt ("Đổi model…") rồi quay lại; mở hộp mới thì người gọi dựng lại component.
 */
export function TranslateDialog({ open, fileName, settings, envCheck, core, history, translation, book, preselectPage = null, queueBusy = false, onOpenSettings, onStart, onClose }: Props) {
  const { numPages, chapters, translated, queued, request, chars, version, detected } = book;
  const hasTranslation = translation !== null;
  const whole = hasTranslation && numPages > 0 && count(translated) >= numPages;
  const [mode, setMode] = useState<Mode>(whole && preselectPage === null ? "redo" : "append");
  const activeMode: Mode = whole ? "redo" : hasTranslation ? mode : "append";

  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [text, setText] = useState(preselectPage === null ? "" : String(preselectPage));
  const [showError, setShowError] = useState(false);
  const [choice, setChoice] = useState<RunChoice>(defaultChoice(!settings.noReview));
  const input = useRef<HTMLInputElement>(null);

  // Mục lục nạp sau khi hộp mở: chọn chương chứa trang mở sẵn, thay cho số trang đã điền.
  const preselected = useRef(false);
  useEffect(() => {
    if (preselected.current || preselectPage === null || !chapters.length) return;
    preselected.current = true;
    const chapter = chapterOf(chapters, preselectPage);
    if (!chapter) return;
    setChosen(new Set([chapter.id]));
    setText((t) => (t === String(preselectPage) ? "" : t));
  }, [chapters, preselectPage]);

  const all = useMemo(() => flatten(chapters), [chapters]);
  const typed = useMemo(() => readPageInput(text, numPages), [text, numPages]);
  const done = useMemo(() => union(translated, queued), [translated, queued]);
  const selection = useMemo(() => all.filter((c) => chosen.has(c.id)).reduce<PageSet>((acc, c) => union(acc, chapterSet(c)), typed.set), [all, chosen, typed.set]);

  // Lần dịch đầu không chọn gì: cả tài liệu. Dịch thêm không chọn gì: mọi trang chưa dịch và chưa chờ. Dịch lại: các trang đã dịch.
  const wholeFirst = !hasTranslation && isEmpty(selection) && isEmpty(queued);
  const pages = useMemo<PageSet>(() => {
    if (!numPages) return [];
    if (activeMode === "redo") return translated;
    return minus(isEmpty(selection) ? wholeDoc(numPages) : selection, done);
  }, [numPages, activeMode, translated, selection, done]);

  useEffect(() => {
    if (open && numPages) request(pages);
  }, [open, numPages, pages, request]);

  const model = modelInUse(settings, envCheck);
  // Dịch thêm dùng ngôn ngữ của bản dịch đã có (lõi không dò lại); các lần dịch đầu và dịch lại cả bản theo lựa chọn hay điều đoán được.
  const locked = hasTranslation && activeMode === "append" ? sourceLangOf(translation.result) : null;
  const sourceLang = locked ?? effectiveSource(choice.sourceLang, detected);
  const estimate = useMemo(
    () => (numPages && !isEmpty(pages) ? estimateOf({ pages, chars, history, model, review: choice.review, sourceLang }) : null),
    // `version` đổi khi có thêm số đếm chữ
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pages, chars, version, history, model, choice.review, numPages, sourceLang],
  );

  const blocker = startBlocker(settings, envCheck, core);
  const inputError = activeMode === "append" && typed.error ? typed.error : null;
  const n = count(pages);
  const ready = numPages > 0 && n > 0 && !inputError && !blocker;

  const submit = () => {
    if (inputError) {
      setShowError(true);
      input.current?.focus();
      return;
    }
    if (!ready) return;
    if (activeMode === "redo") onStart({ pages: translation?.result.pages ?? null, append: false, numPages, estimate, choice });
    else if (wholeFirst) onStart({ pages: null, append: false, numPages, estimate, choice });
    else onStart({ pages: toSpec(pages, numPages) ?? `1-${numPages}`, append: true, numPages, estimate, choice });
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement).closest(OWNS_ENTER)) return;
    e.preventDefault();
    submit();
  };

  const toggle = (c: Chapter) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(c.id)) next.delete(c.id);
      else next.add(c.id);
      return next;
    });
  const rowStatus = (c: Chapter): RowStatus => {
    if (chapterStatus(c, translated) === "done") return "done";
    const s = chapterStatus(c, done);
    return s === "done" ? "queued" : s;
  };
  const row = (c: Chapter) => {
    const status = rowStatus(c);
    const locked = status === "done" || status === "queued";
    const id = `chapter-${c.id}`;
    return (
      <li key={c.id} data-status={status} className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Checkbox id={id} checked={chosen.has(c.id) || locked} disabled={locked} onCheckedChange={() => toggle(c)} />
          <Label htmlFor={id} className="flex min-w-0 flex-1 items-center gap-2 font-normal">
            <span className="truncate">{c.title}</span>
            <span className="flex-none text-xs text-muted-foreground">{range(c)}</span>
            {status !== "none" && (
              <Badge variant="secondary" className="ml-auto flex-none">
                {ROW_BADGE[status]}
              </Badge>
            )}
          </Label>
        </div>
        {c.children.length > 0 && (
          <Collapsible className="ml-6">
            <CollapsibleTrigger render={<Button type="button" variant="ghost" size="xs" />}>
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

  const title = !hasTranslation ? "Dịch tài liệu" : whole ? "Dịch lại tài liệu" : "Dịch thêm hoặc dịch lại";
  const translatedLabel = translation?.result.pages ? `trang ${translation.result.pages.replace(/-/g, "–").replace(/,/g, ", ")}` : "cả tài liệu";
  const nothingLeft = activeMode === "append" && numPages > 0 && n === 0 && !inputError;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl" onKeyDown={onKeyDown}>
        <DialogHeader className="border-b p-4 pr-12">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="truncate">{numPages ? `${fileName} · ${numPages} trang` : fileName}</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit} noValidate>
          <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4" data-testid="translate-body">
            <EstimateStats pages={inputError ? null : numPages ? n : null} estimate={inputError ? null : estimate} />

            {hasTranslation && !whole && (
              <div className="grid gap-2">
                <ToggleGroup
                  aria-label="Cách dịch"
                  value={[activeMode]}
                  onValueChange={(value: unknown[]) => {
                    const next = value[0];
                    if (next === "append" || next === "redo") setMode(next);
                  }}
                  variant="outline"
                  size="sm"
                  spacing={0}
                >
                  <ToggleGroupItem value="append">Dịch thêm</ToggleGroupItem>
                  <ToggleGroupItem value="redo">Dịch lại cả bản</ToggleGroupItem>
                </ToggleGroup>
                <p className="text-xs text-muted-foreground">
                  {activeMode === "append"
                    ? "Dịch các trang chưa dịch vào bản dịch đang có. Chọn chương hoặc gõ trang; để trống là mọi trang còn lại."
                    : `Dịch lại ${translatedLabel} đã dịch. Chỗ bạn sửa (đoạn và thuật ngữ) vẫn được áp khi dịch lại.`}
                </p>
              </div>
            )}
            {whole && <p className="text-xs text-muted-foreground">Tài liệu đã dịch hết. Dịch lại cả bản; chỗ bạn sửa (đoạn và thuật ngữ) vẫn được áp khi dịch lại.</p>}

            {activeMode === "append" && chapters.length > 0 && (
              <Field>
                <FieldLabel>Chương</FieldLabel>
                <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto rounded-md border p-2" aria-label="Chương của tài liệu">
                  {chapters.map(row)}
                </ul>
              </Field>
            )}

            {activeMode === "append" && (
              <Field data-invalid={(showError && !!inputError) || undefined}>
                <FieldLabel htmlFor="translate-pages">{chapters.length ? "Thêm trang gõ tay" : "Trang cần dịch"}</FieldLabel>
                <Input
                  ref={input}
                  id="translate-pages"
                  placeholder="Ví dụ 1-3, 7"
                  inputMode="numeric"
                  autoComplete="off"
                  value={text}
                  aria-invalid={(showError && !!inputError) || undefined}
                  aria-describedby="translate-pages-help"
                  onChange={(e) => setText(e.target.value)}
                  onBlur={() => setShowError(true)}
                />
                {showError && inputError ? (
                  <FieldError>{inputError}</FieldError>
                ) : (
                  <FieldDescription id="translate-pages-help">
                    {chapters.length ? "Cộng thêm vào các chương đã chọn. " : ""}
                    {hasTranslation || !isEmpty(queued) ? "Để trống là mọi trang chưa dịch." : "Để trống là cả tài liệu."}
                  </FieldDescription>
                )}
              </Field>
            )}
            {nothingLeft && <p className="text-sm text-muted-foreground" role="status">Các trang đã chọn đã được dịch hoặc đang chờ dịch.</p>}

            <SourceLangField choice={choice.sourceLang} detected={detected} locked={locked} onChange={(next) => setChoice({ ...choice, sourceLang: next })} />
            <RunSwitches choice={choice} onChange={setChoice} freshDisabled={activeMode === "append" && hasTranslation ? "Chỉ dùng khi dịch lại; dịch thêm dùng lại bảng thuật ngữ của bản dịch đang có." : null} />
            <p className="text-xs text-muted-foreground">Model {model ?? "theo file cấu hình"}.</p>
            {queueBusy && <QueueAlert />}
            {blocker && <BlockerAlert reason={blocker} onOpenSettings={onOpenSettings} />}
            {!numPages && <p className="text-sm text-muted-foreground" role="status">Đang đọc tài liệu…</p>}
          </div>
          <DialogFooter className="m-0 rounded-b-xl">
            <Button type="button" variant="ghost" className="sm:mr-auto" onClick={onOpenSettings}>
              Đổi model…
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              Hủy
            </Button>
            <Button type="submit" disabled={!ready && !inputError}>
              Bắt đầu dịch
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
