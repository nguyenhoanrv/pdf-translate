// Nơi duy nhất định nghĩa hợp đồng giữa app và lõi `pdf-translate translate --progress-json`.
// Khi đổi hợp đồng, sửa đồng thời README gốc (mục --progress-json) và src/pdf_translate/events.py.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type Stage = "ocr" | "glossary" | "translate";

export type PassName = "glossary" | "draft" | "review";

export interface PassUsage {
  prompt_tokens: number;
  completion_tokens: number;
  calls: number;
  /** Tiền (USD) do nhà cung cấp trả; null khi không biết giá, thiếu ở result.json tạo trước khi có tính tiền. */
  cost_usd?: number | null;
}

export interface TranslateResult {
  version?: string;
  status?: "ok" | "cancelled" | "error";
  input: string;
  out_dir: string;
  pages?: string | null;
  outputs: string[];
  glossary?: string;
  elapsed_s?: number;
  error?: string;
  model?: string;
  finished_at?: string;
  total_pages?: number;
  usage?: Partial<Record<PassName, PassUsage>>;
  cost_usd?: number | null;
  cost_note?: string;
  timing?: { ocr_s?: number; glossary_s?: number; translate_s?: number };
}

export interface Probe {
  result: TranslateResult;
  out_dir: string;
  mono: string | null;
  dual: string | null;
  mtime_s: number;
}

export interface RecentEntry {
  pdf: string;
  out_dir: string;
  date: string;
  total_pages: number | null;
  model: string | null;
  pages: string | null;
  status: string;
  opened_at: string;
}

export interface RecentView extends RecentEntry {
  pdf_exists: boolean;
  outputs_exist: boolean;
}

export const probeTranslation = (pdfPath: string) => invoke<Probe | null>("probe_translation", { pdfPath });
export const listRecents = () => invoke<RecentView[]>("list_recents");
export const addRecent = (entry: RecentEntry) => invoke<void>("add_recent", { entry });
export const removeRecent = (pdf: string) => invoke<void>("remove_recent", { pdf });

export type TranslateEvent =
  | { type: "stage"; stage: Stage; message: string }
  | { type: "progress"; stage: Stage; percent: number; current: number | null; total: number | null; message: string }
  | { type: "done"; result: TranslateResult }
  | { type: "error"; message: string; log_path: string | null; cancelled?: boolean };

export interface TranslateOptions {
  envFile?: string | null;
  pages?: string | null;
  noReview?: boolean;
  ignoreCache?: boolean;
  out?: string | null;
  corePath?: string | null;
}

export interface CoreInfo {
  command: { program: string; prefix: string[]; cwd: string | null; display: string };
  version: string;
}

export interface ExitInfo {
  code: number | null;
  cancelled: boolean;
}

export const coreInfo = (corePath?: string | null) => invoke<CoreInfo>("core_info", { corePath: corePath ?? null });
export const startTranslate = (input: string, options: TranslateOptions) => invoke<void>("start_translate", { input, options });
export const cancelTranslate = () => invoke<void>("cancel_translate");

export interface TranslateListeners {
  onEvent(event: TranslateEvent): void;
  onStderr(line: string): void;
  onExit(info: ExitInfo): void;
}

/** Đăng ký ba kênh sự kiện của Rust; trả về hàm gỡ đăng ký. */
export async function onTranslate(listeners: TranslateListeners): Promise<UnlistenFn> {
  const unlisten = await Promise.all([
    listen<TranslateEvent>("translate://event", (e) => listeners.onEvent(e.payload)),
    listen<string>("translate://stderr", (e) => listeners.onStderr(e.payload)),
    listen<ExitInfo>("translate://exit", (e) => listeners.onExit(e.payload)),
  ]);
  return () => unlisten.forEach((fn) => fn());
}

export const STAGE_LABELS: Record<Stage, string> = {
  ocr: "Nhận dạng chữ trong bản scan",
  glossary: "Rút và soát bảng thuật ngữ",
  translate: "Dịch và dựng lại PDF",
};

export function baseName(path: string): string {
  return path.split("/").pop() ?? path;
}

export function dirName(path: string): string {
  const i = path.lastIndexOf("/");
  return i <= 0 ? "/" : path.slice(0, i);
}

export function stem(path: string): string {
  return baseName(path).replace(/\.pdf$/i, "");
}

/** Thư mục kết quả mặc định của lõi: `<tên>-vi/` cạnh file gốc. */
export function defaultOutDir(pdfPath: string): string {
  return `${dirName(pdfPath)}/${stem(pdfPath)}-vi`;
}

export function pickOutputs(outputs: string[]): { mono: string | null; dual: string | null } {
  return {
    mono: outputs.find((p) => p.endsWith(".vi.mono.pdf")) ?? null,
    dual: outputs.find((p) => p.endsWith(".vi.dual.pdf")) ?? null,
  };
}
