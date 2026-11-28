import { useEffect, useRef } from "react";

/** Esc đến từ trong các phần tử này thuộc về chúng (đóng hộp thoại, thoát ô nhập): không xóa vùng chọn của trang. */
export const ESC_OWNERS = "input, textarea, select, dialog, [role='dialog'], [contenteditable='true']";

export interface ShortcutHandlers {
  open(): void;
  settings(): void;
  find(): void;
  findNext(): void;
  findPrev(): void;
  zoomIn(): void;
  zoomOut(): void;
  zoomFit(): void;
  sidebar(): void;
  help(): void;
  nextPage(): void;
  prevPage(): void;
  focus(): void;
  /** ⇧⌘1, ⇧⌘2: chỉ xem bản gốc, chỉ xem bản dịch (bấm lại để về hai khung); ⇧⌘0: về hai khung. */
  soloSource(): void;
  soloTranslation(): void;
  bothPanes(): void;
  /** Esc không thuộc ô nhập hay hộp thoại nào; bên gọi tự quyết làm gì (thoát chế độ Tập trung khi không có thanh nổi). */
  escape(): void;
}

type ModifierKey = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;
type SoloAction = "soloSource" | "soloTranslation" | "bothPanes";
type ModAction = "open" | "settings" | "find" | "findNext" | "findPrev" | "zoomIn" | "zoomOut" | "zoomFit" | "sidebar" | "help";
type PlainAction = "nextPage" | "prevPage" | "focus" | "help";

/** Tên hành động ứng với tổ hợp có ⌘ (hoặc Ctrl), hoặc null nếu không phải phím tắt của app. */
export function shortcutFor(e: ModifierKey): ModAction | null {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (key === "o" && !e.shiftKey) return "open";
  if (key === "," && !e.shiftKey) return "settings";
  if (key === "f" && !e.shiftKey) return "find";
  if (key === "g") return e.shiftKey ? "findPrev" : "findNext";
  if (key === "=" || key === "+") return "zoomIn";
  if (key === "-" || key === "_") return "zoomOut";
  if (key === "0") return "zoomFit";
  if (key === "\\" && !e.shiftKey) return "sidebar";
  if (key === "/" && !e.shiftKey) return "help";
  return null;
}

/**
 * ⇧⌘1, ⇧⌘2, ⇧⌘0 (hoặc Ctrl): xét `code` (phím vật lý) vì có Shift thì `key` là "!", "@", ")" tùy bàn phím. Xét trước `shortcutFor`
 * để ⇧⌘0 không thành ⌘0 (vừa khung) ở bàn phím gõ số bằng Shift.
 */
export function soloKeyFor(e: ModifierKey & Pick<KeyboardEvent, "code">): SoloAction | null {
  if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey) return null;
  if (e.code === "Digit1") return "soloSource";
  if (e.code === "Digit2") return "soloTranslation";
  if (e.code === "Digit0") return "bothPanes";
  return null;
}

/** Hành động của phím không có ⌘: lật trang, F (Tập trung), ? (bảng tra). Không xét chỗ đang focus (xem `plainKeyBlocked`). */
export function plainKeyFor(e: ModifierKey & Pick<KeyboardEvent, "isComposing">): PlainAction | null {
  // đang soạn chữ bằng bộ gõ (Telex, VNI): phím thuộc về bộ gõ; WebKit báo "Process" trong lúc soạn
  if (e.isComposing || e.key === "Process" || e.metaKey || e.ctrlKey || e.altKey) return null;
  if (e.key === "?") return "help";
  if ((e.key === "f" || e.key === "F") && !e.shiftKey) return "focus";
  if (e.key === "ArrowRight" || e.key === "PageDown") return "nextPage";
  if (e.key === "ArrowLeft" || e.key === "PageUp") return "prevPage";
  if (e.key === " ") return e.shiftKey ? "prevPage" : "nextPage";
  return null;
}

/** Nơi mũi tên và phím chữ thuộc về component: cột tab, vạch chia, nhóm nút chọn, menu. */
const KEY_OWNERS = "[role='tablist'], [role='separator'], [role='radiogroup'], [role='menu'], [role='listbox'], [data-slot='toggle-group']";
/** Hộp thoại đang mở (chặn cả khi focus chưa nằm trong nó). */
const OPEN_DIALOG = "[data-slot='dialog-content'], [data-slot='sheet-content'], [data-slot='drawer-content'], [role='alertdialog'], dialog[open]";

/** Focus ở ô nhập, textarea, contenteditable (CodeMirror), hay có hộp thoại mở (chặn cả khi focus chưa nằm trong nó). */
export function typingOrDialog(target: EventTarget | null, doc: Document = document): boolean {
  const el = target instanceof Element ? target : null;
  return !!el?.closest(ESC_OWNERS) || doc.querySelector(OPEN_DIALOG) !== null;
}

/** Phím không có ⌘ bị bỏ qua: đang gõ hay có hộp thoại mở (`typingOrDialog`), hay focus trong thành phần tự xử lý phím. */
export function plainKeyBlocked(target: EventTarget | null, key: string, doc: Document = document): boolean {
  const el = target instanceof Element ? target : null;
  if (el?.closest(KEY_OWNERS)) return true;
  // Space trên nút hay link là bấm nút đó
  if (key === " " && el?.closest("button, a[href], [role='button'], [role='checkbox'], [role='switch']")) return true;
  return typingOrDialog(target, doc);
}

/**
 * Esc tới bộ nghe toàn cục (không thuộc ô nhập hay hộp thoại) làm gì: thanh nổi hay thẻ nổi đang mở thì để chúng đóng; rồi thoát
 * Tập trung (nút "Thoát chế độ tập trung · Esc" đang hiện); rồi về hai khung khi đang xem riêng một bên.
 */
export function escapeStep({ floatingOpen, focus, solo }: { floatingOpen: boolean; focus: boolean; solo: boolean }): "focus" | "solo" | null {
  if (floatingOpen) return null;
  if (focus) return "focus";
  return solo ? "solo" : null;
}

/**
 * Phím tắt của app: ⌘O mở, ⌘, Cài đặt, ⌘F tìm, ⌘G / ⇧⌘G kết quả sau/trước, ⌘= / ⌘- zoom, ⌘0 vừa khung, ⌘\ thanh bên,
 * ⌘/ hoặc ? bảng tra; ⇧⌘1 chỉ bản gốc, ⇧⌘2 chỉ bản dịch, ⇧⌘0 về hai khung (không chạy khi đang gõ, bộ gõ đang soạn hay có hộp thoại);
 * ← → Space ⇧Space PageUp PageDown lật trang, F chế độ Tập trung, Esc.
 */
export function useShortcuts(handlers: ShortcutHandlers): void {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // thành phần nổi để Esc đi tiếp tới đây (không preventDefault); ô nhập và hộp thoại tự lo Esc của chúng
        if (e.defaultPrevented || e.isComposing) return;
        if (e.target instanceof Element && e.target.closest(ESC_OWNERS)) return;
        ref.current.escape();
        return;
      }
      const solo = soloKeyFor(e);
      if (solo) {
        if (e.defaultPrevented || e.isComposing || typingOrDialog(e.target)) return;
        e.preventDefault();
        ref.current[solo]();
        return;
      }
      const mod = shortcutFor(e);
      if (mod) {
        e.preventDefault();
        ref.current[mod]();
        return;
      }
      const plain = plainKeyFor(e);
      if (!plain || e.defaultPrevented || plainKeyBlocked(e.target, e.key)) return;
      e.preventDefault();
      ref.current[plain]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
