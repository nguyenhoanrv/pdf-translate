// Nơi duy nhất định nghĩa hợp đồng giữa app và lõi `pdf-translate translate --progress-json`.
// Khi đổi hợp đồng, sửa đồng thời README gốc (mục --progress-json) và packages/core/src/pdf_translate/events.py.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { SourceChoice, SourceLang } from "./source-lang";

export type Stage = "ocr" | "glossary" | "translate";

export type PassName = "glossary" | "draft" | "review";

export interface PassUsage {
  prompt_tokens: number;
  completion_tokens: number;
  calls: number;
  /** Tiền (USD) do nhà cung cấp trả; null khi không biết giá. */
  cost_usd: number | null;
}

/** Bộ đếm của proxy soát trong một lần chạy (`proxy_stats` của result.json). `reviewed`, `rejected` đếm theo request (lô); `changed`, `reviewed_items`, `changed_items` theo đoạn; `resume` là số đoạn lấy lại từ phần dở dang; `override`, `memory`, `llm_items` là nguồn của đoạn (sửa tay, bộ nhớ dịch, gọi LLM). */
export interface ProxyStats {
  requests: number;
  reviewed: number;
  changed: number;
  rejected: number;
  passthrough: number;
  errors: number;
  override: number;
  memory: number;
  resume: number;
  llm_items: number;
  reviewed_items: number;
  changed_items: number;
}

/** Thời gian (giây) từng bước; null khi bước đó không chạy. */
export interface RunTiming {
  ocr_s: number | null;
  glossary_s: number | null;
  translate_s: number | null;
  map_s: number | null;
}

/** Một phần của cuốn sách dịch dần (`segments` trong result.json). USD là null khi nhà cung cấp không báo giá. */
export interface Segment {
  /** Chuỗi trang chuẩn hóa của phần; null là cả cuốn. */
  pages: string | null;
  model: string | null;
  finished_at: string;
  /** Giây của các bước tỷ lệ với số chữ, và phần còn lại (không tỷ lệ). */
  translate_s: number;
  setup_s: number;
  glossary_usd: number | null;
  translate_usd: number | null;
}

export interface TranslateResult {
  version?: string;
  /** Ngôn ngữ nguồn lõi đã dùng (đã tự nhận hay người dùng chọn); thiếu ở bản dịch cũ, khi đó là `en`. */
  source_lang?: SourceLang;
  status: "ok" | "cancelled" | "error";
  input: string;
  out_dir: string;
  pages?: string | null;
  outputs: string[];
  glossary?: string;
  elapsed_s?: number;
  error?: string;
  model?: string;
  /** Model của lượt soát; null khi tắt soát. */
  review_model?: string | null;
  finished_at: string;
  total_pages?: number;
  usage?: Partial<Record<PassName, PassUsage>>;
  cost_usd?: number | null;
  cost_note?: string;
  timing?: Partial<RunTiming>;
  /** Lần chạy tạo ra result.json này, và các lần chạy còn góp vào bản dịch hiện tại (dùng để lọc review.jsonl). */
  run_id: string;
  run_ids: string[];
  /** Tên bài (đoạn gắn nhãn `title` trên trang 1, hoặc metadata PDF) và bản dịch của chính nó; null khi không có. */
  title: string | null;
  title_vi: string | null;
  /** Bản đồ đoạn: đường dẫn và số đoạn; `paragraph_map_error` là lý do không dựng được (bản dịch vẫn đọc được, tắt làm sáng chéo). */
  paragraph_map?: string;
  paragraph_count?: number;
  paragraph_map_error?: string;
  /** Bảng thuật ngữ hiệu lực (bảng lượt 0 gộp chỗ người dùng sửa) khi có `glossary-user.csv`. */
  glossary_effective?: string;
  /** Cuốn sách dịch dần (`--append`): mỗi phần một mục; thiếu ở bản dịch cũ, khi đó coi là một phần duy nhất. */
  segments?: Segment[];
  /** sha256 của PDF gốc; số lần commit của cuốn sách (cũng nằm trong paragraphs.json). */
  source_sha256?: string;
  book_rev?: number;
  /** Chuỗi trang của lần dịch thêm vừa xong. */
  appended?: string;
  /** Lần dựng lại (`--rebuild`): `first_run` giữ thông tin lần dịch đầu. */
  rebuild?: boolean;
  first_run?: Partial<Pick<TranslateResult, "model" | "usage" | "cost_usd" | "elapsed_s" | "finished_at">>;
  proxy_stats?: ProxyStats;
  /** Bản sửa tay bị chốt chặn từ chối (mã đoạn → lý do); đoạn đó dùng bản dịch của máy. */
  override_rejected?: { id: string; reason: string }[];
}

export interface Probe {
  result: TranslateResult;
  out_dir: string;
  mono: string | null;
  dual: string | null;
}

/** new: PDF đã mở hay thả vào app nhưng chưa dịch; needs_retranslate: result.json không đúng định dạng hiện tại của lõi (Rust `result_state`). */
export type RecentStatus = "new" | "ok" | "error" | "needs_retranslate";

export interface RecentEntry {
  pdf: string;
  out_dir: string;
  date: string;
  total_pages: number | null;
  model: string | null;
  pages: string | null;
  status: RecentStatus;
  opened_at: string;
  /** Trang đang đọc (từ 1) và lúc đổi trang cuối; chỉ `setLastPage` đặt, Rust giữ giá trị cũ khi mục được ghi lại. */
  last_page: number | null;
  last_read_at: string | null;
  /** Tên bài lấy từ result.json (Rust làm sạch và cắt 300 ký tự). */
  title: string | null;
  title_vi: string | null;
}

export interface RecentView extends RecentEntry {
  pdf_exists: boolean;
  outputs_exist: boolean;
}

export const probeTranslation = (pdfPath: string) => invoke<Probe | null>("probe_translation", { pdfPath });
export const listRecents = () => invoke<RecentView[]>("list_recents");
export const addRecent = (entry: RecentEntry) => invoke<void>("add_recent", { entry });
export const removeRecent = (pdf: string) => invoke<void>("remove_recent", { pdf });
/** Nhớ trang đang đọc của mục `pdf` đã có trong thư viện; true nếu có mục được sửa (Rust không tạo mục mới). */
export const setLastPage = (pdf: string, page: number) => invoke<boolean>("set_last_page", { pdf, page });

/**
 * `cost_usd` của `stage` và `progress`: tiền lần chạy đã tốn tới lúc đó, không giảm, sự kiện cuối trước `done` bằng `result.cost_usd`;
 * null khi nhà cung cấp không báo giá.
 */
export type TranslateEvent =
  | { type: "stage"; stage: Stage; message: string; cost_usd: number | null }
  | { type: "progress"; stage: Stage; percent: number; current: number | null; total: number | null; message: string; cost_usd: number | null }
  | { type: "done"; result: TranslateResult }
  | { type: "error"; message: string; log_path: string | null; cancelled?: boolean };

/** Payload của ba kênh `translate://` (Rust `translate.rs`): mọi sự kiện mang `job_id` của job sinh ra nó. */
export interface JobEventPayload {
  job_id: string;
  event: TranslateEvent;
}
export interface JobStderrPayload {
  job_id: string;
  line: string;
}
export interface JobExitPayload {
  job_id: string;
  code: number | null;
  cancelled: boolean;
}

export interface TranslateOptions {
  /** File env người dùng chọn; null thì Rust truyền `--env-file /dev/null`. */
  envFile?: string | null;
  /** Model cho cả dịch lẫn soát (`--model`); null hoặc rỗng thì lõi lấy `PDF_TRANSLATE_MODEL` trong file env. */
  model?: string | null;
  pages?: string | null;
  noReview?: boolean;
  ignoreCache?: boolean;
  /** `--source-lang`; thiếu là `auto`. Rust không gửi cờ này khi dựng lại hay dịch thêm: lõi dùng ngôn ngữ của bản đã có. */
  sourceLang?: SourceChoice;
  out?: string | null;
  corePath?: string | null;
  /** Dựng lại bản dịch đã có (`--rebuild`): Rust bỏ `pages` và `ignoreCache`, lõi dùng lại trang của lần trước. */
  rebuild?: boolean;
  /** Dịch thêm (`--append`): `pages` là các trang cần thêm (bắt buộc, không rỗng), `out` là thư mục của bản dịch đã có; Rust bỏ `ignoreCache`. */
  append?: boolean;
}

/** custom: đường dẫn người dùng đặt; repo: `uv run` trong mã nguồn; installed: bản cài trên PATH. */
export type CoreSource = "custom" | "repo" | "installed";

export interface CoreInfo {
  command: { source: CoreSource; program: string; prefix: string[]; cwd: string | null; display: string };
  version: string;
  /** Các lõi đứng trước bị loại, kèm lý do. */
  skipped: string[];
}

export type EnvStatus = "ok" | "no_file" | "not_found" | "unreadable" | "missing_key" | "invalid_model";

/** Kết quả kiểm file env của Rust: chỉ có hay không có key, tên biến và tên model; không bao giờ có giá trị key. */
export interface EnvCheck {
  status: EnvStatus;
  message: string | null;
  /** Model lõi sẽ dùng: model trong Cài đặt, nếu trống thì của file env, rồi mặc định của lõi. */
  model: string;
  fileModel: string | null;
  reviewModel: string | null;
  glossaryModel: string | null;
  customApiBase: boolean;
  missing: { model: string; keyVar: string }[];
  unverified: string[];
}

export const checkEnvFile = (envFile: string | null, model: string | null) => invoke<EnvCheck>("check_env_file", { envFile, model });

/** Kết quả `pdf-translate check` của lõi (đã che key): `price_known` là có giá của model. */
export interface ConnectionCheck {
  ok: boolean;
  model: string | null;
  latency_s: number | null;
  price_known: boolean | null;
  error: string | null;
}

/** Gửi một yêu cầu rẻ nhất tới model qua lõi để kiểm key và kết nối; Rust không tự gọi mạng. */
export const checkConnection = (envFile: string | null, model: string | null, corePath: string | null) =>
  invoke<ConnectionCheck>("check_connection", { envFile, model, corePath });

/**
 * Tạo file cấu hình ở `dest` (do người dùng chọn bằng hộp lưu file) bằng cách chép `.env.example` của repo, rồi mở nó trong trình
 * soạn thảo chữ. Rust từ chối ghi đè, từ chối tên `.env.example` và chỗ nằm trong repo git mà không bị ignore. Trả đường dẫn đã ghi.
 */
export const copyEnvTemplate = (dest: string) => invoke<string>("copy_env_template", { dest });

export const coreInfo = (corePath?: string | null) => invoke<CoreInfo>("core_info", { corePath: corePath ?? null });
/** Chạy một job; Rust từ chối khi đang có job khác (mỗi lúc chỉ một lõi dịch). `jobId` gắn vào mọi sự kiện của job. */
export const startTranslate = (jobId: string, input: string, options: TranslateOptions) => invoke<void>("start_translate", { jobId, input, options });
/** Dừng đúng job `jobId`; job khác đang chạy không bị đụng tới. */
export const cancelTranslate = (jobId: string) => invoke<void>("cancel_translate", { jobId });

export interface TranslateListeners {
  onEvent(jobId: string, event: TranslateEvent): void;
  onStderr(jobId: string, line: string): void;
  onExit(jobId: string, info: { code: number | null; cancelled: boolean }): void;
}

/** Đăng ký ba kênh sự kiện của Rust; trả về hàm gỡ đăng ký. Payload thiếu `job_id` (lõi hay app cũ) bị bỏ. */
export async function onTranslate(listeners: TranslateListeners): Promise<UnlistenFn> {
  const ok = (p: { job_id?: unknown } | null | undefined): p is { job_id: string } => typeof p?.job_id === "string" && p.job_id !== "";
  const unlisten = await Promise.all([
    listen<JobEventPayload>("translate://event", (e) => ok(e.payload) && e.payload.event && listeners.onEvent(e.payload.job_id, e.payload.event)),
    listen<JobStderrPayload>("translate://stderr", (e) => ok(e.payload) && listeners.onStderr(e.payload.job_id, String(e.payload.line ?? ""))),
    listen<JobExitPayload>("translate://exit", (e) => ok(e.payload) && listeners.onExit(e.payload.job_id, { code: e.payload.code ?? null, cancelled: !!e.payload.cancelled })),
  ]);
  return () => unlisten.forEach((fn) => fn());
}

export interface ExportReport {
  annotations: number;
  skipped: { id: string; reason: string }[];
  /** File đã ghi. */
  out_path: string;
}

/**
 * Xuất highlight và ghi chú thành PDF có annotation (`pdf-translate annotate`). Rust kiểm `outDir` đã biết, `pdf` là bản
 * gốc (side src) hoặc bản mono trong `outDir` (side dst), `outPath` là file .pdf; lõi tự ghi file.
 */
export const exportNotes = (args: { pdf: string; outDir: string; side: "src" | "dst"; outPath: string; corePath: string | null }) => invoke<ExportReport>("export_notes", args);

export const STAGE_LABELS: Record<Stage, string> = {
  ocr: "Nhận dạng chữ trong bản scan",
  glossary: "Rút và soát bảng thuật ngữ",
  translate: "Dịch và dựng lại PDF",
};

/**
 * Đường dẫn đến từ hệ điều hành: macOS `/Users/a/b.pdf`, Windows `C:\Users\a\b.pdf` (hộp chọn file trả về dấu `\`). Các hàm dưới
 * tách theo cả hai dấu và ghép bằng đúng dấu của đường dẫn gốc, để chuỗi khớp với đường dẫn phía Rust tạo ra (`Path::join`).
 */
const SEPARATORS = /[\\/]/;

function separatorOf(path: string): string {
  return /^[A-Za-z]:\\|^\\\\/.test(path) || (path.includes("\\") && !path.includes("/")) ? "\\" : "/";
}

export function baseName(path: string): string {
  return path.split(SEPARATORS).pop() ?? path;
}

/** Thư mục cha; cha của tên ở gốc ổ đĩa là `C:\`, ở gốc hay không có thư mục là `/` như trước. */
export function dirName(path: string): string {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const parent = i <= 0 ? "/" : path.slice(0, i);
  return /^[A-Za-z]:$/.test(parent) ? parent + "\\" : parent;
}

/** Ghép thư mục với các phần tên (`joinPath(dir, "a", "b.txt")`) bằng dấu phân cách của `dir`. */
export function joinPath(dir: string, ...parts: string[]): string {
  const sep = separatorOf(dir);
  return [dir.replace(/[\\/]+$/, ""), ...parts].join(sep);
}

export function stem(path: string): string {
  return baseName(path).replace(/\.pdf$/i, "");
}

/** Thư mục kết quả mặc định của lõi: `<tên>-vi/` cạnh file gốc. */
export function defaultOutDir(pdfPath: string): string {
  return joinPath(dirName(pdfPath), `${stem(pdfPath)}-vi`);
}

export function pickOutputs(outputs: string[]): { mono: string | null; dual: string | null } {
  return {
    mono: outputs.find((p) => p.endsWith(".vi.mono.pdf")) ?? null,
    dual: outputs.find((p) => p.endsWith(".vi.dual.pdf")) ?? null,
  };
}

/** Mở bằng Preview một file `exportNotes` vừa ghi trong phiên này (Rust từ chối đường dẫn khác). */
export const openExported = (path: string) => invoke<void>("open_exported", { path });

/**
 * Người dùng thoát app (Cmd+Q, đóng cửa sổ cuối): Rust giữ app lại và phát sự kiện này để giao diện ghi nốt ghi chú,
 * chat và chỗ sửa trước khi thoát. Rust tự thoát sau vài giây dù giao diện không trả lời.
 */
export const onExitRequested = (fn: () => void): Promise<UnlistenFn> => listen("app://exit-requested", () => fn());
/** Báo Rust rằng mọi thứ đã ghi xong, thoát được. */
export const exitAfterFlush = () => invoke<void>("exit_after_flush");
