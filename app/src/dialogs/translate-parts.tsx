// Phần chung của hộp thoại Dịch (một bài) và hộp Dịch gộp (nhiều bài): ba ô ước tính, hai công tắc của lần dịch, lý do khóa nút Bắt đầu.
import { Clock, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatUsd } from "../library/library-model";
import { formatDuration } from "../state/run-cost";
import { settingsNotices } from "../state/settings";
import type { AppState, Settings } from "../state/store";
import type { EnvCheck } from "../translate/client";
import { ROUGH_NOTE, type Estimate } from "../translate/estimate";
import { isSourceChoice, SOURCE_NAMES, type Detection, type SourceChoice, type SourceLang } from "../translate/source-lang";

/** Phần của ước tính mà ba ô cần (hộp gộp cộng nhiều ước tính thành một). */
export type EstimateView = Pick<Estimate, "pages" | "usd" | "seconds" | "rough" | "imagePages">;

/** Thời gian ước tính, làm tròn tới phút. */
export const estimateTime = (seconds: number): string => (seconds < 90 ? "dưới 2 phút" : `~${formatDuration(Math.round(seconds / 60) * 60)}`);
/** Chi phí ước tính; null là nhà cung cấp không báo giá ở các lần chạy làm hệ số. */
export const estimateCost = (usd: number | null): string => (usd === null ? "chưa biết giá" : usd < 0.01 ? "dưới 0,01 USD" : `~${formatUsd(usd)}`);

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <Card className="gap-0.5 rounded-lg bg-muted p-3 ring-0">
      <b className="font-mono text-xl leading-tight font-bold tracking-tight whitespace-nowrap tabular-nums">{value}</b>
      <span className="text-xs text-muted-foreground">{label}</span>
    </Card>
  );
}

/**
 * Ba ô số liệu: số trang sẽ dịch, thời gian và chi phí ước tính (`estimate.ts`). `estimate` null là còn đang đếm chữ; `pages` null là chưa
 * tính được số trang (ô trang sai, tài liệu chưa nạp). Ước tính thô và trang ảnh có lời ghi bên dưới.
 */
export function EstimateStats({ pages, estimate }: { pages: number | null; estimate: EstimateView | null }) {
  const busy = pages !== null && pages > 0 && estimate === null;
  const time = pages === null || pages === 0 ? "—" : estimate ? estimateTime(estimate.seconds) : "…";
  const cost = pages === null || pages === 0 ? "—" : estimate ? estimateCost(estimate.usd) : "…";
  const notes = [busy ? "Đang đếm chữ để ước tính…" : null, estimate?.rough ? `Đây là ${ROUGH_NOTE}.` : null, estimate?.imagePages ? `Có ${estimate.imagePages} trang ảnh, tính thô.` : null].filter(Boolean);
  return (
    <div className="grid gap-2" aria-live="polite">
      <div className="grid grid-cols-3 gap-2 max-[900px]:grid-cols-2" role="group" aria-label="Ước tính">
        <Stat value={pages === null ? "—" : String(pages)} label="trang sẽ dịch" />
        <Stat value={time} label="thời gian ước tính" />
        <Stat value={cost} label="chi phí ước tính" />
      </div>
      {notes.length > 0 && <p className="text-xs text-muted-foreground" data-testid="estimate-note">{notes.join(" ")}</p>}
    </div>
  );
}

/** Lựa chọn của một lần dịch; không ghi vào Cài đặt. */
export interface RunChoice {
  review: boolean;
  fresh: boolean;
  /** Ngôn ngữ nguồn: `auto` để lõi tự nhận (app chỉ đoán để hiện). */
  sourceLang: SourceChoice;
}

/** Lựa chọn mặc định của hộp thoại Dịch. */
export const defaultChoice = (review: boolean): RunChoice => ({ review, fresh: false, sourceLang: "auto" });

/** Ngôn ngữ nguồn dùng để ước tính: người dùng chọn tay, không thì điều đoán được, không thì tiếng Anh. */
export const effectiveSource = (choice: SourceChoice, detected: Detection | null): SourceLang => (choice !== "auto" ? choice : (detected?.lang ?? "en"));

/** Dòng nói ngôn ngữ nguồn đang được hiểu là gì và vì sao, cho ô ngôn ngữ của hộp thoại. */
export function sourceLangLine(choice: SourceChoice, detected: Detection | null, locked: SourceLang | null): string {
  if (locked) return `Ngôn ngữ nguồn: ${SOURCE_NAMES[locked]} (theo bản dịch đã có)`;
  if (choice !== "auto") return `Ngôn ngữ nguồn: ${SOURCE_NAMES[choice]} (bạn chọn)`;
  if (detected?.lang) return `Ngôn ngữ nguồn: ${SOURCE_NAMES[detected.lang]} (tự nhận)`;
  if (detected?.ambiguousCjk) return "Ngôn ngữ nguồn: chưa rõ (nhiều chữ Hán, ít kana). Hãy chọn tay nếu là tiếng Nhật.";
  if (detected && detected.letters > 0) return "Ngôn ngữ nguồn: chưa đủ chữ để đoán, lõi sẽ tự nhận khi dịch";
  return "Ngôn ngữ nguồn: tự nhận khi OCR";
}

/**
 * Ô Ngôn ngữ nguồn: dòng trạng thái và ba lựa chọn Tự nhận / Tiếng Anh / Tiếng Nhật. `locked` là ngôn ngữ của bản dịch đã có (dịch thêm, dựng lại
 * luôn dùng nó): chỉ hiện dòng, không cho chọn. Lõi tự nhận lại lúc chạy và kết quả của lõi là cuối cùng.
 */
export function SourceLangField({ choice, detected, locked = null, line, onChange }: { choice: SourceChoice; detected: Detection | null; locked?: SourceLang | null; line?: string; onChange(next: SourceChoice): void }) {
  return (
    <Field data-testid="source-lang">
      <FieldLabel>Ngôn ngữ nguồn</FieldLabel>
      {!locked && (
        <ToggleGroup
          aria-label="Ngôn ngữ nguồn"
          value={[choice]}
          onValueChange={(value: unknown[]) => {
            const next = value[0];
            if (isSourceChoice(next)) onChange(next);
          }}
          variant="outline"
          size="sm"
          spacing={0}
        >
          <ToggleGroupItem value="auto">Tự nhận</ToggleGroupItem>
          <ToggleGroupItem value="en">Tiếng Anh</ToggleGroupItem>
          <ToggleGroupItem value="ja">Tiếng Nhật</ToggleGroupItem>
        </ToggleGroup>
      )}
      <FieldDescription data-testid="source-lang-line">{line ?? sourceLangLine(choice, detected, locked)}</FieldDescription>
    </Field>
  );
}

/** Hai công tắc: Soát lại bản dịch, Dịch lại từ đầu. `freshDisabled` kèm lý do khi cờ không có tác dụng (dịch thêm). */
export function RunSwitches({ choice, onChange, freshDisabled = null }: { choice: RunChoice; onChange(next: RunChoice): void; freshDisabled?: string | null }) {
  return (
    <div className="grid gap-3 rounded-lg border p-3">
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="run-review">Soát lại bản dịch</FieldLabel>
          <FieldDescription>Lượt soát thứ hai bắt lỗi thuật ngữ và câu tối nghĩa. Tắt thì nhanh và rẻ hơn.</FieldDescription>
        </FieldContent>
        <Switch id="run-review" checked={choice.review} onCheckedChange={(review) => onChange({ ...choice, review })} />
      </Field>
      <Field orientation="horizontal" data-disabled={freshDisabled !== null || undefined}>
        <FieldContent>
          <FieldLabel htmlFor="run-fresh">Dịch lại từ đầu</FieldLabel>
          <FieldDescription>{freshDisabled ?? "Bỏ qua bản dịch đã lưu tạm và rút lại bảng thuật ngữ."}</FieldDescription>
        </FieldContent>
        <Switch id="run-fresh" checked={freshDisabled === null && choice.fresh} disabled={freshDisabled !== null} onCheckedChange={(fresh) => onChange({ ...choice, fresh })} />
      </Field>
    </div>
  );
}

/** Lý do không cho bắt đầu dịch (thiếu lõi, thiếu file cấu hình hay key, model sai cú pháp), hoặc null. */
export function startBlocker(settings: Pick<Settings, "envFile" | "model">, envCheck: EnvCheck | null, core: AppState["core"]): string | null {
  if (core.status === "missing") return "Chưa tìm thấy lõi dịch pdf-translate. Cài lõi hoặc chọn đường dẫn tới lõi trong Cài đặt.";
  return settingsNotices(settings, envCheck).find((n) => n.level === "error")?.text ?? null;
}

/** Lý do khóa nút Bắt đầu kèm "Mở Cài đặt". */
export function BlockerAlert({ reason, onOpenSettings }: { reason: string; onOpenSettings(): void }) {
  return (
    <Alert variant="destructive">
      <TriangleAlert />
      <AlertDescription className="flex flex-col items-start gap-2">
        <span>{reason}</span>
        <Button type="button" variant="outline" size="sm" onClick={onOpenSettings}>
          Mở Cài đặt
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/** Đang dịch bài khác: lần dịch này vào hàng đợi. */
export function QueueAlert({ many = false }: { many?: boolean }) {
  return (
    <Alert>
      <Clock />
      <AlertDescription>{many ? "Một tài liệu khác đang dịch. Các bài này sẽ vào hàng đợi và tự chạy khi tới lượt." : "Một tài liệu khác đang dịch. Tài liệu này sẽ vào hàng đợi và tự chạy khi tới lượt."}</AlertDescription>
    </Alert>
  );
}

/** Model sẽ dùng: ô model của Cài đặt, không có thì model lõi báo theo file cấu hình. */
export const modelInUse = (settings: Pick<Settings, "model">, envCheck: EnvCheck | null): string | null => settings.model.trim() || envCheck?.model || null;

