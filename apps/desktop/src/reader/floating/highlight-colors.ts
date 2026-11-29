import type { HighlightColor } from "../../translate/sidecar";

/** Names and meanings of the four highlight colours (in the order shown on the floating bar and the Note card). */
export const HIGHLIGHT_META: readonly { color: HighlightColor; name: string; meaning: string; swatch: string }[] = [
  { color: "yellow", name: "vàng", meaning: "Ý chính", swatch: "bg-hl-yellow" },
  { color: "blue", name: "xanh dương", meaning: "Cần xem lại", swatch: "bg-hl-blue" },
  { color: "red", name: "đỏ", meaning: "Dịch sai", swatch: "bg-hl-red" },
  { color: "green", name: "xanh lá", meaning: "Ghi nhớ", swatch: "bg-hl-green" },
];

export const meaningOf = (color: HighlightColor): string => HIGHLIGHT_META.find((m) => m.color === color)?.meaning ?? color;
