// Các file cạnh bản dịch do app ghi (`<tên>-vi/`). Webview không có quyền ghi file: mọi lần ghi đi qua các lệnh Rust có kiểu
// (apps/desktop/src-tauri/src/sidecar_files.rs) với tên file cố định, `out_dir` đã biết, ghi nguyên tử.
// Hợp đồng định dạng nằm ở README gốc (bảng file trong thư mục kết quả) và packages/core/src/pdf_translate/{edits,annotate}.py.
import { invoke } from "@tauri-apps/api/core";
import type { Side } from "./assist";
import type { PassName, PassUsage, RunTiming } from "./client";
import type { SourceLang } from "./source-lang";

/** Hình chữ nhật chuẩn hóa 0..1 theo khung nhìn của trang (gốc trên trái): [x0, y0, x1, y1]. */
export type Box = [number, number, number, number];

/** Bốn màu highlight: vàng là ý chính, xanh dương cần xem lại, đỏ dịch sai, xanh lá ghi nhớ (lõi xuất annotation đúng màu này). */
export const HIGHLIGHT_COLORS = ["yellow", "blue", "red", "green"] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export interface Highlight {
  id: string;
  paragraph_id: string;
  side: Side;
  /** Số trang từ 1. */
  page: number;
  color: HighlightColor;
  rects: Box[];
  /** Chữ đã chọn và vị trí của nó trong `src_text` hoặc `dst_text` của đoạn, để bám lại sau khi dựng lại. */
  text: string;
  offset: number;
  note?: string;
  created_at: string;
  /** Bên dịch: chữ không còn tìm thấy sau khi dựng lại, highlight đã chuyển thành cả đoạn. */
  needs_review?: boolean;
}

export interface NotesFile {
  version: 2;
  highlights: Highlight[];
}

export interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** Đoạn làm ngữ cảnh cho tin nhắn của người dùng; bấm vào thẻ trích dẫn thì nhảy tới đoạn này. */
  paragraph_id?: string;
  /** Vùng chọn được trích dẫn ở đầu tin nhắn. */
  quote?: string;
  created_at: string;
}

export interface ChatFile {
  version: 1;
  messages: ChatEntry[];
}

export interface OverrideItem {
  /** Khóa chữ nguồn proxy nhận, lấy từ `source_key` của đoạn trong paragraphs.json. */
  source_key: string;
  src_text: string;
  /** Bản dịch thô (còn placeholder `{vN}` và thẻ `<style>`), bắt đầu từ `dst_raw` của đoạn. */
  translation: string;
}

export interface OverridesFile {
  version: 1;
  items: Record<string, OverrideItem>;
}

export interface UserTerm {
  source: string;
  target: string;
}

const empty = {
  notes: (): NotesFile => ({ version: 2, highlights: [] }),
  chat: (): ChatFile => ({ version: 1, messages: [] }),
  overrides: (): OverridesFile => ({ version: 1, items: {} }),
};
export { empty as emptySidecar };

/** File thiếu thì trả bản rỗng. File hỏng: Rust báo lỗi (không ghi đè lên file người dùng chưa mở được). */
export const loadNotes = (outDir: string) => invoke<NotesFile>("load_notes", { outDir });
export const saveNotes = (outDir: string, notes: NotesFile) => invoke<void>("save_notes", { outDir, notes });
export const loadChat = (outDir: string) => invoke<ChatFile>("load_chat", { outDir });
export const saveChat = (outDir: string, chat: ChatFile) => invoke<void>("save_chat", { outDir, chat });
export const loadOverrides = (outDir: string) => invoke<OverridesFile>("load_overrides", { outDir });
export const saveOverrides = (outDir: string, overrides: OverridesFile) => invoke<void>("save_overrides", { outDir, overrides });
export const loadUserGlossary = (outDir: string) => invoke<UserTerm[]>("load_user_glossary", { outDir });
export const saveUserGlossary = (outDir: string, terms: UserTerm[]) => invoke<void>("save_user_glossary", { outDir, terms });

/** Đọc bản đồ đoạn `paragraphs.json` của lõi (chỉ đọc); null khi lõi không dựng được bản đồ (`paragraph_map_error`). */
export interface ParagraphRecord {
  id: string;
  page: number;
  kind: "body" | "toc" | "image";
  /** Nhãn bố cục của BabelDOC (`title` là tên bài hay tiêu đề mục, `text`, `caption`…); null khi lõi không gắn nhãn. */
  layout_label?: string | null;
  src_box: Box;
  dst_boxes: Box[];
  src_text: string;
  dst_text: string;
  source_key: string;
  src_raw: string;
  dst_raw: string;
}

export interface ParagraphMapFile {
  version: 1;
  source_pdf: string;
  run_started_at: string;
  /** Số lần commit của cuốn sách dịch dần; cùng giá trị với `result.json` khi hai file thuộc cùng một lần commit. Thiếu thì 0. */
  book_rev?: number;
  paragraphs: ParagraphRecord[];
}

export const loadParagraphMap = (outDir: string) => invoke<ParagraphMapFile | null>("load_paragraph_map", { outDir });

/** Những gì lõi đã áp ở lần chạy thành công gần nhất, để đếm thay đổi chưa dựng lại (chỉ đọc). */
export interface RebuildBaseline {
  /** `glossary-user.applied.json`; null khi chưa có hoặc hỏng (lõi coi như rỗng). */
  applied: UserTerm[] | null;
  /** `translations.json`: source_key → bản dịch của máy; null khi chưa có hoặc hỏng. */
  memory: Record<string, string> | null;
}

export const loadRebuildBaseline = (outDir: string) => invoke<RebuildBaseline>("load_rebuild_baseline", { outDir });

/**
 * Một chỗ lượt soát đã sửa (`changed`) hoặc bị chốt chặn từ chối (`rejected`), từ `review.jsonl`. Rust chỉ trả dòng của các lần
 * chạy trong `result.run_ids` và mỗi `source_key` một dòng mới nhất.
 */
export interface ReviewEntry {
  run_id: string;
  status: "changed" | "rejected";
  source_key: string;
  ts?: number;
  draft?: string;
  /** Bản cuối được dùng (changed). */
  final?: string;
  /** Bản soát bị từ chối (rejected). */
  edited?: string;
  reason?: string;
}

export const loadReview = (outDir: string) => invoke<ReviewEntry[]>("load_review", { outDir });

/** Một dòng của `runs.jsonl` (packages/core/src/pdf_translate/runs.py) kèm tài liệu của nó. */
export interface RunRecord {
  pdf: string;
  /** Ngôn ngữ nguồn của lần chạy (`runs.jsonl`); thiếu ở dòng cũ, khi đó là tiếng Anh. */
  source_lang?: SourceLang;
  out_dir: string;
  run_id: string;
  kind: "translate" | "append" | "rebuild";
  status: "ok" | "error" | "cancelled";
  started_at: string;
  finished_at: string;
  model: string | null;
  /** null khi tắt lượt soát. */
  review_model: string | null;
  pages: string;
  page_count: number;
  /** Số ký tự lớp chữ của các trang của lần chạy (bộ đếm của lõi). */
  chars: number;
  usage: Record<PassName, PassUsage>;
  /** null khi có lượt không biết giá. */
  cost_usd: number | null;
  timing: RunTiming & Record<string, number | null>;
  reviewed_items: number;
  changed_items: number;
}

export interface RunStats {
  runs: RunRecord[];
  /** Số bài có runs.jsonl không đọc được. */
  skipped: number;
}

/** Mọi lần chạy của các bài trong Thư viện (Rust đọc runs.jsonl, nhớ theo mtime). */
export const listRunStats = () => invoke<RunStats>("list_run_stats");
