/**
 * Nhãn phím tắt theo nền: macOS hiện ký hiệu liền nhau (⇧⌘G), Windows và Linux hiện Ctrl+Shift+G. Phím tắt của app nhận cả ⌘ lẫn Ctrl
 * (`shell/shortcuts.ts`), nên chỉ nhãn là khác. Mã viết tổ hợp bằng ký hiệu macOS (`⌘`, `⇧`) và để các hàm ở đây đổi.
 */
export const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

const NAMES: Record<string, string> = { "⌘": "Ctrl", "⇧": "Shift" };
const ORDER = ["Ctrl", "Shift"];

/** Các phím của một tổ hợp để hiện từng phím (Kbd): ngoài macOS, `⌘` thành Ctrl, `⇧` thành Shift, Ctrl đứng trước Shift. */
export function platformKeys(keys: readonly string[], mac = IS_MAC): string[] {
  if (mac) return [...keys];
  const rank = (k: string) => (ORDER.includes(k) ? ORDER.indexOf(k) : ORDER.length);
  return keys.map((k) => NAMES[k] ?? k).sort((a, b) => rank(a) - rank(b));
}

/** Nhãn chữ của một tổ hợp, ví dụ `keyHint(["⇧", "⌘", "G"])`: "⇧⌘G" trên macOS, "Ctrl+Shift+G" nơi khác. */
export function keyHint(keys: readonly string[], mac = IS_MAC): string {
  return mac ? keys.join("") : platformKeys(keys, mac).join("+");
}
