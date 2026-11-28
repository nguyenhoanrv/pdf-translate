// Các file cạnh bản dịch do app ghi (`<tên>-vi/`). Webview không có quyền ghi file: mọi lần ghi đi qua các lệnh Rust có kiểu
// (apps/desktop/src-tauri/src/sidecar_files.rs) với tên file cố định, `out_dir` đã biết, ghi nguyên tử.
// Hợp đồng định dạng nằm ở packages/contracts/schema/ (notes, chat, overrides, paragraphs, review, runs). Kiểu ở đây là kiểu sinh ra
// từ đó (@pdf-translate/contracts) dưới tên cũ; cách xử lý dữ liệu hỏng vẫn viết tay ở state/{notes,chat,edits}.ts và pdf/parmap.ts.
import { invoke } from "@tauri-apps/api/core";
import type * as chat from "@pdf-translate/contracts/chat";
import type * as notes from "@pdf-translate/contracts/notes";
import type * as overrides from "@pdf-translate/contracts/overrides";
import type * as paragraphs from "@pdf-translate/contracts/paragraphs";
import type * as review from "@pdf-translate/contracts/review";
import type * as runs from "@pdf-translate/contracts/runs";
import type { PassName, PassUsage, RunTiming } from "./client";

/** Hình chữ nhật chuẩn hóa 0..1 theo khung nhìn của trang (gốc trên trái): [x0, y0, x1, y1]. */
export type Box = notes.Box4;

/** Bốn màu highlight: vàng là ý chính, xanh dương cần xem lại, đỏ dịch sai, xanh lá ghi nhớ (lõi xuất annotation đúng màu này). */
export type HighlightColor = notes.HighlightColor;
/** Các màu lúc chạy (zod của `sanitizeNotes`, bảng màu); test kiểm danh sách này trùng `enum` của schema. */
export const HIGHLIGHT_COLORS = ["yellow", "blue", "red", "green"] as const satisfies readonly HighlightColor[];

/** `text` và `offset`: chữ đã chọn và vị trí của nó trong chữ của đoạn, để bám lại sau khi dựng lại. */
export type Highlight = notes.Highlight;

/** App chỉ ghi phiên bản 2. */
export type NotesFile = notes.NotesFile & { version: 2 };

export type ChatEntry = chat.ChatEntry;
/** App chỉ ghi phiên bản 1. */
export type ChatFile = chat.ChatFile & { version: 1 };

export type OverrideItem = overrides.OverrideItem;
/** App chỉ ghi phiên bản 1. */
export type OverridesFile = overrides.OverridesFile & { version: 1 };

/** Một dòng của `glossary-user.csv` (là CSV nên không có trong gói contracts). */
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
export type ParagraphRecord = paragraphs.ParagraphRecord;

/**
 * Bản đồ đoạn như `parseParagraphMap` trả về: phiên bản 1, không giữ `generator` của lõi. `book_rev` là số lần commit của cuốn
 * sách dịch dần (cùng giá trị với `result.json` khi hai file thuộc cùng một lần commit); thiếu thì 0.
 */
export type ParagraphMapFile = Omit<paragraphs.ParagraphMapFile, "version" | "generator"> & { version: 1 };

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
export type ReviewEntry = review.ReviewEntry;

export const loadReview = (outDir: string) => invoke<ReviewEntry[]>("load_review", { outDir });

/**
 * Một dòng của `runs.jsonl` kèm tài liệu của nó (`pdf`, `out_dir`: chỉ có ở IPC `list_run_stats`, không có trong file).
 * Rust luôn gửi `model`, `review_model` (null khi tắt lượt soát) và `cost_usd` (null khi có lượt không biết giá), nên ở đây chúng
 * bắt buộc dù schema cho phép vắng; `usage` và `timing` giữ kiểu theo khóa đã biết như trước.
 */
export type RunRecord = Omit<runs.RunRecord, "model" | "review_model" | "cost_usd" | "usage" | "timing"> & {
  pdf: string;
  out_dir: string;
  model: string | null;
  review_model: string | null;
  cost_usd: number | null;
  usage: Record<PassName, PassUsage>;
  timing: RunTiming & Record<string, number | null>;
};

export interface RunStats {
  runs: RunRecord[];
  /** Số bài có runs.jsonl không đọc được. */
  skipped: number;
}

/** Mọi lần chạy của các bài trong Thư viện (Rust đọc runs.jsonl, nhớ theo mtime). */
export const listRunStats = () => invoke<RunStats>("list_run_stats");
