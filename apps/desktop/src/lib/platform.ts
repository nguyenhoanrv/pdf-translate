/**
 * Shortcut labels per platform: macOS shows adjacent symbols (⇧⌘G), Windows and Linux show Ctrl+Shift+G. The app's shortcuts accept both ⌘ and Ctrl
 * (`shell/shortcuts.ts`), so only the labels differ. Code writes combinations with macOS symbols (`⌘`, `⇧`) and lets the functions here convert them.
 */
export const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

const NAMES: Record<string, string> = { "⌘": "Ctrl", "⇧": "Shift" };
const ORDER = ["Ctrl", "Shift"];

/** Keys of a combination to show one by one (Kbd): outside macOS, `⌘` becomes Ctrl, `⇧` becomes Shift, and Ctrl comes before Shift. */
export function platformKeys(keys: readonly string[], mac = IS_MAC): string[] {
  if (mac) return [...keys];
  const rank = (k: string) => (ORDER.includes(k) ? ORDER.indexOf(k) : ORDER.length);
  return keys.map((k) => NAMES[k] ?? k).sort((a, b) => rank(a) - rank(b));
}

/** Text label of a combination, e.g. `keyHint(["⇧", "⌘", "G"])`: "⇧⌘G" on macOS, "Ctrl+Shift+G" elsewhere. */
export function keyHint(keys: readonly string[], mac = IS_MAC): string {
  return mac ? keys.join("") : platformKeys(keys, mac).join("+");
}
